import { reconcileIds } from "../../src/lib/reconcile.js";
import { seatStore } from "../../src/lib/session.js";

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
  const seat = { roomCode: "ABC123", playerId: "p1", rejoinToken: "t1", players: [], isGameStarted: false };

  test("round-trips the seat and the name, and nothing else", () => {
    const s = seatStore(memory());
    s.save(seat, "alice");
    expect(s.load()).toEqual({ roomCode: "ABC123", playerId: "p1", rejoinToken: "t1", username: "alice" });
  });
  test("is empty before saving and after clearing", () => {
    const s = seatStore(memory());
    expect(s.load()).toBeNull();
    s.save(seat, "alice");
    s.clear();
    expect(s.load()).toBeNull();
  });
  test.each(["not json", "null", "{}", JSON.stringify({ roomCode: "ABC123" })])(
    "treats corrupt storage %p as no seat",
    (raw) => {
      const store = memory();
      store.setItem("fruitNinja.seat", raw);
      expect(seatStore(store).load()).toBeNull();
    },
  );
});
