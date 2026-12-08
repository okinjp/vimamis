import { ApiError, parseApiError } from "./errors";

export function normalizeOrigin(value: string): string {
  const withProtocol = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  let url: URL;
  try {
    url = new URL(withProtocol);
  } catch {
    throw new ApiError("正しい接続先を指定してください。", "invalid-origin");
  }
  if (
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    !url.hostname
  ) {
    throw new ApiError("接続先にはユーザー情報・パスを含めないオリジンを指定してください。", "invalid-origin");
  }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol === "http:" && !loopback) {
    throw new ApiError("接続先は HTTPS を使用してください。", "invalid-origin");
  }
  return url.origin;
}

export async function fetchJson<T>(
  fetcher: typeof fetch,
  url: string,
  init: RequestInit = {},
  errorMessage = "API の応答を取得できませんでした",
): Promise<{ data: T; response: Response }> {
  let response: Response;
  try {
    response = await fetcher(url, init);
  } catch (error) {
    throw new ApiError(
      error instanceof Error ? `${errorMessage}: ${error.message}` : `${errorMessage}: ネットワークエラー`,
      "network",
    );
  }
  if (!response.ok) throw await parseApiError(response, errorMessage);
  const text = await response.text();
  if (!text) return { data: undefined as T, response };
  try {
    return { data: JSON.parse(text) as T, response };
  } catch {
    throw new ApiError(`${errorMessage}: JSON を解釈できませんでした。`, "invalid-response", response.status);
  }
}

export function nextLink(response: Response): string | null {
  const link = response.headers.get("Link") ?? "";
  return link.match(/<([^>]+)>;\s*rel="next"/)?.[1] ?? null;
}

export function validateNextUrl(value: string, origin: string, expectedPath: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ApiError("次ページの URL が不正です。", "invalid-response");
  }
  if (url.origin !== origin || url.pathname !== expectedPath) {
    throw new ApiError("次ページの接続先が現在のインスタンスと一致しません。", "invalid-response");
  }
  return url.toString();
}
