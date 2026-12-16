// @ts-check
// The game page as data: one state, the events that change it, what the page should show, and
// the side effects each change calls for. game.js only feeds events in and applies the result,
// so every rule here is unit-tested without a browser.
import { amOwner, gameOverHtml, leaderboardHtml } from "./views.js";
/** @typedef {import('./protocol.js').PlayerView} PlayerView */
/** @typedef {import('./protocol.js').Seat} Seat */

/**
 * - connecting: waiting for the server to confirm the seat
 * - lobby, playing, over: the room's states as this player sees them
 * - moved: another tab of this player took the seat (terminal)
 * - gone: the seat is gone for good (left, closed, lost); the page returns to the lobby (terminal)
 * @typedef {'connecting' | 'lobby' | 'playing' | 'over' | 'moved' | 'gone'} Phase
 */

/**
 * @typedef {{
 *   myId: string,
 *   phase: Phase,
 *   players: PlayerView[],
 *   endTime: number | null,
 *   score: number,
 *   leaderboard: PlayerView[],
 *   finalBoard: PlayerView[],
 *   farewell: { message: string, tone: 'info' | 'error' } | null,
 * }} GameState
 */

/**
 * @typedef {{ type: 'seat', seat: Seat }
 *   | { type: 'players', players: PlayerView[] }
 *   | { type: 'started', endTime: number }
 *   | { type: 'score', playerId: string, total: number }
 *   | { type: 'leaderboard', leaderboard: PlayerView[] }
 *   | { type: 'ended', leaderboard: PlayerView[] }
 *   | { type: 'closed', reason: string }
 *   | { type: 'lost', reason: string }
 *   | { type: 'left' }
 *   | { type: 'moved' }} GameEvent
 */

/**
 * @typedef {{ type: 'startRenderer' } | { type: 'stopRenderer' } | { type: 'stopRejoining' }
 *   | { type: 'forgetSeat' } | { type: 'scoreChanged' }
 *   | { type: 'toast', message: string, tone: 'info' | 'error' }
 *   | { type: 'navigate', to: string, afterMs: number }} Effect
 */

/** @param {string} myId @returns {GameState} */
export function initialState(myId) {
  return { myId, phase: "connecting", players: [], endTime: null, score: 0, leaderboard: [], finalBoard: [], farewell: null };
}

const TERMINAL = new Set(["moved", "gone"]);

/** @param {GameState} s @param {number} endTime @returns {GameState} */
const play = (s, endTime) => ({ ...s, phase: "playing", endTime, score: s.phase === "playing" ? s.score : 0 });

/**
 * @param {GameState} s @param {string} message @param {'info' | 'error'} tone
 * @returns {GameState}
 */
const leave = (s, message, tone) => ({ ...s, phase: "gone", endTime: null, farewell: { message, tone } });

/** @param {GameState} s @param {GameEvent} e @returns {GameState} */
export function reduce(s, e) {
  if (TERMINAL.has(s.phase)) return s; // nothing brings a moved or departed page back
  switch (e.type) {
    case "seat": {
      const next = { ...s, players: e.seat.players };
      if (e.seat.isGameStarted && e.seat.endTime) return play(next, e.seat.endTime);
      // A reconnect during the game-over screen keeps the screen.
      return { ...next, phase: s.phase === "connecting" ? "lobby" : s.phase };
    }
    case "players":
      return { ...s, players: e.players };
    case "started":
      return play(s, e.endTime);
    case "score":
      return e.playerId === s.myId ? { ...s, score: e.total } : s;
    case "leaderboard":
      return { ...s, leaderboard: e.leaderboard };
    case "ended":
      return { ...s, phase: "over", endTime: null, finalBoard: e.leaderboard };
    case "closed":
      return leave(s, e.reason, "info");
    case "lost":
      return leave(s, e.reason, "error");
    case "left":
      return leave(s, "You left the room", "info");
    case "moved":
      return { ...s, phase: "moved", endTime: null };
  }
}

/**
 * What the page shows for a state. Owner controls follow the server's roster, so a player who
 * becomes owner (even on the game-over screen) gets them at once.
 * @param {GameState} s
 */
export function view(s) {
  const isOwner = amOwner(s.players, s.myId);
  return {
    showWaitingRoom: s.phase === "connecting" || s.phase === "lobby",
    showGameUI: s.phase === "playing" || s.phase === "over",
    rendererRunning: s.phase === "playing",
    isOwner,
    roster: s.players.map((p) => ({ name: p.username, isOwner: p.isOwner, isMe: p.id === s.myId })),
    score: s.score,
    endTime: s.phase === "playing" ? s.endTime : null,
    leaderboardHtml: leaderboardHtml(s.leaderboard, s.myId),
    /** @type {{ kind: 'over' | 'moved', html: string } | null} */
    modal:
      s.phase === "over"
        ? { kind: "over", html: gameOverHtml(s.finalBoard, s.myId, isOwner) }
        : s.phase === "moved"
          ? { kind: "moved", html: SEAT_MOVED_HTML }
          : null,
    /** Leaving mid-round is final for that round, so it asks first. */
    confirmLeave: s.phase === "playing",
  };
}

export const SEAT_MOVED_HTML = `<div class="game-over-content">
  <h2>Playing in another tab</h2>
  <p>You opened this room in another tab or window, so the game moved there.</p>
  <button class="btn take-back-btn">Play here instead</button>
</div>`;

/** The side effects of going from one state to the next. @param {GameState} prev @param {GameState} next */
export function effects(prev, next) {
  /** @type {Effect[]} */
  const out = [];
  const was = view(prev).rendererRunning;
  const is = view(next).rendererRunning;
  if (!was && is) out.push({ type: "startRenderer" });
  if (was && !is) out.push({ type: "stopRenderer" });
  if (next.score !== prev.score) out.push({ type: "scoreChanged" });
  if (!TERMINAL.has(prev.phase) && TERMINAL.has(next.phase)) out.push({ type: "stopRejoining" });
  if (prev.phase !== "gone" && next.phase === "gone" && next.farewell)
    out.push(
      { type: "forgetSeat" },
      { type: "toast", message: `${next.farewell.message}. Returning to the lobby…`, tone: next.farewell.tone },
      { type: "navigate", to: "./landing.html", afterMs: 2000 },
    );
  return out;
}

/**
 * What a Leave answer means: left (also when the server says we are no longer in a room, e.g. it
 * closed meanwhile), or an error to show.
 * @param {import('./protocol.js').PlainAck} res
 * @returns {GameEvent | { type: 'error', message: string }}
 */
export function leaveOutcome(res) {
  if (res.success || res.error === "You are not in a room") return { type: "left" };
  return { type: "error", message: res.error };
}
