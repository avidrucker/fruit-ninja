import { jest } from "@jest/globals";

// Restore real timers even when a fake-timer test fails, so one failure cannot spill into the next test.
afterEach(() => jest.useRealTimers());
import { UNREACHABLE, enterRoom, formIsComplete, roomCommand, stayInRoom } from "../../src/lib/room-client.js";

/** A socket.io client stand-in: records emits and lets the test answer or stay silent. */
function fakeSocket({ connected = true, answer } = {}) {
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

const seat = { success: true, roomCode: "ABC123", playerId: "p1", rejoinToken: "t1", players: [], isGameStarted: false };
const saved = { roomCode: "ABC123", playerId: "p1", rejoinToken: "t1", username: "alice" };

describe("enterRoom", () => {
  test("sends create_room with just the name", async () => {
    const { socket, sent } = fakeSocket({ answer: () => seat });
    await expect(enterRoom(socket, { mode: "create", username: "alice" })).resolves.toEqual(seat);
    expect(sent).toEqual([{ event: "create_room", payload: { username: "alice" }, ms: 5000 }]);
  });

  test("sends join_room with the code and any rejoin token", async () => {
    const { socket, sent } = fakeSocket({ answer: () => seat });
    await enterRoom(socket, { mode: "join", username: "bob", roomCode: "ABC123", rejoinToken: "t" });
    expect(sent[0]).toMatchObject({ event: "join_room", payload: { roomCode: "ABC123", username: "bob", rejoinToken: "t" } });
  });

  test("gives up with a clear message when the server never answers, instead of hanging", async () => {
    jest.useFakeTimers();
    const { socket } = fakeSocket({ connected: false });
    const result = enterRoom(socket, { mode: "create", username: "alice" }, 100);
    jest.advanceTimersByTime(100);
    await expect(result).resolves.toEqual({ success: false, error: UNREACHABLE });
  });

  test("passes the server's refusal through", async () => {
    const { socket } = fakeSocket({ answer: () => ({ success: false, error: "Game already started" }) });
    await expect(enterRoom(socket, { mode: "join", username: "b", roomCode: "ABC123" })).resolves.toEqual({
      success: false,
      error: "Game already started",
    });
  });
});

describe("roomCommand", () => {
  test.each(["leave_room", "close_room"])("sends %s and passes the answer through", async (event) => {
    const { socket, sent } = fakeSocket({ answer: () => ({ success: true }) });
    await expect(roomCommand(socket, event)).resolves.toEqual({ success: true });
    expect(sent.map((m) => m.event)).toEqual([event]);
  });
  test("gives up with a clear message when the server never answers", async () => {
    jest.useFakeTimers();
    const { socket } = fakeSocket({ connected: false });
    const result = roomCommand(socket, "leave_room", 100);
    jest.advanceTimersByTime(100);
    await expect(result).resolves.toEqual({ success: false, error: UNREACHABLE });
  });
});

describe("stayInRoom", () => {
  const flush = () => new Promise((r) => setTimeout(r, 0));

  test("rejoins with the saved token now and after every reconnect", async () => {
    const { socket, sent } = fakeSocket({ answer: () => seat });
    const onSeat = jest.fn();
    stayInRoom(socket, saved, { onSeat, onLost: jest.fn() });
    await flush();
    socket.fire("connect"); // a reconnect after a network blip
    await flush();
    expect(sent.map((s) => s.payload.rejoinToken)).toEqual(["t1", "t1"]);
    expect(onSeat).toHaveBeenCalledTimes(2);
  });

  test("waits for the first connection when not yet connected", async () => {
    const { socket, sent } = fakeSocket({ connected: false, answer: () => seat });
    stayInRoom(socket, saved, { onSeat: jest.fn(), onLost: jest.fn() });
    expect(sent).toEqual([]);
    socket.fire("connect");
    await flush();
    expect(sent).toHaveLength(1);
  });

  test("reports a lost seat (room gone) but not a temporary outage", async () => {
    const onLost = jest.fn();
    const gone = fakeSocket({ answer: () => ({ success: false, error: "Room not found" }) });
    stayInRoom(gone.socket, saved, { onSeat: jest.fn(), onLost });
    await flush();
    expect(onLost).toHaveBeenCalledWith("Room not found");

    const silent = fakeSocket({ answer: () => ({ success: false, error: UNREACHABLE }) });
    const onLost2 = jest.fn();
    stayInRoom(silent.socket, saved, { onSeat: jest.fn(), onLost: onLost2 });
    await flush();
    expect(onLost2).not.toHaveBeenCalled();
  });

  test("stops listening when disposed", async () => {
    const { socket, sent } = fakeSocket({ answer: () => seat });
    const stop = stayInRoom(socket, saved, { onSeat: jest.fn(), onLost: jest.fn() });
    await flush();
    stop();
    socket.fire("connect");
    await flush();
    expect(sent).toHaveLength(1);
  });
});

describe("formIsComplete", () => {
  test.each([
    [{ mode: "create", username: "al", roomCode: "" }, true],
    [{ mode: "create", username: " a ", roomCode: "" }, false],
    [{ mode: null, username: "alice", roomCode: "" }, false],
    [{ mode: "join", username: "alice", roomCode: "abc123" }, true],
    [{ mode: "join", username: "alice", roomCode: "ABCD" }, false],
    [{ mode: "join", username: "alice", roomCode: "ABC1234" }, false],
  ])("%p → %p", (form, ok) => {
    expect(formIsComplete(form)).toBe(ok);
  });
});
