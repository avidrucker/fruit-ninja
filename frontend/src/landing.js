// @ts-check
// The landing page: wires the form and the "Your rooms" list to lib/lobby.js. Decisions live
// there (and are unit-tested); this file only reads and writes the page.
import { getSocket } from "./socket.js";
import { formIsComplete } from "./lib/room-client.js";
import { rejoinLabel, rejoinSeat, roomCodeFromUrl, submitForm } from "./lib/lobby.js";
import { seatStore } from "./lib/session.js";
/** @typedef {import('./lib/session.js').SavedSeat} SavedSeat */

/** @template {HTMLElement} [T=HTMLElement] @param {string} id @returns {T} */
const $ = (id) => /** @type {T} */ (document.getElementById(id));

document.addEventListener("DOMContentLoaded", () => {
  const socket = getSocket();
  const seats = seatStore(sessionStorage, localStorage);
  const choices = /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll(".choice"));
  const usernameInput = /** @type {HTMLInputElement} */ ($("usernameInput"));
  const roomCodeInput = /** @type {HTMLInputElement} */ ($("roomCodeInput"));
  const continueBtn = /** @type {HTMLButtonElement} */ ($("continueBtn"));
  const errorMsg = $("errorMsg");
  const howToPlayModal = $("howToPlayModal");

  /** @type {'create' | 'join' | null} */
  let mode = null;
  /** One request at a time: a double Enter must not create two rooms. */
  let busy = false;

  /** @param {string} message @param {string} [type] */
  function showToast(message, type = "info") {
    const toast = document.createElement("div");
    toast.className = `toast ${type}`;
    toast.textContent = message;
    $("toastContainer").appendChild(toast);
    requestAnimationFrame(() => toast.classList.add("show"));
    setTimeout(() => {
      toast.classList.remove("show");
      setTimeout(() => toast.remove(), 300);
    }, 3000);
  }

  /** @param {'create' | 'join'} newMode */
  function setMode(newMode) {
    mode = newMode;
    choices.forEach((c) => c.classList.toggle("active", c.dataset.mode === mode));
    $("roomField").classList.toggle("show", mode === "join");
    validate();
    if (mode === "join") roomCodeInput.focus();
  }

  function validate() {
    errorMsg.classList.remove("show");
    const ok = formIsComplete({ mode, username: usernameInput.value, roomCode: roomCodeInput.value });
    continueBtn.disabled = !ok;
    return ok;
  }

  async function navigate() {
    if (busy) return;
    if (!validate() || !mode) {
      errorMsg.textContent = "Please complete all required fields.";
      errorMsg.classList.add("show");
      return;
    }
    busy = true;
    continueBtn.disabled = true;
    continueBtn.textContent = mode === "create" ? "Creating..." : "Joining...";
    const result = await submitForm(socket, seats, {
      mode,
      username: usernameInput.value,
      roomCode: roomCodeInput.value,
    });
    if (result.ok) return window.location.replace("./game.html");
    if (result.forgot) showRejoinList();
    busy = false;
    showToast(result.message, "error");
    continueBtn.disabled = false;
    continueBtn.textContent = "Continue";
  }

  function showRejoinList() {
    const list = seats.remembered();
    $("rejoinBox").hidden = list.length === 0;
    $("rejoinList").replaceChildren(
      ...list.map((seat) => {
        const btn = document.createElement("button");
        btn.className = "btn ghost rejoin-btn";
        btn.dataset.room = seat.roomCode;
        btn.textContent = rejoinLabel(seat);
        btn.addEventListener("click", () => rejoin(seat, btn));
        return btn;
      }),
    );
  }

  /** @param {SavedSeat} seat @param {HTMLButtonElement} btn */
  async function rejoin(seat, btn) {
    if (busy) return;
    busy = true;
    btn.disabled = true;
    const result = await rejoinSeat(socket, seats, seat);
    busy = false;
    if (result.ok) return window.location.replace("./game.html");
    btn.disabled = false;
    if (result.forgot) showRejoinList();
    showToast(result.message, "error");
  }

  showRejoinList();
  choices.forEach((c) =>
    c.addEventListener("click", () => setMode(/** @type {'create' | 'join'} */ (c.dataset.mode))),
  );
  usernameInput.addEventListener("input", validate);
  roomCodeInput.addEventListener("input", () => {
    roomCodeInput.value = roomCodeInput.value.toUpperCase();
    validate();
  });
  continueBtn.addEventListener("click", navigate);

  $("howToPlayBtn").addEventListener("click", () => howToPlayModal.classList.add("show"));
  $("closeModal").addEventListener("click", () => howToPlayModal.classList.remove("show"));
  howToPlayModal.addEventListener("click", (e) => {
    if (e.target === howToPlayModal) howToPlayModal.classList.remove("show");
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (validate()) navigate();
    }
    if (e.key === "Escape") howToPlayModal.classList.remove("show");
  });

  const shared = roomCodeFromUrl(window.location.search);
  if (shared) {
    setMode("join");
    roomCodeInput.value = shared;
    validate();
  }
  usernameInput.focus();
});
