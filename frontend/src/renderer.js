// @ts-check
import { isGone, positionAt, velocityAt } from "./lib/arc.js";
import { serverClock } from "./lib/clock.js";
import { fruitPictureFile } from "./lib/fruit-pictures.js";
import { segmentHitsCircle } from "./lib/geometry.js";
import {
  DEFAULT_JUICE,
  JUICE,
  comboText,
  cutAngle,
  juiceDrops,
  shakeOffset,
  splitHalves,
  stepBody,
  trailSegments,
} from "./lib/juice.js";
import { createSound } from "./sound.js";
/** @typedef {import('./lib/protocol.js').GameSocket} GameSocket */
/** @typedef {import('./lib/protocol.js').LaunchedFruit} LaunchedFruit */
/** @typedef {import('./lib/protocol.js').World} World */
/** @typedef {import('./lib/protocol.js').FieldPoint} FieldPoint */
/** @typedef {import('./lib/juice.js').Body} Body */

/** A fruit's picture has empty space around the fruit, so its square is a little larger than the hit circle. */
const GLYPH_BOX = 1.15;
/**
 * Each fruit's picture is drawn once into a square this many pixels wide, and reused. About the size the
 * old emoji pictures were. At 256 the browser test failed far more often on a machine with no graphics card.
 */
const PICTURE_PX = 128;
const STAIN_MS = 3000;
const SHAKE_MS = 250;

/**
 * Draws one room's fruit and turns swipes into `slice` messages. Positions come from each fruit's
 * launch values (lib/arc.js) and the estimated server clock, so motion is smooth whatever the
 * network does. Socket listeners are added once; `start()` and `stop()` build and tear down the
 * canvas for each round.
 */
export default class FruitNinjaRenderer {
  /** @param {GameSocket} socket @param {HTMLElement} container */
  constructor(socket, container) {
    this.socket = socket;
    this.container = container;
    /** @type {World} */
    this.world = { width: 160, height: 90, gravity: 130 };
    this.clock = serverClock();
    this.sound = createSound();
    /** @type {import('pixi.js').Application | null} */
    this.app = null;
    /** @type {Map<string, { fruit: LaunchedFruit, sprite: import('pixi.js').Sprite }>} */
    this.fruits = new Map();
    /** Fruit this page has cut and not yet heard back about, so they are not cut twice. */
    this.cutHere = new Set();
    /** How many fruit this page has shown being cut, for the browser test. */
    this.cutsShown = 0;
    /** One picture per fruit type, by type name. @type {Map<string, { texture: import('pixi.js').Texture, drawnFrom: "loading" | "image" | "device font" }>} */
    this.pictures = new Map();
    /** @type {{ body: Body, sprite: import('pixi.js').Container, age: number }[]} */
    this.halves = [];
    /** @type {{ x: number, y: number, vx: number, vy: number, life: number, sprite: import('pixi.js').Graphics }[]} */
    this.drops = [];
    /** @type {{ sprite: import('pixi.js').DisplayObject, born: number }[]} */
    this.stains = [];
    /** @type {{ sprite: import('pixi.js').Text, born: number, life: number, rise: number }[]} */
    this.popups = [];
    /** @type {(FieldPoint & { t: number })[]} */
    this.trail = [];
    /** @type {FieldPoint | null} */
    this.lastPoint = null;
    this.swipe = 0;
    this.shakeStart = -Infinity;
    this.offset = { x: 0, y: 0 };

    this.onResize = () => this.resize();
    this.onPointerDown = (/** @type {PointerEvent} */ e) => this.beginSwipe(e);
    this.onPointerMove = (/** @type {PointerEvent} */ e) => this.moveSwipe(e);
    this.onPointerUp = () => (this.lastPoint = null);
    this.onTick = () => this.frame();

    socket.on("fruits:launch", ({ fruits, serverNow }) => {
      this.clock.sample(serverNow, Date.now());
      for (const f of fruits) this.addFruit(f);
    });
    socket.on("fruits:sliced", ({ ids, from, to }) => {
      for (const id of ids) {
        if (this.cutHere.delete(id)) continue; // already split here, the moment it was cut
        this.cut(id, cutAngle(from, to));
      }
    });
  }

  get running() {
    return this.app !== null;
  }

  /** @param {World} world */
  setWorld(world) {
    this.world = world;
  }

  start() {
    if (this.app) this.stop();
    const app = new PIXI.Application({ backgroundAlpha: 0, antialias: true, resolution: window.devicePixelRatio || 1, autoDensity: true });
    this.app = app;
    this.container.appendChild(/** @type {HTMLCanvasElement} */ (app.view));
    this.field = new PIXI.Container();
    this.background = this.drawBackground();
    this.stainLayer = new PIXI.Container();
    this.fruitLayer = new PIXI.Container();
    this.halfLayer = new PIXI.Container();
    this.dropLayer = new PIXI.Container();
    this.trailGraphics = new PIXI.Graphics();
    this.popupLayer = new PIXI.Container();
    this.field.addChild(this.background, this.stainLayer, this.halfLayer, this.fruitLayer, this.dropLayer, this.trailGraphics, this.popupLayer);
    app.stage.addChild(this.field);

    const view = /** @type {HTMLCanvasElement} */ (app.view);
    view.style.touchAction = "none";
    view.addEventListener("pointerdown", this.onPointerDown);
    view.addEventListener("pointermove", this.onPointerMove);
    view.addEventListener("pointerup", this.onPointerUp);
    view.addEventListener("pointerleave", this.onPointerUp);
    window.addEventListener("resize", this.onResize);
    // Also re-fit whenever the container itself changes size (it may still be laying out).
    this.resizeObserver = new ResizeObserver(this.onResize);
    this.resizeObserver.observe(this.container);
    app.ticker.add(this.onTick);
    this.resize();
  }

  stop() {
    window.removeEventListener("resize", this.onResize);
    this.resizeObserver?.disconnect();
    if (this.app) {
      this.app.ticker.remove(this.onTick);
      this.app.destroy(true, { children: true, texture: false, baseTexture: false });
      this.app = null;
    }
    for (const p of this.pictures.values()) p.texture.destroy(true);
    this.pictures.clear();
    this.fruits.clear();
    this.cutHere.clear();
    this.halves = [];
    this.drops = [];
    this.stains = [];
    this.popups = [];
    this.trail = [];
    this.lastPoint = null;
  }

  /** @param {boolean} on */
  setSound(on) {
    this.sound.setOn(on);
  }

  /** A combo banner, and a little shake, for the slicer. @param {number} n */
  showCombo(n) {
    this.popup(comboText(n), { x: this.world.width / 2, y: this.world.height * 0.3 }, 7, 0xffe14d, 1100);
    this.shakeStart = performance.now();
  }

  // --- fruit -----------------------------------------------------------------------------------

  /** @param {LaunchedFruit} fruit */
  addFruit(fruit) {
    if (this.fruits.has(fruit.id) || !this.app || !this.fruitLayer) return;
    const sprite = new PIXI.Sprite(this.pictureFor(fruit).texture);
    sprite.anchor.set(0.5);
    const size = 2 * fruit.radius * GLYPH_BOX;
    sprite.width = size;
    sprite.height = size;
    sprite.visible = false;
    this.fruitLayer.addChild(sprite);
    this.fruits.set(fruit.id, { fruit, sprite });
  }

  /**
   * How many pixels wide each fruit's picture is. The browser test may ask for another size, to
   * measure whether the size changes how the game runs; nothing else can.
   */
  pictureSize() {
    const test = /** @type {{ FRUIT_NINJA_TEST?: boolean, FRUIT_NINJA_PICTURE_PX?: number }} */ (/** @type {unknown} */ (window));
    return test.FRUIT_NINJA_TEST && test.FRUIT_NINJA_PICTURE_PX ? test.FRUIT_NINJA_PICTURE_PX : PICTURE_PX;
  }

  /**
   * The picture for a fruit's type: the image file shipped in assets/fruit, so every device shows
   * the same drawing. It is drawn once into a canvas and reused. The canvas is blank until the file
   * has loaded; sprites made before then show the picture as soon as it arrives. Only if there is
   * no file for the type, or it cannot be loaded, is the device's own emoji font used instead, and
   * the console says so.
   * @param {{ name: string, symbol: string }} fruit
   */
  pictureFor(fruit) {
    const known = this.pictures.get(fruit.name);
    if (known) return known;
    const canvas = document.createElement("canvas");
    const size = this.pictureSize();
    canvas.width = size;
    canvas.height = size;
    const pen = /** @type {CanvasRenderingContext2D} */ (canvas.getContext("2d"));
    const texture = PIXI.Texture.from(canvas);
    /** @type {{ texture: import('pixi.js').Texture, drawnFrom: "loading" | "image" | "device font" }} */
    const picture = { texture, drawnFrom: "loading" };
    this.pictures.set(fruit.name, picture);

    /** @param {string} why */
    const useDeviceFont = (why) => {
      console.error(`Fruit "${fruit.name}" is drawn with this device's emoji font: ${why}`);
      pen.font = `${size * 0.8}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
      pen.textAlign = "center";
      pen.textBaseline = "middle";
      pen.fillText(fruit.symbol, size / 2, size / 2);
      picture.drawnFrom = "device font";
      texture.update();
    };

    const file = fruitPictureFile(fruit.name);
    if (!file) {
      useDeviceFont("it has no image file");
      return picture;
    }
    const url = new URL(`../assets/fruit/${file}`, import.meta.url).href;
    fetch(url)
      .then((response) => (response.ok ? response.text() : Promise.reject(new Error(`${response.status} for ${url}`))))
      .then((svg) => {
        // The drawings state no size of their own, and some browsers will not draw such an image
        // into a canvas, so the size is given here.
        const sized = svg.replace(/<svg\b/, `<svg width="${size}" height="${size}"`);
        const blob = URL.createObjectURL(new Blob([sized], { type: "image/svg+xml" }));
        const image = new Image();
        image.onload = () => {
          pen.drawImage(image, 0, 0, size, size);
          URL.revokeObjectURL(blob);
          picture.drawnFrom = "image";
          texture.update();
        };
        image.onerror = () => {
          URL.revokeObjectURL(blob);
          useDeviceFont(`${url} is not a drawing the browser can show`);
        };
        image.src = blob;
      })
      .catch((error) => useDeviceFont(String(error)));
    return picture;
  }

  /**
   * Splits a fruit in two along `angle`, with juice and a stain. Each half is the whole picture,
   * still turned as the fruit was, masked to one side of the cut line, so the cut runs along the
   * swipe whatever way the fruit was facing.
   * @param {string} id @param {number} angle
   */
  cut(id, angle) {
    const entry = this.fruits.get(id);
    if (!entry || !this.app || !this.halfLayer) return;
    this.fruits.delete(id);
    this.cutsShown += 1;
    entry.sprite.destroy();
    const now = this.clock.now(Date.now());
    const pos = positionAt(entry.fruit, now, this.world);
    const vel = velocityAt(entry.fruit, now, this.world);
    const color = JUICE[entry.fruit.name] ?? DEFAULT_JUICE;
    const texture = this.pictureFor(entry.fruit).texture;
    const size = 2 * entry.fruit.radius * GLYPH_BOX;
    splitHalves({ ...pos, ...vel }, angle).forEach((body, i) => {
      const half = new PIXI.Container();
      const picture = new PIXI.Sprite(texture);
      picture.anchor.set(0.5);
      picture.width = size;
      picture.height = size;
      // In the half's own frame (turned with the fruit), the cut line runs at angle - fruit turn;
      // the mask keeps the side on the left of the cut's direction (i = 0) or the right (i = 1).
      const mask = new PIXI.Graphics().beginFill(0xffffff).drawRect(-size, i === 0 ? -size : 0, 2 * size, size).endFill();
      mask.rotation = angle - pos.angle;
      half.addChild(picture, mask);
      picture.mask = mask;
      /** @type {import('pixi.js').Container} */ (this.halfLayer).addChild(half);
      this.halves.push({ body, sprite: half, age: 0 });
    });
    for (const d of juiceDrops(pos, angle, 16, Math.random)) {
      const sprite = new PIXI.Graphics().beginFill(color).drawCircle(0, 0, d.size).endFill();
      /** @type {import('pixi.js').Container} */ (this.dropLayer).addChild(sprite);
      this.drops.push({ ...d, sprite });
    }
    this.stain(pos, entry.fruit.radius, color);
    this.sound.splat();
  }

  /** @param {FieldPoint} at @param {number} radius @param {number} color */
  stain(at, radius, color) {
    if (!this.stainLayer) return;
    const g = new PIXI.Graphics();
    // A splat: an uneven blob of overlapping drops, and a ring of smaller flecks around it.
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = radius * 0.35 * Math.random();
      g.beginFill(color, 0.32).drawCircle(at.x + Math.cos(a) * r, at.y + Math.sin(a) * r, radius * (0.45 + Math.random() * 0.3)).endFill();
    }
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = radius * (1 + Math.random() * 0.9);
      g.beginFill(color, 0.45).drawCircle(at.x + Math.cos(a) * r, at.y + Math.sin(a) * r, radius * (0.06 + Math.random() * 0.14)).endFill();
    }
    this.stainLayer.addChild(g);
    this.stains.push({ sprite: g, born: performance.now() });
  }

  /** @param {string} text @param {FieldPoint} at @param {number} size @param {number} color @param {number} life ms */
  popup(text, at, size, color, life) {
    if (!this.popupLayer) return;
    const sprite = new PIXI.Text(text, { fontFamily: "Arial Black, Arial, sans-serif", fontSize: 64, fill: color, stroke: 0x000000, strokeThickness: 8 });
    sprite.anchor.set(0.5);
    sprite.scale.set(size / 64);
    sprite.position.set(at.x, at.y);
    this.popupLayer.addChild(sprite);
    this.popups.push({ sprite, born: performance.now(), life, rise: size * 1.5 });
  }

  // --- swipes ----------------------------------------------------------------------------------

  /** Pointer position in field units. @param {PointerEvent} e */
  toField(e) {
    const field = /** @type {import('pixi.js').Container} */ (this.field);
    const rect = /** @type {HTMLCanvasElement} */ (/** @type {import('pixi.js').Application} */ (this.app).view).getBoundingClientRect();
    return { x: (e.clientX - rect.left - field.position.x) / field.scale.x, y: (e.clientY - rect.top - field.position.y) / field.scale.y };
  }

  /** @param {PointerEvent} e */
  beginSwipe(e) {
    this.swipe++;
    this.lastPoint = this.toField(e);
    this.trail = [{ ...this.lastPoint, t: performance.now() }];
    this.sound.swoosh();
  }

  /** @param {PointerEvent} e */
  moveSwipe(e) {
    if (!this.lastPoint) return;
    const to = this.toField(e);
    const from = this.lastPoint;
    this.lastPoint = to;
    this.trail.push({ ...to, t: performance.now() });
    const now = this.clock.now(Date.now());
    const hits = [];
    for (const [id, { fruit }] of this.fruits) {
      if (now < fruit.launchedAt) continue;
      if (segmentHitsCircle(from, to, positionAt(fruit, now, this.world), fruit.radius)) hits.push(id);
    }
    if (!hits.length) return;
    this.socket.emit("slice", { fruitIds: hits, from, to, swipe: this.swipe });
    const angle = cutAngle(from, to);
    for (const id of hits) {
      const fruit = this.fruits.get(id)?.fruit;
      if (fruit) this.popup("+1", positionAt(fruit, now, this.world), 6, 0xfff3b0, 700);
      this.cutHere.add(id);
      this.cut(id, angle);
    }
  }

  // --- each frame ------------------------------------------------------------------------------

  frame() {
    const app = this.app;
    if (!app || !this.trailGraphics || !this.field) return;
    const dt = Math.min(0.05, app.ticker.deltaMS / 1000);
    const now = this.clock.now(Date.now());
    const wall = performance.now();

    for (const [id, { fruit, sprite }] of this.fruits) {
      if (isGone(fruit, now, this.world)) {
        sprite.destroy();
        this.fruits.delete(id);
        continue;
      }
      const p = positionAt(fruit, now, this.world);
      sprite.visible = now >= fruit.launchedAt;
      sprite.position.set(p.x, p.y);
      sprite.rotation = p.angle;
    }

    this.halves = this.halves.filter((h) => {
      h.body = stepBody(h.body, dt, this.world.gravity);
      h.age += dt;
      if (h.body.y - 20 > this.world.height || h.age > 4) return h.sprite.destroy(), false;
      h.sprite.position.set(h.body.x, h.body.y);
      h.sprite.rotation = h.body.angle;
      return true;
    });

    this.drops = this.drops.filter((d) => {
      d.life -= dt;
      if (d.life <= 0) return d.sprite.destroy(), false;
      d.vy += this.world.gravity * 0.6 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.sprite.position.set(d.x, d.y);
      d.sprite.alpha = Math.min(1, d.life * 2);
      return true;
    });

    this.stains = this.stains.filter((s) => {
      const age = wall - s.born;
      if (age > STAIN_MS) return s.sprite.destroy(), false;
      s.sprite.alpha = 1 - age / STAIN_MS;
      return true;
    });

    this.popups = this.popups.filter((p) => {
      const age = wall - p.born;
      if (age > p.life) return p.sprite.destroy(), false;
      p.sprite.alpha = 1 - age / p.life;
      p.sprite.y -= (p.rise / p.life) * app.ticker.deltaMS;
      return true;
    });

    const g = this.trailGraphics;
    g.clear();
    for (const seg of trailSegments(this.trail, wall)) {
      g.lineStyle(seg.width * 2.2, 0x9fd8ff, seg.alpha * 0.35).moveTo(seg.from.x, seg.from.y).lineTo(seg.to.x, seg.to.y);
      g.lineStyle(seg.width, 0xffffff, seg.alpha).moveTo(seg.from.x, seg.from.y).lineTo(seg.to.x, seg.to.y);
    }

    const shake = shakeOffset(wall - this.shakeStart, SHAKE_MS, 1.2, Math.random);
    this.field.position.set(this.offset.x + shake.x * this.field.scale.x, this.offset.y + shake.y * this.field.scale.y);
  }

  /**
   * For the browser test only: each fruit in view, in page pixels, with its vertical speed, so a
   * test can aim a real swipe, and what its picture is drawn from. Also how many halves are flying,
   * the frames drawn per second, and the picture size in use. With `aheadMs`, fruit are placed where
   * they will be that many milliseconds from now, so a slow test can aim ahead of them.
   * @param {number} [aheadMs]
   */
  debugView(aheadMs = 0) {
    if (!this.app || !this.field) return { fruits: [], halves: 0, cuts: this.cutsShown };
    const rect = /** @type {HTMLCanvasElement} */ (this.app.view).getBoundingClientRect();
    const scale = this.field.scale.x;
    const now = this.clock.now(Date.now()) + aheadMs;
    const fruits = [...this.fruits.values()]
      .filter(({ sprite }) => sprite.visible)
      .map(({ fruit }) => {
        const p = positionAt(fruit, now, this.world);
        return {
          id: fruit.id,
          x: rect.left + p.x * scale,
          y: rect.top + p.y * scale,
          r: fruit.radius * scale,
          vy: velocityAt(fruit, now, this.world).vy,
          drawnFrom: this.pictures.get(fruit.name)?.drawnFrom,
          inField: p.x > fruit.radius && p.x < this.world.width - fruit.radius && p.y > fruit.radius && p.y < this.world.height - fruit.radius,
        };
      });
    return { fruits, halves: this.halves.length, cuts: this.cutsShown, left: rect.left, width: rect.width, fps: Math.round(this.app.ticker.FPS), pictureSize: this.pictureSize() };
  }

  /** Fits the field into the container at 16:9, centred. */
  resize() {
    if (!this.app || !this.field) return;
    const { width: W, height: H } = this.world;
    const rect = this.container.getBoundingClientRect();
    const scale = Math.max(0.1, Math.min((rect.width * 0.96) / W, (rect.height * 0.9) / H));
    this.app.renderer.resize(W * scale, H * scale);
    this.field.scale.set(scale);
    this.offset = { x: 0, y: 0 };
    this.field.position.set(0, 0);
  }

  drawBackground() {
    const { width: W, height: H } = this.world;
    const g = new PIXI.Graphics();
    g.beginFill(0x2b1a10).drawRoundedRect(0, 0, W, H, 2).endFill();
    // A few wide planks: a handful of shapes drawn once (a fine grid of lines cost 60% of the frame rate).
    for (let i = 0; i < 5; i++) g.beginFill(i % 2 ? 0x3a2416 : 0x331f13).drawRect(0, (i * H) / 5, W, H / 5 - 0.4).endFill();
    return g;
  }
}
