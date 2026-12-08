import type {
  Account,
  AdapterInfo,
  Capability,
  CustomEmoji,
  MediaAttachment,
  Notification,
  ProfileUpdate,
  Reaction,
  SearchResults,
  Status,
  StatusDraft,
  TimelineKind,
  TimelineList,
  TimelinePage,
} from "./domain";
import type { Adapter, Fetcher } from "./adapters/types";
import { ApiError } from "./errors";
import { fetchJson, nextLink, normalizeOrigin, validateNextUrl } from "./http";

interface RawAccount {
  id: string;
  display_name: string;
  username: string;
  acct: string;
  avatar: string;
  header?: string;
  note?: string;
  url?: string;
  fields?: { name: string; value: string }[];
  followers_count?: number;
  following_count?: number;
  statuses_count?: number;
  bot?: boolean;
  locked?: boolean;
}

interface RawStatus {
  id: string;
  created_at: string;
  content: string;
  spoiler_text?: string;
  visibility?: Status["visibility"];
  url: string | null;
  account: RawAccount;
  reblogs_count: number;
  favourites_count: number;
  replies_count: number;
  favourited?: boolean;
  reblogged?: boolean;
  bookmarked?: boolean;
  pinned?: boolean;
  sensitive?: boolean;
  media_attachments?: RawMedia[];
  emojis?: { shortcode: string; url: string }[];
  emoji_reactions?: { name: string; count: number; me: boolean; url?: string }[];
  in_reply_to_id: string | null;
  reblog: RawStatus | null;
}

interface RawMedia {
  id: string;
  type: MediaAttachment["type"];
  url: string;
  preview_url: string | null;
  description: string | null;
}

interface RawNotification {
  id: string;
  type: string;
  created_at: string;
  account: RawAccount;
  status?: RawStatus;
}

function mapAccount(account: RawAccount): Account {
  return {
    id: account.id,
    displayName: account.display_name,
    username: account.username,
    acct: account.acct,
    avatarUrl: account.avatar,
    headerUrl: account.header,
    note: account.note ?? "",
    url: account.url,
    fields: account.fields ?? [],
    followersCount: account.followers_count ?? 0,
    followingCount: account.following_count ?? 0,
    statusesCount: account.statuses_count ?? 0,
    bot: account.bot ?? false,
    locked: account.locked ?? false,
  };
}

function mapMedia(media: RawMedia): MediaAttachment {
  return {
    id: media.id,
    type: media.type,
    url: media.url,
    previewUrl: media.preview_url,
    description: media.description,
  };
}

function mapStatus(status: RawStatus): Status {
  return {
    id: status.id,
    createdAt: status.created_at,
    content: status.content,
    spoilerText: status.spoiler_text ?? "",
    visibility: status.visibility ?? "public",
    url: status.url,
    account: mapAccount(status.account),
    reblogsCount: status.reblogs_count,
    favouritesCount: status.favourites_count,
    repliesCount: status.replies_count,
    favourited: status.favourited ?? false,
    reblogged: status.reblogged ?? false,
    bookmarked: status.bookmarked ?? false,
    pinned: status.pinned ?? false,
    sensitive: status.sensitive ?? false,
    attachments: (status.media_attachments ?? []).map(mapMedia),
    emojis: (status.emojis ?? []).map((emoji) => ({
      shortcode: emoji.shortcode,
      url: emoji.url,
    })),
    reactions: status.emoji_reactions ?? [],
    inReplyToId: status.in_reply_to_id,
    reblog: status.reblog ? mapStatus(status.reblog) : null,
  };
}

function formStatus(draft: StatusDraft): Record<string, string | boolean | string[]> {
  const form: Record<string, string | boolean | string[]> = {
    status: draft.status,
    visibility: draft.visibility,
  };
  if (draft.spoilerText) form.spoiler_text = draft.spoilerText;
  if (draft.inReplyToId) form.in_reply_to_id = draft.inReplyToId;
  if (draft.sensitive !== undefined) form.sensitive = draft.sensitive;
  if (draft.mediaIds?.length) form.media_ids = draft.mediaIds;
  return form;
}

function timelinePath(kind: TimelineKind, listId?: string): string {
  switch (kind) {
    case "home": return "/api/v1/timelines/home";
    case "local": return "/api/v1/timelines/public?local=true";
    case "public": return "/api/v1/timelines/public";
    case "list":
      if (!listId) throw new ApiError("リストを選択してください。", "invalid-response");
      return `/api/v1/timelines/list/${encodeURIComponent(listId)}`;
    case "notifications": return "/api/v1/notifications";
  }
}

export function createMastodonAdapter(
  origin: string,
  fetcher: Fetcher = fetch,
  token = "",
): Adapter {
  const baseUrl = normalizeOrigin(origin);
  const headers = (body?: BodyInit): HeadersInit => ({
    Accept: "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(body && !(body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
  });

  const get = async <T>(path: string) => fetchJson<T>(fetcher, path.startsWith("http") ? path : `${baseUrl}${path}`, {
    headers: headers(),
  });
  const requestJson = async <T>(path: string, method: string, body?: unknown) => {
    const encoded = body === undefined ? undefined : JSON.stringify(body);
    return fetchJson<T>(fetcher, `${baseUrl}${path}`, {
      method,
      headers: headers(encoded),
      body: encoded,
    });
  };
  const timeline = async (path: string, limit = 20, pageUrl?: string): Promise<TimelinePage> => {
    if (pageUrl) validateNextUrl(pageUrl, baseUrl, path.split("?")[0]);
    const separator = path.includes("?") ? "&" : "?";
    const url = pageUrl ?? `${baseUrl}${path}${separator}limit=${limit}`;
    const { data, response } = await get<RawStatus[]>(url);
    return { items: data.map(mapStatus), next: nextLink(response) };
  };

  return {
    kind: "mastodon",
    origin: baseUrl,
    token,
    async getInfo(): Promise<AdapterInfo> {
      type Instance = { title?: string; version?: string; api_versions?: { mastodon?: number } };
      const { data } = await get<Instance>("/api/v2/instance");
      return {
        software: "mastodon-compatible",
        version: data.version,
        apiVersion: data.api_versions?.mastodon,
        registrations: "dynamic",
      };
    },
    async getCurrentAccount() {
      const { data } = await get<RawAccount>("/api/v1/accounts/verify_credentials");
      return mapAccount(data);
    },
    async getCapabilities(): Promise<Capability[]> {
      const result: Capability[] = [
        { key: "timeline.home", status: "unknown" },
        { key: "timeline.public", status: "supported" },
        { key: "posting", status: "unknown" },
        { key: "reactions", status: "unknown" },
      ];
      try {
        await get<{ shortcode: string; url: string }[]>("/api/v1/custom_emojis");
        result.push({ key: "custom-emojis", status: "supported" });
      } catch (error) {
        result.push({
          key: "custom-emojis",
          status: error instanceof ApiError && error.code === "not-found" ? "unsupported" : "temporary-failure",
          reason: error instanceof Error ? error.message : undefined,
        });
      }
      return result;
    },
    async getLists(): Promise<TimelineList[]> {
      const { data } = await get<TimelineList[]>("/api/v1/lists");
      return data;
    },
    async getTrends() {
      const { data } = await get<RawStatus[]>("/api/v1/trends/statuses?limit=20");
      return data.map(mapStatus);
    },
    async getPublicTimeline(limit = 20) {
      return timeline("/api/v1/timelines/public", limit);
    },
    async getNextPage(url: string) {
      return timeline("/api/v1/timelines/public", 20, url);
    },
    async getTimeline(kind, options = {}) {
      if (kind === "notifications") {
        const page = await this.getNotifications(options.pageUrl);
        return { items: page.items.filter((item): item is Notification & { status: Status } => Boolean(item.status)).map((item) => item.status), next: page.next };
      }
      return timeline(timelinePath(kind, options.listId), options.limit, options.pageUrl);
    },
    async getNotifications(pageUrl?: string): Promise<TimelinePage<Notification>> {
      const path = "/api/v1/notifications";
      if (pageUrl) validateNextUrl(pageUrl, baseUrl, path);
      const { data, response } = await get<RawNotification[]>(pageUrl ?? `${baseUrl}${path}?limit=30`);
      return {
        items: data.map((notification) => ({
          id: notification.id,
          type: notification.type,
          createdAt: notification.created_at,
          account: mapAccount(notification.account),
          status: notification.status ? mapStatus(notification.status) : undefined,
        })),
        next: nextLink(response),
      };
    },
    async getThread(statusId) {
      const { data } = await get<{ ancestors: RawStatus[]; descendants: RawStatus[] }>(
        `/api/v1/statuses/${encodeURIComponent(statusId)}/context`,
      );
      return { ancestors: data.ancestors.map(mapStatus), descendants: data.descendants.map(mapStatus) };
    },
    async getAccount(accountId) {
      const { data } = await get<RawAccount>(`/api/v1/accounts/${encodeURIComponent(accountId)}`);
      const account = mapAccount(data);
      if (token) {
        const relationships = await get<{
          id: string;
          following: boolean;
          followed_by: boolean;
          blocking: boolean;
          muting: boolean;
          requested: boolean;
        }[]>(`/api/v1/accounts/relationships?id[]=${encodeURIComponent(accountId)}`);
        const relation = relationships.data[0];
        if (relation) account.relationship = {
          following: relation.following,
          followedBy: relation.followed_by,
          blocking: relation.blocking,
          muting: relation.muting,
          requested: relation.requested,
        };
      }
      return account;
    },
    async updateProfile(update: ProfileUpdate) {
      const form = new FormData();
      if (update.displayName !== undefined) form.append("display_name", update.displayName);
      if (update.note !== undefined) form.append("note", update.note);
      if (update.avatar) form.append("avatar", update.avatar);
      if (update.header) form.append("header", update.header);
      if (update.locked !== undefined) form.append("locked", String(update.locked));
      if (update.bot !== undefined) form.append("bot", String(update.bot));
      const { data } = await fetchJson<RawAccount>(fetcher, `${baseUrl}/api/v1/accounts/update_credentials`, {
        method: "PATCH",
        headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
        body: form,
      });
      return mapAccount(data);
    },
    async search(query) {
      const { data } = await get<{ accounts: RawAccount[]; statuses: RawStatus[]; hashtags: { name: string }[] }>(
        `/api/v2/search?q=${encodeURIComponent(query)}&resolve=true`,
      );
      return {
        accounts: data.accounts.map(mapAccount),
        statuses: data.statuses.map(mapStatus),
        hashtags: data.hashtags.map((tag) => tag.name),
      };
    },
    async createStatus(draft) {
      const { data } = await requestJson<RawStatus>("/api/v1/statuses", "POST", formStatus(draft));
      return mapStatus(data);
    },
    async editStatus(statusId, draft) {
      const { data } = await requestJson<RawStatus>(`/api/v1/statuses/${encodeURIComponent(statusId)}`, "PUT", formStatus(draft));
      return mapStatus(data);
    },
    async deleteStatus(statusId) {
      await requestJson(`/api/v1/statuses/${encodeURIComponent(statusId)}`, "DELETE");
    },
    async uploadMedia(file, description) {
      const body = new FormData();
      body.append("file", file);
      if (description) body.append("description", description);
      const { data } = await fetchJson<RawMedia>(fetcher, `${baseUrl}/api/v2/media`, {
        method: "POST",
        headers: headers(body),
        body,
      });
      return mapMedia(data);
    },
    async favourite(statusId, active) {
      const action = active ? "favourite" : "unfavourite";
      const { data } = await requestJson<RawStatus>(`/api/v1/statuses/${encodeURIComponent(statusId)}/${action}`, "POST");
      return mapStatus(data);
    },
    async reblog(statusId, active) {
      const action = active ? "reblog" : "unreblog";
      const { data } = await requestJson<RawStatus>(`/api/v1/statuses/${encodeURIComponent(statusId)}/${action}`, "POST");
      return mapStatus(data);
    },
    async bookmark(statusId, active) {
      const action = active ? "bookmark" : "unbookmark";
      const { data } = await requestJson<RawStatus>(`/api/v1/statuses/${encodeURIComponent(statusId)}/${action}`, "POST");
      return mapStatus(data);
    },
    async pin(statusId, active) {
      const action = active ? "pin" : "unpin";
      const { data } = await requestJson<RawStatus>(`/api/v1/statuses/${encodeURIComponent(statusId)}/${action}`, "POST");
      return mapStatus(data);
    },
    async follow(accountId, active) {
      const action = active ? "follow" : "unfollow";
      await requestJson(`/api/v1/accounts/${encodeURIComponent(accountId)}/${action}`, "POST");
      return this.getAccount(accountId);
    },
    async mute(accountId, active) {
      const action = active ? "mute" : "unmute";
      await requestJson(`/api/v1/accounts/${encodeURIComponent(accountId)}/${action}`, "POST");
      return this.getAccount(accountId);
    },
    async block(accountId, active) {
      const action = active ? "block" : "unblock";
      await requestJson(`/api/v1/accounts/${encodeURIComponent(accountId)}/${action}`, "POST");
      return this.getAccount(accountId);
    },
    getReactions(status): Reaction[] {
      return status.reactions;
    },
    async react(statusId, reaction, active) {
      const method = active ? "PUT" : "DELETE";
      try {
        const { data } = await requestJson<RawStatus>(
          `/api/v1/statuses/${encodeURIComponent(statusId)}/emoji_reactions/${encodeURIComponent(reaction)}`,
          method,
        );
        return mapStatus(data);
      } catch (error) {
        if (!(error instanceof ApiError) || error.code !== "not-found") throw error;
        await requestJson(
          `/api/v1/pleroma/statuses/${encodeURIComponent(statusId)}/reactions/${encodeURIComponent(reaction)}`,
          method,
        );
        const { data } = await get<RawStatus>(`/api/v1/statuses/${encodeURIComponent(statusId)}`);
        return mapStatus(data);
      }
    },
    async getCustomEmojis(): Promise<CustomEmoji[]> {
      const { data } = await get<{ shortcode: string; url: string }[]>("/api/v1/custom_emojis");
      return data;
    },
  };
}
