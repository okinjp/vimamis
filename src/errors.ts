export type ApiErrorCode =
  | "network"
  | "unauthorized"
  | "forbidden"
  | "not-found"
  | "rate-limit"
  | "unsupported"
  | "invalid-origin"
  | "invalid-response"
  | "unknown";

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly code: ApiErrorCode,
    public readonly status?: number,
    public readonly retryAfter?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function parseApiError(response: Response, fallback: string): Promise<ApiError> {
  let detail = "";
  try {
    const body = (await response.json()) as { error?: string; message?: string };
    detail = body.error ?? body.message ?? "";
  } catch {
    // The status still provides useful error semantics when the body is not JSON.
  }

  const code: ApiErrorCode =
    response.status === 401 ? "unauthorized" :
    response.status === 403 ? "forbidden" :
    response.status === 404 ? "not-found" :
    response.status === 429 ? "rate-limit" :
    response.status >= 400 && response.status < 500 ? "invalid-response" :
    "unknown";
  const retryAfter = Number(response.headers.get("Retry-After")) || undefined;
  return new ApiError(detail ? `${fallback}: ${detail}` : `${fallback} (${response.status})`, code, response.status, retryAfter);
}
