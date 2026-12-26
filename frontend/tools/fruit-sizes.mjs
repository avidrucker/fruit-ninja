// Draws every fruit type the game has, all at once and standing still, and writes one picture with each
// fruit's sizes beside it. Run it again after any change to fruit sizes or drawing to get a fresh picture.
//
//   cd backend && pnpm run build        (the fruit list is read from the built server)
//   cd frontend && pnpm run fruit-sizes
//
// Writes, in frontend/tools/out/:
//   fruit-sizes.png    the picture: every fruit, the circle a swipe must touch, and its sizes
//   fruit-sizes.json   the same numbers, for comparing one run with the next
//
// With --proposal FILE it also draws other hit shapes in green, to look at before building them, and writes
// fruit-sizes-proposal.png and fruit-sizes-proposal.json instead. See tools/hitbox-proposal.json.
//
// The fruit are drawn by the game's own renderer (src/renderer.js), on a 1280 x 720 playfield, so 1 field
// unit is 8 pixels. Each fruit is drawn at its type's own radius, without the game's random size change.
// "Drawn" sizes are measured from the picture: the box around the pixels the emoji actually covers.
//
// The emoji look different on each device. This picture shows them in the emoji font of the browser the
// script runs in.
//
// Needs a Chromium-family browser: set HEADLESS_SHELL to its path, or have google-chrome or chromium
// installed, or Playwright's headless shell in its usual cache folder.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const frontend = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(frontend, "tools/out");
const physics = join(frontend, "../backend/dist/game/fruit-physics.js");
const PIXELS_PER_UNIT = 8;
const COLUMNS = 5;

if (!existsSync(physics)) {
  console.error("The backend is not built. Run: cd backend && pnpm run build");
  process.exit(1);
}
const { FRUIT_TYPES, WORLD } = createRequire(import.meta.url)(physics);

function browserPath() {
  if (process.env.HEADLESS_SHELL) return process.env.HEADLESS_SHELL;
  for (const name of ["google-chrome", "chromium", "chromium-browser"]) {
    try {
      return execFileSync("which", [name]).toString().trim();
    } catch {
      // not installed under this name
    }
  }
  for (const cache of [join(homedir(), "Library/Caches/ms-playwright"), join(homedir(), ".cache/ms-playwright")]) {
    const dirs = existsSync(cache) ? readdirSync(cache).filter((d) => d.startsWith("chromium_headless_shell-")).sort() : [];
    for (const d of dirs.reverse()) {
      for (const sub of ["chrome-headless-shell-mac-arm64", "chrome-headless-shell-mac-x64", "chrome-headless-shell-linux64", "chrome-linux"]) {
        const bin = join(cache, d, sub, "chrome-headless-shell");
        if (existsSync(bin)) return bin;
      }
    }
  }
  console.error("No browser found. Set HEADLESS_SHELL to a Chrome or Chromium program.");
  process.exit(1);
}

// The page: an empty game container sized so the playfield comes out at exactly 1280 x 720, the game's own
// renderer, and a stand-in for the server's socket through which fruit are handed to it.
const rows = Math.ceil(FRUIT_TYPES.length / COLUMNS);
const fieldW = WORLD.width * PIXELS_PER_UNIT;
const fieldH = WORLD.height * PIXELS_PER_UNIT;
const pageHtml = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;background:#101426;font-family:Arial,sans-serif}
#gameContainer{position:absolute;left:0;top:0;width:${fieldW / 0.96}px;height:${fieldH / 0.9}px}
.ring{position:absolute;border:2px dashed rgba(255,255,255,.75);border-radius:50%;box-sizing:border-box}
.label{position:absolute;color:#fff;font-size:15px;line-height:1.35;text-align:center;width:250px;text-shadow:0 1px 3px #000,0 0 6px #000}
.label b{font-size:18px}
.proposed{border:3px solid #4dff88}
.proposedLabel{color:#4dff88;font-size:14px}
#edge{position:absolute;outline:2px solid rgba(255,255,255,.5)}
#legend{position:absolute;color:#fff;font-size:15px;text-shadow:0 1px 3px #000}
</style></head><body><div id="gameContainer"></div>
<script src="/pixi.min.js"></script>
<script type="module">
import FruitNinjaRenderer from "/src/renderer.js";
const handlers = {};
const socket = { on: (event, fn) => (handlers[event] = fn), emit() {}, off() {} };
const renderer = new FruitNinjaRenderer(socket, document.getElementById("gameContainer"));
// No gravity, so the fruit stay where they are put.
renderer.setWorld({ width: ${WORLD.width}, height: ${WORLD.height}, gravity: 0 });
renderer.start();
window.pose = (fruits) => handlers["fruits:launch"]({ fruits, serverNow: Date.now() });
window.view = () => renderer.debugView();
window.ready = true;
</script></body></html>`;

const types = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html" };
const browser = await chromium.launch({
  executablePath: browserPath(),
  headless: true,
  args: ["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: Math.ceil(fieldW / 0.96) + 4, height: Math.ceil(fieldH / 0.9) + 4 }, deviceScaleFactor: 1 });
const problems = [];
page.on("pageerror", (e) => problems.push(String(e)));

// Every file the page asks for comes from this folder on disk: nothing is fetched from the internet.
await page.route("**/*", (route) => {
  const path = new URL(route.request().url()).pathname;
  if (path === "/") return route.fulfill({ contentType: "text/html", body: pageHtml });
  if (path === "/pixi.min.js") return route.fulfill({ contentType: "text/javascript", body: readFileSync(join(frontend, "node_modules/pixi.js/dist/pixi.min.js")) });
  const file = join(frontend, path);
  if (path.startsWith("/src/") && existsSync(file)) return route.fulfill({ contentType: types[extname(file)] ?? "application/octet-stream", body: readFileSync(file) });
  return route.abort();
});
await page.goto("http://fruit-sizes.local/");
await page.waitForFunction("window.ready === true");
await page.waitForTimeout(600);
const emptyField = await page.screenshot();

// One fruit of each type, in rows, not moving and not turned.
const posed = FRUIT_TYPES.map((type, i) => ({
  id: `posed-${i}`,
  name: type.name,
  symbol: type.symbol,
  radius: type.radius,
  x0: (WORLD.width / COLUMNS) * ((i % COLUMNS) + 0.5),
  y0: (WORLD.height / rows) * (Math.floor(i / COLUMNS) + 0.5) - 0.11 * WORLD.height,
  vx: 0,
  vy: 0,
  angle0: 0,
  spin: 0,
  launchedAt: Date.now() - 1000,
}));
await page.evaluate((fruits) => window.pose(fruits), posed);
await page.waitForTimeout(1000);
const withFruit = await page.screenshot();
const view = await page.evaluate("window.view()");
if (view.fruits.length !== posed.length) problems.push(`Only ${view.fruits.length} of ${posed.length} fruit were drawn`);

// Measure what each emoji really covers: compare the picture with fruit against the empty field, and take
// the box around the pixels that changed, within a square around each fruit.
const drawn = await page.evaluate(
  async ({ empty, full, fruits }) => {
    const pixels = async (base64) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height);
    };
    const a = await pixels(empty);
    const b = await pixels(full);
    return fruits.map((f) => {
      const reach = Math.ceil(f.r * 1.6);
      let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
      const rowSpans = []; // for each row of pixels the emoji touches: its leftmost and rightmost pixel
      for (let y = Math.max(0, Math.floor(f.y - reach)); y < Math.min(a.height, f.y + reach); y++) {
        let rowLeft = Infinity, rowRight = -Infinity;
        for (let x = Math.max(0, Math.floor(f.x - reach)); x < Math.min(a.width, f.x + reach); x++) {
          const i = (y * a.width + x) * 4;
          const change = Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
          if (change > 40) {
            rowLeft = Math.min(rowLeft, x);
            rowRight = Math.max(rowRight, x);
          }
        }
        if (rowRight >= rowLeft) {
          rowSpans.push({ y, left: rowLeft, right: rowRight });
          left = Math.min(left, rowLeft);
          right = Math.max(right, rowRight);
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
        }
      }
      // The body: the rows at least 60% as wide as the widest row. This leaves out a stem or a leaf on top.
      const widest = Math.max(...rowSpans.map((r) => r.right - r.left + 1));
      const body = rowSpans.filter((r) => r.right - r.left + 1 >= 0.6 * widest);
      const bodyLeft = Math.min(...body.map((r) => r.left));
      const bodyRight = Math.max(...body.map((r) => r.right));
      return {
        id: f.id,
        width: right - left + 1,
        height: bottom - top + 1,
        centreX: (left + right + 1) / 2,
        centreY: (top + bottom + 1) / 2,
        bodyCentreX: (bodyLeft + bodyRight + 1) / 2,
        bodyCentreY: (body[0].y + body[body.length - 1].y + 1) / 2,
        bodyHeight: body[body.length - 1].y - body[0].y + 1,
      };
    });
  },
  { empty: emptyField.toString("base64"), full: withFruit.toString("base64"), fruits: view.fruits },
);

const percent = (px) => Math.round((px / fieldH) * 1000) / 10;
const results = posed.map((fruit) => {
  const seen = view.fruits.find((v) => v.id === fruit.id);
  const size = drawn.find((d) => d.id === fruit.id);
  const radiusPx = Math.round(seen.r * 10) / 10;
  return {
    name: fruit.name,
    symbol: fruit.symbol,
    radiusUnits: fruit.radius,
    radiusPx,
    hitCirclePx: Math.round(radiusPx * 2 * 10) / 10,
    hitCirclePercentOfFieldHeight: percent(radiusPx * 2),
    drawnWidthPx: size.width,
    drawnHeightPx: size.height,
    drawnWidthPercentOfFieldHeight: percent(size.width),
    drawnHeightPercentOfFieldHeight: percent(size.height),
    // How far the middle of the drawn emoji is from the middle of the hit circle: right and down are positive.
    drawnCentreOffsetPx: { x: Math.round((size.centreX - seen.x) * 10) / 10, y: Math.round((size.centreY - seen.y) * 10) / 10 },
    // The same for the emoji's body: its rows at least 60% as wide as its widest row, so without a stem or leaf.
    bodyCentreOffsetPx: { x: Math.round((size.bodyCentreX - seen.x) * 10) / 10, y: Math.round((size.bodyCentreY - seen.y) * 10) / 10 },
    bodyHeightPx: size.bodyHeight,
    x: seen.x,
    y: seen.y,
    drawnCentre: { x: size.centreX, y: size.centreY },
    bodyCentre: { x: size.bodyCentreX, y: size.bodyCentreY },
  };
});

// Optional: other hit shapes to look at, drawn in green over the same picture. Nothing in the game changes.
//   node tools/fruit-sizes.mjs --proposal tools/hitbox-proposal.json
// The file names fruit types and, for each, one of:
//   { "shape": "oval-around-drawing" }     an oval as wide and as tall as the drawn emoji, centred on it
//   { "shape": "circle-on-drawing" }       today's circle, moved so its centre is the drawn emoji's centre
//   { "shape": "circle-on-body" }          today's circle, moved so its centre is the centre of the emoji's body
//                                          (the body is the emoji without a stem or leaf; see the measuring step)
// Any shape may add adjustments, all optional, in picture pixels (8 px per field unit at the default size):
//   "moveRightPx", "moveDownPx"   move the shape (negative for left or up)
//   "widthPx", "heightPx"         replace the shape's width or height
//   "turnDegrees"                 turn the shape clockwise (negative for counterclockwise)
const proposalFile = process.argv.includes("--proposal") ? process.argv[process.argv.indexOf("--proposal") + 1] : null;
const proposal = proposalFile ? JSON.parse(readFileSync(proposalFile, "utf8")) : null;
const proposed = [];
if (proposal) {
  for (const [name, wish] of Object.entries(proposal.fruit)) {
    const f = results.find((r) => r.name === name);
    if (!f) {
      problems.push(`The proposal names "${name}", which is not a fruit type`);
      continue;
    }
    if (wish.shape === "oval-around-drawing") {
      proposed.push({ name, shape: wish.shape, centre: f.drawnCentre, widthPx: f.drawnWidthPx, heightPx: f.drawnHeightPx, movedPx: f.drawnCentreOffsetPx });
    } else if (wish.shape === "circle-on-drawing") {
      proposed.push({ name, shape: wish.shape, centre: f.drawnCentre, widthPx: f.hitCirclePx, heightPx: f.hitCirclePx, movedPx: f.drawnCentreOffsetPx });
    } else if (wish.shape === "circle-on-body") {
      proposed.push({ name, shape: wish.shape, centre: f.bodyCentre, widthPx: f.hitCirclePx, heightPx: f.hitCirclePx, movedPx: f.bodyCentreOffsetPx });
    } else {
      problems.push(`The proposal for "${name}" has an unknown shape "${wish.shape}"`);
      continue;
    }
    const p = proposed[proposed.length - 1];
    const adjusted = ["moveRightPx", "moveDownPx", "widthPx", "heightPx", "turnDegrees"].filter((key) => typeof wish[key] === "number");
    p.centre = { x: p.centre.x + (wish.moveRightPx ?? 0), y: p.centre.y + (wish.moveDownPx ?? 0) };
    p.movedPx = { x: Math.round((p.movedPx.x + (wish.moveRightPx ?? 0)) * 10) / 10, y: Math.round((p.movedPx.y + (wish.moveDownPx ?? 0)) * 10) / 10 };
    p.widthPx = wish.widthPx ?? p.widthPx;
    p.heightPx = wish.heightPx ?? p.heightPx;
    p.turnDegrees = wish.turnDegrees ?? 0;
    const round = p.widthPx === p.heightPx;
    p.label =
      `${round ? `circle ${p.widthPx} px across` : `oval ${p.widthPx} × ${p.heightPx} px`}` +
      (p.turnDegrees ? `, turned ${Math.abs(p.turnDegrees)}° ${p.turnDegrees > 0 ? "clockwise" : "counterclockwise"}` : "") +
      `; centre ${p.movedPx.x} px right, ${p.movedPx.y} px down of today's` +
      (adjusted.length ? "" : wish.shape === "oval-around-drawing" ? " (fitted to the drawing)" : "");
  }
}

// Put the numbers on the picture.
await page.evaluate(
  ({ results, fieldW, fieldH, world, ppu, proposed }) => {
    const add = (className, style, html = "") => {
      const div = document.createElement("div");
      div.className = className;
      Object.assign(div.style, style);
      div.innerHTML = html;
      document.body.appendChild(div);
      return div;
    };
    for (const f of results) {
      add("ring", { left: `${f.x - f.radiusPx}px`, top: `${f.y - f.radiusPx}px`, width: `${f.hitCirclePx}px`, height: `${f.hitCirclePx}px` });
      add(
        "label",
        { left: `${f.x - 125}px`, top: `${f.y + Math.max(f.radiusPx, f.drawnHeightPx / 2) + 8}px` },
        `<b>${f.name}</b><br>radius ${f.radiusUnits} units = ${f.radiusPx} px<br>hit circle ${f.hitCirclePx} px across (${f.hitCirclePercentOfFieldHeight}% of field height)<br>drawn ${f.drawnWidthPx} × ${f.drawnHeightPx} px (${f.drawnWidthPercentOfFieldHeight}% × ${f.drawnHeightPercentOfFieldHeight}%)` +
          proposed
            .filter((p) => p.name === f.name)
            .map((p) => `<br><span class="proposedLabel">proposed: ${p.label}</span>`)
            .join(""),
      );
    }
    for (const p of proposed) {
      add("ring proposed", { left: `${p.centre.x - p.widthPx / 2}px`, top: `${p.centre.y - p.heightPx / 2}px`, width: `${p.widthPx}px`, height: `${p.heightPx}px`, transform: `rotate(${p.turnDegrees}deg)` });
    }
    add("", { left: "0", top: "0", width: `${fieldW}px`, height: `${fieldH}px` }).id = "edge";
    const legend = add(
      "",
      { left: "10px", top: `${fieldH - 28}px` },
      `Playfield ${fieldW} × ${fieldH} px = ${world.width} × ${world.height} units, ${ppu} px per unit. Dashed ring: the circle a swipe must touch. Drawn: the emoji's pixels, measured.` +
        (proposed.length ? " Green: proposed, not in the game." : ""),
    );
    legend.id = "legend";
  },
  { results, fieldW, fieldH, world: WORLD, ppu: PIXELS_PER_UNIT, proposed },
);
await page.waitForTimeout(200);
mkdirSync(outDir, { recursive: true });
const pictureName = proposal ? "fruit-sizes-proposal.png" : "fruit-sizes.png";
await page.screenshot({ path: join(outDir, pictureName), clip: { x: 0, y: 0, width: fieldW + 2, height: fieldH + 2 } });
await browser.close();

const report = {
  playfieldPx: { width: fieldW, height: fieldH },
  pixelsPerUnit: PIXELS_PER_UNIT,
  fruit: results.map(({ x: _x, y: _y, drawnCentre: _c, bodyCentre: _b, ...rest }) => rest),
};
if (proposal) writeFileSync(join(outDir, "fruit-sizes-proposal.json"), `${JSON.stringify({ ...report, proposed: proposed.map(({ centre: _c, ...rest }) => rest) }, null, 2)}\n`);
else writeFileSync(join(outDir, "fruit-sizes.json"), `${JSON.stringify(report, null, 2)}\n`);

console.log(`Playfield ${fieldW} x ${fieldH} px, ${PIXELS_PER_UNIT} px per field unit\n`);
console.table(
  Object.fromEntries(
    report.fruit.map((f) => [
      f.name,
      { "radius (units)": f.radiusUnits, "radius (px)": f.radiusPx, "hit circle (px)": f.hitCirclePx, "drawn w x h (px)": `${f.drawnWidthPx} x ${f.drawnHeightPx}`, "body's centre vs circle's (px right, down)": `${f.bodyCentreOffsetPx.x}, ${f.bodyCentreOffsetPx.y}` },
    ]),
  ),
);
console.log(`\nWrote ${join(outDir, pictureName)} and ${proposal ? "fruit-sizes-proposal.json" : "fruit-sizes.json"}`);
if (problems.length) {
  console.error(`\nProblems:\n${problems.join("\n")}`);
  process.exit(1);
}
