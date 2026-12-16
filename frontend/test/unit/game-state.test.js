import { effects, initialState, leaveOutcome, reduce, view } from "../../src/lib/game-state.js";

const ME = "me";
const p = (id, isOwner = false, score = 0) => ({ id, username: id, isOwner, score });
const seat = (over = {}) => ({ roomCode: "ABC123", playerId: ME, rejoinToken: "t", players: [p(ME, true), p("bob")], isGameStarted: false, ...over });
/** Runs events from the initial state; returns the final state and every effect on the way. */
function run(...events) {
  let s = initialState(ME);
  const fx = [];
  for (const e of events) {
    const next = reduce(s, e);
    fx.push(...effects(s, next));
    s = next;
  }
  return { s, fx, v: view(s), types: fx.map((f) => f.type) };
}
const started = { type: "started", endTime: 1000 };
const ended = { type: "ended", leaderboard: [p("bob", false, 9), p(ME, true, 4)] };
/** The end-of-round message for a room where `ownerId` owns it, so fixtures never contradict the roster. */
const endedOwnedBy = (ownerId) => ({ type: "ended", leaderboard: [p("bob", ownerId === "bob", 9), p(ME, ownerId === ME, 4)] });

describe("before the server answers", () => {
  test("shows an empty lobby: no roster, no scores, no dialog, no timer", () => {
    const v = view(initialState(ME));
    expect(v).toMatchObject({ showWaitingRoom: true, showGameUI: false, rendererRunning: false, modal: null, endTime: null, score: 0 });
    expect(v.roster).toEqual([]);
    expect(v.leaderboardHtml).toBe("");
  });
});

describe("what each phase shows", () => {
  test.each([
    // phase reached by these events → waiting room, game area, renderer
    ["lobby", [{ type: "seat", seat: seat() }], [true, false, false]],
    ["playing", [{ type: "seat", seat: seat() }, started], [false, true, true]],
    ["over", [{ type: "seat", seat: seat() }, started, ended], [false, true, false]],
    ["moved", [{ type: "seat", seat: seat() }, { type: "moved" }], [false, false, false]],
    ["gone", [{ type: "seat", seat: seat() }, { type: "left" }], [false, false, false]],
  ])("%s", (phase, events, [waiting, gameUI, renderer]) => {
    const { s, v } = run(...events);
    expect(s.phase).toBe(phase);
    expect([v.showWaitingRoom, v.showGameUI, v.rendererRunning]).toEqual([waiting, gameUI, renderer]);
  });
});

describe("joining", () => {
  test("shows the lobby once the seat is confirmed, with this player marked", () => {
    const { s, v } = run({ type: "seat", seat: seat() });
    expect(s.phase).toBe("lobby");
    expect(v.showWaitingRoom).toBe(true);
    expect(v.showGameUI).toBe(false);
    expect(v.roster).toEqual([{ name: ME, isOwner: true, isMe: true }, { name: "bob", isOwner: false, isMe: false }]);
  });

  test("a seat in a running game goes straight into play and starts the renderer once", () => {
    const { s, types } = run({ type: "seat", seat: seat({ isGameStarted: true, endTime: 500 }) }, { type: "seat", seat: seat({ isGameStarted: true, endTime: 500 }) });
    expect(s.phase).toBe("playing");
    expect(types.filter((t) => t === "startRenderer")).toHaveLength(1);
  });

  test("a reconnect during the game-over screen keeps the screen", () => {
    const { s } = run({ type: "seat", seat: seat() }, started, ended, { type: "seat", seat: seat() });
    expect(s.phase).toBe("over");
  });
});

describe("owner controls follow the server's roster", () => {
  test("a non-owner has no Start or Close, and no restart on the game-over screen", () => {
    const { v } = run({ type: "seat", seat: seat({ players: [p("bob", true), p(ME)] }) }, started, endedOwnedBy("bob"));
    expect(v.isOwner).toBe(false);
    expect(v.modal?.html).not.toContain("restart-btn");
  });

  test("becoming owner on the game-over screen adds the owner buttons there at once", () => {
    const { v } = run(
      { type: "seat", seat: seat({ players: [p("bob", true), p(ME)] }) },
      started,
      endedOwnedBy("bob"),
      { type: "players", players: [p(ME, true)] }, // bob left; ownership passed to me
    );
    expect(v.modal?.html).toContain("restart-btn");
    expect(v.modal?.html).toContain("close-room-btn");
  });
});

describe("rounds", () => {
  test("starting a round closes the game-over screen for every player, owner or not", () => {
    for (const players of [[p(ME, true)], [p("bob", true), p(ME)]]) {
      const { v } = run({ type: "seat", seat: seat({ players }) }, started, ended, { ...started, endTime: 2000 });
      expect(v.modal).toBeNull();
      expect(v.showGameUI).toBe(true);
    }
  });

  test("each round starts at score 0 and runs the renderer once; the end stops it", () => {
    const { types, s } = run(
      { type: "seat", seat: seat() }, started, { type: "score", playerId: ME, total: 7 }, ended, { ...started, endTime: 2000 },
    );
    expect(s.score).toBe(0);
    expect(types).toEqual(["startRenderer", "scoreChanged", "stopRenderer", "startRenderer", "scoreChanged"]);
  });

  test("a reconnect mid-round keeps the score and the running renderer", () => {
    const running = seat({ isGameStarted: true, endTime: 1000 });
    const { s, types } = run({ type: "seat", seat: seat() }, started, { type: "score", playerId: ME, total: 12 }, { type: "seat", seat: running });
    expect(s.score).toBe(12);
    expect(types.filter((t) => t === "startRenderer")).toHaveLength(1);
  });

  test("shows the room's live leaderboard, marking this player", () => {
    const { v } = run({ type: "seat", seat: seat() }, started, { type: "leaderboard", leaderboard: [p("bob", false, 9), p(ME, true, 4)] });
    expect(v.leaderboardHtml).toContain(">bob<");
    expect(v.leaderboardHtml.match(/current-player/g)).toHaveLength(1);
  });

  test("only this player's score updates count", () => {
    const { s } = run({ type: "seat", seat: seat() }, started, { type: "score", playerId: "bob", total: 50 });
    expect(s.score).toBe(0);
  });

  test("the timer runs only while playing, and leaving then asks for confirmation", () => {
    const playing = run({ type: "seat", seat: seat() }, started).v;
    expect(playing.endTime).toBe(1000);
    expect(playing.confirmLeave).toBe(true);
    const over = run({ type: "seat", seat: seat() }, started, ended).v;
    expect(over.endTime).toBeNull();
    expect(over.confirmLeave).toBe(false);
  });

  test("the game-over screen ranks the final scores and names this player", () => {
    const { v } = run({ type: "seat", seat: seat() }, started, ended);
    expect(v.modal?.kind).toBe("over");
    const finalScores = v.modal?.html.split("Final Scores")[1] ?? "";
    expect(finalScores.indexOf(">bob<")).toBeGreaterThan(-1);
    expect(finalScores.indexOf(">bob<")).toBeLessThan(finalScores.indexOf(`>${ME}<`));
    expect(finalScores.match(/class="leaderboard-item[^"]*current-player/g)).toHaveLength(1);
  });
});

describe("leaving the page for good", () => {
  test.each([
    [{ type: "closed", reason: "The owner closed the room" }, "The owner closed the room. Returning to the lobby…", "info"],
    [{ type: "lost", reason: "Room not found" }, "Room not found. Returning to the lobby…", "error"],
    [{ type: "left" }, "You left the room. Returning to the lobby…", "info"],
  ])("%p mid-game: stop drawing and rejoining, forget the seat, say why, go back", (event, message, tone) => {
    const { fx, s } = run({ type: "seat", seat: seat() }, started, event);
    expect(s.phase).toBe("gone");
    expect(fx.slice(1)).toEqual([
      { type: "stopRenderer" },
      { type: "stopRejoining" },
      { type: "forgetSeat" },
      { type: "toast", message, tone },
      { type: "navigate", to: "./landing.html", afterMs: 2000 },
    ]);
  });

  test("once gone, later messages change nothing and repeat no effects", () => {
    const first = run({ type: "seat", seat: seat() }, { type: "left" });
    const later = run({ type: "seat", seat: seat() }, { type: "left" }, started, { type: "closed", reason: "x" });
    expect(later.fx).toEqual(first.fx);
    expect(later.s).toEqual(first.s);
  });
});

describe("another tab took the seat", () => {
  test("shows the notice, stops drawing and rejoining, but keeps the seat for 'Play here instead'", () => {
    const { v, types } = run({ type: "seat", seat: seat() }, started, { type: "moved" });
    expect(v.modal?.kind).toBe("moved");
    expect(v.modal?.html).toContain("take-back-btn");
    expect(types).toEqual(["startRenderer", "stopRenderer", "stopRejoining"]);
  });

  test("nothing afterwards (a new round, a roster) brings this page back", () => {
    const { v } = run({ type: "seat", seat: seat() }, { type: "moved" }, started, { type: "players", players: [] });
    expect(v.modal?.kind).toBe("moved");
    expect(v.rendererRunning).toBe(false);
  });
});

describe("leaveOutcome", () => {
  test("left on success, and when the server says we are already out", () => {
    expect(leaveOutcome({ success: true })).toEqual({ type: "left" });
    expect(leaveOutcome({ success: false, code: "not-in-room", error: "You are not in a room" })).toEqual({ type: "left" });
  });
  test("other errors are shown, not treated as leaving", () => {
    expect(leaveOutcome({ success: false, code: "unreachable", error: "boom" })).toEqual({ type: "error", message: "boom" });
  });
  test("decides on the code, not the wording", () => {
    expect(leaveOutcome({ success: false, code: "unreachable", error: "You are not in a room" })).toEqual({
      type: "error",
      message: "You are not in a room",
    });
  });
});
