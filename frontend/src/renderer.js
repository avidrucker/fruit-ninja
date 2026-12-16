// @ts-check
import { slicedFruits } from "./lib/geometry.js";
import { reconcileIds } from "./lib/reconcile.js";
/** @typedef {import('./lib/protocol.js').GameSocket} GameSocket */
/** @typedef {import('./lib/protocol.js').FruitView} FruitView */
/** @typedef {import('./lib/geometry.js').Point} Point */

const FIELD_SIZE = 100;
const CELL_SIZE = 5;
const PADDING = 40;
const MAX_TRAIL = 100;

/**
 * Draws one room's fruits and turns swipes into `slice` messages. Socket listeners are added once,
 * in the constructor; `start()` and `stop()` only build and tear down the PIXI canvas, so a room
 * can play any number of games on one page.
 */
export default class FruitNinjaRenderer {
  /** @param {GameSocket} socket @param {HTMLElement} container */
  constructor(socket, container) {
    this.socket = socket;
    this.container = container;
    /** @type {import('pixi.js').Application | null} */
    this.app = null;
    /** @type {Map<string, FruitView>} */
    this.fruits = new Map();
    /** @type {Map<string, import('pixi.js').Text>} */
    this.sprites = new Map();
    /** @type {{ sprite: import('pixi.js').Graphics, vx: number, vy: number, life: number }[]} */
    this.particles = [];
    /** @type {Point | null} */
    this.lastPoint = null;
    /** Fruits already sent as sliced, so one swipe sends each fruit once. */
    this.sentSlices = new Set();

    this.onResize = () => this.resize();
    this.onPointerDown = (/** @type {PointerEvent} */ e) => (this.lastPoint = this.toField(e));
    this.onPointerMove = (/** @type {PointerEvent} */ e) => this.swipe(e);
    this.onPointerUp = () => this.endSwipe();
    this.onTick = () => this.updateParticles();

    socket.on("fruits:update", ({ fruits }) => this.setFruits(fruits));
  }

  get running() {
    return this.app !== null;
  }

  start() {
    if (this.app) this.stop();
    const size = FIELD_SIZE * CELL_SIZE + PADDING * 2;
    const app = new PIXI.Application({
      width: size,
      height: size,
      backgroundColor: 0x0f0f23,
      antialias: true,
      resolution: window.devicePixelRatio || 1,
      autoDensity: true,
    });
    this.app = app;
    this.container.appendChild(/** @type {HTMLCanvasElement} */ (app.view));

    this.grid = new PIXI.Graphics();
    this.fruitLayer = new PIXI.Container();
    this.trail = new PIXI.Graphics();
    this.particleLayer = new PIXI.Container();
    app.stage.addChild(this.grid, this.fruitLayer, this.trail, this.particleLayer);
    this.drawGrid();

    const view = /** @type {HTMLCanvasElement} */ (app.view);
    view.addEventListener("pointerdown", this.onPointerDown);
    view.addEventListener("pointermove", this.onPointerMove);
    view.addEventListener("pointerup", this.onPointerUp);
    view.addEventListener("pointerout", this.onPointerUp);
    window.addEventListener("resize", this.onResize);
    app.ticker.add(this.onTick);
    this.resize();
  }

  stop() {
    window.removeEventListener("resize", this.onResize);
    if (this.app) {
      this.app.ticker.remove(this.onTick);
      this.app.destroy(true, { children: true, texture: true, baseTexture: true });
      this.app = null;
    }
    this.sprites.clear();
    this.fruits.clear();
    this.particles = [];
    this.lastPoint = null;
    this.sentSlices.clear();
  }

  /** @param {FruitView[]} fruits */
  setFruits(fruits) {
    this.fruits = new Map(fruits.map((f) => [f.id, f]));
    if (!this.app || !this.fruitLayer) return;
    const { added, removed } = reconcileIds(this.sprites.keys(), this.fruits.keys());
    for (const id of removed) {
      this.sprites.get(id)?.destroy();
      this.sprites.delete(id);
      this.sentSlices.delete(id);
    }
    for (const id of added) {
      const f = /** @type {FruitView} */ (this.fruits.get(id));
      const text = new PIXI.Text(f.symbol, {
        fontFamily: "Arial, sans-serif",
        fontSize: Math.max(8, CELL_SIZE * 1.2 * f.radius),
      });
      text.anchor.set(0.5);
      this.fruitLayer.addChild(text);
      this.sprites.set(id, text);
    }
    for (const [id, sprite] of this.sprites) {
      const f = /** @type {FruitView} */ (this.fruits.get(id));
      sprite.position.set(f.x * CELL_SIZE, f.y * CELL_SIZE);
    }
  }

  /** @param {PointerEvent} e */
  swipe(e) {
    if (!this.lastPoint || !this.trail) return;
    const pos = this.toField(e);
    const from = this.lastPoint;
    const dx = pos.x - from.x;
    const dy = pos.y - from.y;
    const length = Math.hypot(dx, dy);
    const k = length > MAX_TRAIL ? MAX_TRAIL / length : 1;
    const start = { x: pos.x - dx * k, y: pos.y - dy * k };

    this.trail.clear();
    this.trail.lineStyle(4, 0xffffff, 0.3).moveTo(start.x, start.y).lineTo(pos.x, pos.y);
    this.trail.lineStyle(2, 0xffffff, 0.9).moveTo(start.x, start.y).lineTo(pos.x, pos.y);
    if (Math.random() < 0.5) this.burst(pos.x, pos.y, 0xffffff, 1, 0.5);

    for (const fruit of slicedFruits(from, pos, this.fruits.values(), CELL_SIZE)) {
      if (this.sentSlices.has(fruit.id)) continue;
      this.sentSlices.add(fruit.id);
      this.socket.emit("slice", { fruitId: fruit.id });
      this.burst(fruit.x * CELL_SIZE, fruit.y * CELL_SIZE, 0xffff00, 20);
    }
    this.lastPoint = pos;
  }

  endSwipe() {
    this.lastPoint = null;
    const trail = this.trail;
    setTimeout(() => trail?.clear(), 100);
  }

  /** Pointer position in stage (unscaled pixel) coordinates. @param {PointerEvent} e */
  toField(e) {
    const app = /** @type {import('pixi.js').Application} */ (this.app);
    const rect = /** @type {HTMLCanvasElement} */ (app.view).getBoundingClientRect();
    return {
      x: (e.clientX - rect.left - app.stage.position.x) / app.stage.scale.x,
      y: (e.clientY - rect.top - app.stage.position.y) / app.stage.scale.y,
    };
  }

  resize() {
    if (!this.app) return;
    const field = FIELD_SIZE * CELL_SIZE;
    const rect = this.container.getBoundingClientRect();
    const scale = Math.max(0.1, Math.min((rect.width * 0.9) / field, (rect.height * 0.9) / field, 3));
    this.app.stage.scale.set(scale);
    this.app.stage.position.set(PADDING * scale, PADDING * scale);
    this.app.renderer.resize((field + PADDING * 2) * scale, (field + PADDING * 2) * scale);
  }

  drawGrid() {
    if (!this.grid) return;
    const end = FIELD_SIZE * CELL_SIZE;
    this.grid.lineStyle(0.2, 0x333333, 0.3);
    for (let i = 0; i <= FIELD_SIZE; i++) {
      this.grid.moveTo(i * CELL_SIZE, 0).lineTo(i * CELL_SIZE, end);
      this.grid.moveTo(0, i * CELL_SIZE).lineTo(end, i * CELL_SIZE);
    }
  }

  /** @param {number} x @param {number} y @param {number} color @param {number} count @param {number} [alpha] */
  burst(x, y, color, count, alpha = 1) {
    if (!this.particleLayer) return;
    for (let i = 0; i < count; i++) {
      const sprite = new PIXI.Graphics().beginFill(color).drawCircle(0, 0, 1).endFill();
      sprite.position.set(x, y);
      sprite.alpha = alpha;
      this.particleLayer.addChild(sprite);
      this.particles.push({ sprite, vx: (Math.random() - 0.5) * 5, vy: (Math.random() - 0.5) * 5, life: 1 });
    }
  }

  updateParticles() {
    this.particles = this.particles.filter((p) => {
      p.life -= 0.05;
      if (p.life <= 0) {
        p.sprite.destroy();
        return false;
      }
      p.sprite.alpha = p.life;
      p.sprite.position.x += p.vx;
      p.sprite.position.y += p.vy;
      return true;
    });
  }
}
