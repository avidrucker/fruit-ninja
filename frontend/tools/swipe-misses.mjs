// Plays the two-player browser test many times and writes down what happened to every swipe, to find
// out why a swipe sometimes does not cut a fruit.
//
//   cd backend && pnpm install && pnpm run build
//   cd ../frontend && pnpm install && pnpm run swipe-misses
//
// Options:
//   --runs N          how many times to play the test at each picture size and swipe style (default 5)
//   --sizes 128,256   the fruit picture sizes to try, in pixels (default 128,256)
//   --styles a,b      how the test swipes (default as-is,lead-quick). as-is: aimed at where the fruit is,
//                     4 steps across, as the test first did. lead: aimed at where the fruit will be.
//                     quick: 1 step across. lead-quick: both, which is what the test now does.
//   --aim-off         make every swipe outside the playfield, so none can cut. This checks the script itself:
//                     every swipe must then be reported as "the page did not show a cut".
//
// It writes tools/out/swipe-misses.json and prints a summary. Each play takes about 40 seconds.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { cpus, homedir, platform, release, totalmem } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const frontend = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(frontend, "tools/out");
const option = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const runs = Number(option("--runs", "5"));
const sizes = option("--sizes", "128,256").split(",").map(Number);
const styles = option("--styles", "as-is,lead-quick").split(",");
const aimOff = process.argv.includes("--aim-off");

/** A Chrome to run the test in: the one named in HEADLESS_SHELL, one Playwright installed, or one on the PATH. */
function findBrowser() {
  if (process.env.HEADLESS_SHELL) return process.env.HEADLESS_SHELL;
  for (const cache of [join(homedir(), ".cache/ms-playwright"), join(homedir(), "Library/Caches/ms-playwright")]) {
    const dirs = existsSync(cache) ? readdirSync(cache).filter((d) => d.startsWith("chromium_headless_shell-")).sort().reverse() : [];
    for (const d of dirs) {
      for (const sub of readdirSync(join(cache, d))) {
        for (const name of ["headless_shell", "chrome-headless-shell"]) {
          if (existsSync(join(cache, d, sub, name))) return join(cache, d, sub, name);
        }
      }
    }
  }
  for (const name of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"]) {
    const found = spawnSync("which", [name], { encoding: "utf8" });
    if (found.status === 0) return found.stdout.trim();
  }
  return null;
}

const browser = findBrowser();
if (!browser) {
  console.error("No Chrome or Chromium found. Install one of these, then run this again:\n  sudo apt install chromium\n  or: pnpm exec playwright-core install chromium-headless-shell\nOr name one: HEADLESS_SHELL=/path/to/chrome pnpm run swipe-misses");
  process.exit(1);
}
if (!existsSync(join(frontend, "../backend/dist/main.js"))) {
  console.error("The backend is not built. Run: cd ../backend && pnpm install && pnpm run build");
  process.exit(1);
}
const version = (() => {
  try {
    return execFileSync(browser, ["--version"], { encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
})();

mkdirSync(out, { recursive: true });
const machine = { platform: `${platform()} ${release()}`, cpu: cpus()[0]?.model, cpuCores: cpus().length, memoryGb: Math.round(totalmem() / 2 ** 30), browser, browserVersion: version };
console.log(`Machine: ${machine.platform}, ${machine.cpuCores} × ${machine.cpu}, ${machine.memoryGb} GB`);
console.log(`Browser: ${version} (${browser})`);
console.log(`${runs} plays at each of ${sizes.join(" and ")} px, swipe style ${styles.join(" and ")}${aimOff ? ", every swipe made outside the playfield" : ""}. About ${Math.ceil((runs * sizes.length * styles.length * 40) / 60)} minutes.\n`);

const plays = [];
for (const style of styles) for (const size of sizes) {
  for (let run = 1; run <= runs; run++) {
    const log = join(out, "swipe-log.json");
    rmSync(log, { force: true });
    const started = Date.now();
    const result = spawnSync("pnpm", ["exec", "jest", "--selectProjects", "e2e", "--runInBand"], {
      cwd: frontend,
      encoding: "utf8",
      env: { ...process.env, NODE_OPTIONS: "--experimental-vm-modules", HEADLESS_SHELL: browser, SWIPE_LOG: log, FRUIT_PICTURE_PX: String(size), SWIPE_AIM_OFF: aimOff ? "1" : "", SWIPE_STYLE: style },
    });
    const text = `${result.stdout}\n${result.stderr}`;
    const failedAt = /^\s+(\d: [^\n]*?|[^\n●]*?): expect\(/m.exec(text)?.[1] ?? (result.status === 0 ? null : "the test stopped before its first check; see 'output'");
    const swipes = existsSync(log) ? JSON.parse(readFileSync(log, "utf8")).swipes : [];
    rmSync(log, { force: true });
    plays.push({ style, pictureSize: size, run, passed: result.status === 0, failedAt, seconds: Math.round((Date.now() - started) / 1000), swipes, output: result.status === 0 ? undefined : text.slice(-3000) });
    const fps = swipes.map((s) => s.fps);
    console.log(`${style}, ${size} px, play ${run}: ${result.status === 0 ? "passed" : `FAILED at "${failedAt}"`}; frames per second ${fps.length ? `${Math.min(...fps)} to ${Math.max(...fps)}` : "not seen"}`);
  }
}

/** Counts of each outcome among the swipes of some plays. */
const outcomes = (some) => {
  const counts = {};
  for (const s of some.flatMap((p) => p.swipes)) counts[s.outcome] = (counts[s.outcome] ?? 0) + 1;
  return counts;
};
const summary = styles.flatMap((style) => sizes.map((size) => ({ style, size }))).map(({ style, size }) => {
  const mine = plays.filter((p) => p.pictureSize === size && p.style === style);
  const all = mine.flatMap((p) => p.swipes);
  const scored = all.filter((s) => s.outcome === "cut and scored").map((s) => s.scoredAfterMs).sort((a, b) => a - b);
  const took = all.filter((s) => s.swipeTookMs).map((s) => s.swipeTookMs).sort((a, b) => a - b);
  return {
    style,
    pictureSize: size,
    msToMakeASwipe: took.length ? { fastest: took[0], median: took[Math.floor(took.length / 2)], slowest: took[took.length - 1] } : null,
    plays: mine.length,
    failed: mine.filter((p) => !p.passed).length,
    failedAt: mine.filter((p) => !p.passed).map((p) => p.failedAt),
    framesPerSecond: all.length ? { lowest: Math.min(...all.map((s) => s.fps)), median: all.map((s) => s.fps).sort((a, b) => a - b)[Math.floor(all.length / 2)] } : null,
    msFromSwipeToScore: scored.length ? { fastest: scored[0], median: scored[Math.floor(scored.length / 2)], slowest: scored[scored.length - 1] } : null,
    swipes: outcomes(mine),
  };
});

writeFileSync(join(out, "swipe-misses.json"), JSON.stringify({ about: "Written by tools/swipe-misses.mjs", when: new Date().toISOString(), machine, aimedOff: aimOff, summary, plays }, null, 2));
console.log("\nSummary");
for (const s of summary) {
  console.log(`\nSwipe style ${s.style}, ${s.pictureSize} px pictures: ${s.failed} of ${s.plays} plays failed${s.failed ? ` (at: ${[...new Set(s.failedAt)].join("; ")})` : ""}`);
  if (s.framesPerSecond) console.log(`  frames per second when swiping: lowest ${s.framesPerSecond.lowest}, median ${s.framesPerSecond.median}`);
  if (s.msToMakeASwipe) console.log(`  time to make one swipe: fastest ${s.msToMakeASwipe.fastest} ms, median ${s.msToMakeASwipe.median} ms, slowest ${s.msToMakeASwipe.slowest} ms`);
  if (s.msFromSwipeToScore) console.log(`  swipe's start to score: fastest ${s.msFromSwipeToScore.fastest} ms, median ${s.msFromSwipeToScore.median} ms, slowest ${s.msFromSwipeToScore.slowest} ms`);
  for (const [outcome, count] of Object.entries(s.swipes)) console.log(`  ${count} × ${outcome}`);
}
console.log(`\nWrote ${join(out, "swipe-misses.json")}. Send that file to Claude.`);
