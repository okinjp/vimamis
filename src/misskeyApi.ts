import type {
  Account,
  AdapterInfo,
  Capability,
  CustomEmoji,
  MediaAttachment,
  Notification,
  ProfileUpdate,
  Reaction,
  Status,
  StatusDraft,
  TimelineKind,
  TimelineList,
  TimelinePage,
} from "./domain";
import type { Adapter, Fetcher } from "./adapters/types";
import { ApiError } from "./errors";
import { fetchJson, normalizeOrigin, validateNextUrl } from "./http";

interface RawUser {
  id: string;
  username: string;
  name?: string | null;
  avatarUrl?: string | null;
  bannerUrl?: string | null;
  description?: string | null;
  host?: string | null;
  fields?: { name: string; value: string }[];
  followersCount?: number;
  followingCount?: number;
  notesCount?: number;
  isBot?: boolean;
  isLocked?: boolean;
  isFollowing?: boolean;
  isFollowed?: boolean;
  isBlocking?: boolean;
  isMuted?: boolean;
  hasPendingFollowRequestFromYou?: boolean;
}

interface RawFile {
  id: string;
  type: string;
  url: string;
  thumbnailUrl?: string | null;
  comment?: string | null;
}

interface RawNote {
  id: string;
  createdAt: string;
  text: string | null;
  cw?: string | null;
  visibility: "public" | "home" | "followers" | "specified";
  user: RawUser;
  uri?: string | null;
  url?: string | null;
  repliesCount?: number;
  renoteCount?: number;
  reactions?: Record<string, number>;
  myReaction?: string | null;
  myRenoteId?: string | null;
  files?: RawFile[];
  emojis?: Record<string, string> | { name: string; url: string }[];
  replyId?: string | null;
  renote?: RawNote | null;
}

interface RawNotification {
  id: string;
  type: string;
  createdAt: string;
  user?: RawUser;
  note?: RawNote;
}

function visibility(note: RawNote["visibility"]): Status["visibility"] {
  if (note === "home") return "unlisted";
  if (note === "followers") return "private";
  if (note === "specified") return "direct";
  return "public";
}

function misskeyVisibility(value: Status["visibility"]): RawNote["visibility"] {
  if (value === "unlisted") return "home";
  if (value === "private") return "followers";
  if (value === "direct") return "specified";
  return "public";
}

function mapAccount(user: RawUser, origin: string): Account {
  const acct = user.host ? `${user.username}@${user.host}` : `${user.username}@${new URL(origin).host}`;
  return {
    id: user.id,
    displayName: user.name ?? user.username,
    username: user.username,
    acct,
    avatarUrl: user.avatarUrl ?? "",
    headerUrl: user.bannerUrl ?? undefined,
    note: user.description ?? "",
    fields: user.fields ?? [],
    followersCount: user.followersCount ?? 0,
    followingCount: user.followingCount ?? 0,
    statusesCount: user.notesCount ?? 0,
    bot: user.isBot ?? false,
    locked: user.isLocked ?? false,
    relationship: {
      following: user.isFollowing ?? false,
      followedBy: user.isFollowed ?? false,
      blocking: user.isBlocking ?? false,
      muting: user.isMuted ?? false,
      requested: user.hasPendingFollowRequestFromYou ?? false,
    },
  };
}

function mapMedia(file: RawFile): MediaAttachment {
  const type: MediaAttachment["type"] =
    file.type.startsWith("image/") ? "image" :
    file.type.startsWith("video/") ? "video" :
    file.type.startsWith("audio/") ? "audio" :
    "unknown";
  return {
    id: file.id,
    type,
    url: file.url,
    previewUrl: file.thumbnailUrl ?? null,
    description: file.comment ?? null,
  };
}

function emojiEntries(emojis: RawNote["emojis"]): CustomEmoji[] {
  if (Array.isArray(emojis)) return emojis.map((emoji) => ({ shortcode: emoji.name, url: emoji.url }));
  return Object.entries(emojis ?? {}).map(([shortcode, url]) => ({ shortcode, url }));
}

function mapStatus(note: RawNote, origin: string): Status {
  const reactions = Object.entries(note.reactions ?? {}).map(([name, count]) => ({
    name,
    count,
    me: note.myReaction === name,
  }));
  return {
    id: note.id,
    createdAt: note.createdAt,
    content: note.text ?? "",
    spoilerText: note.cw ?? "",
    visibility: visibility(note.visibility),
    url: note.url ?? note.uri ?? `${origin}/notes/${note.id}`,
    account: mapAccount(note.user, origin),
    reblogsCount: note.renoteCount ?? 0,
    favouritesCount: 0,
    repliesCount: note.repliesCount ?? 0,
    favourited: false,
    reblogged: Boolean(note.myRenoteId),
    bookmarked: false,
    pinned: false,
    sensitive: Boolean(note.cw),
    attachments: (note.files ?? []).map(mapMedia),
    emojis: emojiEntries(note.emojis),
    reactions,
    inReplyToId: note.replyId ?? null,
    reblog: note.renote ? mapStatus(note.renote, origin) : null,
  };
}

export function createMisskeyAdapter(
  originValue: string,
  tokenValue: string,
  fetcher: Fetcher = fetch,
): Adapter {
  const origin = normalizeOrigin(originValue);
  const post = async <T>(path: string, body: Record<string, unknown> = {}) =>
    fetchJson<T>(fetcher, `${origin}/api/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ ...body, ...(tokenValue ? { i: tokenValue } : {}) }),
    });

  const pageNotes = async (
    endpoint: string,
    limit: number,
    pageUrl?: string,
  ): Promise<TimelinePage> => {
    let untilId: string | undefined;
    if (pageUrl) {
      const valid = validateNextUrl(pageUrl, origin, `/api/${endpoint}`);
      untilId = new URL(valid).searchParams.get("untilId") ?? undefined;
    }
    const { data } = await post<RawNote[]>(endpoint, { limit, ...(untilId ? { untilId } : {}) });
    const lastId = data.at(-1)?.id;
    return {
      items: data.map((note) => mapStatus(note, origin)),
      next: lastId ? `${origin}/api/${endpoint}?untilId=${encodeURIComponent(lastId)}` : null,
    };
  };

  return {
    kind: "misskey",
    origin,
    token: tokenValue,
    async getInfo(): Promise<AdapterInfo> {
      const { data } = await fetchJson<{ version: string }>(fetcher, `${origin}/api/meta`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      return { software: "misskey", version: data.version, registrations: "dynamic" };
    },
    async getCurrentAccount() {
      const { data } = await post<RawUser>("i");
      return mapAccount(data, origin);
    },
    async getCapabilities(): Promise<Capability[]> {
      return [
        { key: "timeline.home", status: "supported" },
        { key: "timeline.local", status: "supported" },
        { key: "timeline.public", status: "supported" },
        { key: "posting", status: "supported" },
        { key: "reactions", status: "supported" },
        { key: "custom-emojis", status: "supported" },
        { key: "favourite", status: "unsupported", reason: "Misskey の絵文字リアクションとお気に入りは同一視しません。" },
      ];
    },
    async getLists(): Promise<TimelineList[]> {
      const { data } = await post<{ id: string; name: string }[]>("users/lists/list");
      return data.map((list) => ({ id: list.id, title: list.name }));
    },
    async getTrends() {
      const { data } = await post<RawNote[]>("notes/featured", { limit: 20 });
      return data.map((note) => mapStatus(note, origin));
    },
    async getPublicTimeline(limit = 20) {
      return pageNotes("notes/global-timeline", limit);
    },
    async getNextPage(url) {
      return pageNotes("notes/global-timeline", 20, url);
    },
    async getTimeline(kind: TimelineKind, options = {}) {
      if (kind === "notifications") {
        const page = await this.getNotifications(options.pageUrl);
        return {
          items: page.items.flatMap((notification) => notification.status ? [notification.status] : []),
          next: page.next,
        };
      }
      const endpoint = kind === "list" ? "notes/user-list-timeline" :
        kind === "home" ? "notes/timeline" :
        kind === "local" ? "notes/local-timeline" :
        "notes/global-timeline";
      if (kind === "list" && !options.listId) throw new ApiError("リストを選択してください。", "invalid-response");
      let untilId: string | undefined;
      if (options.pageUrl) {
        untilId = new URL(options.pageUrl).searchParams.get("untilId") ?? undefined;
      }
      if (kind === "list") {
        const { data } = await post<RawNote[]>(endpoint, {
          listId: options.listId,
          limit: options.limit ?? 20,
          ...(untilId ? { untilId } : {}),
        });
        const lastId = data.at(-1)?.id;
        return {
          items: data.map((note) => mapStatus(note, origin)),
          next: lastId ? `${origin}/api/${endpoint}?listId=${encodeURIComponent(options.listId!)}&untilId=${encodeURIComponent(lastId)}` : null,
        };
      }
      return pageNotes(endpoint, options.limit ?? 20, options.pageUrl);
    },
    async getNotifications(pageUrl?: string): Promise<TimelinePage<Notification>> {
      let untilId: string | undefined;
      if (pageUrl) {
        untilId = new URL(validateNextUrl(pageUrl, origin, "/api/i/notifications")).searchParams.get("untilId") ?? undefined;
      }
      const { data } = await post<RawNotification[]>("i/notifications", {
        limit: 30,
        ...(untilId ? { untilId } : {}),
      });
      const lastId = data.at(-1)?.id;
      return {
        items: data.flatMap((item) => {
          if (!item.user) return [];
          return [{
            id: item.id,
            type: item.type,
            createdAt: item.createdAt,
            account: mapAccount(item.user, origin),
            status: item.note ? mapStatus(item.note, origin) : undefined,
          }];
        }),
        next: lastId ? `${origin}/api/i/notifications?untilId=${encodeURIComponent(lastId)}` : null,
      };
    },
    async getThread(statusId) {
      const { data: parentNotes } = await post<RawNote[]>("notes/conversation", { noteId: statusId, limit: 30 });
      const { data: target } = await post<RawNote>("notes/show", { noteId: statusId });
      const { data: descendants } = await post<RawNote[]>("notes/replies", { noteId: statusId, limit: 100 });
      return {
        ancestors: parentNotes.filter((note) => note.id !== target.id).map((note) => mapStatus(note, origin)),
        descendants: descendants.map((note) => mapStatus(note, origin)),
      };
    },
    async getAccount(accountId) {
      const { data } = await post<RawUser>("users/show", { userId: accountId });
      return mapAccount(data, origin);
    },
    async updateProfile(update: ProfileUpdate) {
      if (update.avatar || update.header) {
        throw new ApiError("Misskey のアイコン・ヘッダー更新は次段階で対応します。", "unsupported");
      }
      const { data } = await post<RawUser>("i/update", {
        ...(update.displayName !== undefined ? { name: update.displayName } : {}),
        ...(update.note !== undefined ? { description: update.note } : {}),
        ...(update.locked !== undefined ? { isLocked: update.locked } : {}),
        ...(update.bot !== undefined ? { isBot: update.bot } : {}),
      });
      return mapAccount(data, origin);
    },
    async search(query) {
      const [users, notes, tags] = await Promise.all([
        post<RawUser[]>("users/search", { query, limit: 20 }),
        post<RawNote[]>("notes/search", { query, limit: 30 }),
        post<{ tag: string }[]>("hashtags/search", { query, limit: 20 }),
      ]);
      return {
        accounts: users.data.map((user) => mapAccount(user, origin)),
        statuses: notes.data.map((note) => mapStatus(note, origin)),
        hashtags: tags.data.map((item) => item.tag),
      };
    },
    async createStatus(draft) {
      const { data } = await post<{ createdNote: RawNote }>("notes/create", {
        text: draft.status,
        cw: draft.spoilerText || null,
        visibility: misskeyVisibility(draft.visibility),
        replyId: draft.inReplyToId ?? null,
        fileIds: draft.mediaIds ?? [],
      });
      return mapStatus(data.createdNote, origin);
    },
    async editStatus(statusId, draft) {
      const { data } = await post<{ updatedNote: RawNote }>("notes/edit", {
        noteId: statusId,
        text: draft.status,
        cw: draft.spoilerText || null,
        visibility: misskeyVisibility(draft.visibility),
      });
      return mapStatus(data.updatedNote, origin);
    },
    async deleteStatus(statusId) {
      await post("notes/delete", { noteId: statusId });
    },
    async uploadMedia(file, description) {
      const form = new FormData();
      form.append("file", file);
      form.append("i", tokenValue);
      if (description) form.append("comment", description);
      const { data } = await fetchJson<RawFile>(fetcher, `${origin}/api/drive/files/create`, {
        method: "POST",
        body: form,
      });
      return mapMedia(data);
    },
    async favourite() {
      throw new ApiError("Misskey ではお気に入りとリアクションを別の操作として扱います。", "unsupported");
    },
    async reblog(statusId, active) {
      if (!active) {
        await post("notes/unrenote", { noteId: statusId });
        const { data } = await post<RawNote>("notes/show", { noteId: statusId });
        return mapStatus(data, origin);
      }
      await post<{ createdNote: RawNote }>("notes/create", { renoteId: statusId });
      const { data } = await post<RawNote>("notes/show", { noteId: statusId });
      return mapStatus(data, origin);
    },
    async bookmark(statusId, active) {
      await post(active ? "notes/favorites/create" : "notes/favorites/delete", { noteId: statusId });
      const { data } = await post<RawNote>("notes/show", { noteId: statusId });
      return mapStatus(data, origin);
    },
    async pin(statusId, active) {
      await post(active ? "i/pin" : "i/unpin", { noteId: statusId });
      const { data } = await post<RawNote>("notes/show", { noteId: statusId });
      return mapStatus(data, origin);
    },
    async follow(accountId, active) {
      await post(active ? "following/create" : "following/delete", { userId: accountId });
      return this.getAccount(accountId);
    },
    async mute(accountId, active) {
      await post(active ? "mute/create" : "mute/delete", { userId: accountId });
      return this.getAccount(accountId);
    },
    async block(accountId, active) {
      await post(active ? "blocking/create" : "blocking/delete", { userId: accountId });
      return this.getAccount(accountId);
    },
    getReactions(status): Reaction[] {
      return status.reactions;
    },
    async react(statusId, reaction, active) {
      await post(active ? "notes/reactions/create" : "notes/reactions/delete", {
        noteId: statusId,
        ...(active ? { reaction } : {}),
      });
      const { data } = await post<RawNote>("notes/show", { noteId: statusId });
      return mapStatus(data, origin);
    },
    async getCustomEmojis(): Promise<CustomEmoji[]> {
      const { data } = await fetchJson<{ emojis: { name: string; url: string }[] }>(fetcher, `${origin}/api/emojis`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      return data.emojis.map((emoji) => ({ shortcode: emoji.name, url: emoji.url }));
    },
  };
}
