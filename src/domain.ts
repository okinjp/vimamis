export type AdapterKind = "mastodon" | "misskey";
export type TimelineKind = "home" | "local" | "public" | "list" | "notifications";
export type Visibility = "public" | "unlisted" | "private" | "direct";
export type CapabilityStatus = "unknown" | "supported" | "unsupported" | "temporary-failure";

export interface Account {
  id: string;
  displayName: string;
  username: string;
  acct: string;
  avatarUrl: string;
  headerUrl?: string;
  note: string;
  url?: string;
  fields: AccountField[];
  followersCount: number;
  followingCount: number;
  statusesCount: number;
  bot: boolean;
  locked: boolean;
  relationship?: Relationship;
}

export interface AccountField {
  name: string;
  value: string;
}

export interface Relationship {
  following: boolean;
  followedBy: boolean;
  blocking: boolean;
  muting: boolean;
  requested: boolean;
}

export interface MediaAttachment {
  id: string;
  type: "image" | "video" | "audio" | "gifv" | "unknown";
  url: string;
  previewUrl: string | null;
  description: string | null;
}

export interface CustomEmoji {
  shortcode: string;
  url: string;
}

export interface Reaction {
  name: string;
  count: number;
  me: boolean;
  url?: string;
}

export interface Status {
  id: string;
  createdAt: string;
  content: string;
  spoilerText: string;
  visibility: Visibility;
  url: string | null;
  account: Account;
  reblogsCount: number;
  favouritesCount: number;
  repliesCount: number;
  favourited: boolean;
  reblogged: boolean;
  bookmarked: boolean;
  pinned: boolean;
  sensitive: boolean;
  attachments: MediaAttachment[];
  emojis: CustomEmoji[];
  reactions: Reaction[];
  inReplyToId: string | null;
  reblog: Status | null;
}

export interface Notification {
  id: string;
  type: string;
  createdAt: string;
  account: Account;
  status?: Status;
}

export interface TimelinePage<T = Status> {
  items: T[];
  next: string | null;
}

export interface StatusDraft {
  status: string;
  visibility: Visibility;
  spoilerText?: string;
  inReplyToId?: string;
  sensitive?: boolean;
  mediaIds?: string[];
}

export interface TimelineList {
  id: string;
  title: string;
}

export interface ProfileUpdate {
  displayName?: string;
  note?: string;
  avatar?: File;
  header?: File;
  locked?: boolean;
  bot?: boolean;
}

export interface SearchResults {
  accounts: Account[];
  statuses: Status[];
  hashtags: string[];
}

export interface Thread {
  ancestors: Status[];
  descendants: Status[];
}

export interface Capability {
  key: string;
  status: CapabilityStatus;
  reason?: string;
  verifiedAt?: string;
}

export interface SavedAccount {
  key: string;
  origin: string;
  kind: AdapterKind;
  accessToken: string;
  user: Account;
  lastActiveAt: string;
}

export interface DraftRecord {
  accountKey: string;
  text: string;
  visibility: Visibility;
  spoilerText: string;
  updatedAt: string;
}

export interface AdapterInfo {
  software: string;
  version?: string;
  apiVersion?: number;
  registrations: "dynamic" | "manual";
}
