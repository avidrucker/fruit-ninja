// @ts-check
import FruitNinjaRenderer from "./renderer.js";
import { getSocket } from "./socket.js";
import { formatTime } from "./lib/format.js";
import { stayInRoom } from "./lib/room-client.js";
import { seatStore } from "./lib/session.js";
import { amOwner, gameOverHtml, leaderboardHtml } from "./lib/views.js";
/** @typedef {import('./lib/protocol.js').PlayerView} PlayerView */
/** @typedef {import('./lib/protocol.js').Seat} Seat */

/** @param {string} id */
const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

document.addEventListener("DOMContentLoaded", () => {
  const seats = seatStore(sessionStorage);
  const saved = seats.load();
  if (!saved) {
    window.location.replace("./landing.html");
    return;
  }

  const socket = getSocket();
  const renderer = new FruitNinjaRenderer(socket, $("gameContainer"));
  const toast = makeToaster();
  const myId = saved.playerId;
  /** @type {PlayerView[]} */
  let players = [];
  /** @type {number | null} */
  let endTime = null;
  let score = 0;

  $("roomCode").textContent = saved.roomCode;

  const showRoster = (/** @type {PlayerView[]} */ list) => {
    players = list;
    const list$ = $("playerList");
    list$.replaceChildren(
      ...list.map((p) => {
        const el = document.createElement("div");
        el.className = "player" + (p.isOwner ? " owner" : "") + (p.id === myId ? " current-player" : "");
        el.textContent = p.username;
        return el;
      }),
    );
    $("startGameBtn").style.display = amOwner(list, myId) ? "block" : "none";
  };

  const setScore = (/** @type {number} */ value) => {
    score = value;
    const el = $("score");
    el.textContent = String(score);
    el.classList.add("updated");
    setTimeout(() => el.classList.remove("updated"), 200);
  };

  const enterGame = (/** @type {number} */ end) => {
    document.querySelector(".game-over-modal")?.remove();
    $("waitingRoom").style.display = "none";
    $("gameUI").style.display = "block";
    endTime = end;
    if (!renderer.running) {
      setScore(0);
      renderer.start();
    }
    tickTimer();
  };

  const tickTimer = () => {
    $("timeLeft").textContent = formatTime(endTime ? endTime - Date.now() : 0);
  };
  setInterval(tickTimer, 250);

  const leaveToLanding = (/** @type {string} */ reason) => {
    seats.clear();
    toast(`${reason}. Returning to the lobby…`, "error");
    setTimeout(() => window.location.replace("./landing.html"), 2000);
  };

  stayInRoom(socket, saved, {
    onSeat: (/** @type {Seat} */ seat) => {
      showRoster(seat.players);
      if (seat.isGameStarted && seat.endTime) enterGame(seat.endTime);
    },
    onLost: leaveToLanding,
  });

  socket.on("connect", () => updateConnection(true));
  socket.on("disconnect", () => updateConnection(false));
  socket.on("players:update", ({ players }) => showRoster(players));
  socket.on("game_started", ({ endTime }) => enterGame(endTime));
  socket.on("score:update", ({ playerId, total }) => {
    if (playerId === myId) setScore(total);
  });
  socket.on("leaderboard:update", ({ leaderboard }) => {
    $("leaderboardList").innerHTML = leaderboardHtml(leaderboard, myId);
  });
  socket.on("game:end", ({ leaderboard }) => {
    endTime = null;
    renderer.stop();
    document.querySelector(".game-over-modal")?.remove();
    const modal = document.createElement("div");
    modal.className = "game-over-modal";
    modal.innerHTML = gameOverHtml(leaderboard, myId, amOwner(players, myId));
    document.body.appendChild(modal);
    modal.querySelector(".restart-btn")?.addEventListener("click", startGame);
  });

  function startGame() {
    socket.emit("start_game", (res) => {
      if (!res.success) toast(res.error, "error");
    });
  }
  $("startGameBtn").addEventListener("click", startGame);

  /** @param {boolean} connected */
  function updateConnection(connected) {
    const el = $("connectionStatus");
    el.textContent = connected ? "Connected" : "Disconnected";
    el.className = connected ? "connected" : "disconnected";
  }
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
