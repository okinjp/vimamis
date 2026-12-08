import type { SavedAccount } from "./domain";
import type { Adapter } from "./adapters/types";
import { createMastodonAdapter } from "./mastodonApi";
import { createMisskeyAdapter } from "./misskeyApi";

export function createAdapter(account: Pick<SavedAccount, "origin" | "kind" | "accessToken">): Adapter {
  if (account.kind === "misskey") {
    return createMisskeyAdapter(account.origin, account.accessToken);
  }
  return createMastodonAdapter(account.origin, fetch, account.accessToken);
}
