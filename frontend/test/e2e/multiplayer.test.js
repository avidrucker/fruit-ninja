// One browser scenario through the real pages and the real (built) backend. Unit and integration
// tests cover the rules; this only proves the pieces work together in Chromium.
import { jest } from "@jest/globals";
import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

jest.setTimeout(120_000);

const here = dirname(fileURLToPath(import.meta.url));
const frontend = join(here, "../..");
const backendMain = join(frontend, "../backend/dist/main.js");
// Long enough that the in-game checks below finish well before the round ends, even on a slow run.
const GAME_MS = 15_000;
/** Every fruit type the built backend can launch. */
const FRUIT_TYPE_NAMES = existsSync(backendMain)
  ? createRequire(import.meta.url)(join(frontend, "../backend/dist/game/fruit-physics.js")).FRUIT_TYPES.map((t) => t.name)
  : [];

/** The two CDN scripts, served from the matching npm packages so the test needs no internet. */
const CDN = {
  "pixi.min.js": join(frontend, "node_modules/pixi.js/dist/pixi.min.js"),
  "socket.io.js": join(frontend, "node_modules/socket.io-client/dist/socket.io.js"),
};

function headlessShell() {
  if (process.env.HEADLESS_SHELL) return process.env.HEADLESS_SHELL;
  const cache = join(homedir(), "Library/Caches/ms-playwright");
  const dirs = existsSync(cache) ? readdirSync(cache).filter((d) => d.startsWith("chromium_headless_shell-")).sort() : [];
  for (const d of dirs.reverse()) {
    for (const sub of ["chrome-headless-shell-mac-arm64", "chrome-headless-shell-mac-x64", "chrome-headless-shell-linux64"]) {
      const bin = join(cache, d, sub, "chrome-headless-shell");
      if (existsSync(bin)) return bin;
    }
  }
  throw new Error("No chrome-headless-shell found: install one with Playwright or set HEADLESS_SHELL");
}

const freePort = () =>
  new Promise((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = /** @type {import('node:net').AddressInfo} */ (s.address());
      s.close(() => resolve(port));
    });
  });

let backend, site, browser, backendUrl, SITE;

/** Starts a node script with PORT set and waits for its ready line. */
async function serve(script, readyText, env = {}) {
  const port = await freePort();
  const child = spawn(process.execPath, [script], {
    env: { ...process.env, ...env, PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  await new Promise((resolve, reject) => {
    child.stdout.on("data", (d) => String(d).includes(readyText) && resolve(undefined));
    child.once("exit", (code) => reject(new Error(`${script} exited with ${code}`)));
  });
  return { child, url: `http://127.0.0.1:${port}` };
}

beforeAll(async () => {
  if (!existsSync(backendMain)) throw new Error("Build the backend first: cd backend && pnpm run build");
  backend = await serve(backendMain, "Server started", { GAME_DURATION_MS: String(GAME_MS) });
  backendUrl = backend.url;
  // The real frontend server: pages must come from a local origin, or Chrome's Local Network
  // Access checks block their connection to the loopback backend.
  site = await serve(join(frontend, "server.js"), "running on");
  SITE = site.url;
  browser = await chromium.launch({ executablePath: headlessShell() });
});

afterAll(async () => {
  if (SWIPE_LOG) writeFileSync(SWIPE_LOG, JSON.stringify({ aimedOff: SWIPE_AIM_OFF, swipes }, null, 2));
  await browser?.close();
  backend?.child.kill();
  site?.child.kill();
});

/** A player in their own browser context (own sessionStorage), with errors collected. */
async function player() {
  const context = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  await context.addInitScript(
    ({ url, px }) => {
      globalThis.FRUIT_NINJA_BACKEND = url;
      globalThis.FRUIT_NINJA_TEST = true;
      if (px) globalThis.FRUIT_NINJA_PICTURE_PX = px;
    },
    { url: backendUrl, px: PICTURE_PX },
  );
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    const cdn = Object.entries(CDN).find(([name]) => url.hostname === "cdnjs.cloudflare.com" && url.pathname.endsWith(name));
    if (cdn) return route.fulfill({ body: readFileSync(cdn[1]), contentType: "text/javascript" });
    if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") return route.abort();
    return route.continue();
  });
  const errors = [];
  const page = await openPage(context, errors);
  return { context, page, errors };
}

/** Another tab in the same browser: shares localStorage, has its own sessionStorage. */
async function openPage(context, errors) {
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => process.env.E2E_DEBUG && console.log("[browser]", m.type(), m.text()));
  page.on("requestfailed", (r) => process.env.E2E_DEBUG && console.log("[failed]", r.url(), r.failure()?.errorText));
  return page;
}

async function enter(page, name, roomCode) {
  await page.goto(`${SITE}/landing.html`);
  await page.fill("#usernameInput", name);
  await page.click(`.choice[data-mode="${roomCode ? "join" : "create"}"]`);
  if (roomCode) await page.fill("#roomCodeInput", roomCode);
  await page.click("#continueBtn");
  await page.waitForURL("**/game.html");
}

/**
 * Retries `read` until it equals `expected` (deep), or fails with the last value seen. `what`
 * names the check in the failure, so a red run says which fact broke, not only a line number.
 */
async function eventually(what, read, expected, timeout = 5000) {
  const until = Date.now() + timeout;
  for (;;) {
    const value = await read();
    try {
      expect(value).toEqual(expected);
      return;
    } catch (e) {
      if (Date.now() > until) throw new Error(`${what}: ${e.message}`);
      await new Promise((r) => setTimeout(r, 100));
    }
  }
}

// Measuring swipes (tools/swipe-misses.mjs sets these; an ordinary run sets none of them).
/** Where to write what happened to every swipe, as JSON. */
const SWIPE_LOG = process.env.SWIPE_LOG;
/** Make every swipe outside the playfield, so none can cut: the measuring script's own check. */
const SWIPE_AIM_OFF = process.env.SWIPE_AIM_OFF === "1";
/** Another size for the fruit pictures, in pixels. */
const PICTURE_PX = Number(process.env.FRUIT_PICTURE_PX) || 0;
/**
 * How the swipe is made. "lead-quick", the default: aimed at where the fruit will be when the pointer
 * crosses it, and moved across in 1 step. On a machine that draws 10 to 15 frames a second, one swipe
 * takes about a second to make and a fruit falls most of the field in that time; measured there, this
 * style cut 10 of 11 swipes. The others are kept to measure against: "as-is", aimed at where the fruit
 * is and moved across in 4 steps, as the test first did (8 of 16); "lead" (18 of 24); "quick" (10 of 21).
 */
const SWIPE_STYLE = process.env.SWIPE_STYLE || "lead-quick";
/** @type {object[]} */
const swipes = [];
const testStarted = Date.now();
/** The last swipe that was not scored in time, and the score then. @type {{ swipe: { outcome: string }, score: number } | null} */
let unscored = null;

/**
 * One aimed swipe at the slowest fruit in view; true once the swiping page shows it cut. Every
 * call is written down in `swipes`.
 */
async function sliceOne(page) {
  const scoreBefore = await page.locator("#score").textContent();
  // A score that rose since a swipe that was written down as unscored was that swipe's, arriving late.
  if (unscored && Number(scoreBefore) > unscored.score) unscored.swipe.outcome = "scored, but later than the 1 second the test waits";
  unscored = null;
  const before = await page.evaluate(() => globalThis.__fruitNinja.view());
  const target = before.fruits.filter((f) => f.inField).sort((a, b) => Math.abs(a.vy) - Math.abs(b.vy))[0];
  const note = { atMs: Date.now() - testStarted, fps: before.fps, pictureSize: before.pictureSize, fruitInView: before.fruits.length };
  if (!target || Math.abs(target.vy) > 60) {
    swipes.push({ ...note, outcome: "no swipe: no slow fruit in view" });
    await page.waitForTimeout(100);
    return false;
  }
  const steps = SWIPE_STYLE.includes("quick") ? 1 : 4;
  let aim = target;
  let ledByMs = 0;
  const swipeStarted = Date.now();
  await page.mouse.move(target.x - target.r * 2.5, target.y);
  if (SWIPE_STYLE.includes("lead")) {
    // That one mouse move shows how long this machine takes over each one. Still to come before the
    // pointer is over the fruit: this look, a move to the start, the press, and half the steps across.
    const mouseCallMs = Date.now() - swipeStarted;
    const lookStarted = Date.now();
    await page.evaluate(() => globalThis.__fruitNinja.view());
    const lookMs = Date.now() - lookStarted;
    ledByMs = Math.round(lookMs + mouseCallMs * (2 + Math.ceil(steps / 2)));
    const ahead = await page.evaluate((ms) => globalThis.__fruitNinja.view(ms), ledByMs);
    aim = ahead.fruits.find((f) => f.id === target.id && f.inField);
    if (!aim) {
      swipes.push({ ...note, ledByMs, outcome: "no swipe: the fruit will have left the field by the time the pointer arrives" });
      return false;
    }
  }
  // Aimed off: a short swipe in the page's top left corner, outside the playfield, where no fruit can be.
  const from = SWIPE_AIM_OFF ? { x: 1, y: 1 } : { x: aim.x - aim.r * 2.5, y: aim.y };
  const to = SWIPE_AIM_OFF ? { x: 6, y: 1 } : { x: aim.x + aim.r * 2.5, y: aim.y };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps });
  await page.mouse.up();
  const swipeTookMs = Date.now() - swipeStarted;
  // A cut counts only once the server has scored it: a fruit that merely fell out of view, or a
  // cut the server refused, is not one.
  const score = () => page.locator("#score").textContent().then(Number);
  const pageShowsCut = async () => {
    const after = await page.evaluate(() => globalThis.__fruitNinja.view());
    return after.cuts > before.cuts;
  };
  const shownCutAtOnce = await pageShowsCut();
  const swiped = { ...note, style: SWIPE_STYLE, ledByMs, fruit: target.id, fruitSpeed: Math.round(Math.abs(target.vy)), swipeTookMs, pageShowedCutAtOnce: shownCutAtOnce };
  for (let i = 0; i < 10; i++) {
    if ((await score()) > Number(scoreBefore)) {
      swipes.push({ ...swiped, outcome: "cut and scored", scoredAfterMs: Date.now() - swipeStarted });
      return true;
    }
    await page.waitForTimeout(100);
  }
  const missed = { ...swiped, outcome: shownCutAtOnce ? "the page showed a cut, the score did not rise within 1 second" : "the page did not show a cut" };
  swipes.push(missed);
  unscored = { swipe: missed, score: Number(scoreBefore) };
  return false;
}

const roster = (page) => page.locator("#playerList .player").allTextContents();

test("two players: create, join, refresh, step away and rejoin, play twice, leave, close", async () => {
  const alice = await player();
  const bob = await player();

  await enter(alice.page, "<b>alice</b>");
  const code = (await alice.page.locator("#roomCode").textContent()).trim();
  expect(code).toMatch(/^[A-Z0-9]{6}$/);

  await enter(bob.page, "bob", code.toLowerCase());
  await eventually("alice sees both players", () => roster(alice.page), ["<b>alice</b>", "bob"]);
  await eventually("bob sees both players", () => roster(bob.page), ["<b>alice</b>", "bob"]);
  expect(await alice.page.locator("#playerList b").count()).toBe(0); // the name stayed text
  await eventually("bob, not the owner, has no Start button", () => bob.page.locator("#startGameBtn").isVisible(), false);

  // The owner refreshes in the lobby: still one alice, still the owner.
  await alice.page.reload();
  await eventually("after a refresh alice still sees both players", () => roster(alice.page), ["<b>alice</b>", "bob"]);
  await eventually("after a refresh alice is still the owner", () => alice.page.locator("#startGameBtn").isVisible(), true);

  for (let round = 1; round <= 2; round++) {
    const startButton = round === 1 ? "#startGameBtn" : ".restart-btn";
    await alice.page.click(startButton);
    const started = Date.now();
    const inGame = (pages) =>
      Promise.all(
        pages.map(async (p) => {
          const who = p === alice.page ? "alice" : "bob";
          await p.locator("#gameContainer canvas").waitFor();
          await eventually(`${who}: game-over screen closed when the round starts`, () => p.locator(".game-over-modal").count(), 0);
          await eventually(`${who}: exactly one game canvas`, () => p.locator("#gameContainer canvas").count(), 1);
        }),
      );
    await inGame([alice.page, bob.page]);
    // The field fills most of the window: started into a hidden area it was once 16×9 pixels.
    for (const p of [alice.page, bob.page]) {
      const box = await p.locator("#gameContainer canvas").boundingBox();
      const viewport = p.viewportSize();
      if (box.width <= viewport.width * 0.6)
        throw new Error(`the field fills most of the window: it is ${box.width}px wide in a ${viewport.width}px window`);
      if (Math.abs(box.width / box.height - 16 / 9) >= 0.05)
        throw new Error(`the field is 16:9: it is ${box.width}x${box.height}px`);
    }

    if (round === 1) {
      // Bob goes back to the lobby mid-game and takes his seat back with the Rejoin button.
      await bob.page.goto(`${SITE}/landing.html`);
      await bob.page.click(`.rejoin-btn[data-room="${code}"]`);
    } else {
      // Bob closes his tab mid-game, opens a new one and types the room code into the join form.
      await bob.page.close();
      bob.page = await openPage(bob.context, bob.errors);
      await enter(bob.page, "bob", code);
    }
    await bob.page.waitForURL("**/game.html");
    await inGame([bob.page]);
    expect(await roster(alice.page)).toEqual(["<b>alice</b>", "bob"]);
    // Resizing mid-game used to recurse forever.
    await bob.page.setViewportSize({ width: 900, height: 700 });
    // Bob aims real swipes at real fruit, near the top of their arc where they move slowly,
    // until one is cut: pointer to field units, hit test, the server's check, the score.
    const aliceCutsBefore = await alice.page.evaluate(() => globalThis.__fruitNinja.view().cuts);
    await eventually(`${round}: bob cuts a fruit with a real swipe`, () => sliceOne(bob.page), true, GAME_MS / 2);
    await eventually(`${round}: bob's score shows the cut`, async () => Number(await bob.page.locator("#score").textContent()) > 0, true);
    // Every fruit type the server can launch is drawn from its image file shipped with the game, never
    // from this device's emoji font. Asked type by type, so the check does not depend on which fruit
    // happened to be launched.
    expect(FRUIT_TYPE_NAMES.length).toBeGreaterThan(0);
    await eventually(
      `${round}: every fruit type is drawn from a shipped image file`,
      () => bob.page.evaluate((names) => names.map((name) => `${name}: ${globalThis.__fruitNinja.drawnFrom(name)}`).filter((line) => !line.endsWith(": image")), FRUIT_TYPE_NAMES),
      [],
    );
    // Alice sees the cut too. Her page counts the cuts it has shown; the halves themselves fall out of
    // view within about a second, which a slow machine can take to get here.
    await eventually(`${round}: alice sees the fruit split`, () => alice.page.evaluate((before) => globalThis.__fruitNinja.view().cuts > before, aliceCutsBefore), true, 3000);
    expect(await alice.page.locator("#score").textContent()).toBe("0");
    // Guard: if this fails, the checks above ran after the round ended and proved nothing.
    expect(Date.now() - started).toBeLessThan(GAME_MS);

    await Promise.all(
      [alice.page, bob.page].map(async (p) => {
        await p.locator(".game-over-modal").waitFor({ timeout: GAME_MS + 5000 });
        expect(await p.locator(".game-over-modal .leaderboard-item").count()).toBe(2);
      }),
    );
    expect(await alice.page.locator(".restart-btn").count()).toBe(1);
    expect(await bob.page.locator(".restart-btn").count()).toBe(0);
  }

  // Bob leaves for good: he is off the roster at once and the room drops from his Rejoin list.
  await bob.page.click(".game-over-modal .leave-btn");
  await bob.page.waitForURL("**/landing.html");
  await eventually("bob is off alice's roster as soon as he leaves", () => roster(alice.page), ["<b>alice</b>"]);
  expect(await bob.page.locator(`.rejoin-btn[data-room="${code}"]`).count()).toBe(0);

  // He joins again as a newcomer; then the owner closes the room and both end up in the lobby.
  await enter(bob.page, "bob", code);
  await eventually("bob is back on alice's roster as a newcomer", () => roster(alice.page), ["<b>alice</b>", "bob"]);
  alice.page.once("dialog", (d) => d.accept());
  await alice.page.click(".game-over-modal .close-room-btn");
  await Promise.all([alice.page, bob.page].map((p) => p.waitForURL("**/landing.html")));
  await bob.page.click(`.choice[data-mode="join"]`);
  await bob.page.fill("#usernameInput", "bob");
  await bob.page.fill("#roomCodeInput", code);
  await bob.page.click("#continueBtn");
  await eventually("the closed room's code is refused", () => bob.page.locator(".toast").allTextContents(), ["Room not found"]);

  expect(alice.errors).toEqual([]);
  expect(bob.errors).toEqual([]);
});
