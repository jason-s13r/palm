<script lang="ts">
  import { untrack } from "svelte";
  import Avatar from "../components/Avatar.svelte";
  import ChatDirect from "../components/ChatDirect.svelte";
  import ChatGroupDirect from "../components/ChatGroupDirect.svelte";
  import ChatMessages from "../components/ChatMessages.svelte";
  import ChatSettings from "../components/ChatSettings.svelte";
  import Icon from "../components/Icon.svelte";
  import { ago, type MAccount } from "../lib/api.ts";
  import { auth } from "../lib/auth.svelte.ts";
  import { answerKeyRequests } from "../lib/e2ee.ts";
  import { chat, chatApi, chatHref, noticeText, type ChatChannel, type ChatEmoji, type ChatServer, type ChatServerFull, type ChatThread } from "../lib/chat.svelte.ts";
  import { router } from "../lib/router.svelte.ts";

  /**
   * Chat, laid out as Discord does: a rail of servers (and Direct messages)
   * down the left, the open server's channels beside it, and the
   * conversation. On phones the rail and the list share the screen, and a
   * conversation opens over them.
   */
  let {
    server: serverId,
    channel: channelId,
    dm,
    group,
  }: { server?: string | undefined; channel?: string | undefined; dm?: string | undefined; group?: string | undefined } = $props();

  let filter = $state("");
  let dialog = $state<"" | "create" | "join" | "dm">("");
  let settings = $state(false);
  // A server not in the list (a public one here, opened by its address).
  let visiting = $state<ChatServerFull | null>(null);
  let error = $state("");
  let busy = $state(false);

  // create / join / new message
  let newName = $state("");
  let newPublic = $state(false);
  let joinQuery = $state("");
  let peopleQuery = $state("");
  let people = $state<MAccount[]>([]);
  // People picked for a new message: one opens a direct chat, several a group conversation.
  let picked = $state<MAccount[]>([]);
  let startWith = $state<MAccount[]>([]);

  $effect(() => {
    void auth.current;
    untrack(() => chat.start());
  });

  // Other devices ask for keys to encrypted channels this browser holds: answered while chat is open.
  $effect(() => {
    const me = auth.current?.id;
    const hasEncrypted = chat.servers.some((s) => s.local && s.channels.some((c) => c.encrypted));
    if (!me || !hasEncrypted) return;
    const answer = () => void answerKeyRequests(me).catch(() => undefined);
    answer();
    const t = setInterval(answer, 60_000);
    return () => clearInterval(t);
  });

  const wide = () => matchMedia("(min-width: 761px)").matches;

  const current = $derived<ChatServer | null>(serverId ? (chat.servers.find((s) => s.id === serverId) ?? visiting) : null);
  const texts = $derived(current?.channels.filter((c) => c.kind === "text") ?? []);
  const channel = $derived(current ? (texts.find((c) => c.id === channelId) ?? null) : null);
  /** Whether a conversation is open (on phones it covers the lists). */
  const open = $derived(!!(dm || group || (current && channel)));

  // On a wide screen, opening a server opens its first unread channel, or its first.
  $effect(() => {
    if (!current || channelId || !texts.length || !current.state) return;
    if (!untrack(wide)) return;
    const pick = texts.find((c) => (c.unread ?? 0) > 0) ?? texts[0]!;
    untrack(() => router.go(chatHref(current, pick), true));
  });

  // The address carries the server's and channel's names, kept up to date as they're renamed.
  $effect(() => {
    if (!current) return;
    const href = chatHref(current, channel);
    if (decodeURIComponent(router.path) !== decodeURIComponent(href)) untrack(() => router.go(href + router.search, true));
  });

  // A server the person isn't in yet (opened by link): read it to show the join button.
  $effect(() => {
    const id = serverId;
    if (!id || !chat.loaded || chat.servers.some((s) => s.id === id)) {
      visiting = null;
      return;
    }
    untrack(() => {
      chatApi
        .server(id)
        .then((s) => (visiting = s))
        .catch(() => (visiting = null));
    });
  });

  // The open group's custom emoji, and the thread open beside the channel.
  let emojis = $state<ChatEmoji[]>([]);
  let thread = $state<ChatThread | null>(null);
  $effect(() => {
    const id = current?.id;
    emojis = [];
    if (!id || !current?.state) return;
    untrack(() => chatApi.emojis(id).then((e) => (emojis = e)).catch(() => undefined));
  });
  $effect(() => {
    void channel?.id;
    thread = null;
  });

  const unreadIn = (s: ChatServer) => s.channels.reduce((n, c) => n + (c.unread ?? 0), 0);
  const mentionsIn = (s: ChatServer) => s.channels.reduce((n, c) => n + (c.mentions ?? 0), 0);
  // Public groups here, offered in the join dialog.
  let directory = $state<ChatServer[]>([]);
  $effect(() => {
    if (dialog !== "join") return;
    untrack(() => chatApi.directory().then((d) => (directory = d.servers.filter((s) => !chat.servers.some((x) => x.id === s.id))), () => (directory = [])));
  });
  const dmUnread = $derived(chat.conversations.filter((c) => c.unread && c.accounts.length === 1).length);

  /** Channels in order, each under its category (uncategorised first). */
  const grouped = $derived.by(() => {
    if (!current) return [] as { category: ChatChannel | null; channels: ChatChannel[] }[];
    const all = current.channels;
    const categories = all.filter((c) => c.kind === "category");
    const loose = all.filter((c) => c.kind !== "category" && !categories.some((k) => k.id === c.category_id));
    const q = filter.trim().toLowerCase();
    const keep = (c: ChatChannel) => !q || c.name.toLowerCase().includes(q);
    return [
      { category: null, channels: loose.filter(keep) },
      ...categories.map((k) => ({ category: k, channels: all.filter((c) => c.category_id === k.id && c.kind !== "category").filter(keep) })),
    ].filter((g) => g.channels.length || g.category);
  });

  interface DmRow {
    key: string;
    href: string;
    name: string;
    avatar: string | null;
    preview: string;
    at: string | null;
    unread: boolean;
    active: boolean;
  }

  const dms = $derived.by<DmRow[]>(() => {
    const me = auth.current?.id;
    const q = filter.trim().toLowerCase();
    return chat.conversations
      .filter((c) => c.accounts.length >= 1)
      .map((c) => {
        const other = c.accounts[0]!;
        const several = c.accounts.length > 1;
        // Inline tags (mention links) go without a gap, so "@jason" stays one word; blocks and breaks become spaces.
        const text = (c.last_status?.content ?? "")
          .replace(/<(br|\/p|\/div|\/li)\b[^>]*>/gi, " ")
          .replace(/<[^>]+>/g, "")
          .replace(/&nbsp;|\s+/g, " ")
          .trim()
          .replace(/^(@[\w.-]+(@[\w.-]+)?\s*)+/, "")
          .trim();
        return {
          key: c.id,
          href: several ? `/chat/dm/c/${c.id}` : `/chat/dm/${other.id}?c=${c.id}`,
          name: several ? c.accounts.map((a) => (a.display_name || a.username).split(" ")[0]).join(", ") : other.display_name || other.username,
          avatar: other.avatar,
          preview: `${c.last_status?.account.id === me ? "You: " : ""}${text || "Picture"}`,
          at: c.last_status?.created_at ?? null,
          unread: c.unread,
          active: several ? group === c.id : dm === other.id,
        };
      })
      .filter((r) => !q || r.name.toLowerCase().includes(q))
      .sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
  });

  const preview = (c: ChatChannel) => {
    const m = c.last_message;
    if (!m) return c.topic ?? "";
    if (m.system) return noticeText(m);
    const body = m.deleted
      ? "deleted a message"
      : m.encrypted
        ? "🔒 Encrypted message"
        : m.text || (m.attachments[0]?.sticker ? `Sticker: ${m.attachments[0].sticker.name}` : "📎 Attachment");
    return `${m.mine ? "You" : (m.account?.display_name ?? "")}: ${body}`;
  };

  const conversationId = $derived(new URLSearchParams(router.search).get("c"));

  async function create(e: Event) {
    e.preventDefault();
    busy = true;
    error = "";
    try {
      const made = await chatApi.create({ name: newName, public: newPublic });
      await chat.refresh();
      dialog = "";
      newName = "";
      router.go(chatHref(made));
    } catch (err) {
      error = (err as Error).message;
    } finally {
      busy = false;
    }
  }

  async function join(query: string, e?: Event) {
    e?.preventDefault();
    busy = true;
    error = "";
    try {
      const joined = await chatApi.join(query);
      await chat.refresh();
      dialog = "";
      joinQuery = "";
      visiting = null;
      router.go(chatHref(joined));
    } catch (err) {
      error = (err as Error).message;
    } finally {
      busy = false;
    }
  }

  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  function findPeople() {
    clearTimeout(searchTimer);
    const q = peopleQuery.trim();
    if (q.length < 2) {
      people = [];
      return;
    }
    searchTimer = setTimeout(async () => {
      people = await chatApi.findPeople(q).catch(() => []);
    }, 250);
  }

  function close() {
    dialog = "";
    error = "";
    picked = [];
    peopleQuery = "";
    people = [];
  }

  function pick(p: MAccount) {
    picked = picked.some((x) => x.id === p.id) ? picked.filter((x) => x.id !== p.id) : [...picked, p];
    peopleQuery = "";
    people = [];
  }

  function startMessage() {
    if (!picked.length) return;
    if (picked.length === 1) router.go(`/chat/dm/${picked[0]!.id}`);
    else {
      startWith = picked;
      router.go("/chat/dm/new");
    }
    close();
  }

  // The filter is per list.
  $effect(() => {
    void serverId;
    filter = "";
  });
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && close()} />

{#if !auth.current}
  <div class="empty card">Sign in to chat.</div>
{:else}
  <div class="chat" class:open>
    <nav class="rail" aria-label="Groups">
      <a class="tab" href="/chat" aria-current={!serverId ? "page" : undefined} title="Direct messages" aria-label="Direct messages">
        <span class="pill"></span>
        <span class="icon-tile"><Icon name="chat" size={22} /></span>
        {#if dmUnread}<span class="badge">{dmUnread}</span>{/if}
      </a>
      <span class="sep"></span>
      {#each chat.servers as s (s.id)}
        <a class="tab" href={chatHref(s)} aria-current={s.id === serverId ? "page" : undefined} title={s.name} aria-label={s.name} class:pending={s.state === "pending"}>
          <span class="pill" class:dot={unreadIn(s) > 0}></span>
          <Avatar src={s.icon} name={s.name} size={44} />
          {#if mentionsIn(s)}<span class="badge">@{mentionsIn(s) > 1 ? mentionsIn(s) : ""}</span>{:else if unreadIn(s)}<span class="badge quiet">{unreadIn(s) > 99 ? "99+" : unreadIn(s)}</span>{/if}
        </a>
      {/each}
      {#if visiting}
        <a class="tab" href={chatHref(visiting)} aria-current="page" title={visiting.name}><span class="pill"></span><Avatar src={visiting.icon} name={visiting.name} size={44} /></a>
      {/if}
      <button class="tab action" title="New group" aria-label="New group" onclick={() => (dialog = "create")}><span class="icon-tile"><Icon name="plus" size={22} /></span></button>
      <button class="tab action" title="Join a group" aria-label="Join a group" onclick={() => (dialog = "join")}><span class="icon-tile"><Icon name="compass" size={22} /></span></button>
    </nav>

    <aside class="list" aria-label={current ? `${current.name} channels` : "Direct messages"}>
      {#if current}
        <header>
          <button class="heading" onclick={() => current?.state && (settings = true)} disabled={!current.state} aria-label="{current.name}: group settings">
            <strong>{current.name}</strong>
            <small>{current.handle}{#if !current.local} · on {current.domain}{/if}</small>
          </button>
          {#if current.state}<button class="icon" aria-label="Group settings" onclick={() => (settings = true)}><Icon name="gear" size={19} /></button>{/if}
        </header>
        {#if current.channels.length > 6}<input class="filter" type="search" placeholder="Find a channel" bind:value={filter} />{/if}
        <nav class="rows">
          {#if !current.state}
            <div class="hello">
              {#if current.description}<p>{current.description}</p>{/if}
              <p>{current.member_count} members. Join to read and write here.</p>
              <button class="btn primary" disabled={busy} onclick={() => join(current!.handle)}>Join group</button>
              {#if error}<p class="error">{error}</p>{/if}
            </div>
          {:else if current.state === "pending"}
            <p class="hello">Waiting for {current.domain} to let you in…</p>
          {/if}
          {#each grouped as g (g.category?.id ?? "")}
            {#if g.category}<h3>{g.category.name}</h3>{/if}
            {#each g.channels as c (c.id)}
              {#if c.kind === "text"}
                <a class="row channel" href={chatHref(current, c)} aria-current={c.id === channelId ? "page" : undefined} class:unread={(c.unread ?? 0) > 0}>
                  <span class="hash"><Icon name={c.encrypted ? "lock" : c.private ? "eyeoff" : "hash"} size={18} /></span>
                  <span class="body">
                    <span class="line"><strong>{c.name}</strong>{#if c.last_message}<time>{ago(c.last_message.created_at)}</time>{/if}</span>
                    {#if preview(c)}<span class="line"><span class="preview">{preview(c)}</span>{#if c.mentions}<span class="count at" title="Mentions you">@</span>{/if}{#if c.unread}<span class="count">{c.unread > 98 ? "99+" : c.unread}</span>{/if}</span>{/if}
                  </span>
                </a>
              {:else}
                <span class="row channel voice" title="Voice channels aren't available in palm"><span class="hash"><Icon name="video" size={18} /></span><span class="body"><span class="line"><strong>{c.name}</strong></span></span></span>
              {/if}
            {/each}
          {/each}
        </nav>
      {:else if serverId && chat.loaded}
        <div class="hello"><p>That group isn't here, or you're not in it.</p></div>
      {:else}
        <header>
          <span class="heading"><strong>Direct messages</strong></span>
          <button class="icon" aria-label="New message" title="New message" onclick={() => (dialog = "dm")}><Icon name="edit" size={19} /></button>
        </header>
        <input class="filter" type="search" placeholder="Search people" bind:value={filter} />
        <nav class="rows">
          {#each dms as r (r.key)}
            <a class="row" href={r.href} aria-current={r.active ? "page" : undefined} class:unread={r.unread}>
              <Avatar src={r.avatar} name={r.name} size={42} />
              <span class="body">
                <span class="line"><strong>{r.name}</strong>{#if r.at}<time>{ago(r.at)}</time>{/if}</span>
                <span class="line"><span class="preview">{r.preview}</span>{#if r.unread}<span class="count dotted"></span>{/if}</span>
              </span>
            </a>
          {:else}
            <div class="hello">
              {#if !chat.loaded}
                <p>Loading…</p>
              {:else if chat.servers.length}
                <p>No direct messages yet.</p>
                <button class="btn" onclick={() => (dialog = "dm")}>New message</button>
              {:else}
                <p>No chats yet.</p>
                <p>Start a group for your friends, join one with an invite link or a handle like <code>name@instance</code>, or message someone directly.</p>
                <button class="btn primary" onclick={() => (dialog = "create")}>New group</button>
              {/if}
            </div>
          {/each}
        </nav>
      {/if}
      {#if !chat.live && chat.loaded}<p class="offline" title="New messages are checked every few seconds">Not live: checking every few seconds</p>{/if}
    </aside>

    <section class="pane">
      {#if group}
        {#key group}<ChatGroupDirect conversationId={group === "new" ? null : group} to={startWith} />{/key}
      {:else if dm}
        {#key dm}<ChatDirect accountId={dm} {conversationId} />{/key}
      {:else if current && channel}
        <header class="head">
          <a href={chatHref(current)} class="back" aria-label="Back to channels"><Icon name="back" size={22} /></a>
          <span class="hash"><Icon name={channel.encrypted ? "lock" : channel.private ? "eyeoff" : "hash"} size={20} /></span>
          <span class="title"><strong>{channel.name}</strong>{#if channel.topic}<small>{channel.topic}</small>{:else}<small>{current.name}</small>{/if}</span>
          <span class="members"><Icon name="users" size={16} />{current.member_count}</span>
        </header>
        {#key channel.id}
          <ChatMessages server={current} {channel} {emojis} canWrite={current.state === "active"} canModerate={current.can_manage} onthread={(t) => (thread = t)} />
        {/key}
        {#if thread}
          <div class="thread" role="complementary" aria-label="Thread">
            <header class="head">
              <button class="back" aria-label="Close thread" onclick={() => (thread = null)}><Icon name="back" size={22} /></button>
              <span class="hash"><Icon name="chat" size={20} /></span>
              <span class="title"><strong>{thread.name}</strong><small>Thread in #{channel.name}</small></span>
              <button class="icon wide-only" aria-label="Close thread" onclick={() => (thread = null)}><Icon name="close" size={18} /></button>
            </header>
            {#key thread.id}
              <ChatMessages server={current} {channel} {emojis} {thread} canWrite={current.state === "active"} canModerate={current.can_manage} />
            {/key}
          </div>
        {/if}
      {:else}
        <div class="nothing">
          <Icon name="chat" size={40} />
          <p>{current ? (texts.length ? "Pick a channel." : "This group has no text channels yet.") : "Pick a chat, or start one."}</p>
        </div>
      {/if}
    </section>
  </div>

  {#if settings && current}<ChatSettings serverId={current.id} onclose={() => ((settings = false), void chat.refresh())} />{/if}

  {#if dialog}
    <button class="scrim" aria-label="Close" onclick={close}></button>
    <div class="dialog" role="dialog" aria-modal="true">
      {#if dialog === "create"}
        <form onsubmit={create}>
          <h2>New group</h2>
          <p class="muted">A place to talk with channels, hosted here at {location.host}. People join from palm or from Harmony instances.</p>
          <label>Name <input bind:value={newName} placeholder="Group name" maxlength="100" required /></label>
          <label class="check"><input type="checkbox" bind:checked={newPublic} /> Public: anyone can find and join it by its handle. Otherwise people need an invite link.</label>
          {#if error}<p class="error">{error}</p>{/if}
          <div class="actions"><button type="button" class="btn" onclick={close}>Cancel</button><button class="btn primary" type="submit" disabled={busy || !newName.trim()}>Create</button></div>
        </form>
      {:else if dialog === "join"}
        <form onsubmit={(e) => join(joinQuery, e)}>
          <h2>Join a group</h2>
          <p class="muted">Paste an invite link, a group's address, or its handle (<code>name@instance</code>). Groups on other palm or Harmony instances ask their host to let you in.</p>
          <input bind:value={joinQuery} placeholder="Invite link or name@instance" required />
          {#if error}<p class="error">{error}</p>{/if}
          {#if directory.length}
            <h3 class="dir">Public groups on {location.host}</h3>
            <ul class="people">
              {#each directory as s (s.id)}
                <li><button type="button" class="dir-row" onclick={() => join(s.handle)}><Avatar src={s.icon} name={s.name} size={32} /><span><strong>{s.name}</strong><small>{s.member_count} members{#if s.description} · {s.description}{/if}</small></span></button></li>
              {/each}
            </ul>
          {/if}
          <div class="actions"><button type="button" class="btn" onclick={close}>Cancel</button><button class="btn primary" type="submit" disabled={busy || !joinQuery.trim()}>{busy ? "Looking…" : "Join"}</button></div>
        </form>
      {:else}
        <div>
          <h2>New message</h2>
          <input bind:value={peopleQuery} oninput={findPeople} placeholder="Search people, or @name@instance" />
          {#if picked.length}
            <div class="picked">
              {#each picked as p (p.id)}
                <button type="button" class="chip" onclick={() => pick(p)} aria-label="Remove {p.display_name || p.username}"><Avatar src={p.avatar} name={p.display_name || p.username} size={20} />{p.display_name || p.username}<Icon name="close" size={12} /></button>
              {/each}
            </div>
          {/if}
          <ul class="people">
            {#each people as p (p.id)}
              <li><button type="button" class="person" onclick={() => pick(p)}><Avatar src={p.avatar} name={p.display_name || p.username} size={32} /><span><strong>{p.display_name || p.username}</strong><small>@{p.acct}</small></span>{#if picked.some((x) => x.id === p.id)}<span class="tick">✓</span>{/if}</button></li>
            {/each}
          </ul>
          <div class="actions">
            <button type="button" class="btn" onclick={close}>Cancel</button>
            <button type="button" class="btn primary" disabled={!picked.length} onclick={startMessage}>{picked.length > 1 ? `Message ${picked.length} people` : "Message"}</button>
          </div>
        </div>
      {/if}
    </div>
  {/if}
{/if}

<style>
  .chat {
    display: grid; grid-template-columns: 72px 260px minmax(0, 1fr);
    height: calc(100dvh - 56px - 40px); min-height: 420px;
    background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); overflow: hidden;
  }

  /* The server rail. */
  .rail { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 10px 0; overflow-y: auto; background: var(--sunk); border-right: 1px solid var(--line); scrollbar-width: none; }
  .tab { position: relative; display: flex; align-items: center; justify-content: center; width: 72px; flex-shrink: 0; color: var(--ink-2); }
  .tab:hover { text-decoration: none; }
  .tab :global(.avatar), .icon-tile { border-radius: 50% !important; transition: border-radius 0.15s; }
  .tab:hover :global(.avatar), .tab[aria-current="page"] :global(.avatar), .tab:hover .icon-tile, .tab[aria-current="page"] .icon-tile { border-radius: 14px !important; }
  .icon-tile { width: 44px; height: 44px; display: flex; align-items: center; justify-content: center; background: var(--surface); color: var(--ink); border: 1px solid var(--line); box-sizing: border-box; }
  .tab[aria-current="page"] .icon-tile { background: var(--accent); color: var(--accent-ink); border-color: transparent; }
  .action .icon-tile { color: var(--accent); background: transparent; border-style: dashed; }
  .pill { position: absolute; left: 0; width: 4px; height: 0; border-radius: 0 4px 4px 0; background: var(--ink); transition: height 0.15s; }
  .pill.dot { height: 8px; }
  .tab:hover .pill { height: 20px; }
  .tab[aria-current="page"] .pill { height: 36px; }
  .badge { position: absolute; right: 8px; bottom: -2px; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px; background: var(--badge); color: #fff; font-size: 11px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; box-shadow: 0 0 0 3px var(--sunk); }
  .badge.quiet { background: var(--ink-2); }
  .tab.pending { opacity: 0.55; }
  .sep { width: 32px; border-top: 2px solid var(--line); flex-shrink: 0; }

  /* The list beside it: a server's channels, or direct messages. */
  .list { display: flex; flex-direction: column; min-height: 0; min-width: 0; border-right: 1px solid var(--line); }
  .list header { display: flex; align-items: center; gap: 4px; min-height: 56px; padding: 6px 6px 6px 14px; border-bottom: 1px solid var(--line-soft); box-sizing: border-box; }
  .heading { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; text-align: left; color: var(--ink); }
  .heading strong { font-size: 16px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .heading small { color: var(--muted); font-size: 12px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .icon { width: 36px; height: 36px; border-radius: 8px; display: inline-flex; align-items: center; justify-content: center; color: var(--ink); flex-shrink: 0; }
  .icon:hover { background: var(--chip); }
  .filter { margin: 8px 10px 4px; height: 34px; border: 1px solid var(--line); border-radius: 999px; padding: 0 14px; background: var(--bg); color: var(--ink); }
  .rows { flex: 1; overflow-y: auto; padding: 4px 0; }
  .rows h3 { margin: 12px 14px 4px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; color: var(--muted); }
  .row { display: flex; gap: 10px; padding: 8px 12px; color: var(--ink); align-items: center; }
  .row:hover { background: var(--sunk); text-decoration: none; }
  .row[aria-current="page"] { background: var(--accent-soft); }
  .row.channel { padding: 7px 12px 7px 10px; }
  .row .hash { width: 32px; height: 32px; border-radius: 8px; background: var(--chip); display: flex; align-items: center; justify-content: center; color: var(--muted); flex-shrink: 0; }
  .row.unread strong { font-weight: 700; }
  .row:not(.unread) .body strong { font-weight: 500; }
  .row.voice { opacity: 0.5; }
  .body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
  .line { display: flex; align-items: center; gap: 6px; min-width: 0; }
  .line strong { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 15px; }
  .line time { color: var(--muted); font-size: 12px; }
  .preview { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); font-size: 13px; }
  .count { min-width: 20px; height: 20px; padding: 0 6px; border-radius: 999px; background: var(--accent); color: var(--accent-ink); font-size: 11px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; }
  .count.at { background: var(--badge); color: #fff; }
  .count.dotted { min-width: 10px; width: 10px; height: 10px; padding: 0; }
  .hello { padding: 16px; color: var(--muted); font-size: 14px; display: flex; flex-direction: column; gap: 8px; align-items: flex-start; margin: 0; }
  .hello p { margin: 0; }
  .offline { margin: 0; padding: 6px 12px; font-size: 11px; color: var(--muted); border-top: 1px solid var(--line-soft); }

  /* The conversation. */
  .pane { position: relative; display: flex; flex-direction: column; min-height: 0; min-width: 0; background: var(--bg); }
  /* A thread opens over the channel's right side, or over all of it on a phone. */
  .thread { position: absolute; inset: 0 0 0 auto; width: min(440px, 100%); z-index: 5; display: flex; flex-direction: column; background: var(--bg); border-left: 1px solid var(--line); box-shadow: -8px 0 24px rgb(0 0 0 / 0.08); }
  .thread .head .back { display: flex; }
  @media (min-width: 761px) { .thread .head .back { display: none; } }
  @media (max-width: 760px) { .thread .wide-only { display: none; } }
  .pane > :global(*) { min-width: 0; }
  .head { display: flex; align-items: center; gap: 8px; min-height: 56px; padding: 6px 12px; background: var(--surface); border-bottom: 1px solid var(--line); box-sizing: border-box; }
  .head .hash { color: var(--muted); display: flex; }
  .back { display: none; color: var(--ink); padding: 6px; margin-left: -6px; }
  .title { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .title strong, .title small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .title small { color: var(--muted); font-size: 12px; }
  .members { display: inline-flex; align-items: center; gap: 4px; font-size: 13px; color: var(--muted); }
  .nothing { margin: auto; padding: 24px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 6px; color: var(--muted); }
  .muted { color: var(--muted); font-size: 13px; }
  .error { color: var(--danger); font-size: 13px; margin: 0; }

  .scrim { position: fixed; inset: 0; z-index: 40; background: rgb(0 0 0 / 0.35); }
  .dialog { position: fixed; z-index: 41; left: 12px; right: 12px; top: 12vh; margin: 0 auto; max-width: 440px; box-sizing: border-box; background: var(--surface); border-radius: var(--radius); padding: 16px; box-shadow: 0 10px 40px rgb(0 0 0 / 0.25); }
  .dialog form, .dialog > div { display: flex; flex-direction: column; gap: 10px; }
  .dialog h2 { margin: 0; font-size: 18px; }
  .dialog p { margin: 0; }
  .dialog label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; font-weight: 600; }
  .dialog label.check { flex-direction: row; align-items: flex-start; font-weight: 400; gap: 8px; }
  .dialog input:not([type="checkbox"]) { width: 100%; box-sizing: border-box; min-width: 0; height: 38px; border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 0 10px; background: var(--bg); color: var(--ink); font-size: 15px; }
  .actions { display: flex; justify-content: flex-end; gap: 8px; }
  .people { list-style: none; margin: 0; padding: 0; max-height: 300px; overflow-y: auto; }
  .people .person { display: flex; align-items: center; gap: 10px; width: 100%; padding: 6px; border-radius: 8px; color: var(--ink); text-align: left; }
  .people .person:hover { background: var(--chip); }
  .people span { display: flex; flex-direction: column; }
  .people .tick { margin-left: auto; color: var(--accent); font-weight: 700; }
  .picked { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip { display: inline-flex; align-items: center; gap: 6px; padding: 3px 8px 3px 3px; border-radius: 999px; background: var(--chip); color: var(--ink); font-size: 13px; }
  .people small { color: var(--muted); }
  .dir { margin: 6px 0 0; font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px; color: var(--muted); }
  .dir-row { display: flex; align-items: center; gap: 10px; padding: 6px; border-radius: 8px; color: var(--ink); width: 100%; text-align: left; }
  .dir-row:hover { background: var(--chip); }
  .dir-row span { display: flex; flex-direction: column; min-width: 0; }
  .dir-row small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  @media (max-width: 1000px) { .chat { grid-template-columns: 72px 220px minmax(0, 1fr); } }
  @media (max-width: 760px) {
    /* Phones: the rail and the list share the screen; a conversation opens over them. */
    .chat { grid-template-columns: 68px minmax(0, 1fr); border: 0; border-radius: 0; margin: -8px -8px 0; height: calc(100dvh - 56px - 56px - env(safe-area-inset-bottom, 0px)); }
    .tab { width: 68px; }
    .list { border-right: 0; }
    .chat:not(.open) .pane { display: none; }
    .chat.open { grid-template-columns: minmax(0, 1fr); }
    .chat.open .rail, .chat.open .list { display: none; }
    .back { display: flex; }
  }
</style>
