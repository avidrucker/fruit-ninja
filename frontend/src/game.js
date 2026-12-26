// @ts-check
// The game page. Rules live in lib/game-state.js (unit-tested); this file turns socket messages
// and clicks into events, applies the effects each change calls for, and draws the view.
import FruitNinjaRenderer from "./renderer.js";
import { getSocket } from "./socket.js";
import { formatTime } from "./lib/format.js";
import { effects, initialState, leaveOutcome, reduce, view } from "./lib/game-state.js";
import { roomCommand, stayInRoom } from "./lib/room-client.js";
import { seatStore } from "./lib/session.js";
import { soundPreference } from "./lib/sound-pref.js";
/** @typedef {import('./lib/game-state.js').GameEvent} GameEvent */
/** @typedef {import('./lib/game-state.js').Effect} Effect */

/** @param {string} id */
const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

document.addEventListener("DOMContentLoaded", () => {
  const seats = seatStore(sessionStorage, localStorage);
  const saved = seats.load();
  if (!saved) {
    window.location.replace("./landing.html");
    return;
  }

  const socket = getSocket();
  const renderer = new FruitNinjaRenderer(socket, $("gameContainer"));
  const toast = makeToaster();
  let state = initialState(saved.playerId);
  /** @type {ReturnType<typeof view> | null} */
  let shown = null;
  const sound = soundPreference(localStorage);
  const showSound = () => {
    $("soundBtn").textContent = sound.on() ? "🔊" : "🔇";
    $("soundBtn").title = sound.on() ? "Sound on (click to mute)" : "Sound off (click to turn on)";
    renderer.setSound(sound.on());
  };
  showSound();
  // The browser test sets this before the page loads, to aim real swipes at real fruit.
  if (/** @type {{ FRUIT_NINJA_TEST?: boolean }} */ (/** @type {unknown} */ (window)).FRUIT_NINJA_TEST)
    Object.assign(window, {
      __fruitNinja: {
        view: (/** @type {number | undefined} */ aheadMs) => renderer.debugView(aheadMs),
        /** What a fruit type's picture is drawn from: "loading", "image" or "device font". @param {string} name */
        drawnFrom: (name) => renderer.pictureFor({ name, symbol: "?" }).drawnFrom,
      },
    });
  const roomCode = saved.roomCode;
  $("roomCode").textContent = roomCode;

  /** @param {GameEvent} event */
  function dispatch(event) {
    const prev = state;
    state = reduce(state, event);
    // Draw first: effects such as starting the renderer measure the page, so the game area must
    // already be showing (started into a hidden area, the field was 16×9 pixels).
    draw();
    for (const fx of effects(prev, state)) apply(fx);
  }

  /** @param {Effect} fx */
  function apply(fx) {
    switch (fx.type) {
      case "startRenderer":
        return renderer.start();
      case "stopRenderer":
        return renderer.stop();
      case "stopRejoining":
        return stopRejoining();
      case "forgetSeat":
        return seats.forget(roomCode);
      case "scoreChanged": {
        const el = $("score");
        el.classList.add("updated");
        setTimeout(() => el.classList.remove("updated"), 200);
        return;
      }
      case "toast":
        return toast(fx.message, fx.tone);
      case "navigate":
        setTimeout(() => window.location.replace(fx.to), fx.afterMs);
        return;
    }
  }

  /** Writes only what changed since the last draw. */
  function draw() {
    const v = view(state);
    const was = shown;
    shown = v;
    if (was?.showWaitingRoom !== v.showWaitingRoom) $("waitingRoom").style.display = v.showWaitingRoom ? "" : "none";
    if (was?.showGameUI !== v.showGameUI) $("gameUI").style.display = v.showGameUI ? "block" : "none";
    if (JSON.stringify(was?.roster) !== JSON.stringify(v.roster))
      $("playerList").replaceChildren(
        ...v.roster.map((p) => {
          const el = document.createElement("div");
          el.className = "player" + (p.isOwner ? " owner" : "") + (p.isMe ? " current-player" : "");
          el.textContent = p.name;
          return el;
        }),
      );
    if (was?.isOwner !== v.isOwner) {
      $("startGameBtn").style.display = v.isOwner ? "block" : "none";
      $("closeRoomBtn").style.display = v.isOwner ? "inline-block" : "none";
    }
    if (was?.score !== v.score) $("score").textContent = String(v.score);
    if (was?.leaderboardHtml !== v.leaderboardHtml) $("leaderboardList").innerHTML = v.leaderboardHtml;
    if (was?.modal?.html !== v.modal?.html) {
      document.querySelector(".game-over-modal")?.remove();
      if (v.modal) {
        const modal = document.createElement("div");
        modal.className = v.modal.kind === "moved" ? "game-over-modal seat-moved" : "game-over-modal";
        modal.innerHTML = v.modal.html;
        document.body.appendChild(modal);
      }
    }
    tickTimer();
  }

  function tickTimer() {
    const end = shown?.endTime;
    $("timeLeft").textContent = formatTime(end ? end - Date.now() : 0);
  }
  setInterval(tickTimer, 250);

  const stopRejoining = stayInRoom(socket, saved, {
    onSeat: (seat) => {
      renderer.setWorld(seat.world);
      dispatch({ type: "seat", seat });
    },
    onLost: (reason) => dispatch({ type: "lost", reason }),
  });

  socket.on("connect", () => showConnection(true));
  socket.on("disconnect", () => showConnection(false));
  socket.on("players:update", ({ players }) => dispatch({ type: "players", players }));
  socket.on("game_started", ({ endTime }) => dispatch({ type: "started", endTime }));
  socket.on("score:update", ({ playerId, total, combo }) => {
    dispatch({ type: "score", playerId, total });
    if (combo >= 3 && playerId === saved.playerId) renderer.showCombo(combo);
  });
  socket.on("leaderboard:update", ({ leaderboard }) => dispatch({ type: "leaderboard", leaderboard }));
  socket.on("game:end", ({ leaderboard }) => dispatch({ type: "ended", leaderboard }));
  socket.on("room:closed", ({ reason }) => dispatch({ type: "closed", reason }));
  socket.on("seat:moved", () => dispatch({ type: "moved" }));

  async function leave() {
    if (view(state).confirmLeave && !window.confirm("Leave this game? You won't be able to rejoin this round.")) return;
    const outcome = leaveOutcome(await roomCommand(socket, "leave_room"));
    if (outcome.type === "error") toast(outcome.message, "error");
    else dispatch(outcome);
  }

  async function closeRoom() {
    if (!window.confirm("Close this room for everyone?")) return;
    const res = await roomCommand(socket, "close_room");
    if (!res.success) toast(res.error, "error");
  }

  function startGame() {
    socket.emit("start_game", (res) => {
      if (!res.success) toast(res.error, "error");
    });
  }

  // One listener for every button, so redrawing the game-over dialog never loses a handler.
  /** @type {Record<string, () => void>} */
  const actions = {
    "#startGameBtn, .restart-btn": startGame,
    "#closeRoomBtn, .close-room-btn": closeRoom,
    "#leaveRoomBtn, #leaveGameBtn, .leave-btn": leave,
    ".take-back-btn": () => window.location.reload(),
    "#soundBtn": () => {
      sound.toggle();
      showSound();
    },
  };
  document.addEventListener("click", (e) => {
    const target = /** @type {Element} */ (e.target);
    for (const [selector, action] of Object.entries(actions)) if (target.closest(selector)) return action();
  });

  /** @param {boolean} connected */
  function showConnection(connected) {
    const el = $("connectionStatus");
    el.textContent = connected ? "Connected" : "Disconnected";
    el.className = connected ? "connected" : "disconnected";
  }

  draw();
});

function makeToaster() {
  const container = document.createElement("div");
  container.id = "toastContainer";
  container.style.cssText = "position: fixed; top: 20px; right: 20px; z-index: 1000;";
  document.body.appendChild(container);
  const colors = { error: "#ef4444", success: "#22c55e", info: "#3b82f6" };

  /** @param {string} message @param {keyof typeof colors} [type] */
  return (message, type = "info") => {
    const toast = document.createElement("div");
    toast.style.cssText = `padding: 12px 24px; margin-bottom: 10px; border-radius: 4px; color: white;
      font-size: 14px; opacity: 0; transition: opacity 0.3s ease-in; min-width: 200px;
      box-shadow: 0 3px 6px rgba(0,0,0,0.16); background-color: ${colors[type]};`;
    toast.textContent = message;
    container.appendChild(toast);
    requestAnimationFrame(() => (toast.style.opacity = "1"));
    setTimeout(() => {
      toast.style.opacity = "0";
      setTimeout(() => toast.remove(), 300);
    }, 3000);
  };
}
