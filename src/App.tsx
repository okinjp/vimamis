import { FormEvent, useState } from "react";
import { createMastodonAdapter } from "./mastodonApi";
import type { Status } from "./domain";
import "./styles.css";

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("ja-JP", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function htmlToText(value: string): string {
  const document = new DOMParser().parseFromString(value, "text/html");
  return document.body.textContent ?? "";
}

function StatusCard({ status }: { status: Status }) {
  return (
    <article className="status-card">
      <img className="avatar" src={status.account.avatarUrl} alt="" />
      <div className="status-body">
        <div className="status-meta">
          <strong>{status.account.displayName || status.account.username}</strong>
          <span>@{status.account.acct}</span>
          <time dateTime={status.createdAt}>{formatDate(status.createdAt)}</time>
        </div>
        <div className="status-content">{htmlToText(status.content)}</div>
        <div className="status-actions" aria-label="投稿の情報">
          <span>返信 {status.repliesCount}</span>
          <span>ブースト {status.reblogsCount}</span>
          <span>お気に入り {status.favouritesCount}</span>
        </div>
      </div>
    </article>
  );
}

export default function App() {
  const [origin, setOrigin] = useState("");
  const [statuses, setStatuses] = useState<Status[]>([]);
  const [nextPage, setNextPage] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  function mergeStatuses(current: Status[], incoming: Status[]): Status[] {
    const seen = new Set(current.map((status) => status.id));
    return [...current, ...incoming.filter((status) => !seen.has(status.id))];
  }

  async function loadTimeline(event: FormEvent) {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      const adapter = createMastodonAdapter(origin);
      const page = await adapter.getPublicTimeline();
      setStatuses(page.items);
      setNextPage(page.next);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "予期しないエラーが発生しました。");
    } finally {
      setLoading(false);
    }
  }

  async function loadNextPage() {
    if (!nextPage) return;
    setError("");
    setLoadingMore(true);
    try {
      const page = await createMastodonAdapter(origin).getNextPage(nextPage);
      setStatuses((current) => mergeStatuses(current, page.items));
      setNextPage(page.next);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "予期しないエラーが発生しました。");
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <main className="app-shell">
      <header className="app-header">
        <p className="eyebrow">Mastodon compatible client</p>
        <h1>vimamis</h1>
        <p>接続先を指定して公開タイムラインを表示します。</p>
      </header>
      <form id="instance-form" className="instance-form" onSubmit={loadTimeline}>
        <label htmlFor="instance">インスタンス</label>
        <div className="instance-controls">
          <input
            id="instance"
            type="text"
            value={origin}
            onChange={(event) => setOrigin(event.target.value)}
            placeholder="mastodon.social"
            required
          />
          <button type="submit" disabled={loading || loadingMore}>
            {loading ? "読み込み中…" : "接続"}
          </button>
        </div>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      <section aria-live="polite">
        {statuses.length > 0 && (
          <button className="refresh" type="submit" form="instance-form" disabled={loading || loadingMore}>
            再読み込み
          </button>
        )}
        {statuses.length === 0 && !loading && !error ? (
          <p className="empty-state">タイムラインはまだ読み込まれていません。</p>
        ) : (
          <div className="timeline">
            {statuses.map((status) => <StatusCard key={status.id} status={status} />)}
            {nextPage && (
              <button
                className="load-more"
                type="button"
                onClick={loadNextPage}
                disabled={loadingMore}
              >
                {loadingMore ? "読み込み中…" : "次の投稿を読み込む"}
              </button>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
