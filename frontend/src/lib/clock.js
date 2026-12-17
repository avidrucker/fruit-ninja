// @ts-check
/**
 * An estimate of the server's clock, from the `serverNow` stamps the server sends. Each stamp is
 * at most the true server time (it was sent a moment ago), so the largest offset seen is the best
 * estimate, and it only ever gets closer.
 */
export function serverClock() {
  /** @type {number | null} */
  let offset = null;
  return {
    /** @param {number} serverNow @param {number} clientNow */
    sample(serverNow, clientNow) {
      const seen = serverNow - clientNow;
      if (offset === null || seen > offset) offset = seen;
    },
    /** Server time now, by this client's clock. @param {number} clientNow */
    now(clientNow) {
      return clientNow + (offset ?? 0);
    },
  };
}
