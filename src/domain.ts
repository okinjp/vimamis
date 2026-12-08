export type TimelineKind = "public";

export interface Account {
  id: string;
  displayName: string;
  username: string;
  acct: string;
  avatarUrl: string;
}

export interface Status {
  id: string;
  createdAt: string;
  content: string;
  url: string | null;
  account: Account;
  reblogsCount: number;
  favouritesCount: number;
  repliesCount: number;
}

export interface TimelinePage {
  items: Status[];
  next: string | null;
}

export interface TimelineAdapter {
  getPublicTimeline(limit?: number): Promise<TimelinePage>;
  getNextPage(url: string): Promise<TimelinePage>;
}
