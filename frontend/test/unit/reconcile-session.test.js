import { reconcileIds } from "../../src/lib/reconcile.js";
import { REMEMBER_MS, seatStore } from "../../src/lib/session.js";

describe("reconcileIds", () => {
  test("splits ids into added, kept and removed", () => {
    expect(reconcileIds(["a", "b"], ["b", "c"])).toEqual({ added: ["c"], kept: ["b"], removed: ["a"] });
  });
  test("an unchanged frame creates and destroys nothing", () => {
    expect(reconcileIds(["a", "b"], ["a", "b"])).toEqual({ added: [], kept: ["a", "b"], removed: [] });
  });
});

describe("seatStore", () => {
  const memory = () => {
    const m = new Map();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
  };
  const seat = (roomCode, token = "t-" + roomCode) =>
    ({ roomCode, playerId: "p1", rejoinToken: token, players: [], isGameStarted: false });
  let tab, browser, clock, store;
  beforeEach(() => {
    tab = memory();
    browser = memory();
    clock = 1000;
    store = seatStore(tab, browser, () => clock);
  });

  test("the tab's seat round-trips with the name, and nothing else", () => {
    store.save(seat("ABC123"), "alice");
    expect(store.load()).toEqual({ roomCode: "ABC123", playerId: "p1", rejoinToken: "t-ABC123", username: "alice" });
  });

  test("a new tab in the same browser has no seat but can find the remembered one", () => {
    store.save(seat("ABC123"), "alice");
    const otherTab = seatStore(memory(), browser, () => clock);
    expect(otherTab.load()).toBeNull();
    expect(otherTab.find("abc123")).toMatchObject({ roomCode: "ABC123", rejoinToken: "t-ABC123" });
  });

  test("lists remembered seats newest first, one per room", () => {
    store.save(seat("AAAAAA"), "a");
    clock += 10;
    store.save(seat("BBBBBB"), "b");
    clock += 10;
    store.save(seat("AAAAAA", "newer"), "a");
    expect(store.remembered().map((s) => [s.roomCode, s.rejoinToken])).toEqual([["AAAAAA", "newer"], ["BBBBBB", "t-BBBBBB"]]);
  });

  test("lists newest first even when another tab wrote the list in a different order", () => {
    const entry = (roomCode, savedAt) => ({ roomCode, playerId: "p", rejoinToken: "t", username: "u", savedAt });
    browser.setItem("fruitNinja.seats", JSON.stringify([entry("OLDEST", 1), entry("NEWEST", 900), entry("MIDDLE", 500)]));
    expect(store.remembered().map((s) => s.roomCode)).toEqual(["NEWEST", "MIDDLE", "OLDEST"]);
  });

  test("remembers at most ten rooms, dropping the oldest", () => {
    for (let i = 0; i < 12; i++) {
      clock += 1;
      store.save(seat(`ROOM${String(i).padStart(2, "0")}`), "u");
    }
    const rooms = store.remembered().map((s) => s.roomCode);
    expect(rooms).toHaveLength(10);
    expect(rooms[0]).toBe("ROOM11");
    expect(rooms).not.toContain("ROOM00");
    expect(rooms).not.toContain("ROOM01");
  });

  test("forgetting one room keeps the others, even when this tab holds no seat", () => {
    store.save(seat("AAAAAA"), "a");
    store.save(seat("BBBBBB"), "b");
    const otherTab = seatStore(memory(), browser, () => clock);
    otherTab.forget("AAAAAA");
    expect(otherTab.remembered().map((s) => s.roomCode)).toEqual(["BBBBBB"]);
  });

  test("remembers a seat for most of a day", () => {
    store.save(seat("ABC123"), "alice");
    clock += 23 * 60 * 60 * 1000;
    expect(store.find("ABC123")).not.toBeNull();
  });

  test("forgets seats after a day", () => {
    store.save(seat("ABC123"), "alice");
    clock += REMEMBER_MS;
    expect(store.remembered()).toEqual([]);
    expect(store.find("ABC123")).toBeNull();
  });

  test("forget drops the room from the browser and, if it is this tab's, from the tab", () => {
    store.save(seat("AAAAAA"), "a");
    store.save(seat("BBBBBB"), "b");
    store.forget("AAAAAA");
    expect(store.load()?.roomCode).toBe("BBBBBB");
    store.forget("BBBBBB");
    expect(store.load()).toBeNull();
    expect(store.remembered()).toEqual([]);
  });

  test.each([
    "not json",
    "null",
    "{}",
    "[1, {}]",
    JSON.stringify({ roomCode: "ABC123" }),
    JSON.stringify([{ savedAt: 1000 }]), // dated, but not a seat
    JSON.stringify([{ roomCode: "ABC123", playerId: "p", rejoinToken: "t", username: "u" }]), // a seat with no date
  ])(
    "treats corrupt storage %p as no seat",
    (raw) => {
      tab.setItem("fruitNinja.seat", raw);
      browser.setItem("fruitNinja.seats", raw);
      expect(store.load()).toBeNull();
      expect(store.remembered()).toEqual([]);
    },
  );
});
