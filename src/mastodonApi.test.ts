import { describe, expect, it, vi } from "vitest";
import { createMastodonAdapter } from "./mastodonApi";

describe("createMastodonAdapter", () => {
  it("loads and maps a public timeline", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify([{
          id: "1",
          created_at: "2026-01-01T00:00:00.000Z",
          content: "<p>Hello</p>",
          url: null,
          account: {
            id: "account-1",
            display_name: "Alice",
            username: "alice",
            acct: "alice@example.test",
            avatar: "https://example.test/avatar.png",
          },
          reblogs_count: 2,
          favourites_count: 3,
          replies_count: 4,
        }]),
        { headers: { Link: '<https://example.test/next>; rel="next"' } },
      ),
    );

    const page = await createMastodonAdapter("example.test", fetcher).getPublicTimeline();

    expect(fetcher).toHaveBeenCalledWith(
      "https://example.test/api/v1/timelines/public?limit=20",
      { headers: { Accept: "application/json" } },
    );
    expect(page.items[0].account.acct).toBe("alice@example.test");
    expect(page.next).toBe("https://example.test/next");
  });

  it("rejects an origin containing credentials or a path", () => {
    expect(() => createMastodonAdapter("https://user:pass@example.test")).toThrow();
    expect(() => createMastodonAdapter("https://example.test/path")).toThrow();
  });
});
