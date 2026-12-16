import { amOwner, gameOverHtml, leaderboardHtml, podiumHtml } from "../../src/lib/views.js";

const p = (id, username, score = 0, isOwner = false) => ({ id, username, score, isOwner });
const evil = p("x", '<img src=x onerror="alert(1)">', 3);

describe("leaderboardHtml", () => {
  test("escapes names so another player cannot run script in your page", () => {
    const html = leaderboardHtml([evil], "me");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  });
  test("marks the current player by id, not by name, so two players called Sam are told apart", () => {
    const html = leaderboardHtml([p("1", "Sam", 5), p("2", "Sam", 3)], "2");
    const rows = html.split("</div>").filter((r) => r.includes("leaderboard-item"));
    expect(rows[0]).not.toContain("current-player");
    expect(rows[1]).toContain("current-player");
  });
  test("ranks in the given order", () => {
    expect(leaderboardHtml([p("1", "a"), p("2", "b")], "x").match(/#\d/g)).toEqual(["#1", "#2"]);
  });
});

describe("podiumHtml", () => {
  test("renders an empty leaderboard without throwing", () => {
    expect(podiumHtml([])).toBe('<div class="podium"></div>');
  });
  test("shows second, first, third from left to right", () => {
    const html = podiumHtml([p("1", "gold"), p("2", "silver"), p("3", "bronze")]);
    expect(html.indexOf("silver")).toBeLessThan(html.indexOf("gold"));
    expect(html.indexOf("gold")).toBeLessThan(html.indexOf("bronze"));
  });
  test("escapes names", () => {
    expect(podiumHtml([evil])).not.toContain("<img");
  });
});

describe("gameOverHtml", () => {
  test("only the owner gets the restart and close buttons", () => {
    expect(gameOverHtml([p("1", "a")], "1", true)).toContain("restart-btn");
    expect(gameOverHtml([p("1", "a")], "1", true)).toContain("close-room-btn");
    expect(gameOverHtml([p("1", "a")], "1", false)).not.toContain("restart-btn");
    expect(gameOverHtml([p("1", "a")], "1", false)).not.toContain("close-room-btn");
  });
  test("everyone gets a way out of the room", () => {
    expect(gameOverHtml([p("1", "a")], "1", true)).toContain("leave-btn");
    expect(gameOverHtml([p("1", "a")], "1", false)).toContain("leave-btn");
  });
});

describe("amOwner", () => {
  test("follows the server's roster, not what this tab believed earlier", () => {
    expect(amOwner([p("1", "a", 0, false), p("2", "b", 0, true)], "2")).toBe(true);
    expect(amOwner([p("1", "a", 0, true)], "2")).toBe(false);
  });
});
