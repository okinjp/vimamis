// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { completeAuth } from "./auth";
import { readJson, sendJson, startMockServer, type MockServer } from "./mockServer";

const mastodonAccount = {
  id: "a1",
  display_name: "Auth User",
  username: "auth",
  acct: "auth",
  avatar: "",
  note: "",
};

describe("authentication callbacks", () => {
  const servers: MockServer[] = [];
  afterEach(async () => {
    sessionStorage.clear();
    await Promise.all(servers.splice(0).map((server) => server.close()));
  });

  it("exchanges a Mastodon code only with matching state", async () => {
    const server = await startMockServer(async (request, response) => {
      if (request.url === "/oauth/token") {
        const body = await readJson(request);
        expect(body.code).toBe("code-1");
        expect(body.code_verifier).toBe("verifier");
        sendJson(response, { access_token: "access-1" });
        return;
      }
      if (request.url === "/api/v1/accounts/verify_credentials") {
        expect(request.headers.authorization).toBe("Bearer access-1");
        sendJson(response, mastodonAccount);
        return;
      }
      sendJson(response, { error: "not found" }, 404);
    });
    servers.push(server);
    sessionStorage.setItem("vimamis.pending-auth.v1", JSON.stringify({
      kind: "mastodon",
      origin: server.origin,
      state: "state-1",
      verifier: "verifier",
      clientId: "client",
      clientSecret: "secret",
    }));

    const account = await completeAuth(new URL("http://localhost/auth/callback?state=state-1&code=code-1"));
    expect(account).toMatchObject({
      key: `${server.origin}:a1`,
      kind: "mastodon",
      accessToken: "access-1",
    });
    expect(sessionStorage.getItem("vimamis.pending-auth.v1")).toBeNull();
  });

  it("completes a Misskey MiAuth callback by checking the session", async () => {
    const server = await startMockServer(async (request, response) => {
      if (request.url === "/api/miauth/session-1/check") {
        sendJson(response, { ok: true, token: "miauth-token" });
        return;
      }
      if (request.url === "/api/i") {
        const body = await readJson(request);
        expect(body.i).toBe("miauth-token");
        sendJson(response, {
          id: "m1",
          username: "misskey-user",
          name: "Misskey User",
          avatarUrl: null,
          host: null,
        });
        return;
      }
      sendJson(response, { error: "not found" }, 404);
    });
    servers.push(server);
    sessionStorage.setItem("vimamis.pending-auth.v1", JSON.stringify({
      kind: "misskey",
      origin: server.origin,
      state: "not-used",
      sessionId: "session-1",
    }));

    const account = await completeAuth(new URL("http://localhost/auth/callback"));
    expect(account).toMatchObject({ kind: "misskey", accessToken: "miauth-token" });
  });
});
