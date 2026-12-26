// Stand-ins shared by the unit tests.

/** A socket.io client: records emits and lets the test answer, or stay silent (a timeout). */
export function fakeSocket({ connected = true, answer } = {}) {
  const handlers = new Map();
  const sent = [];
  const socket = {
    connected,
    on: (ev, fn) => handlers.set(ev, [...(handlers.get(ev) ?? []), fn]),
    off: (ev, fn) => handlers.set(ev, (handlers.get(ev) ?? []).filter((h) => h !== fn)),
    fire: (ev, ...args) => (handlers.get(ev) ?? []).forEach((fn) => fn(...args)),
    timeout: (ms) => ({
      emit: (event, ...args) => {
        const cb = args.pop();
        const payload = args[0];
        sent.push({ event, payload, ms });
        if (answer) queueMicrotask(() => cb(null, answer(event, payload)));
        else setTimeout(() => cb(new Error("timeout")), ms);
      },
    }),
  };
  return { socket, sent };
}

/** sessionStorage / localStorage in memory. */
export function memoryStore() {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

/** A seat as the server returns it. */
export const seatAck = (roomCode = "ABC123", over = {}) => ({
  success: true, roomCode, playerId: "p1", rejoinToken: `t-${roomCode}`, players: [], isGameStarted: false, ...over,
});
