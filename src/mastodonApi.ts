import type { Status, TimelineAdapter, TimelinePage } from "./domain";

const apiPath = "/api/v1/timelines/public";

function normalizeOrigin(value: string): string {
  const withProtocol = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  const url = new URL(withProtocol);
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("接続先にはホスト名だけを指定してください。");
  }
  return url.origin;
}

function mapStatus(status: {
  id: string;
  created_at: string;
  content: string;
  url: string | null;
  account: {
    id: string;
    display_name: string;
    username: string;
    acct: string;
    avatar: string;
  };
  reblogs_count: number;
  favourites_count: number;
  replies_count: number;
}): Status {
  return {
    id: status.id,
    createdAt: status.created_at,
    content: status.content,
    url: status.url,
    account: {
      id: status.account.id,
      displayName: status.account.display_name,
      username: status.account.username,
      acct: status.account.acct,
      avatarUrl: status.account.avatar,
    },
    reblogsCount: status.reblogs_count,
    favouritesCount: status.favourites_count,
    repliesCount: status.replies_count,
  };
}

async function fetchPage(
  url: string,
  fetcher: typeof fetch,
): Promise<TimelinePage> {
  const response = await fetcher(url, {
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(`タイムラインを取得できませんでした (${response.status})`);
  }

  const link = response.headers.get("Link") ?? "";
  const next = link.match(/<([^>]+)>;\s*rel="next"/)?.[1] ?? null;
  const statuses = (await response.json()) as Parameters<typeof mapStatus>[0][];
  return { items: statuses.map(mapStatus), next };
}

export function createMastodonAdapter(origin: string, fetcher = fetch): TimelineAdapter {
  const baseUrl = normalizeOrigin(origin);

  return {
    async getPublicTimeline(limit = 20): Promise<TimelinePage> {
      return fetchPage(
        `${baseUrl}${apiPath}?limit=${encodeURIComponent(String(limit))}`,
        fetcher,
      );
    },
    async getNextPage(url: string): Promise<TimelinePage> {
      const nextUrl = new URL(url);
      if (nextUrl.origin !== baseUrl || nextUrl.pathname !== apiPath) {
        throw new Error("次のページの接続先が現在のインスタンスと一致しません。");
      }
      return fetchPage(nextUrl.toString(), fetcher);
    },
  };
}
