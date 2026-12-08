import { describe, expect, it } from "vitest";
import { ApiError } from "./errors";
import { fetchJson, normalizeOrigin, validateNextUrl } from "./http";

describe("HTTP boundary helpers", () => {
  it("accepts origins and rejects embedded credentials and paths", () => {
    expect(normalizeOrigin("example.test")).toBe("https://example.test");
    expect(normalizeOrigin("http://127.0.0.1:3000")).toBe("http://127.0.0.1:3000");
    expect(() => normalizeOrigin("http://example.test")).toThrow(ApiError);
    expect(() => normalizeOrigin("https://user:pass@example.test")).toThrow(ApiError);
    expect(() => normalizeOrigin("https://example.test/path")).toThrow(ApiError);
  });

  it("handles empty successful API responses", async () => {
    const fetcher = async () => new Response(null, { status: 204 });
    const result = await fetchJson<void>(fetcher, "https://example.test/action", {}, "action");
    expect(result.data).toBeUndefined();
  });

  it("does not follow pagination to another server or endpoint", () => {
    expect(() => validateNextUrl(
      "https://other.test/api/v1/timelines/public?max_id=1",
      "https://example.test",
      "/api/v1/timelines/public",
    )).toThrow(ApiError);
  });
});
