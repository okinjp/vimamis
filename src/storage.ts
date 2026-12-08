import type { DraftRecord, SavedAccount } from "./domain";

const ACCOUNTS_KEY = "vimamis.accounts.v1";
const DRAFTS_KEY = "vimamis.drafts.v1";
const ACTIVE_KEY = "vimamis.active-account.v1";

function read<T>(key: string, fallback: T): T {
  const raw = localStorage.getItem(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error("保存済みデータを読み取れませんでした。アプリのサイトデータを確認してください。");
  }
}

export function getAccounts(): SavedAccount[] {
  return read(ACCOUNTS_KEY, []);
}

export function saveAccount(account: SavedAccount): void {
  const accounts = getAccounts();
  const index = accounts.findIndex((item) => item.key === account.key);
  if (index >= 0) accounts[index] = account;
  else accounts.push(account);
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
}

export function removeAccount(key: string): void {
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(getAccounts().filter((item) => item.key !== key)));
  const drafts = getDrafts();
  delete drafts[key];
  localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
  if (getActiveAccountKey() === key) localStorage.removeItem(ACTIVE_KEY);
}

export function getActiveAccountKey(): string | null {
  return localStorage.getItem(ACTIVE_KEY);
}

export function setActiveAccountKey(key: string): void {
  localStorage.setItem(ACTIVE_KEY, key);
}

export function getDrafts(): Record<string, DraftRecord> {
  return read(DRAFTS_KEY, {});
}

export function saveDraft(accountKey: string, draft: DraftRecord): void {
  const drafts = getDrafts();
  drafts[accountKey] = draft;
  localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
}

export function removeDraft(accountKey: string): void {
  const drafts = getDrafts();
  delete drafts[accountKey];
  localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
}
