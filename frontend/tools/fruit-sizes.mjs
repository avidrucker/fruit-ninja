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
      for (let y = Math.max(0, Math.floor(f.y - reach)); y < Math.min(a.height, f.y + reach); y++) {
        for (let x = Math.max(0, Math.floor(f.x - reach)); x < Math.min(a.width, f.x + reach); x++) {
          const i = (y * a.width + x) * 4;
          const change = Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
          if (change > 40) {
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
          }
        }
      }
      return { id: f.id, width: right - left + 1, height: bottom - top + 1 };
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
    x: seen.x,
    y: seen.y,
  };
});

// Put the numbers on the picture.
await page.evaluate(
  ({ results, fieldW, fieldH, world, ppu }) => {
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
        `<b>${f.name}</b><br>radius ${f.radiusUnits} units = ${f.radiusPx} px<br>hit circle ${f.hitCirclePx} px across (${f.hitCirclePercentOfFieldHeight}% of field height)<br>drawn ${f.drawnWidthPx} × ${f.drawnHeightPx} px (${f.drawnWidthPercentOfFieldHeight}% × ${f.drawnHeightPercentOfFieldHeight}%)`,
      );
    }
    add("", { left: "0", top: "0", width: `${fieldW}px`, height: `${fieldH}px` }).id = "edge";
    const legend = add(
      "",
      { left: "10px", top: `${fieldH - 28}px` },
      `Playfield ${fieldW} × ${fieldH} px = ${world.width} × ${world.height} field units, ${ppu} px per unit. Dashed ring: the circle a swipe must touch. Drawn: the pixels the emoji covers, measured.`,
    );
    legend.id = "legend";
  },
  { results, fieldW, fieldH, world: WORLD, ppu: PIXELS_PER_UNIT },
);
await page.waitForTimeout(200);
mkdirSync(outDir, { recursive: true });
await page.screenshot({ path: join(outDir, "fruit-sizes.png"), clip: { x: 0, y: 0, width: fieldW + 2, height: fieldH + 2 } });
await browser.close();

const report = {
  playfieldPx: { width: fieldW, height: fieldH },
  pixelsPerUnit: PIXELS_PER_UNIT,
  fruit: results.map(({ x: _x, y: _y, ...rest }) => rest),
};
writeFileSync(join(outDir, "fruit-sizes.json"), `${JSON.stringify(report, null, 2)}\n`);

console.log(`Playfield ${fieldW} x ${fieldH} px, ${PIXELS_PER_UNIT} px per field unit\n`);
console.table(
  Object.fromEntries(
    report.fruit.map((f) => [
      f.name,
      { "radius (units)": f.radiusUnits, "radius (px)": f.radiusPx, "hit circle (px)": f.hitCirclePx, "drawn w x h (px)": `${f.drawnWidthPx} x ${f.drawnHeightPx}`, "drawn height (% of field)": f.drawnHeightPercentOfFieldHeight },
    ]),
  ),
);
console.log(`\nWrote ${join(outDir, "fruit-sizes.png")} and fruit-sizes.json`);
if (problems.length) {
  console.error(`\nProblems:\n${problems.join("\n")}`);
  process.exit(1);
}
