// @ts-check
/** "m:ss" for a millisecond count, never negative. */
/** @param {number} ms */
export function formatTime(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
