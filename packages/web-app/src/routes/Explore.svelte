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
  import { everywhere, regionPeople } from "../lib/people-index.ts";
  import { guessRegion, isPeerTubeChannel, REGIONS, TOPICS, regionCommunities, searchCommunities, topCommunities, topicCommunities, topicsOf, type FoundCommunity } from "../lib/lemmy-index.ts";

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
  /** Browsing below the search: one list at a time. */
  let browse = $state<"communities" | "channels" | "people">("communities");
  /** Across Lemmy: communities found on the big Lemmy servers, palm knowing them or not. */
  let across = $state<FoundCommunity[] | null>(null);
  let acrossFound = $state<FoundCommunity[]>([]);
  let acrossPage = $state(1);
  let acrossMore = $state(true);
  let joining = $state<Set<string>>(new Set());
  let joined = $state<Set<string>>(new Set());

  async function moreAcross() {
    const page = await topCommunities(acrossPage);
    acrossMore = page.length > 0;
    const known = new Set((across ?? []).map((c) => c.actorId));
    across = [...(across ?? []), ...page.filter((c) => !known.has(c.actorId))];
    acrossPage++;
  }
  /**
   * The communities list's filters. Where: "" is the communities known here,
   * "all" the busiest across Lemmy, otherwise a region (its own servers).
   * Topic: a rough guess from a community's words.
   */
  /** Local: this instance. Nearby: a region's servers. Wider: what palm knows. All: across Lemmy. */
  let reach = $state<"local" | "nearby" | "" | "all">("");
  /** Nearby's region: picked, or guessed from the browser's time zone. */
  let near = $state(guessRegion());
  /** People: the same reach, over Mastodon servers' directories. */
  let peopleReach = $state<"local" | "nearby" | "" | "all">("");
  let otherPeople = $state<MAccount[] | null>(null);
  let peopleLoading = $state(false);
  const nearServers = $derived(REGIONS.find((x) => x.id === near)?.mastodon ?? REGIONS.find((x) => x.mastodon)!.mastodon!);
  $effect(() => {
    const [r, servers] = [peopleReach, nearServers];
    if (r !== "nearby" && r !== "all") return void ((otherPeople = null), (peopleLoading = false));
    otherPeople = [];
    peopleLoading = true;
    (r === "all" ? everywhere() : regionPeople(servers)).then((list) => {
      if (r !== peopleReach) return;
      otherPeople = list;
      peopleLoading = false;
    });
  });
  const shownPeople = $derived(
    otherPeople ?? (peopleReach === "local" ? people.filter((a) => !a.acct.includes("@")) : people).slice(0, 30),
  );
  /** A profile's note as one line of text. */
  const plain = (html: string) => new DOMParser().parseFromString(html, "text/html").body.textContent?.replace(/\s+/g, " ").trim().slice(0, 120) ?? "";
  const region = $derived(reach === "nearby" ? near : reach);
  /** Local: this server's own communities, asked for when picked. */
  let ownCommunities = $state<LCommunityView[] | null>(null);
  $effect(() => {
    if (region === "local" && ownCommunities === null)
      lemmy.communities("Local", "TopMonth").then((x) => (ownCommunities = x.communities), () => (ownCommunities = []));
  });
  let topic = $state("");
  let narrowed = $state<FoundCommunity[] | null>(null);
  const topicLabel = $derived(TOPICS.find((x) => x.id === topic)?.label);
  /**
   * PeerTube channels are communities to Lemmy's API, but they're channels:
   * other servers' (by their actor's URL) and this server's (from its PeerTube
   * API) go under Channels instead.
   */
  const localChannels = $derived(new Set(channels.map((ch) => channelHandle(ch))));
  const isChannel = (c: LCommunityView) => isPeerTubeChannel(c.community.actor_id) || localChannels.has(acctOf(c.community)) || localChannels.has(`${c.community.name}@${site.domain}`);
  const lemmyCommunities = $derived(communities.filter((c) => !isChannel(c)));
  const ownLemmy = $derived((ownCommunities ?? []).filter((c) => !isChannel(c)));
  const remoteChannels = $derived(communities.filter((c) => isPeerTubeChannel(c.community.actor_id)));
  /** Communities known here, narrowed to the topic. */
  const knownHere = $derived(
    topicLabel
      ? (region === "local" ? ownLemmy : lemmyCommunities).filter((c) =>
          topicsOf({ actorId: "", handle: "", name: c.community.name, title: c.community.title, icon: null, description: (c.community as { description?: string | null }).description ?? "", subscribers: 0, nsfw: false }).includes(topicLabel),
        )
      : region === "local" ? ownLemmy : lemmyCommunities,
  );
  $effect(() => {
    if (browse !== "communities") return;
    const [r, t] = [region, topic];
    if (!r || r === "local") return void (narrowed = null);
    if (r === "all" && !t) {
      narrowed = null;
      if (across === null) void moreAcross();
      return;
    }
    narrowed = [];
    narrowing = true;
    const label = TOPICS.find((x) => x.id === t)?.label;
    (r !== "all" ? regionCommunities(r) : topicCommunities(t)).then((list) => {
      if (r !== region || t !== topic) return;
      narrowed = r !== "all" && label ? list.filter((c) => topicsOf(c).includes(label)) : list;
      narrowing = false;
    });
  });
  let narrowing = $state(false);

  /** Brings a community palm may not know into palm, and joins it. */
  async function joinFound(c: FoundCommunity) {
    if (!auth.current) return beginSignIn();
    joining = new Set([...joining, c.actorId]);
    try {
      const { community } = await lemmy.resolve(c.actorId);
      if (!community) throw new Error(`${c.handle} couldn't be reached`);
      if (community.subscribed !== "Subscribed") await lemmy.follow(community.community.id, true);
      joined = new Set([...joined, c.actorId]);
    } catch (e) {
      searchError = e instanceof Error ? e.message : String(e);
    } finally {
      joining = new Set([...joining].filter((x) => x !== c.actorId));
    }
  }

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
    lemmy.communities(local ? "Local" : "All", "Hot").then((x) => (trending = x.communities), () => (trending = []));
    lemmy.communities(local ? "Local" : "All", "TopMonth").then((x) => (communities = x.communities), () => (communities = []));
    mastodon.directory(local).then((x) => (people = x), () => (people = []));
  });

  $effect(() => {
    peertube.channels().then((x) => (channels = x.data), () => (channels = []));
    if (!auth.current) return;
    peertube.mySubscriptions().then((x) => (subscribed = new Set(x.data.map(channelHandle))), () => undefined);
  });

  function clearSearch() {
    q = "";
    found = null;
    searchError = "";
  }

  async function search(e: SubmitEvent) {
    e.preventDefault();
    const query = q.trim();
    if (!query) return clearSearch();
    if (/^#[\p{L}\p{N}_]+$/u.test(query)) return router.go(`/tags/${encodeURIComponent(query.slice(1))}`);
    if (!auth.current) return beginSignIn();
    searching = true;
    searchError = "";
    found = null;
    acrossFound = [];
    // Words rather than an address: also look across Lemmy, for communities palm hasn't met.
    const words = !/[@!/.]/.test(query) || /\s/.test(query);
    const acrossSearch = words ? searchCommunities(query).catch(() => []) : Promise.resolve([]);
    const [m, resolved, ch] = await Promise.all([
      mastodon.search(query).catch(() => ({ accounts: [], statuses: [], hashtags: [] })),
      // !name alone means this server's community.
      lemmy.resolve(query.startsWith("!") ? (query.includes("@") ? query.slice(1) : `${query.slice(1)}@${site.domain}`) : query).catch(() => ({}) as Awaited<ReturnType<typeof lemmy.resolve>>),
      peertube.searchChannels(query).catch(() => ({ total: 0, data: [] })),
    ]);
    // A community found both ways shows once, as a community.
    const asCommunity = resolved.community ? acctOf(resolved.community.community) : null;
    const channelsFound = ch.data.filter((c) => channelHandle(c) !== asCommunity && `${c.name}@${c.host}` !== asCommunity);
    found = { people: m.accounts, statuses: m.statuses, communities: resolved.community ? [resolved.community] : [], channels: channelsFound };
    const here = new Set(found.communities.map((c) => (c.community as { actor_id?: string }).actor_id));
    acrossFound = (await acrossSearch).filter((c) => !here.has(c.actorId));
    if (!m.accounts.length && !m.statuses.length && !resolved.community && !channelsFound.length && !acrossFound.length) {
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
  {#if serverish}<a class="browse" href="/servers/{serverish}">Browse {serverish}'s own posts →</a> <a class="browse" href="/servers/{serverish}?tab=communities">{serverish}'s communities →</a>{/if}
  {#if signedIn}
    <div class="chips">
      <button class="chip" aria-pressed={where === "seen"} onclick={() => (where = "seen")}>Wider fediverse</button>
      <button class="chip" aria-pressed={where === "local"} onclick={() => (where = "local")}>{site.domain}</button>
    </div>
  {/if}
</section>

{#if searching || found || searchError}
  <!-- Results come first, right under the search. -->
  <section class="card list results">
    <div class="results-head"><h2>Results</h2><button class="btn quiet" onclick={clearSearch}>Clear</button></div>
    {#if searching}<p class="muted empty-row">Looking…</p>{/if}
    {#if searchError}<p class="muted empty-row">{searchError}</p>{/if}
    {#if found}
      {#each found.communities as c (c.community.id)}
        <div class="row">
          <a class="grow link" href="/c/{acctOf(c.community)}">
            <Avatar src={c.community.icon} name={c.community.name} size={36} />
            <span class="names"><strong>{c.community.title || c.community.name}</strong><span class="meta">!{acctOf(c.community)} · community · {count(c.counts.subscribers)} subscribers</span></span>
          </a>
          <button class="btn {c.subscribed === 'NotSubscribed' ? 'primary' : 'quiet'}" onclick={() => join(c, "found")}>{c.subscribed === "Subscribed" ? "Joined" : c.subscribed === "Pending" ? "Pending" : "Join"}</button>
        </div>
      {/each}
      {#each found.channels as ch (ch.id)}
        <div class="row">
          <a class="grow link" href="/c/{channelHandle(ch)}">
            <Avatar src={ch.avatars?.[0]?.fileUrl ?? ch.avatars?.[0]?.path} name={ch.displayName} size={36} />
            <span class="names"><strong>{ch.displayName}</strong><span class="meta">{channelHandle(ch)} · channel · {count(ch.followersCount)} subscribers</span></span>
          </a>
          <button class="btn {subscribed.has(channelHandle(ch)) ? 'quiet' : 'primary'}" onclick={() => subscribe(ch)}>{subscribed.has(channelHandle(ch)) ? "Subscribed" : "Subscribe"}</button>
        </div>
      {/each}
      {#if acrossFound.length}
        <h3 class="sub meta">Across Lemmy</h3>
        {#each acrossFound as c (c.actorId)}{@render foundRow(c)}{/each}
      {/if}
      {#each found.people as a (a.id)}
        <a class="row link" href="/@{a.acct}">
          <Avatar src={a.avatar} name={a.display_name || a.username} size={36} />
          <span class="names"><strong>{a.display_name || a.username}</strong><span class="meta">@{a.acct} · person</span></span>
        </a>
      {/each}
    {/if}
  </section>
  {#if found}{#each found.statuses as s (s.id)}<StatusCard status={s} />{/each}{/if}
{:else}
  {#if trending.some((c) => !isChannel(c))}
    <section class="card list">
      <h2>Trending communities</h2>
      {#each trending.filter((c) => !isChannel(c)).slice(0, 6) as c (c.community.id)}
        <a class="row link" href="/c/{acctOf(c.community)}">
          <Avatar src={c.community.icon} name={c.community.title || c.community.name} size={36} />
          <span class="names"><strong>{c.community.title || c.community.name}</strong><span class="meta">!{acctOf(c.community)}</span></span>
        </a>
      {/each}
      <button class="row link random" disabled={picking} onclick={random}>
        <span class="glyph" aria-hidden="true">⤨</span>
        <span class="names"><strong>{picking ? "Picking…" : "Random community"}</strong></span>
      </button>
    </section>
  {/if}

  <section class="card list">
    <nav class="tabbar tabs" aria-label="Browse">
      <button aria-pressed={browse === "communities"} onclick={() => (browse = "communities")}>Communities</button>
      <button aria-pressed={browse === "channels"} onclick={() => (browse = "channels")}>Channels</button>
      <button aria-pressed={browse === "people"} onclick={() => (browse = "people")}>People</button>
    </nav>
    {#if browse === "communities"}
      <div class="narrow">
        <label class="meta">Where
          <select bind:value={reach}>
            <option value="local">Local</option>
            <option value="nearby">Nearby</option>
            <option value="">Wider</option>
            <option value="all">All</option>
          </select>
          {#if reach === "nearby"}
            <select bind:value={near} aria-label="Region">
              {#each REGIONS as x (x.id)}<option value={x.id}>{x.label}</option>{/each}
            </select>
          {/if}
        </label>
        <div class="chips" role="group" aria-label="Topic">
          <button class="chip" aria-pressed={topic === ""} onclick={() => (topic = "")}>Anything</button>
          {#each TOPICS as x (x.id)}<button class="chip" aria-pressed={topic === x.id} onclick={() => (topic = topic === x.id ? "" : x.id)}>{x.label}</button>{/each}
        </div>
      </div>
      {#if !region || region === "local"}
        {#each knownHere.slice(0, 20) as c (c.community.id)}
          <div class="row">
            <a class="grow link" href="/c/{acctOf(c.community)}">
              <Avatar src={c.community.icon} name={c.community.name} size={36} />
              <span class="names"><strong>{c.community.title || c.community.name}</strong><span class="meta">!{acctOf(c.community)} · {count(c.counts.subscribers)} subscribers</span></span>
            </a>
            <button class="btn {c.subscribed === 'NotSubscribed' ? 'primary' : 'quiet'}" onclick={() => join(c, "communities")}>{c.subscribed === "Subscribed" ? "Joined" : c.subscribed === "Pending" ? "Pending" : "Join"}</button>
          </div>
        {:else}
          <p class="muted empty-row">{topic ? "None here match that topic. Try All." : "No communities yet."}</p>
        {/each}
        <a class="row link more-row" href="/servers/{site.domain}?tab=communities"><span class="names"><strong>{site.domain}'s communities</strong><span class="meta">Every community here, to browse or search</span></span></a>
        <a class="row link more-row" href="/communities"><span class="names"><strong>Your communities</strong></span></a>
      {:else if narrowed === null}
        <p class="meta empty-row">The busiest communities across Lemmy this month, from lemmy.world's view of the network, including ones {site.domain} hasn't met yet.</p>
        {#if across === null}<p class="muted empty-row">Loading…</p>{/if}
        {#each across ?? [] as c (c.actorId)}{@render foundRow(c)}{/each}
        {#if across && acrossMore}<button class="row link more-row" onclick={moreAcross}><span class="names"><strong>More</strong></span></button>{/if}
      {:else}
        {@const where = REGIONS.find((x) => x.id === region)}
        <p class="meta empty-row">
          {#if where}Communities on {where.servers.join(", ")}, then others elsewhere that name {where.label}.{:else}Communities whose names and descriptions match the topic, from lemmy.world's and lemmy.ml's search.{/if}
          Topics are a guess from those words; Lemmy doesn't record them.
        </p>
        {#if narrowing}<p class="muted empty-row">Loading…</p>{/if}
        {#each narrowed as c (c.actorId)}{@render foundRow(c)}{/each}
        {#if !narrowing && !narrowed.length}<p class="muted empty-row">Nothing found.</p>{/if}
        {#if where}<a class="row link more-row" href="/servers/{where.servers[0]}?tab=communities"><span class="names"><strong>All of {where.servers[0]}'s communities</strong></span></a>{/if}
      {/if}
    {:else if browse === "channels"}
      {#each channels as ch (ch.id)}
        <div class="row">
          <a class="grow link" href="/c/{channelHandle(ch)}">
            <Avatar src={ch.avatars?.[0]?.fileUrl ?? ch.avatars?.[0]?.path} name={ch.displayName} size={36} />
            <span class="names"><strong>{ch.displayName}</strong><span class="meta">{channelHandle(ch)} · {count(ch.followersCount)} subscribers</span></span>
          </a>
          <button class="btn {subscribed.has(channelHandle(ch)) ? 'quiet' : 'primary'}" onclick={() => subscribe(ch)}>{subscribed.has(channelHandle(ch)) ? "Subscribed" : "Subscribe"}</button>
        </div>
      {/each}
      {#each remoteChannels as c (c.community.id)}
        <div class="row">
          <a class="grow link" href="/c/{acctOf(c.community)}">
            <Avatar src={c.community.icon} name={c.community.name} size={36} />
            <span class="names"><strong>{c.community.title || c.community.name}</strong><span class="meta">{acctOf(c.community)} · {count(c.counts.subscribers)} subscribers</span></span>
          </a>
          <button class="btn {c.subscribed === 'NotSubscribed' ? 'primary' : 'quiet'}" onclick={() => join(c, "communities")}>{c.subscribed === "Subscribed" ? "Subscribed" : c.subscribed === "Pending" ? "Pending" : "Subscribe"}</button>
        </div>
      {/each}
      {#if !channels.length && !remoteChannels.length}
        <p class="muted empty-row">No channels here yet. Paste a channel's link above, or find some on a PeerTube server.</p>
      {/if}
      <a class="row link more-row" href="/peertube-servers"><span class="names"><strong>PeerTube servers</strong><span class="meta">Find servers, browse their videos and channels</span></span></a>
    {:else}
      <div class="narrow">
        <label class="meta">Where
          <select bind:value={peopleReach}>
            <option value="local">Local</option>
            <option value="nearby">Nearby</option>
            <option value="">Wider</option>
            <option value="all">All</option>
          </select>
          {#if peopleReach === "nearby"}
            <select bind:value={near} aria-label="Region">
              {#each REGIONS.filter((x) => x.mastodon) as x (x.id)}<option value={x.id}>{x.label}</option>{/each}
            </select>
          {/if}
        </label>
      </div>
      <p class="meta empty-row">
        {#if peopleReach === "local"}People on {site.domain}.{:else if peopleReach === "nearby"}People listed on {nearServers.join(", ")}.{:else if peopleReach === "all"}People who list themselves on Mastodon, from mastodon.social's directory.{:else}People on {site.domain}, and people elsewhere it has seen posting on Mastodon, Pixelfed and the like.{/if}
      </p>
      {#if peopleLoading}<p class="muted empty-row">Loading…</p>{/if}
      {#each shownPeople as a (a.id)}
        <a class="row link" href="/@{a.acct}">
          <Avatar src={a.avatar} name={a.display_name || a.username} size={36} />
          <span class="names"><strong>{a.display_name || a.username}</strong><span class="meta">@{a.acct}{#if a.note} · {plain(a.note)}{/if}</span></span>
        </a>
      {:else}
        {#if !peopleLoading}<p class="muted empty-row">No one listed.</p>{/if}
      {/each}
    {/if}
  </section>

<section class="card list">
  <h2>Elsewhere on the fediverse</h2>
  {#each ELSEWHERE as [title, href, note] (href)}
    <a class="row person" {href} target="_blank" rel="noopener">
      <span class="glyph"><Icon name="link" size={18} /></span>
      <span class="grow"><strong>{title}</strong><span class="meta">{note}</span></span>
    </a>
  {/each}
</section>
{/if}

{#snippet foundRow(c: FoundCommunity)}
  <div class="row">
    <a class="grow link" href="/c/{c.handle}">
      <Avatar src={c.icon} name={c.title} size={36} />
      <span class="names"><strong>{c.title}</strong><span class="meta">{#if c.channel}PeerTube channel · {c.handle}{:else}!{c.handle}{/if} · {count(c.subscribers)} subscribers{#each topicsOf(c) as t (t)} · {t}{/each}</span></span>
    </a>
    <button class="btn {joined.has(c.actorId) ? 'quiet' : 'primary'}" disabled={joining.has(c.actorId) || joined.has(c.actorId)} onclick={() => joinFound(c)}>
      {joined.has(c.actorId) ? "Joined" : joining.has(c.actorId) ? "Joining…" : "Join"}
    </button>
  </div>
{/snippet}

<style>
  .sub { margin: 8px var(--pad) 2px; font-size: 12px; font-weight: 600; letter-spacing: 0.5px; text-transform: uppercase; }
  .results-head { display: flex; align-items: center; justify-content: space-between; padding-right: 10px; }
  .row .link, .row.link { display: flex !important; flex-direction: row !important; align-items: center; justify-content: flex-start; gap: 10px; color: var(--ink); min-width: 0; text-align: left; text-decoration: none; }
  .row .link { flex: 1; }
  a.row.link:hover, .row a.link:hover strong { text-decoration: underline; }
  .names { display: flex; flex-direction: column; min-width: 0; line-height: 1.3; }
  .names strong, .names .meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tabs { border-bottom: 1px solid var(--line); }
  .more-row { color: var(--accent) !important; }
  .narrow { display: flex; flex-direction: column; gap: 8px; padding: 10px var(--pad); border-bottom: 1px solid var(--line-soft); }
  .narrow label { display: flex; align-items: center; gap: 8px; }
  .narrow select { min-height: 34px; border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--surface); color: var(--ink); font: inherit; font-size: 14px; padding: 0 8px; }
  .narrow .chips { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; }
  .narrow .chip { white-space: nowrap; }
  .pad { padding: var(--pad) calc(var(--pad) + 4px); display: flex; flex-direction: column; gap: 10px; }
  h1 { margin: 0; font-size: 21px; }
  .search { display: flex; gap: 8px; }
  .search input { flex: 1; min-width: 0; min-height: 40px; border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 0 12px; font-size: 15px; }
  .hint { margin: 0; }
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
