<script lang="ts">
  import { untrack } from "svelte";
  import Avatar from "../components/Avatar.svelte";
  import ChatDirect from "../components/ChatDirect.svelte";
  import ChatMessages from "../components/ChatMessages.svelte";
  import ChatSettings from "../components/ChatSettings.svelte";
  import Icon from "../components/Icon.svelte";
  import { ago, type MAccount } from "../lib/api.ts";
  import { auth } from "../lib/auth.svelte.ts";
  import { chat, chatApi, chatHref, type ChatServer, type ChatServerFull } from "../lib/chat.svelte.ts";
  import { router } from "../lib/router.svelte.ts";

  let { server: serverId, channel: channelId, dm }: { server?: string | undefined; channel?: string | undefined; dm?: string | undefined } = $props();

  let filter = $state("");
  let dialog = $state<"" | "create" | "join" | "dm">("");
  let settings = $state(false);
  let channelsOpen = $state(false);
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

  $effect(() => {
    void auth.current;
    untrack(() => chat.start());
  });

  const current = $derived<ChatServer | null>(serverId ? (chat.servers.find((s) => s.id === serverId) ?? visiting) : null);
  const texts = $derived(current?.channels.filter((c) => c.kind === "text") ?? []);
  const channel = $derived(current ? (texts.find((c) => c.id === channelId) ?? null) : null);

  // Opening a server goes to its first unread channel, or its first.
  $effect(() => {
    if (!current || channelId || !texts.length) return;
    const pick = texts.find((c) => (c.unread ?? 0) > 0) ?? texts[0]!;
    untrack(() => router.go(chatHref(current, pick), true));
  });

  // The address carries the server's and channel's names, kept up to date as they're renamed.
  $effect(() => {
    if (!current || !channel) return;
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

  const unreadIn = (s: ChatServer) => s.channels.reduce((n, c) => n + (c.unread ?? 0), 0);
  const lastIn = (s: ChatServer) =>
    s.channels
      .map((c) => c.last_message)
      .filter((m): m is NonNullable<typeof m> => !!m)
      .sort((a, b) => Number(b.id) - Number(a.id))[0];

  interface Row {
    key: string;
    href: string;
    name: string;
    avatar: string | null;
    preview: string;
    at: string | null;
    unread: number;
    active: boolean;
    badge?: string;
  }

  const rows = $derived.by<Row[]>(() => {
    const me = auth.current?.id;
    const servers: Row[] = chat.servers.map((s) => {
      const last = lastIn(s);
      return {
        key: `s${s.id}`,
        href: chatHref(s),
        name: s.name,
        avatar: s.icon,
        preview: s.state === "pending" ? `Waiting for ${s.domain}…` : last ? `${last.mine ? "You" : (last.account?.display_name ?? "")}: ${last.deleted ? "deleted a message" : last.text || "📎 Attachment"}` : `${s.handle}`,
        at: last?.created_at ?? null,
        unread: unreadIn(s),
        active: s.id === serverId,
        ...(s.local ? {} : { badge: s.domain }),
      };
    });
    const dms: Row[] = chat.conversations
      .filter((c) => c.accounts.length === 1)
      .map((c) => {
        const other = c.accounts[0]!;
        const text = (c.last_status?.content ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/^(@[\w.-]+(@[\w.-]+)?\s*)+/, "").trim();
        return {
          key: `d${c.id}`,
          href: `/chat/dm/${other.id}?c=${c.id}`,
          name: other.display_name || other.username,
          avatar: other.avatar,
          preview: `${c.last_status?.account.id === me ? "You: " : ""}${text || "Picture"}`,
          at: c.last_status?.created_at ?? null,
          unread: c.unread ? 1 : 0,
          active: dm === other.id,
        };
      });
    const all = [...servers, ...dms].sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
    const q = filter.trim().toLowerCase();
    return q ? all.filter((r) => r.name.toLowerCase().includes(q)) : all;
  });

  const conversationId = $derived(new URLSearchParams(router.search).get("c"));
  const open = $derived(!!(serverId || dm));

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
  }
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && (close(), (channelsOpen = false))} />

{#if !auth.current}
  <div class="empty card">Sign in to chat.</div>
{:else}
  <div class="chat" class:open>
    <aside class="list" aria-label="Chats">
      <header>
        <h1>Chat</h1>
        <button class="icon" aria-label="New message" title="New message" onclick={() => (dialog = "dm")}><Icon name="edit" size={19} /></button>
        <button class="icon" aria-label="Join a server" title="Join a server" onclick={() => (dialog = "join")}><Icon name="link" size={19} /></button>
        <button class="icon" aria-label="New server" title="New server" onclick={() => (dialog = "create")}><Icon name="plus" size={20} /></button>
      </header>
      <input class="filter" type="search" placeholder="Search chats" bind:value={filter} />
      <nav>
        {#each rows as r (r.key)}
          <a class="row" href={r.href} aria-current={r.active ? "page" : undefined}>
            <Avatar src={r.avatar} name={r.name} size={46} />
            <span class="body">
              <span class="line"><strong>{r.name}</strong>{#if r.at}<time>{ago(r.at)}</time>{/if}</span>
              <span class="line"><span class="preview">{r.preview}</span>{#if r.unread}<span class="count">{r.unread > 98 ? "99+" : r.unread}</span>{/if}</span>
              {#if r.badge}<span class="host">{r.badge}</span>{/if}
            </span>
          </a>
        {:else}
          {#if chat.loaded}
            <div class="hello">
              <p>No chats yet.</p>
              <p>Start a server for your friends or family, join one with an invite link or a handle like <code>name@harmony.example</code>, or message someone directly.</p>
              <button class="btn primary" onclick={() => (dialog = "create")}>New server</button>
            </div>
          {:else}
            <p class="hello">Loading…</p>
          {/if}
        {/each}
      </nav>
      {#if !chat.live && chat.loaded}<p class="offline" title="New messages are checked every few seconds">Not live: checking for messages every few seconds</p>{/if}
    </aside>

    <section class="pane">
      {#if dm}
        {#key dm}<ChatDirect accountId={dm} {conversationId} />{/key}
      {:else if current}
        <header class="head">
          <a href="/chat" class="back" aria-label="Back to chats"><Icon name="back" size={22} /></a>
          <Avatar src={current.icon} name={current.name} size={36} />
          <button class="title" onclick={() => (channelsOpen = !channelsOpen)} aria-expanded={channelsOpen}>
            <strong>{current.name}</strong>
            <small>{#if channel}#{channel.name}{#if channel.topic} · {channel.topic}{/if}{:else}{current.handle}{/if}</small>
          </button>
          <span class="members"><Icon name="users" size={16} />{current.member_count}</span>
          {#if current.state}<button class="icon" aria-label="Server settings" onclick={() => (settings = true)}><Icon name="gear" size={20} /></button>{/if}
        </header>
        <div class="room">
          <nav class="channels" class:show={channelsOpen} aria-label="Channels">
            {#each current.channels as c (c.id)}
              {#if c.kind === "category"}
                <h3>{c.name}</h3>
              {:else if c.kind === "text"}
                <a href={chatHref(current, c)} data-replace aria-current={c.id === channelId ? "page" : undefined} onclick={() => (channelsOpen = false)}>
                  <Icon name="hash" size={16} /><span>{c.name}</span>{#if c.unread}<span class="count">{c.unread}</span>{/if}
                </a>
              {:else}
                <span class="voice" title="Voice channels aren't available in palm"><Icon name="video" size={16} /><span>{c.name}</span></span>
              {/if}
            {/each}
          </nav>
          <div class="conversation">
            {#if !current.state}
              <div class="join">
                <Avatar src={current.icon} name={current.name} size={64} />
                <h2>{current.name}</h2>
                {#if current.description}<p>{current.description}</p>{/if}
                <p class="muted">{current.member_count} members · {current.handle}</p>
                <button class="btn primary" disabled={busy} onclick={() => join(current.handle)}>Join server</button>
                {#if error}<p class="error">{error}</p>{/if}
              </div>
            {:else if channel}
              {#key channel.id}
                <ChatMessages server={current} {channel} canWrite={current.state === "active"} canModerate={current.can_manage} />
              {/key}
            {:else}
              <div class="join"><p class="muted">{current.state === "pending" ? `Waiting for ${current.domain} to let you in…` : "This server has no text channels yet."}</p></div>
            {/if}
          </div>
        </div>
      {:else if serverId && chat.loaded}
        <div class="nothing"><p>That server isn't here, or you're not in it.</p><a href="/chat">Back to chats</a></div>
      {:else}
        <div class="nothing">
          <Icon name="chat" size={40} />
          <p>Pick a chat, or start one.</p>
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
          <h2>New server</h2>
          <p class="muted">A place to talk with channels, hosted here at {location.host}. People join from palm or from Harmony instances.</p>
          <label>Name <input bind:value={newName} placeholder="Server name" maxlength="100" required /></label>
          <label class="check"><input type="checkbox" bind:checked={newPublic} /> Public: anyone can find and join it by its handle. Otherwise people need an invite link.</label>
          {#if error}<p class="error">{error}</p>{/if}
          <div class="actions"><button type="button" class="btn" onclick={close}>Cancel</button><button class="btn primary" type="submit" disabled={busy || !newName.trim()}>Create</button></div>
        </form>
      {:else if dialog === "join"}
        <form onsubmit={(e) => join(joinQuery, e)}>
          <h2>Join a server</h2>
          <p class="muted">Paste an invite link, a server's address, or its handle (<code>name@instance</code>). Servers on other palm or Harmony instances ask their host to let you in.</p>
          <input bind:value={joinQuery} placeholder="https://har.mony.lol/invite/…" required />
          {#if error}<p class="error">{error}</p>{/if}
          <div class="actions"><button type="button" class="btn" onclick={close}>Cancel</button><button class="btn primary" type="submit" disabled={busy || !joinQuery.trim()}>{busy ? "Looking…" : "Join"}</button></div>
        </form>
      {:else}
        <div>
          <h2>New message</h2>
          <input bind:value={peopleQuery} oninput={findPeople} placeholder="Search people, or @name@instance" />
          <ul class="people">
            {#each people as p (p.id)}
              <li><a href="/chat/dm/{p.id}" onclick={close}><Avatar src={p.avatar} name={p.display_name || p.username} size={32} /><span><strong>{p.display_name || p.username}</strong><small>@{p.acct}</small></span></a></li>
            {/each}
          </ul>
          <div class="actions"><button type="button" class="btn" onclick={close}>Cancel</button></div>
        </div>
      {/if}
    </div>
  {/if}
{/if}

<style>
  .chat {
    display: grid; grid-template-columns: 300px minmax(0, 1fr);
    height: calc(100dvh - 56px - 40px); min-height: 420px;
    background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); overflow: hidden;
  }
  .list { display: flex; flex-direction: column; min-height: 0; border-right: 1px solid var(--line); }
  .list header { display: flex; align-items: center; gap: 2px; padding: 10px 8px 6px 14px; }
  .list h1 { flex: 1; margin: 0; font-size: 20px; }
  .icon { width: 36px; height: 36px; border-radius: 8px; display: inline-flex; align-items: center; justify-content: center; color: var(--ink); }
  .icon:hover { background: var(--chip); }
  .filter { margin: 0 10px 6px; height: 34px; border: 1px solid var(--line); border-radius: 999px; padding: 0 14px; background: var(--bg); color: var(--ink); }
  .list nav { flex: 1; overflow-y: auto; }
  .row { display: flex; gap: 10px; padding: 8px 12px; color: var(--ink); align-items: center; }
  .row:hover { background: var(--sunk); text-decoration: none; }
  .row[aria-current="page"] { background: var(--accent-soft); }
  .body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .line { display: flex; align-items: center; gap: 6px; min-width: 0; }
  .line strong { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 15px; }
  .line time { color: var(--muted); font-size: 12px; }
  .preview { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); font-size: 13px; }
  .host { font-size: 11px; color: var(--muted); }
  .count { min-width: 20px; height: 20px; padding: 0 6px; border-radius: 999px; background: var(--accent); color: var(--accent-ink); font-size: 11px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; }
  .hello { padding: 16px; color: var(--muted); font-size: 14px; }
  .offline { margin: 0; padding: 6px 12px; font-size: 11px; color: var(--muted); border-top: 1px solid var(--line-soft); }

  .pane { display: flex; flex-direction: column; min-height: 0; min-width: 0; background: var(--bg); }
  .pane > :global(*) { min-width: 0; }
  .head { display: flex; align-items: center; gap: 10px; padding: 8px 10px; background: var(--surface); border-bottom: 1px solid var(--line); }
  .back { display: none; color: var(--ink); padding: 6px; margin-left: -4px; }
  .title { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; text-align: left; color: var(--ink); }
  .title strong, .title small { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .title small { color: var(--muted); font-size: 12px; }
  .members { display: inline-flex; align-items: center; gap: 4px; font-size: 13px; color: var(--muted); }
  .room { flex: 1; min-height: 0; display: flex; }
  .channels { width: 190px; flex-shrink: 0; overflow-y: auto; padding: 8px 6px; border-right: 1px solid var(--line); background: var(--surface); display: flex; flex-direction: column; gap: 1px; }
  .channels h3 { margin: 10px 8px 2px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; color: var(--muted); }
  .channels a, .channels .voice { display: flex; align-items: center; gap: 6px; padding: 6px 8px; border-radius: 6px; color: var(--ink-2); font-size: 14px; }
  .channels a span:not(.count), .channels .voice span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .channels a:hover { background: var(--chip); text-decoration: none; }
  .channels a[aria-current="page"] { background: var(--chip); color: var(--ink); font-weight: 600; }
  .channels .voice { opacity: 0.5; }
  .conversation { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .join, .nothing { margin: auto; padding: 24px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 6px; color: var(--muted); }
  .join h2 { margin: 6px 0 0; color: var(--ink); }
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
  .people a { display: flex; align-items: center; gap: 10px; padding: 6px; border-radius: 8px; color: var(--ink); }
  .people a:hover { background: var(--chip); text-decoration: none; }
  .people span { display: flex; flex-direction: column; }
  .people small { color: var(--muted); }

  @media (max-width: 960px) { .channels { width: 160px; } }
  @media (max-width: 760px) {
    /* Phones: the list, or the open chat, full screen like Telegram. */
    .chat { grid-template-columns: minmax(0, 1fr); border: 0; border-radius: 0; margin: -8px -8px 0; height: calc(100dvh - 56px - 56px - env(safe-area-inset-bottom, 0px)); }
    .chat.open .list { display: none; }
    .chat:not(.open) .pane { display: none; }
    .back { display: flex; }
    .channels { display: none; position: absolute; z-index: 5; left: 0; right: 0; max-height: 60%; width: auto; border-bottom: 1px solid var(--line); box-shadow: 0 8px 20px rgb(0 0 0 / 0.12); }
    .channels.show { display: flex; }
    .room { position: relative; }
  }
</style>
