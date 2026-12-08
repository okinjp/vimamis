import { afterEach, describe, expect, it } from "vitest";
import { createMastodonAdapter } from "./mastodonApi";
import { createMisskeyAdapter } from "./misskeyApi";
import { readJson, sendJson, startMockServer, type MockServer } from "./mockServer";

const rawMastodonAccount = {
  id: "42",
  display_name: "Mock Alice",
  username: "alice",
  acct: "alice",
  avatar: "https://example.test/avatar.png",
  note: "",
};

const rawMastodonStatus = {
  id: "100",
  created_at: "2026-01-01T00:00:00.000Z",
  content: "<p>Hello from mock</p>",
  url: "https://example.test/@alice/100",
  account: rawMastodonAccount,
  reblogs_count: 1,
  favourites_count: 2,
  replies_count: 3,
  in_reply_to_id: null,
  reblog: null,
};

const rawMisskeyUser = {
  id: "m42",
  username: "bob",
  name: "Mock Bob",
  avatarUrl: "https://example.test/bob.png",
  host: null,
};

const rawMisskeyNote = {
  id: "note-100",
  createdAt: "2026-01-01T00:00:00.000Z",
  text: "Hello from Misskey",
  visibility: "public",
  user: rawMisskeyUser,
  repliesCount: 0,
  renoteCount: 0,
  reactions: { "👍": 2 },
  myReaction: null,
  files: [],
  replyId: null,
  renote: null,
};

describe("HTTP adapter contracts", () => {
  const servers: MockServer[] = [];
  afterEach(async () => {
    await Promise.all(servers.splice(0).map((server) => server.close()));
  });

  it("uses Mastodon pagination, auth, and status creation contracts", async () => {
    const requests: string[] = [];
    const server = await startMockServer(async (request, response) => {
      requests.push(`${request.method} ${request.url}`);
      if (request.headers.authorization !== "Bearer test-token" && request.url === "/api/v1/statuses") {
        sendJson(response, { error: "missing token" }, 401);
        return;
      }
      if (request.url === "/api/v1/timelines/public?limit=20") {
        sendJson(response, [rawMastodonStatus], 200, {
          Link: `<${server.origin}/api/v1/timelines/public?max_id=100>; rel="next"`,
        });
        return;
      }
      if (request.url === "/api/v1/timelines/public?max_id=100") {
        sendJson(response, [{ ...rawMastodonStatus, id: "99" }]);
        return;
      }
      if (request.url === "/api/v1/statuses") {
        const body = await readJson(request);
        expect(body.status).toBe("created over HTTP");
        sendJson(response, rawMastodonStatus);
        return;
      }
      if (request.url === "/api/v1/statuses/100/emoji_reactions/%F0%9F%91%8D") {
        sendJson(response, { error: "not found" }, 404);
        return;
      }
      if (request.url === "/api/v1/pleroma/statuses/100/reactions/%F0%9F%91%8D") {
        response.writeHead(204);
        response.end();
        return;
      }
      if (request.url === "/api/v1/statuses/100") {
        sendJson(response, rawMastodonStatus);
        return;
      }
      sendJson(response, { error: "not found" }, 404);
    });
    servers.push(server);

    const adapter = createMastodonAdapter(server.origin, fetch, "test-token");
    const first = await adapter.getPublicTimeline();
    expect(first.items[0].content).toContain("Hello");
    expect(first.next).toBe(`${server.origin}/api/v1/timelines/public?max_id=100`);
    const second = await adapter.getNextPage(first.next!);
    expect(second.items[0].id).toBe("99");
    await adapter.createStatus({ status: "created over HTTP", visibility: "public" });
    await adapter.react("100", "👍", true);
    expect(requests).toContain("POST /api/v1/statuses");
    expect(requests).toContain("PUT /api/v1/pleroma/statuses/100/reactions/%F0%9F%91%8D");
  });

  it("uses Misskey token bodies, pagination cursors, posting, and reactions", async () => {
    const server = await startMockServer(async (request, response) => {
      const body = await readJson(request);
      expect(body.i).toBe("misskey-token");
      if (request.url === "/api/notes/global-timeline") {
        sendJson(response, body.untilId ? [{ ...rawMisskeyNote, id: "note-99" }] : [rawMisskeyNote]);
        return;
      }
      if (request.url === "/api/notes/create") {
        expect(body.visibility).toBe("home");
        sendJson(response, { createdNote: rawMisskeyNote });
        return;
      }
      if (request.url === "/api/notes/reactions/create") {
        expect(body.noteId).toBe("note-100");
        expect(body.reaction).toBe("👍");
        sendJson(response, {});
        return;
      }
      if (request.url === "/api/notes/show") {
        sendJson(response, { ...rawMisskeyNote, reactions: { "👍": 3 }, myReaction: "👍" });
        return;
      }
      sendJson(response, { error: "not found" }, 404);
    });
    servers.push(server);

    const adapter = createMisskeyAdapter(server.origin, "misskey-token");
    const first = await adapter.getPublicTimeline();
    expect(first.items[0].account.acct).toBe(`bob@127.0.0.1:${new URL(server.origin).port}`);
    const second = await adapter.getNextPage(first.next!);
    expect(second.items[0].id).toBe("note-99");
    await adapter.createStatus({ status: "hi", visibility: "unlisted" });
    const reacted = await adapter.react("note-100", "👍", true);
    expect(reacted.reactions[0]).toMatchObject({ name: "👍", count: 3, me: true });
  });
});
