import { UNREACHABLE } from "../../src/lib/room-client.js";
import { rejoinLabel, rejoinSeat, roomCodeFromUrl, seatIsGone, submitForm } from "../../src/lib/lobby.js";
import { seatStore } from "../../src/lib/session.js";
import { fakeSocket, memoryStore, seatAck } from "../support/fakes.js";

const IN_PROGRESS = "This game is in progress. You can join when the round ends";
let seats;
beforeEach(() => {
  seats = seatStore(memoryStore(), memoryStore());
});
const holdSeat = (code, username = "bob") => seats.save(seatAck(code), username);

describe("submitForm: joining", () => {
  test("takes back a seat this browser holds in that room, keeping the name it had there", async () => {
    holdSeat("ABC123", "bob");
    const { socket, sent } = fakeSocket({ answer: () => seatAck("ABC123") });
    const result = await submitForm(socket, seats, { mode: "join", username: "robert", roomCode: " abc123 " });
    expect(result).toEqual({ ok: true });
    expect(sent[0].payload).toEqual({ roomCode: "ABC123", username: "robert", rejoinToken: "t-ABC123" });
    expect(seats.load()).toMatchObject({ roomCode: "ABC123", username: "bob" });
  });

  test("joins as a newcomer, with no token, when this browser holds no seat there", async () => {
    holdSeat("ZZZ999");
    const { socket, sent } = fakeSocket({ answer: () => seatAck("ABC123") });
    await submitForm(socket, seats, { mode: "join", username: "carol", roomCode: "ABC123" });
    expect(sent[0].payload.rejoinToken).toBeUndefined();
    expect(seats.load()).toMatchObject({ roomCode: "ABC123", username: "carol" });
  });

  test.each([
    ["room-not-found", "Room not found"],
    ["game-in-progress", IN_PROGRESS],
  ])("forgets a held seat the server says is gone (%s)", async (code, error) => {
    holdSeat("ABC123");
    const { socket } = fakeSocket({ answer: () => ({ success: false, code, error }) });
    const result = await submitForm(socket, seats, { mode: "join", username: "bob", roomCode: "ABC123" });
    expect(result).toEqual({ ok: false, message: error, forgot: true });
    expect(seats.find("ABC123")).toBeNull();
  });

  test("keeps a held seat through a temporary failure (server unreachable)", async () => {
    holdSeat("ABC123");
    const { socket } = fakeSocket({ answer: () => ({ success: false, code: "unreachable", error: UNREACHABLE }) });
    const result = await submitForm(socket, seats, { mode: "join", username: "bob", roomCode: "ABC123" });
    expect(result).toEqual({ ok: false, message: UNREACHABLE, forgot: false });
    expect(seats.find("ABC123")).not.toBeNull();
  });

  test("a newcomer's refusal forgets nothing", async () => {
    holdSeat("ZZZ999");
    const { socket } = fakeSocket({ answer: () => ({ success: false, code: "room-not-found", error: "Room not found" }) });
    const result = await submitForm(socket, seats, { mode: "join", username: "bob", roomCode: "ABC123" });
    expect(result.forgot).toBe(false);
    expect(seats.find("ZZZ999")).not.toBeNull();
  });
});

describe("submitForm: creating", () => {
  test("never sends a token, even if the code field holds a remembered room", async () => {
    holdSeat("ABC123");
    const { socket, sent } = fakeSocket({ answer: () => seatAck("NEW111") });
    await submitForm(socket, seats, { mode: "create", username: " dan ", roomCode: "ABC123" });
    expect(sent).toEqual([expect.objectContaining({ event: "create_room", payload: { username: "dan" } })]);
    expect(seats.load()).toMatchObject({ roomCode: "NEW111", username: "dan" });
  });
});

describe("rejoinSeat", () => {
  const seat = { roomCode: "ABC123", playerId: "p1", rejoinToken: "t-ABC123", username: "bob" };
  beforeEach(() => holdSeat("ABC123"));

  test("sends the seat's token and saves the seat for the game page", async () => {
    const { socket, sent } = fakeSocket({ answer: () => seatAck("ABC123") });
    expect(await rejoinSeat(socket, seats, seat)).toEqual({ ok: true });
    expect(sent[0].payload).toEqual({ roomCode: "ABC123", username: "bob", rejoinToken: "t-ABC123" });
    expect(seats.load()?.roomCode).toBe("ABC123");
  });

  test("a closed room is explained and forgotten", async () => {
    const { socket } = fakeSocket({ answer: () => ({ success: false, code: "room-not-found", error: "Room not found" }) });
    expect(await rejoinSeat(socket, seats, seat)).toEqual({ ok: false, forgot: true, message: "Room ABC123 is closed" });
    expect(seats.remembered()).toEqual([]);
  });

  test("an expired seat mid-game is explained and forgotten", async () => {
    const { socket } = fakeSocket({ answer: () => ({ success: false, code: "game-in-progress", error: IN_PROGRESS }) });
    const result = await rejoinSeat(socket, seats, seat);
    expect(result).toEqual({ ok: false, forgot: true, message: `Your seat in ABC123 has expired. ${IN_PROGRESS}.` });
  });

  test("an unreachable server keeps the seat for another try", async () => {
    const { socket } = fakeSocket({ answer: () => ({ success: false, code: "unreachable", error: UNREACHABLE }) });
    expect(await rejoinSeat(socket, seats, seat)).toEqual({ ok: false, forgot: false, message: UNREACHABLE });
    expect(seats.remembered()).toHaveLength(1);
  });
});

describe("small helpers", () => {
  test.each([
    ["room-not-found", true],
    ["game-in-progress", true],
    ["unreachable", false],
    ["invalid-name", false],
    ["not-in-room", false],
  ])("seatIsGone(%p) is %p", (code, gone) => {
    expect(seatIsGone(code)).toBe(gone);
  });
  test("rejoinLabel names the room and the player", () => {
    expect(rejoinLabel({ roomCode: "ABC123", username: "bob", playerId: "p", rejoinToken: "t" })).toBe("Rejoin ABC123 as bob");
  });
  test.each([["?roomCode=abc123", "ABC123"], ["?roomCode=%20xy12zq%20", "XY12ZQ"], ["", null], ["?other=1", null]])(
    "roomCodeFromUrl(%p) is %p",
    (search, code) => {
      expect(roomCodeFromUrl(search)).toBe(code);
    },
  );
});
