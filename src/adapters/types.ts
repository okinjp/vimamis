import type {
  Account,
  AdapterInfo,
  AdapterKind,
  Capability,
  CustomEmoji,
  MediaAttachment,
  Notification,
  ProfileUpdate,
  Reaction,
  SearchResults,
  Status,
  StatusDraft,
  Thread,
  TimelineKind,
  TimelineList,
  TimelinePage,
} from "../domain";

export interface Adapter {
  readonly kind: AdapterKind;
  readonly origin: string;
  readonly token: string;
  getInfo(): Promise<AdapterInfo>;
  getCurrentAccount(): Promise<Account>;
  getCapabilities(): Promise<Capability[]>;
  getLists(): Promise<TimelineList[]>;
  getTrends(): Promise<Status[]>;
  getPublicTimeline(limit?: number): Promise<TimelinePage>;
  getNextPage(url: string): Promise<TimelinePage>;
  getTimeline(kind: TimelineKind, options?: {
    limit?: number;
    listId?: string;
    pageUrl?: string;
  }): Promise<TimelinePage>;
  getNotifications(pageUrl?: string): Promise<TimelinePage<Notification>>;
  getThread(statusId: string): Promise<Thread>;
  getAccount(accountId: string): Promise<Account>;
  updateProfile(update: ProfileUpdate): Promise<Account>;
  search(query: string): Promise<SearchResults>;
  createStatus(draft: StatusDraft): Promise<Status>;
  editStatus(statusId: string, draft: StatusDraft): Promise<Status>;
  deleteStatus(statusId: string): Promise<void>;
  uploadMedia(file: File, description?: string): Promise<MediaAttachment>;
  favourite(statusId: string, active: boolean): Promise<Status>;
  reblog(statusId: string, active: boolean): Promise<Status>;
  bookmark(statusId: string, active: boolean): Promise<Status>;
  pin(statusId: string, active: boolean): Promise<Status>;
  follow(accountId: string, active: boolean): Promise<Account>;
  mute(accountId: string, active: boolean): Promise<Account>;
  block(accountId: string, active: boolean): Promise<Account>;
  getReactions(status: Status): Reaction[];
  react(statusId: string, reaction: string, active: boolean): Promise<Status>;
  getCustomEmojis(): Promise<CustomEmoji[]>;
}

export type Fetcher = typeof fetch;
