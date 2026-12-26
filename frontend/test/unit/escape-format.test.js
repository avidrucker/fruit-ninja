import { escapeHtml } from "../../src/lib/escape.js";
import { formatTime } from "../../src/lib/format.js";

describe("escapeHtml", () => {
  test("neutralises every HTML-significant character", () => {
    expect(escapeHtml(`<img src=x onerror="alert('x')">&`)).toBe(
      "&lt;img src=x onerror=&quot;alert(&#39;x&#39;)&quot;&gt;&amp;",
    );
  });
  test("leaves ordinary text and emoji alone, and stringifies numbers", () => {
    expect(escapeHtml("Ninja 🍉")).toBe("Ninja 🍉");
    expect(escapeHtml(42)).toBe("42");
  });
});

describe("formatTime", () => {
  test.each([
    [120000, "2:00"],
    [61000, "1:01"],
    [59001, "1:00"], // rounds up, so the clock never shows 0:00 early
    [500, "0:01"],
    [0, "0:00"],
    [-5000, "0:00"],
  ])("%p ms → %p", (ms, text) => {
    expect(formatTime(ms)).toBe(text);
  });
});
