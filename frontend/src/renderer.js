import { halfRects, HALF_ANCHORS } from "./halves.js";

export default class FruitNinjaRenderer {
  constructor(socket) {
    this.socket = socket;
    this.MATRIX_SIZE = 100;
    this.CELL_SIZE = 5;

    this.fruitSymbols = new Map([
      ["Apple", "🍎"],
      ["Orange", "🍊"],
      ["Banana", "🍌"],
      ["Cherry", "🍒"],
      ["Watermelon", "🍉"],
      ["Grape", "🍇"],
      ["Strawberry", "🍓"],
      ["Pineapple", "🍍"],
      ["Peach", "🍑"],
      ["default", "🍎"],
    ]);

    this.fruitColors = new Map([
      ["Apple", 0xff6b6b],
      ["Orange", 0xffa500],
      ["Banana", 0xffff00],
      ["Cherry", 0xdc143c],
      ["Watermelon", 0x00ff00],
      ["Grape", 0x9932cc],
      ["Strawberry", 0xff69b4],
      ["Pineapple", 0xffd700],
      ["Peach", 0xffcba4],
      ["default", 0xff6b6b],
    ]);

    this.app = null;
    this.graphics = null;
    this.textContainer = null;
    this.currentMatrix = null;
    this.fruitData = new Map();

    this.score = 0;
    this.particles = [];

    // The cut-up pictures of sliced fruit, kept so each is made once: one entry per fruit name and size.
    this.halfTextures = new Map();
  }

  init() {
    this.setupPixi();
    this.setupWebSocket();
    this.setupEventListeners();
    this.startRenderLoop();
  }

  setupPixi() {
    const PADDING = 40; 
    this.app = new PIXI.Application({
      width: this.MATRIX_SIZE * this.CELL_SIZE + (PADDING * 2),
      height: this.MATRIX_SIZE * this.CELL_SIZE + (PADDING * 2),
      backgroundColor: 0x0f0f23,
      antialias: true,
      resolution: window.devicePixelRatio || 1,
      autoDensity: true,
    });

    console.log("setupPixi");
    document.getElementById("gameContainer").appendChild(this.app.view);

    this.graphics = new PIXI.Graphics();
    this.app.stage.addChild(this.graphics);

    this.textContainer = new PIXI.Container();
    this.app.stage.addChild(this.textContainer);

    this.handleResize();
  }

  setupWebSocket() {
    this.socket.on("connect", () => {
      this.updateConnectionStatus(true);
    });

    this.socket.on("disconnect", () => {
      this.updateConnectionStatus(false);
    });

    this.socket.on("matrix:update", (data) => {
      // Check if this update is for our room
      const currentRoomCode = sessionStorage.getItem("roomCode");
      if (data.roomCode && data.roomCode !== currentRoomCode) {
        return; // Ignore updates for other rooms
      }

      if (data.matrix) {
        this.currentMatrix = data.matrix;
        if (data.fruits) {
          this.fruitData.clear();
          data.fruits.forEach((fruit) => {
            this.fruitData.set(fruit.id, fruit);
          });
        }
        this.renderMatrix();
      } else {
        this.currentMatrix = data;
        this.renderMatrix();
      }
    });

    this.socket.on("connect_error", () => {
      this.updateConnectionStatus(false);
    });

    // Listen for score updates
    this.socket.on("score:update", ({ score }) => {
      this.score += score;
      const scoreEl = document.getElementById("score");
      scoreEl.textContent = this.score;

      scoreEl.classList.add("updated");
      setTimeout(() => scoreEl.classList.remove("updated"), 200);
    });
  }

  setupEventListeners() {
    // Store resize handle
    this.handleResize = () => this.handleResize();
    window.addEventListener("resize", this.handleResize);

    // Track mouse/touch for slicing
    this.slicePath = new PIXI.Graphics();
    this.app.stage.addChild(this.slicePath);

    // Create particle container for slice effects
    this.particleContainer = new PIXI.Container();
    this.app.stage.addChild(this.particleContainer);

    let isSlicing = false;
    let lastPoint = null;

    // Start animation loop for particles
    this.updateParticlesHandler = () => this.updateParticles();
    this.app.ticker.add(this.updateParticlesHandler);

    // Store slice handlers
    this.handlePointerDown = (e) => {
      isSlicing = true;
      const rect = this.app.view.getBoundingClientRect();
      const pos = {
        x: (e.clientX - rect.left - this.app.stage.position.x) / this.app.stage.scale.x,
        y: (e.clientY - rect.top - this.app.stage.position.y) / this.app.stage.scale.y,
      };
      lastPoint = pos;
      this.slicePath.clear();
      
      // Create gradient effect with multiple lines
      this.slicePath.lineStyle(1, 0xffffff, 1);
      this.slicePath.moveTo(pos.x, pos.y);
      
      // Add glow effect
      const glowFilter = new PIXI.BlurFilter();
      glowFilter.blur = 2;
      glowFilter.quality = 3;
      this.slicePath.filters = [glowFilter];
      
      this.sliceStartPoint = { x: pos.x, y: pos.y };
    };

    this.handlePointerMove = (e) => {
      if (!isSlicing) return;

      const rect = this.app.view.getBoundingClientRect();
      const pos = {
        x: (e.clientX - rect.left - this.app.stage.position.x) / this.app.stage.scale.x,
        y: (e.clientY - rect.top - this.app.stage.position.y) / this.app.stage.scale.y,
      };
      
      this.slicePath.clear();
      
      const maxLength = 100;
      const dx = pos.x - lastPoint.x;
      const dy = pos.y - lastPoint.y;
      const currentLength = Math.sqrt(dx * dx + dy * dy);
      
      let startX = pos.x;
      let startY = pos.y;
      
      if (currentLength > maxLength) {
        const scale = maxLength / currentLength;
        startX = pos.x - dx * scale;
        startY = pos.y - dy * scale;
      } else {
        startX = lastPoint.x;
        startY = lastPoint.y;
      }

      // Draw white core
      this.slicePath.lineStyle(2, 0xffffff, 0.9);
      this.slicePath.moveTo(startX, startY);
      this.slicePath.lineTo(pos.x, pos.y);

      // Draw outer glow
      this.slicePath.lineStyle(4, 0xffffff, 0.3);
      this.slicePath.moveTo(startX, startY);
      this.slicePath.lineTo(pos.x, pos.y);

      if (lastPoint) {
        const steps = 5;
        for (let i = 0; i < steps; i++) {
          const t = i / steps;
          const x = lastPoint.x + (pos.x - lastPoint.x) * t;
          const y = lastPoint.y + (pos.y - lastPoint.y) * t;

          if (Math.random() < 0.2) {
            this.createParticle(x, y, 0xffffff, 0.5);
          }
        }

        this.checkSliceCollisions(lastPoint, pos);
      }

      lastPoint = pos;
    };

    this.handlePointerUp = () => {
      isSlicing = false;
      lastPoint = null;
      setTimeout(() => this.slicePath.clear(), 100);
    };

    // Add event listeners
    this.app.view.addEventListener("pointerdown", this.handlePointerDown);
    this.app.view.addEventListener("pointermove", this.handlePointerMove);
    this.app.view.addEventListener("pointerup", this.handlePointerUp);
    this.app.view.addEventListener("pointerout", this.handlePointerUp);
  }

  checkSliceCollisions(start, end) {
    if (!this.fruitData) return;

    this.fruitData.forEach((fruit) => {
      // A half of an already sliced fruit cannot be sliced.
      if (fruit.half) return;

      const fruitPos = {
        x: (fruit.x * this.CELL_SIZE + this.CELL_SIZE / 2),
        y: (fruit.y * this.CELL_SIZE + this.CELL_SIZE / 2),
      };

      if (
        this.lineIntersectsCircle(
          start,
          end,
          fruitPos,
          (fruit.radius || 1) * this.CELL_SIZE
        )
      ) {
        const roomCode = sessionStorage.getItem("roomCode");
        // The swipe's movement goes along: the server uses it to split the fruit vertically or horizontally.
        this.socket.emit("slice", {
          fruitId: fruit.id,
          roomCode,
          swipe: { dx: end.x - start.x, dy: end.y - start.y },
        });

        const particleCount = 20;
        for (let i = 0; i < particleCount; i++) {
          this.createParticle(fruitPos.x, fruitPos.y, 0xffff00);
        }
      }
    });
  }

  lineIntersectsCircle(start, end, center, radius) {
    // Vector from start to end
    const dx = end.x - start.x;
    const dy = end.y - start.y;

    // Vector from start to circle center
    const fx = center.x - start.x;
    const fy = center.y - start.y;

    // Length of line segment squared
    const segmentSq = dx * dx + dy * dy;

    // Dot product of line vector and start-to-center vector
    const dot = fx * dx + fy * dy;

    // Closest point on line to circle center
    let t = Math.max(0, Math.min(1, dot / segmentSq));

    const closestX = start.x + t * dx;
    const closestY = start.y + t * dy;

    // Distance from closest point to circle center
    const distanceSq =
      Math.pow(center.x - closestX, 2) + Math.pow(center.y - closestY, 2);

    return distanceSq <= radius * radius;
  }

  handleResize() {
    if (!this.app) return;

    const matrixW = this.MATRIX_SIZE * this.CELL_SIZE;
    const matrixH = this.MATRIX_SIZE * this.CELL_SIZE;

    const container = document.getElementById("gameContainer");
    const rect = container.getBoundingClientRect();
    const scale = Math.min(
      (rect.width * 0.9) / matrixW,
      (rect.height * 0.9) / matrixH,
      3
    );

    // Calculate padding
    const PADDING = 40; // 40 pixels padding
    const paddingX = PADDING * scale;
    const paddingY = PADDING * scale;

    // Set scale and position with padding
    this.app.stage.scale.set(scale);
    this.app.stage.position.set(paddingX, paddingY);

    // Adjust the view size to include padding
    this.app.renderer.resize(
      matrixW * scale + (PADDING * 2 * scale),
      matrixH * scale + (PADDING * 2 * scale)
    );
  }

  renderMatrix() {
    if (!this.currentMatrix || !this.graphics) return;

    this.graphics.clear();
    this.textContainer.removeChildren();
    this.drawGrid();

    for (let y = 0; y < this.MATRIX_SIZE; y++) {
      for (let x = 0; x < this.MATRIX_SIZE; x++) {
        const cell = this.currentMatrix[y][x];
        if (cell !== 0) {
          this.drawFruit(x, y, cell);
          this.fruitCount++;
        }
      }
    }

    // Halves of sliced fruit are not in the matrix; the server sends them in the fruit list.
    this.fruitData.forEach((fruit) => {
      if (fruit.half) this.drawHalf(fruit);
    });
  }

  drawGrid() {
    this.graphics.clear();
    this.graphics.position.set(0, 0);
    this.graphics.lineStyle(0.2, 0x333333, 0.3);
    for (let x = 0; x <= this.MATRIX_SIZE; x++) {
      this.graphics.moveTo(x * this.CELL_SIZE, 0);
      this.graphics.lineTo(
        x * this.CELL_SIZE,
        this.MATRIX_SIZE * this.CELL_SIZE
      );
    }
    for (let y = 0; y <= this.MATRIX_SIZE; y++) {
      this.graphics.moveTo(0, y * this.CELL_SIZE);
      this.graphics.lineTo(
        this.MATRIX_SIZE * this.CELL_SIZE,
        y * this.CELL_SIZE
      );
    }
  }

  drawFruit(x, y, fruitId) {
    const fruitData = this.fruitData.get(fruitId);
    const fruitName = fruitData ? fruitData.name : "default";
    const symbol =
      this.fruitSymbols.get(fruitName) || this.fruitSymbols.get("default");

    const pixelX = (x * this.CELL_SIZE + this.CELL_SIZE / 2);
    const pixelY = (y * this.CELL_SIZE + this.CELL_SIZE / 2);

    const text = this.fruitText(symbol, fruitData?.radius);

    text.anchor.set(0.5);
    text.x = pixelX;
    text.y = pixelY;

    this.textContainer.addChild(text);
  }

  // A fruit's picture: its emoji as text, sized by the fruit's radius.
  fruitText(symbol, radius) {
    const baseFontSize = this.CELL_SIZE * 1.2;
    const scaledFontSize = baseFontSize * (radius || 1);

    return new PIXI.Text(symbol, {
      fontFamily: "Arial, sans-serif",
      fontSize: Math.max(8, scaledFontSize),
      fill: 0xffffff,
      stroke: 0x000000,
      strokeThickness: 1,
      align: "center",
    });
  }

  // The four pieces of a fruit's picture (left, right, top, bottom), made once per fruit name and size by
  // drawing the emoji and cutting the drawing into rectangles.
  halfTexturesFor(fruit) {
    const key = `${fruit.name}|${fruit.radius}`;
    let textures = this.halfTextures.get(key);
    if (!textures) {
      const symbol =
        this.fruitSymbols.get(fruit.name) || this.fruitSymbols.get("default");
      const text = this.fruitText(symbol, fruit.radius);
      text.updateText(true);
      const whole = text.texture;
      const rects = halfRects(whole.frame.width, whole.frame.height);
      textures = {};
      for (const side of Object.keys(rects)) {
        const r = rects[side];
        textures[side] = new PIXI.Texture(
          whole.baseTexture,
          new PIXI.Rectangle(
            whole.frame.x + r.x,
            whole.frame.y + r.y,
            r.width,
            r.height
          )
        );
      }
      this.halfTextures.set(key, textures);
    }
    return textures;
  }

  // Draws one half of a sliced fruit where the server says it is.
  drawHalf(fruit) {
    const texture = this.halfTexturesFor(fruit)[fruit.half];
    const anchor = HALF_ANCHORS[fruit.half];
    if (!texture || !anchor) return;

    const sprite = new PIXI.Sprite(texture);
    sprite.anchor.set(anchor.x, anchor.y);
    sprite.x = fruit.x * this.CELL_SIZE + this.CELL_SIZE / 2;
    sprite.y = fruit.y * this.CELL_SIZE + this.CELL_SIZE / 2;

    this.textContainer.addChild(sprite);
  }

  updateConnectionStatus(connected) {
    const statusElement = document.getElementById("connectionStatus");
    if (connected) {
      statusElement.textContent = "Connected";
      statusElement.className = "connected";
    } else {
      statusElement.textContent = "Disconnected";
      statusElement.className = "disconnected";
    }
  }

  createParticle(x, y, color, startAlpha = 1) {
    const particle = new PIXI.Graphics();
    particle.beginFill(color);
    particle.drawCircle(0, 0, 1); // Smaller particles
    particle.endFill();
    particle.position.set(x, y);
    particle.alpha = startAlpha;
    particle.velocity = {
      x: (Math.random() - 0.5) * 5,
      y: (Math.random() - 0.5) * 5,
    };
    this.particleContainer.addChild(particle);
    this.particles.push({
      sprite: particle,
      life: 1,
    });
  }

  updateParticles() {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.sprite.alpha = p.life;
      p.sprite.position.x += p.sprite.velocity.x;
      p.sprite.position.y += p.sprite.velocity.y;
      p.life -= 0.05;

      if (p.life <= 0) {
        this.particleContainer.removeChild(p.sprite);
        this.particles.splice(i, 1);
      }
    }
  }

  startRenderLoop() {
    // Start the PIXI ticker for animation
    this.app.ticker.start();
  }

  stop() {
    // Remove window resize listener
    window.removeEventListener("resize", this.handleResize);

    // Stop and destroy the PIXI application
    if (this.app) {
      // Stop all animations and remove ticker
      this.app.ticker.remove(this.updateParticlesHandler);
      this.app.ticker.stop();

      // Remove all event listeners
      if (this.app.view) {
        this.app.view.removeEventListener("pointerdown", this.handlePointerDown);
        this.app.view.removeEventListener("pointermove", this.handlePointerMove);
        this.app.view.removeEventListener("pointerup", this.handlePointerUp);
        this.app.view.removeEventListener("pointerout", this.handlePointerUp);
      }

      // Remove the canvas from DOM
      const gameContainer = document.getElementById("gameContainer");
      if (gameContainer && gameContainer.contains(this.app.view)) {
        gameContainer.removeChild(this.app.view);
      }

      // Destroy the PIXI application
      this.app.destroy(true, {
        children: true,
        texture: true,
        baseTexture: true
      });
      this.app = null;
    }

    // Clear all references
    this.graphics = null;
    this.textContainer = null;
    this.slicePath = null;
    this.particleContainer = null;
    this.particles = [];
    this.currentMatrix = null;
    this.fruitData.clear();

    // Clear handlers
    this.handlePointerDown = null;
    this.handlePointerMove = null;
    this.handlePointerUp = null;
    this.updateParticlesHandler = null;
    this.handleResize = null;
  }
}
