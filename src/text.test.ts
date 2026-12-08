// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { htmlToText, mergeById, sanitizeHtml } from "./text";

describe("safe content helpers", () => {
  it("removes unsafe markup and keeps safe links and emoji", () => {
    const result = sanitizeHtml(
      '<p>Hello <script>alert(1)</script><a href="javascript:alert(2)" onclick="alert(3)">bad</a>' +
      '<img src="https://example.test/emoji.png" alt=":wave:" onerror="alert(4)"> </p>',
    );
    expect(result).not.toContain("script");
    expect(result).not.toContain("javascript:");
    expect(result).not.toContain("onclick");
    expect(result).not.toContain("onerror");
    expect(result).toContain("https://example.test/emoji.png");
    expect(result).toContain(":wave:");
  });

  it("converts server HTML to editable text and merges updates by id", () => {
    expect(htmlToText("<p>Hello <strong>world</strong></p>")).toBe("Hello world");
    expect(mergeById([{ id: "1" }, { id: "2" }], [{ id: "2" }])).toHaveLength(2);
  });
});
