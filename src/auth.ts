import type { SavedAccount } from "./domain";
import { ApiError } from "./errors";
import { fetchJson, normalizeOrigin } from "./http";
import { createMastodonAdapter } from "./mastodonApi";

const CALLBACK_PATH = "/auth/callback";
const PENDING_KEY = "vimamis.pending-auth.v1";
const REDIRECT_URI = `${window.location.origin}${CALLBACK_PATH}`;
const MASTODON_SCOPES = "read write follow push";
const MISSKEY_PERMISSIONS = [
  "read:account",
  "write:notes",
  "read:notifications",
  "write:reactions",
  "read:drive",
  "write:drive",
  "read:following",
  "write:following",
].join(",");

interface PendingAuth {
  kind: "mastodon" | "misskey";
  origin: string;
  state: string;
  verifier?: string;
  clientId?: string;
  clientSecret?: string;
  sessionId?: string;
}

interface MastodonApp {
  client_id: string;
  client_secret: string;
}

interface TokenResponse {
  access_token: string;
}

interface MiAuthCheck {
  ok: boolean;
  token?: string;
}

function randomToken(size = 32): string {
  const bytes = crypto.getRandomValues(new Uint8Array(size));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function pkceChallenge(verifier: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return btoa(String.fromCharCode(...new Uint8Array(hash)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function hasPendingAuth(): boolean {
  return sessionStorage.getItem(PENDING_KEY) !== null;
}

export function beginOidcFreeAuth(kind: "mastodon" | "misskey", rawOrigin: string): Promise<void> {
  return kind === "mastodon" ? beginMastodonAuth(rawOrigin) : beginMisskeyAuth(rawOrigin);
}

export async function beginMastodonAuth(rawOrigin: string, fetcher: typeof fetch = fetch): Promise<void> {
  const origin = normalizeOrigin(rawOrigin);
  const state = randomToken();
  const verifier = randomToken(48);
  const challenge = await pkceChallenge(verifier);
  const { data: app } = await fetchJson<MastodonApp>(fetcher, `${origin}/api/v1/apps`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_name: "vimamis",
      redirect_uris: REDIRECT_URI,
      scopes: MASTODON_SCOPES,
      website: window.location.origin,
    }),
  }, "OAuth クライアントを登録できませんでした");

  const pending: PendingAuth = {
    kind: "mastodon",
    origin,
    state,
    verifier,
    clientId: app.client_id,
    clientSecret: app.client_secret,
  };
  sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));
  const url = new URL(`${origin}/oauth/authorize`);
  url.search = new URLSearchParams({
    client_id: app.client_id,
    redirect_uri: REDIRECT_URI,
    response_type: "code",
    scope: MASTODON_SCOPES,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  window.location.assign(url);
}

export function beginMisskeyAuth(rawOrigin: string): Promise<void> {
  const origin = normalizeOrigin(rawOrigin);
  const sessionId = randomToken();
  const pending: PendingAuth = {
    kind: "misskey",
    origin,
    state: randomToken(),
    sessionId,
  };
  sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));
  const url = new URL(`${origin}/miauth/${encodeURIComponent(sessionId)}`);
  url.search = new URLSearchParams({
    name: "vimamis",
    callback: `${window.location.origin}${CALLBACK_PATH}`,
    permission: MISSKEY_PERMISSIONS,
  }).toString();
  window.location.assign(url);
  return Promise.resolve();
}

export async function completeAuth(
  callback: URL,
  fetcher: typeof fetch = fetch,
): Promise<SavedAccount | null> {
  const raw = sessionStorage.getItem(PENDING_KEY);
  if (!raw) return null;
  const pending = JSON.parse(raw) as PendingAuth;
  try {
    if (pending.kind === "mastodon") {
      if (callback.searchParams.get("state") !== pending.state) {
        throw new ApiError("認証セッションが一致しません。最初からやり直してください。", "unauthorized");
      }
      const code = callback.searchParams.get("code");
      if (!code || !pending.clientId || !pending.clientSecret || !pending.verifier) {
        throw new ApiError("認証が拒否されたか、認可コードがありません。", "unauthorized");
      }
      const { data: token } = await fetchJson<TokenResponse>(fetcher, `${pending.origin}/oauth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          grant_type: "authorization_code",
          client_id: pending.clientId,
          client_secret: pending.clientSecret,
          redirect_uri: REDIRECT_URI,
          code,
          code_verifier: pending.verifier,
        }),
      }, "アクセストークンを取得できませんでした");
      const adapter = createMastodonAdapter(pending.origin, fetcher, token.access_token);
      const user = await adapter.getCurrentAccount();
      return {
        key: `${pending.origin}:${user.id}`,
        origin: pending.origin,
        kind: "mastodon",
        accessToken: token.access_token,
        user,
        lastActiveAt: new Date().toISOString(),
      };
    }

    if (!pending.sessionId) throw new ApiError("MiAuth セッションが見つかりません。", "unauthorized");
    const { data: check } = await fetchJson<MiAuthCheck>(
      fetcher,
      `${pending.origin}/api/miauth/${encodeURIComponent(pending.sessionId)}/check`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: "{}",
      },
      "MiAuth の認可を確認できませんでした",
    );
    if (!check.ok || !check.token) throw new ApiError("MiAuth が完了していません。", "unauthorized");
    const response = await fetchJson<{
      id: string;
      username: string;
      name: string | null;
      avatarUrl: string | null;
      host: string | null;
    }>(fetcher, `${pending.origin}/api/i`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ i: check.token }),
    });
    return {
      key: `${pending.origin}:${response.data.id}`,
      origin: pending.origin,
      kind: "misskey",
      accessToken: check.token,
      user: {
        id: response.data.id,
        displayName: response.data.name ?? response.data.username,
        username: response.data.username,
        acct: `${response.data.username}@${new URL(pending.origin).host}`,
        avatarUrl: response.data.avatarUrl ?? "",
        note: "",
        fields: [],
        followersCount: 0,
        followingCount: 0,
        statusesCount: 0,
        bot: false,
        locked: false,
      },
      lastActiveAt: new Date().toISOString(),
    };
  } finally {
    sessionStorage.removeItem(PENDING_KEY);
  }
}
