import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { createAdapter } from "./adapterFactory";
import { beginOidcFreeAuth, completeAuth } from "./auth";
import { createMastodonAdapter } from "./mastodonApi";
import type {
  Account,
  AdapterKind,
  Capability,
  Notification,
  SavedAccount,
  SearchResults,
  Status,
  StatusDraft,
  TimelineKind,
  TimelineList,
  Visibility,
} from "./domain";
import type { Adapter } from "./adapters/types";
import {
  getAccounts,
  getActiveAccountKey,
  getDrafts,
  removeAccount,
  removeDraft,
  saveAccount,
  saveDraft,
  setActiveAccountKey,
} from "./storage";
import { formatDate, htmlToText, mergeById, sanitizeHtml } from "./text";
import "./styles.css";

type View = "timeline" | "notifications" | "search" | "discover" | "settings";

function firstError(reason: unknown): string {
  return reason instanceof Error ? reason.message : "予期しないエラーが発生しました。";
}

function AccountBadge({ account, onOpen }: { account: Account; onOpen?: (account: Account) => void }) {
  return (
    <button className="account-badge" type="button" onClick={() => onOpen?.(account)} disabled={!onOpen}>
      <img className="avatar small" src={account.avatarUrl} alt="" />
      <span>
        <strong>{account.displayName || account.username}</strong>
        <small>@{account.acct}</small>
      </span>
    </button>
  );
}

interface StatusCardProps {
  status: Status;
  interactive: boolean;
  favouriteSupported: boolean;
  onAction: (status: Status, action: "favourite" | "reblog" | "bookmark" | "pin") => void;
  onReact: (status: Status, emoji: string) => void;
  onReply: (status: Status) => void;
  onEdit: (status: Status) => void;
  onDelete: (status: Status) => void;
  onOpenAccount: (account: Account) => void;
  onOpenThread: (status: Status) => void;
}

function StatusCard({
  status,
  interactive,
  favouriteSupported,
  onAction,
  onReact,
  onReply,
  onEdit,
  onDelete,
  onOpenAccount,
  onOpenThread,
}: StatusCardProps) {
  const [reaction, setReaction] = useState("");
  const displayed = status.reblog ?? status;
  return (
    <article className="status-card">
      {status.reblog && <p className="boosted-by">{status.account.displayName} がブースト</p>}
      <AccountBadge account={displayed.account} onOpen={onOpenAccount} />
      <div className="status-body">
        <div className="status-meta">
          <time dateTime={displayed.createdAt}>{formatDate(displayed.createdAt)}</time>
          {displayed.visibility !== "public" && <span>{displayed.visibility}</span>}
        </div>
        {displayed.spoilerText && <details>
          <summary>{htmlToText(displayed.spoilerText)}</summary>
          <div className="status-content" dangerouslySetInnerHTML={{ __html: sanitizeHtml(displayed.content) }} />
        </details>}
        {!displayed.spoilerText && <div className="status-content" dangerouslySetInnerHTML={{ __html: sanitizeHtml(displayed.content) }} />}
        {displayed.attachments.length > 0 && (
          <div className="attachments">
            {displayed.attachments.map((attachment) => {
              if (attachment.type === "image" || attachment.type === "gifv") {
                return <img key={attachment.id} src={attachment.previewUrl ?? attachment.url} alt={attachment.description ?? ""} />;
              }
              if (attachment.type === "video") {
                return <video key={attachment.id} src={attachment.url} controls aria-label={attachment.description ?? "動画"} />;
              }
              if (attachment.type === "audio") {
                return <audio key={attachment.id} src={attachment.url} controls aria-label={attachment.description ?? "音声"} />;
              }
              return <a key={attachment.id} href={attachment.url} target="_blank" rel="noreferrer">添付ファイル</a>;
            })}
          </div>
        )}
        <div className="status-actions" aria-label="投稿への操作">
          <button type="button" onClick={() => onOpenThread(displayed)}>会話 {displayed.repliesCount}</button>
          <button type="button" onClick={() => onReply(displayed)} disabled={!interactive}>返信</button>
          <button type="button" onClick={() => onAction(displayed, "reblog")} disabled={!interactive} aria-pressed={displayed.reblogged}>↻ {displayed.reblogsCount}</button>
          {favouriteSupported && <button type="button" onClick={() => onAction(displayed, "favourite")} disabled={!interactive} aria-pressed={displayed.favourited}>☆ {displayed.favouritesCount}</button>}
          <button type="button" onClick={() => onAction(displayed, "bookmark")} disabled={!interactive} aria-pressed={displayed.bookmarked}>保存</button>
          <button type="button" onClick={() => onAction(displayed, "pin")} disabled={!interactive} aria-pressed={displayed.pinned}>固定</button>
          {displayed.url && <a href={displayed.url} target="_blank" rel="noreferrer">元投稿</a>}
          {interactive && <button type="button" onClick={() => onEdit(displayed)}>編集</button>}
          {interactive && <button type="button" onClick={() => onDelete(displayed)}>削除</button>}
        </div>
        <div className="reactions" aria-label="リアクション">
          {displayed.reactions.map((item) => (
            <button
              key={item.name}
              type="button"
              className={item.me ? "active" : ""}
              onClick={() => onReact(displayed, item.name)}
              disabled={!interactive}
            >
              {item.url ? <img src={item.url} alt={item.name} /> : item.name} {item.count}
            </button>
          ))}
          {interactive && <form onSubmit={(event) => {
            event.preventDefault();
            if (reaction.trim()) onReact(displayed, reaction.trim());
            setReaction("");
          }}>
            <label className="sr-only" htmlFor={`reaction-${displayed.id}`}>絵文字リアクション</label>
            <input id={`reaction-${displayed.id}`} value={reaction} onChange={(event) => setReaction(event.target.value)} placeholder="+ 絵文字" />
          </form>}
        </div>
      </div>
    </article>
  );
}

function App() {
  const [accounts, setAccounts] = useState<SavedAccount[]>(getAccounts);
  const [activeKey, setActiveKey] = useState<string | null>(() => {
    const active = getActiveAccountKey();
    return active && getAccounts().some((account) => account.key === active) ? active : getAccounts()[0]?.key ?? null;
  });
  const [origin, setOrigin] = useState("");
  const [loginKind, setLoginKind] = useState<AdapterKind>("mastodon");
  const [publicAdapter, setPublicAdapter] = useState<Adapter | null>(null);
  const [statuses, setStatuses] = useState<Status[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [nextPage, setNextPage] = useState<string | null>(null);
  const [view, setView] = useState<View>("timeline");
  const [timelineKind, setTimelineKind] = useState<TimelineKind>("home");
  const [lists, setLists] = useState<TimelineList[]>([]);
  const [selectedList, setSelectedList] = useState("");
  const [trends, setTrends] = useState<Status[]>([]);
  const [capabilities, setCapabilities] = useState<Capability[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [statusText, setStatusText] = useState("");
  const [spoilerText, setSpoilerText] = useState("");
  const [visibility, setVisibility] = useState<Visibility>("public");
  const [replyId, setReplyId] = useState<string | undefined>();
  const [editingId, setEditingId] = useState<string | undefined>();
  const [mediaFiles, setMediaFiles] = useState<File[]>([]);
  const [mediaDescriptions, setMediaDescriptions] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResults | null>(null);
  const [profile, setProfile] = useState<Account | null>(null);
  const [thread, setThread] = useState<Status[]>([]);
  const [online, setOnline] = useState(navigator.onLine);
  const [showConnect, setShowConnect] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [profileNote, setProfileNote] = useState("");
  const [profileLocked, setProfileLocked] = useState(false);
  const [profileAvatar, setProfileAvatar] = useState<File | undefined>();
  const [profileHeader, setProfileHeader] = useState<File | undefined>();
  const [draftLoadedForKey, setDraftLoadedForKey] = useState<string | null>(null);
  const callbackHandled = useRef(false);
  const requestSequence = useRef(0);
  const activeAccount = accounts.find((account) => account.key === activeKey) ?? null;
  const authenticatedAdapter = useMemo(() => activeAccount ? createAdapter(activeAccount) : null, [activeAccount]);
  const adapter = authenticatedAdapter ?? publicAdapter;
  const interactive = Boolean(authenticatedAdapter);
  const adapterRef = useRef<Adapter | null>(adapter);
  adapterRef.current = adapter;

  useEffect(() => {
    const updateOnline = () => setOnline(navigator.onLine);
    window.addEventListener("online", updateOnline);
    window.addEventListener("offline", updateOnline);
    return () => {
      window.removeEventListener("online", updateOnline);
      window.removeEventListener("offline", updateOnline);
    };
  }, []);

  useEffect(() => {
    if (callbackHandled.current || window.location.pathname !== "/auth/callback") return;
    callbackHandled.current = true;
    completeAuth(new URL(window.location.href))
      .then((account) => {
        if (!account) throw new Error("認証セッションが見つかりません。");
        saveAccount(account);
        setActiveAccountKey(account.key);
        setAccounts(getAccounts());
        setActiveKey(account.key);
        history.replaceState(null, "", "/");
      })
      .catch((reason) => setError(firstError(reason)));
  }, []);

  useEffect(() => {
    if (!activeAccount) {
      setDraftLoadedForKey(null);
      return;
    }
    const draft = getDrafts()[activeAccount.key];
    if (draft) {
      setStatusText(draft.text);
      setVisibility(draft.visibility);
      setSpoilerText(draft.spoilerText);
    } else {
      setStatusText("");
      setVisibility("public");
      setSpoilerText("");
      setReplyId(undefined);
      setEditingId(undefined);
    }
    setDraftLoadedForKey(activeAccount.key);
  }, [activeAccount?.key]);

  useEffect(() => {
    if (!activeAccount || draftLoadedForKey !== activeAccount.key) return;
    if (statusText || spoilerText) {
      saveDraft(activeAccount.key, {
        accountKey: activeAccount.key,
        text: statusText,
        visibility,
        spoilerText,
        updatedAt: new Date().toISOString(),
      });
    } else {
      removeDraft(activeAccount.key);
    }
  }, [activeAccount, draftLoadedForKey, statusText, visibility, spoilerText]);

  useEffect(() => {
    requestSequence.current += 1;
    setStatuses([]);
    setNotifications([]);
    setNextPage(null);
    setLists([]);
    setCapabilities([]);
    setTrends([]);
    if (adapter) {
      void loadTimeline(true);
      void adapter.getCapabilities().then(setCapabilities).catch((reason) => {
        setCapabilities([{ key: "capabilities", status: "temporary-failure", reason: firstError(reason) }]);
      });
      void adapter.getLists().then(setLists).catch(() => setLists([]));
    }
  }, [adapter, timelineKind]);

  async function loadTimeline(reset = false) {
    if (!adapter) return;
    const sequence = ++requestSequence.current;
    setError("");
    setLoading(true);
    try {
      if (timelineKind === "notifications") {
        const page = await adapter.getNotifications();
        if (sequence !== requestSequence.current) return;
        setNotifications(reset ? page.items : mergeById(notifications, page.items));
        setStatuses([]);
        setNextPage(page.next);
      } else {
        const kind = authenticatedAdapter ? timelineKind : "public";
        const page = await adapter.getTimeline(kind, { listId: selectedList || undefined });
        if (sequence !== requestSequence.current) return;
        setStatuses(reset ? page.items : mergeById(statuses, page.items));
        setNotifications([]);
        setNextPage(page.next);
      }
    } catch (reason) {
      setError(firstError(reason));
    } finally {
      if (sequence === requestSequence.current) setLoading(false);
    }
  }

  async function loadMore() {
    if (!adapter || !nextPage) return;
    const sequence = ++requestSequence.current;
    setLoadingMore(true);
    setError("");
    try {
      if (timelineKind === "notifications") {
        const page = await adapter.getNotifications(nextPage);
        if (sequence !== requestSequence.current) return;
        setNotifications((current) => mergeById(current, page.items));
        setNextPage(page.next);
      } else {
        const page = await adapter.getTimeline(authenticatedAdapter ? timelineKind : "public", {
          pageUrl: nextPage,
          listId: selectedList || undefined,
        });
        if (sequence !== requestSequence.current) return;
        setStatuses((current) => mergeById(current, page.items));
        setNextPage(page.next);
      }
    } catch (reason) {
      setError(firstError(reason));
    } finally {
      setLoadingMore(false);
    }
  }

  async function loadTrends() {
    if (!adapter) return;
    const source = adapter;
    setLoading(true);
    try {
      const result = await source.getTrends();
      if (adapterRef.current !== source) return;
      setTrends(result);
    } catch (reason) {
      setError(firstError(reason));
    } finally {
      setLoading(false);
    }
  }

  async function connectPublic(event: FormEvent) {
    event.preventDefault();
    setError("");
    setStatusText("");
    try {
      const next = loginKind === "misskey"
        ? createAdapter({ origin, kind: "misskey", accessToken: "" })
        : createMastodonAdapter(origin);
      await next.getPublicTimeline(1);
      setPublicAdapter(next);
      setShowConnect(false);
      setTimelineKind("public");
      setStatuses([]);
    } catch (reason) {
      setError(firstError(reason));
    }
  }

  async function authenticate(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      await beginOidcFreeAuth(loginKind, origin);
    } catch (reason) {
      setError(firstError(reason));
    }
  }

  async function submitStatus(event: FormEvent) {
    event.preventDefault();
    if (!authenticatedAdapter || !activeAccount || !online) return;
    setLoading(true);
    setError("");
    try {
      const mediaIds = await Promise.all(mediaFiles.map(async (file, index) =>
        (await authenticatedAdapter.uploadMedia(file, mediaDescriptions[index])).id,
      ));
      const draft: StatusDraft = {
        status: statusText,
        visibility,
        spoilerText,
        inReplyToId: replyId,
        sensitive: Boolean(spoilerText || mediaFiles.length),
        mediaIds,
      };
      const status = editingId
        ? await authenticatedAdapter.editStatus(editingId, draft)
        : await authenticatedAdapter.createStatus(draft);
      if (adapterRef.current !== authenticatedAdapter) return;
      setStatuses((current) => editingId
        ? current.map((item) => item.id === editingId ? status : item)
        : [status, ...current]);
      setStatusText("");
      setSpoilerText("");
      setReplyId(undefined);
      setEditingId(undefined);
      setMediaFiles([]);
      setMediaDescriptions([]);
      removeDraft(activeAccount.key);
    } catch (reason) {
      setError(firstError(reason));
    } finally {
      setLoading(false);
    }
  }

  async function actOnStatus(
    status: Status,
    action: "favourite" | "reblog" | "bookmark" | "pin",
  ) {
    if (!authenticatedAdapter || !online) return;
    setError("");
    try {
      const active = !({
        favourite: status.favourited,
        reblog: status.reblogged,
        bookmark: status.bookmarked,
        pin: status.pinned,
      }[action]);
      const updated = await authenticatedAdapter[action](status.id, active);
      if (adapterRef.current !== authenticatedAdapter) return;
      setStatuses((current) => current.map((item) => item.id === status.id ? updated : item));
    } catch (reason) {
      setError(firstError(reason));
    }
  }

  async function reactToStatus(status: Status, emoji: string) {
    if (!authenticatedAdapter || !online) return;
    const mine = status.reactions.find((item) => item.name === emoji)?.me ?? false;
    try {
      const updated = await authenticatedAdapter.react(status.id, emoji, !mine);
      if (adapterRef.current !== authenticatedAdapter) return;
      setStatuses((current) => current.map((item) => item.id === status.id ? updated : item));
    } catch (reason) {
      setError(firstError(reason));
    }
  }

  async function deleteStatus(status: Status) {
    if (!authenticatedAdapter || !online || !window.confirm("この投稿を削除しますか？")) return;
    try {
      await authenticatedAdapter.deleteStatus(status.id);
      if (adapterRef.current !== authenticatedAdapter) return;
      setStatuses((current) => current.filter((item) => item.id !== status.id));
    } catch (reason) {
      setError(firstError(reason));
    }
  }

  function editStatus(status: Status) {
    setEditingId(status.id);
    setStatusText(htmlToText(status.content));
    setSpoilerText(htmlToText(status.spoilerText));
    setVisibility(status.visibility);
    setReplyId(status.inReplyToId ?? undefined);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function search(event: FormEvent) {
    event.preventDefault();
    if (!adapter || !searchQuery.trim()) return;
    setLoading(true);
    try {
      const source = adapter;
      const result = await source.search(searchQuery.trim());
      if (adapterRef.current !== source) return;
      setSearchResults(result);
    } catch (reason) {
      setError(firstError(reason));
    } finally {
      setLoading(false);
    }
  }

  async function openThread(status: Status) {
    if (!adapter) return;
    const source = adapter;
    setLoading(true);
    try {
      const result = await source.getThread(status.id);
      if (adapterRef.current !== source) return;
      setThread([...result.ancestors, status, ...result.descendants]);
    } catch (reason) {
      setError(firstError(reason));
    } finally {
      setLoading(false);
    }
  }

  async function accountAction(
    account: Account,
    action: "follow" | "mute" | "block",
  ) {
    if (!adapter || !online) return;
    try {
      const active = !account.relationship?.[action === "follow" ? "following" : action === "mute" ? "muting" : "blocking"];
      const source = adapter;
      const updated = await adapter[action](account.id, active);
      if (adapterRef.current !== source) return;
      setProfile(updated);
    } catch (reason) {
      setError(firstError(reason));
    }
  }

  function chooseAccount(key: string) {
    setActiveKey(key);
    setActiveAccountKey(key);
    setPublicAdapter(null);
    setTimelineKind("home");
    setProfile(null);
    setThread([]);
    setSearchResults(null);
    setTrends([]);
    setView("timeline");
    setShowConnect(false);
  }

  function logout(key: string) {
    if (!window.confirm("このアカウントとローカルデータを削除しますか？")) return;
    removeAccount(key);
    const remaining = getAccounts();
    setAccounts(remaining);
    const next = remaining[0]?.key ?? null;
    if (next) chooseAccount(next);
    else {
      setActiveKey(null);
      setSearchResults(null);
      setPublicAdapter(null);
    }
  }

  async function updateProfile(event: FormEvent) {
    event.preventDefault();
    if (!authenticatedAdapter || !activeAccount) return;
    setLoading(true);
    try {
      const user = await authenticatedAdapter.updateProfile({
        displayName: profileName || undefined,
        note: profileNote,
        locked: profileLocked,
        avatar: profileAvatar,
        header: profileHeader,
      });
      const updated: SavedAccount = { ...activeAccount, user, lastActiveAt: new Date().toISOString() };
      saveAccount(updated);
      setAccounts(getAccounts());
      setProfileName("");
      setProfileNote("");
      setProfileAvatar(undefined);
      setProfileHeader(undefined);
      setError("");
    } catch (reason) {
      setError(firstError(reason));
    } finally {
      setLoading(false);
    }
  }

  const statusCards = (items: Status[]) => items.map((status) => (
    <StatusCard
      key={status.id}
      status={status}
      interactive={interactive}
      favouriteSupported={authenticatedAdapter?.kind !== "misskey"}
      onAction={actOnStatus}
      onReact={reactToStatus}
      onReply={(item) => {
        setReplyId(item.id);
        setStatusText(`@${item.account.acct} `);
        window.scrollTo({ top: 0, behavior: "smooth" });
      }}
      onEdit={editStatus}
      onDelete={deleteStatus}
      onOpenAccount={setProfile}
      onOpenThread={openThread}
    />
  ));

  return (
    <div className="layout">
      <aside className="sidebar">
        <a className="brand" href="/">vimamis</a>
        <nav aria-label="主要ナビゲーション">
          <button className={view === "timeline" ? "active" : ""} onClick={() => setView("timeline")}>タイムライン</button>
          <button className={view === "notifications" ? "active" : ""} onClick={() => {
            setView("notifications");
            setTimelineKind("notifications");
          }}>通知</button>
          <button className={view === "search" ? "active" : ""} onClick={() => setView("search")}>検索</button>
          <button className={view === "discover" ? "active" : ""} onClick={() => {
            setView("discover");
            void loadTrends();
          }}>トレンド</button>
          <button className={view === "settings" ? "active" : ""} onClick={() => setView("settings")}>設定</button>
        </nav>
        <section className="account-switcher" aria-label="アカウント">
          <h2>アカウント</h2>
          {accounts.map((account) => (
            <div className={`saved-account ${account.key === activeKey ? "active" : ""}`} key={account.key}>
              <button type="button" onClick={() => chooseAccount(account.key)}>
                <strong>{account.user.displayName}</strong>
                <small>@{account.user.acct}</small>
              </button>
              <button className="danger" type="button" onClick={() => logout(account.key)} aria-label={`${account.user.acct} を削除`}>×</button>
            </div>
          ))}
          <button type="button" className="add-account" onClick={() => setShowConnect(true)}>＋ アカウント追加</button>
        </section>
        <span className={`connection-state ${online ? "online" : "offline"}`}>{online ? "オンライン" : "オフライン"}</span>
      </aside>

      <main className="main">
        <header className="app-header">
          <p className="eyebrow">Mastodon + Misskey</p>
          <h1>{activeAccount ? activeAccount.user.displayName : "vimamis"}</h1>
          <p>{activeAccount ? `@${activeAccount.user.acct}` : "互換 API とリアクションを扱う Web クライアント"}</p>
        </header>

        {(!adapter || showConnect) && (
          <section className="connect-panel">
            <h2>サーバーに接続</h2>
            <p>公開タイムラインの閲覧、またはアカウントを追加できます。</p>
            <label htmlFor="instance">インスタンス</label>
            <input id="instance" type="text" value={origin} onChange={(event) => setOrigin(event.target.value)} placeholder="mastodon.social" required />
            <div className="segmented">
              <button type="button" className={loginKind === "mastodon" ? "active" : ""} onClick={() => setLoginKind("mastodon")}>Mastodon 互換</button>
              <button type="button" className={loginKind === "misskey" ? "active" : ""} onClick={() => setLoginKind("misskey")}>Misskey</button>
            </div>
            <div className="connect-actions">
              <button type="button" onClick={connectPublic} disabled={!origin || loading}>公開 TL を見る</button>
              <button type="button" onClick={authenticate}>ログイン／追加</button>
            </div>
            <p className="security-note">トークンはこのブラウザーに保存されます。共有端末では利用後にアカウントを削除してください。</p>
            {adapter && <button type="button" className="close-connect" onClick={() => setShowConnect(false)}>閉じる</button>}
          </section>
        )}

        {!online && <p className="offline-banner" role="status">オフラインです。保存済み下書きは編集できますが、投稿・取得は再接続後に行われます。</p>}
        {error && <p className="error" role="alert">{error}</p>}

        {interactive && activeAccount && view === "timeline" && (
          <form className="composer" onSubmit={submitStatus}>
            <div className="composer-heading">
              <AccountBadge account={activeAccount.user} />
              {(replyId || editingId) && <span>{editingId ? "編集中" : "返信中"} <button type="button" onClick={() => {
                setReplyId(undefined);
                setEditingId(undefined);
                setStatusText("");
              }}>キャンセル</button></span>}
            </div>
            <label htmlFor="spoiler" className="sr-only">コンテンツ警告</label>
            <input id="spoiler" value={spoilerText} onChange={(event) => setSpoilerText(event.target.value)} placeholder="コンテンツ警告（任意）" />
            <label htmlFor="status-text" className="sr-only">投稿内容</label>
            <textarea id="status-text" value={statusText} onChange={(event) => setStatusText(event.target.value)} rows={5} placeholder="いまなにしてる？" required />
            <div className="composer-controls">
              <label className="file-control">メディア<input type="file" multiple accept="image/*,video/*,audio/*" onChange={(event) => {
                const files = [...event.target.files ?? []];
                setMediaFiles(files);
                setMediaDescriptions(files.map(() => ""));
              }} /></label>
              <label htmlFor="visibility" className="sr-only">公開範囲</label>
              <select id="visibility" value={visibility} onChange={(event) => setVisibility(event.target.value as Visibility)}>
                <option value="public">公開</option>
                <option value="unlisted">未収載</option>
                <option value="private">フォロワー限定</option>
                <option value="direct">ダイレクト</option>
              </select>
              <button type="submit" disabled={loading || !online}>{editingId ? "更新" : "投稿"}</button>
            </div>
            {mediaFiles.map((file, index) => <label className="media-description" key={`${file.name}-${index}`}>
              {file.name} の説明
              <input value={mediaDescriptions[index] ?? ""} onChange={(event) => setMediaDescriptions((current) => current.map((value, item) => item === index ? event.target.value : value))} />
            </label>)}
          </form>
        )}

        {adapter && view === "timeline" && (
          <section>
            <div className="timeline-tabs" role="tablist" aria-label="タイムライン">
              {(["home", "local", "public", "list"] as TimelineKind[]).map((kind) => (
                <button key={kind} role="tab" aria-selected={timelineKind === kind} className={timelineKind === kind ? "active" : ""} onClick={() => setTimelineKind(kind)} disabled={!interactive && kind !== "public"}>
                  {kind === "home" ? "ホーム" : kind === "local" ? "ローカル" : kind === "public" ? "連合" : "リスト"}
                </button>
              ))}
              {timelineKind === "list" && <select aria-label="リスト" value={selectedList} onChange={(event) => {
                setSelectedList(event.target.value);
                if (event.target.value) setTimeout(() => void loadTimeline(true), 0);
              }}>
                <option value="">リストを選択</option>
                {lists.map((list) => <option key={list.id} value={list.id}>{list.title}</option>)}
              </select>}
              <button className="refresh" type="button" onClick={() => loadTimeline(true)} disabled={loading}>再読み込み</button>
            </div>
            <div className="timeline">
              {statusCards(statuses)}
            </div>
          </section>
        )}

        {adapter && view === "notifications" && (
          <section className="timeline">
            {notifications.map((notification) => (
              <article className="notification" key={notification.id}>
                <AccountBadge account={notification.account} onOpen={setProfile} />
                <p>{notification.type}・{formatDate(notification.createdAt)}</p>
                {notification.status && <div className="notification-status">{statusCards([notification.status])}</div>}
              </article>
            ))}
          </section>
        )}

        {adapter && view === "search" && (
          <section>
            <form className="search-form" onSubmit={search}>
              <label htmlFor="search">検索</label>
              <input id="search" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} required />
              <button type="submit" disabled={loading}>検索</button>
            </form>
            {searchResults && <>
              {searchResults.hashtags.length > 0 && <p className="hashtags">{searchResults.hashtags.map((tag) => <span key={tag}>#{tag}</span>)}</p>}
              <div className="account-results">{searchResults.accounts.map((account) => <AccountBadge key={account.id} account={account} onOpen={setProfile} />)}</div>
              <div className="timeline">{statusCards(searchResults.statuses)}</div>
            </>}
          </section>
        )}

        {adapter && view === "discover" && (
          <section>
            <div className="section-heading"><h2>トレンド投稿</h2><button type="button" onClick={loadTrends}>更新</button></div>
            <div className="timeline">{statusCards(trends)}</div>
          </section>
        )}

        {view === "settings" && (
          <section className="settings">
            <h2>設定と互換性</h2>
            {activeAccount && <>
              <form onSubmit={updateProfile}>
                <h3>プロフィール</h3>
                <label>表示名<input value={profileName} onChange={(event) => setProfileName(event.target.value)} placeholder={activeAccount.user.displayName} /></label>
                <label>自己紹介<textarea value={profileNote} onChange={(event) => setProfileNote(event.target.value)} placeholder={htmlToText(activeAccount.user.note)} rows={4} /></label>
                <label>アイコン<input type="file" accept="image/*" onChange={(event) => setProfileAvatar(event.target.files?.[0])} /></label>
                <label>ヘッダー<input type="file" accept="image/*" onChange={(event) => setProfileHeader(event.target.files?.[0])} /></label>
                <label><input type="checkbox" checked={profileLocked} onChange={(event) => setProfileLocked(event.target.checked)} /> 承認制</label>
                <button type="submit" disabled={loading}>プロフィールを更新</button>
              </form>
              <h3>接続情報</h3>
              <dl>
                <dt>サーバー</dt><dd>{activeAccount.origin}</dd>
                <dt>種類</dt><dd>{activeAccount.kind}</dd>
              </dl>
            </>}
            <h3>機能確認</h3>
            <ul className="capabilities">
              {capabilities.map((capability) => <li key={capability.key}><strong>{capability.key}</strong><span>{capability.status}</span>{capability.reason && <small>{capability.reason}</small>}</li>)}
            </ul>
            <h3>データ</h3>
            <p>オフライン下書きはアカウントごとにこのブラウザーへ保存され、投稿完了後に削除されます。認証情報の保護は端末・ブラウザーのセキュリティに依存します。</p>
          </section>
        )}

        {adapter && nextPage && view !== "search" && <button className="load-more" type="button" onClick={loadMore} disabled={loadingMore || loading}>
          {loadingMore ? "読み込み中…" : "さらに読み込む"}
        </button>}
        {loading && <p role="status">読み込み中…</p>}
        {!loading && adapter && statuses.length === 0 && notifications.length === 0 && view === "timeline" && <p className="empty-state">投稿はありません。</p>}
      </main>

      {(profile || thread.length > 0) && (
        <aside className="detail-panel" aria-label="詳細">
          <button className="close-detail" type="button" onClick={() => {
            setProfile(null);
            setThread([]);
          }} aria-label="詳細を閉じる">×</button>
          {profile && (
            <section className="profile">
              {profile.headerUrl && <img className="profile-header" src={profile.headerUrl} alt="" />}
              <img className="avatar profile-avatar" src={profile.avatarUrl} alt="" />
              <h2>{profile.displayName}</h2>
              <p>@{profile.acct}</p>
              <div>{htmlToText(profile.note)}</div>
              <div className="profile-counts"><span>{profile.statusesCount} 投稿</span><span>{profile.followingCount} フォロー</span><span>{profile.followersCount} フォロワー</span></div>
              {interactive && <div className="profile-actions">
                <button type="button" onClick={() => accountAction(profile, "follow")}>フォロー切替</button>
                <button type="button" onClick={() => accountAction(profile, "mute")}>ミュート切替</button>
                <button type="button" onClick={() => accountAction(profile, "block")}>ブロック切替</button>
              </div>}
            </section>
          )}
          {thread.length > 0 && <div className="timeline">{statusCards(thread)}</div>}
        </aside>
      )}
    </div>
  );
}

export default App;
