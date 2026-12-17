<script lang="ts">
  import Avatar from "../components/Avatar.svelte";
  import Icon from "../components/Icon.svelte";
  import StatusCard from "../components/StatusCard.svelte";
  import {
    acctOf,
    channelHandle,
    count,
    lemmy,
    mastodon,
    peertube,
    type LCommunityView,
    type MAccount,
    type MStatus,
    type PTChannel,
  } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { router } from "../lib/router.svelte.ts";
  import { site } from "../lib/site.svelte.ts";

  /** seen: everything palm has heard of; local: this server only. */
  type Where = "local" | "seen";
  let where = $state<Where>("seen");
  let communities = $state<LCommunityView[]>([]);
  let channels = $state<PTChannel[]>([]);
  let subscribed = $state<Set<string>>(new Set());
  let people = $state<MAccount[]>([]);

  let q = $state("");
  let searching = $state(false);
  let found = $state<{ people: MAccount[]; communities: LCommunityView[]; channels: PTChannel[]; statuses: MStatus[] } | null>(null);
  let searchError = $state("");

  const signedIn = $derived(!!auth.current);
  /** What's typed, if it looks like a server's address rather than a handle. */
  const serverish = $derived.by(() => {
    const d = q.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/$/, "");
    return signedIn && /^([a-z0-9-]+\.)+[a-z]{2,}$/.test(d) ? d : "";
  });
  // Signed out, Explore shows what's on this server.
  const scope = $derived<Where>(signedIn ? where : "local");

  /** Communities busiest right now (Lemmy's Hot), as Voyager's search page shows them. */
  let trending = $state<LCommunityView[]>([]);
  let picking = $state(false);

  /** A community at random, from a random page of everything palm knows. */
  async function random() {
    picking = true;
    try {
      const pick = async (page: number) => (await lemmy.communities(scope === "local" ? "Local" : "All", "New", page)).communities;
      let pool = await pick(1 + Math.floor(Math.random() * 4));
      if (!pool.length) pool = await pick(1);
      const c = pool[Math.floor(Math.random() * pool.length)];
      if (c) router.go(`/c/${acctOf(c.community)}`);
    } finally {
      picking = false;
    }
  }

  $effect(() => {
    const local = scope === "local";
    lemmy.communities(local ? "Local" : "All", "Hot").then((x) => (trending = x.communities.slice(0, 6)), () => (trending = []));
    lemmy.communities(local ? "Local" : "All", "TopMonth").then((x) => (communities = x.communities), () => (communities = []));
    mastodon.directory(local).then((x) => (people = x), () => (people = []));
  });

  $effect(() => {
    peertube.channels().then((x) => (channels = x.data), () => (channels = []));
    if (!auth.current) return;
    peertube.mySubscriptions().then((x) => (subscribed = new Set(x.data.map(channelHandle))), () => undefined);
  });

  async function search(e: SubmitEvent) {
    e.preventDefault();
    const query = q.trim();
    if (!query) return;
    if (!auth.current) return beginSignIn();
    searching = true;
    searchError = "";
    found = null;
    const [m, resolved, ch] = await Promise.all([
      mastodon.search(query).catch(() => ({ accounts: [], statuses: [], hashtags: [] })),
      lemmy.resolve(query.startsWith("!") ? query.slice(1) : query).catch(() => ({}) as Awaited<ReturnType<typeof lemmy.resolve>>),
      peertube.searchChannels(query).catch(() => ({ total: 0, data: [] })),
    ]);
    found = { people: m.accounts, statuses: m.statuses, communities: resolved.community ? [resolved.community] : [], channels: ch.data };
    if (!m.accounts.length && !m.statuses.length && !resolved.community && !ch.data.length) {
      searchError = "Nothing found. A full handle (name@server), a community (!name@server) or a link to a profile, post, community or channel works best.";
    }
    searching = false;
  }

  async function join(view: LCommunityView, list: "communities" | "found") {
    if (!auth.current) return beginSignIn();
    const { community_view } = await lemmy.follow(view.community.id, view.subscribed !== "Subscribed");
    if (list === "communities") communities = communities.map((c) => (c.community.id === community_view.community.id ? community_view : c));
    else if (found) found = { ...found, communities: found.communities.map((c) => (c.community.id === community_view.community.id ? community_view : c)) };
  }

  async function subscribe(channel: PTChannel) {
    if (!auth.current) return beginSignIn();
    const handle = channelHandle(channel);
    const on = subscribed.has(handle);
    await (on ? peertube.unsubscribe(handle) : peertube.subscribe(handle));
    const next = new Set(subscribed);
    if (on) next.delete(handle);
    else next.add(handle);
    subscribed = next;
  }

  /** Directories of the wider fediverse; anything found there can be pasted into the search here. */
  const ELSEWHERE: [string, string, string][] = [
    ["Lemmy communities", "https://lemmyverse.net/communities", "Every Lemmy and PieFed community, searchable"],
    ["PeerTube videos and channels", "https://sepiasearch.org", "Search across PeerTube servers"],
    ["PeerTube servers", "https://joinpeertube.org/browse-content", "Browse PeerTube servers by topic"],
    ["Pixelfed and Mastodon servers", "https://fedidb.org/software", "Servers by software and size"],
  ];
</script>

<svelte:head><title>Explore</title></svelte:head>

<section class="card pad">
  <h1>Explore</h1>
  <form class="search" onsubmit={search}>
    <label class="sr" for="explore-q">Find people, communities, channels or posts</label>
    <input id="explore-q" type="search" bind:value={q} placeholder="@name@server, !community@server, or a link" />
    <button class="btn primary" disabled={searching}>{searching ? "Looking…" : "Find"}</button>
  </form>
  <p class="meta hint">Paste a handle or link from anywhere on the fediverse; {site.domain} fetches it so you can follow, join or subscribe. A server's address (like lemmy.nz) browses its own public posts.</p>
  {#if serverish}<a class="browse" href="/servers/{serverish}">Browse {serverish}'s own posts →</a>{/if}
  {#if signedIn}
    <div class="chips">
      <button class="chip" aria-pressed={where === "seen"} onclick={() => (where = "seen")}>Wider fediverse</button>
      <button class="chip" aria-pressed={where === "local"} onclick={() => (where = "local")}>{site.domain}</button>
    </div>
  {/if}
</section>

{#if searchError}<div class="error">{searchError}</div>{/if}

{#if trending.length}
  <section class="card list">
    <h2>Trending communities</h2>
    {#each trending as c (c.community.id)}
      <a class="row" href="/c/{acctOf(c.community)}">
        <span class="glyph trend" aria-hidden="true">↗</span>
        <span class="grow"><strong>{c.community.title || c.community.name}</strong><span class="meta">!{acctOf(c.community)}</span></span>
      </a>
    {/each}
    <button class="row random" disabled={picking} onclick={random}>
      <span class="glyph" aria-hidden="true">⤨</span>
      <span class="grow"><strong>{picking ? "Picking…" : "Random community"}</strong></span>
    </button>
  </section>
{/if}
{#if found}
  {#if found.people.length || found.communities.length || found.channels.length}
    <section class="card list">
      <h2>Found</h2>
      {#each found.communities as c (c.community.id)}
        <div class="row">
          <Avatar src={c.community.icon} name={c.community.name} size={36} />
          <a class="grow" href="/c/{acctOf(c.community)}"><strong>{c.community.title || c.community.name}</strong><span class="meta">!{acctOf(c.community)} · {count(c.counts.subscribers)} subscribers</span></a>
          <button class="btn {c.subscribed === 'Subscribed' ? 'quiet' : 'primary'}" onclick={() => join(c, "found")}>{c.subscribed === "Subscribed" ? "Joined" : c.subscribed === "Pending" ? "Pending" : "Join"}</button>
        </div>
      {/each}
      {#each found.channels as ch (ch.id)}
        <div class="row">
          <Avatar src={ch.avatars?.[0]?.fileUrl ?? ch.avatars?.[0]?.path} name={ch.displayName} size={36} />
          <span class="grow"><strong>{ch.displayName}</strong><span class="meta">{channelHandle(ch)} · channel · {count(ch.followersCount)} subscribers</span></span>
          <button class="btn {subscribed.has(channelHandle(ch)) ? 'quiet' : 'primary'}" onclick={() => subscribe(ch)}>{subscribed.has(channelHandle(ch)) ? "Subscribed" : "Subscribe"}</button>
        </div>
      {/each}
      {#each found.people as a (a.id)}
        <a class="row person" href="/@{a.acct}">
          <Avatar src={a.avatar} name={a.display_name || a.username} size={36} />
          <span class="grow"><strong>{a.display_name || a.username}</strong><span class="meta">@{a.acct}</span></span>
        </a>
      {/each}
    </section>
  {/if}
  {#each found.statuses as s (s.id)}<StatusCard status={s} />{/each}
{/if}

<section class="card list">
  <h2>Communities</h2>
  {#each communities.slice(0, 12) as c (c.community.id)}
    <div class="row">
      <Avatar src={c.community.icon} name={c.community.name} size={36} />
      <a class="grow" href="/c/{acctOf(c.community)}"><strong>{c.community.title || c.community.name}</strong><span class="meta">!{acctOf(c.community)} · {count(c.counts.subscribers)} subscribers</span></a>
      <button class="btn {c.subscribed === 'Subscribed' ? 'quiet' : 'primary'}" onclick={() => join(c, "communities")}>{c.subscribed === "Subscribed" ? "Joined" : c.subscribed === "Pending" ? "Pending" : "Join"}</button>
    </div>
  {:else}
    <p class="muted empty-row">No communities yet.</p>
  {/each}
</section>

<section class="card list">
  <h2>Video channels</h2>
  {#each channels as ch (ch.id)}
    <div class="row">
      <Avatar src={ch.avatars?.[0]?.fileUrl ?? ch.avatars?.[0]?.path} name={ch.displayName} size={36} />
      <span class="grow"><strong>{ch.displayName}</strong><span class="meta">{channelHandle(ch)} · {count(ch.followersCount)} subscribers</span></span>
      <button class="btn {subscribed.has(channelHandle(ch)) ? 'quiet' : 'primary'}" onclick={() => subscribe(ch)}>{subscribed.has(channelHandle(ch)) ? "Subscribed" : "Subscribe"}</button>
    </div>
  {:else}
    <p class="muted empty-row">No channels here yet. Find PeerTube channels below and paste a link above.</p>
  {/each}
</section>

<section class="card list">
  <h2>People</h2>
  {#each people.slice(0, 12) as a (a.id)}
    <a class="row person" href="/@{a.acct}">
      <Avatar src={a.avatar} name={a.display_name || a.username} size={36} />
      <span class="grow"><strong>{a.display_name || a.username}</strong><span class="meta">@{a.acct}</span></span>
    </a>
  {:else}
    <p class="muted empty-row">No one listed yet.</p>
  {/each}
</section>

<section class="card list">
  <h2>Elsewhere on the fediverse</h2>
  <a class="row person" href="/peertube-servers">
    <span class="glyph"><Icon name="video" size={18} /></span>
    <span class="grow"><strong>PeerTube servers</strong><span class="meta">Find servers by people and videos, browse their videos, see their figures</span></span>
  </a>
  {#each ELSEWHERE as [title, href, note] (href)}
    <a class="row person" {href} target="_blank" rel="noopener">
      <span class="glyph"><Icon name="link" size={18} /></span>
      <span class="grow"><strong>{title}</strong><span class="meta">{note}</span></span>
    </a>
  {/each}
</section>

<style>
  .pad { padding: var(--pad) calc(var(--pad) + 4px); display: flex; flex-direction: column; gap: 10px; }
  h1 { margin: 0; font-size: 21px; }
  .search { display: flex; gap: 8px; }
  .search input { flex: 1; min-width: 0; min-height: 40px; border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 0 12px; font-size: 15px; }
  .hint { margin: 0; }
  .trend { color: var(--accent); font-weight: 700; }
  .random { width: 100%; text-align: left; }
  .browse { font-weight: 600; }
  .list { display: flex; flex-direction: column; }
  h2 { margin: 0; padding: 12px var(--pad) 6px; font-size: 12px; font-weight: 600; letter-spacing: 0.5px; text-transform: uppercase; color: var(--muted); }
  .row { display: flex; align-items: center; gap: 10px; padding: 8px var(--pad); border-top: 1px solid var(--line-soft); color: var(--ink); }
  .row:hover { text-decoration: none; }
  .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.3; color: var(--ink); }
  .grow .meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .glyph { width: 36px; height: 36px; border-radius: 22%; background: var(--chip); display: flex; align-items: center; justify-content: center; color: var(--muted); flex-shrink: 0; }
  .empty-row { margin: 0; padding: 8px var(--pad) 14px; font-size: 14px; }
</style>
