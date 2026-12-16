// @ts-check
import { escapeHtml } from "./escape.js";
/** @typedef {import('./protocol.js').PlayerView} PlayerView */

/** @param {PlayerView} p @param {string} myId */
const classesFor = (p, myId) =>
  ["leaderboard-item", p.id === myId ? "current-player" : "", p.isOwner ? "owner" : ""].filter(Boolean).join(" ");

/** @param {PlayerView[]} leaderboard @param {string} myId */
export function leaderboardHtml(leaderboard, myId) {
  return leaderboard
    .map(
      (p, i) => `<div class="${classesFor(p, myId)}">
  <span class="leaderboard-rank">#${i + 1}</span>
  <span class="leaderboard-name">${escapeHtml(p.username)}</span>
  <span class="leaderboard-score">${escapeHtml(p.score)}</span>
</div>`,
    )
    .join("");
}

const PLACES = /** @type {const} */ ([
  ["first", "👑", "1"],
  ["second", "🥈", "2"],
  ["third", "🥉", "3"],
]);

/** The top three, in podium order (2nd, 1st, 3rd). @param {PlayerView[]} leaderboard */
export function podiumHtml(leaderboard) {
  const place = (/** @type {number} */ i) => {
    const p = leaderboard[i];
    if (!p) return "";
    const [cls, medal, label] = PLACES[i];
    return `<div class="podium-place ${cls}">
  <div class="podium-player">
    <div class="crown">${medal}</div>
    <div class="avatar">👤</div>
    <div class="name">${escapeHtml(p.username)}</div>
    <div class="score">${escapeHtml(p.score)}</div>
  </div>
  <div class="podium-block">${label}</div>
</div>`;
  };
  return `<div class="podium">${place(1)}${place(0)}${place(2)}</div>`;
}

/** What the owner sees at the end of a game: play again, or close the room. */
export const OWNER_BUTTONS =
  '<button class="btn restart-btn">Start New Game</button> <button class="btn secondary-btn close-room-btn">Close room</button>';
const WAITING_NOTE = '<p class="waiting-note">Waiting for the owner to start a new game…</p>';

/**
 * The game-over dialog's content. Only the owner gets the restart button.
 * @param {PlayerView[]} leaderboard @param {string} myId @param {boolean} isOwner
 */
export function gameOverHtml(leaderboard, myId, isOwner) {
  return `<div class="game-over-content">
  <h2>Game Over!</h2>
  ${podiumHtml(leaderboard)}
  <div class="final-leaderboard">
    <h3>Final Scores</h3>
    ${leaderboardHtml(leaderboard, myId)}
  </div>
  ${isOwner ? OWNER_BUTTONS : WAITING_NOTE}
  <button class="btn secondary-btn leave-btn">Leave room</button>
</div>`;
}

/** @param {PlayerView[]} players @param {string} myId */
export function amOwner(players, myId) {
  return players.some((p) => p.id === myId && p.isOwner);
}
