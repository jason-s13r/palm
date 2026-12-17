<script lang="ts">
  import { untrack } from "svelte";
  import CommunityPostCard from "../components/CommunityPostCard.svelte";
  import Icon from "../components/Icon.svelte";
  import StatusCard from "../components/StatusCard.svelte";
  import Stories from "../components/Stories.svelte";
  import VideoCard from "../components/VideoCard.svelte";
  import { lemmy, mastodon, peertube, type LPostView, type MList, type MStatus, type PTVideo } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { fromLemmy, fromMastodon, fromPeerTube, remoteGet, server as lookupServer, servers as serverList, type Server } from "../lib/remote.ts";
  import { rank, SORT_LABELS, windowStart, type Ranked } from "../lib/feed.ts";
  import { KINDS, prefs, SCOPES, scopeLabel, SORTS, type Kind, type Scope, type Sort } from "../lib/prefs.svelte.ts";
  import { site } from "../lib/site.svelte.ts";

  /** server: one other server's own public feed, from Explore's "browse a server". */
  /** kindsOnly, scopeOnly and bare: the Videos page's reaching scopes use this feed for videos alone, without its toolbar. */
  let {
    preset,
    server: only,
    kindsOnly,
    scopeOnly,
    bare = false,
  }: { preset?: "local" | "communities" | undefined; server?: string | undefined; kindsOnly?: Kind[] | undefined; scopeOnly?: Scope | undefined; bare?: boolean } = $props();

  /** origin: the other server this came from, for posts palm may not hold yet. */
  type Item = Ranked & { key: string; kind: Kind; origin?: string } & ({ type: "status"; s: MStatus } | { type: "community"; v: LPostView } | { type: "video"; video: PTVideo });

  /** One place a feed reads from, newest first, a page at a time. */
  interface Source {
    /** The oldest thing read so far (ms); everything newer has been read. */
    floor: number;
    done: boolean;
    active: () => boolean;
    page: () => Promise<{ items: Item[]; oldest: number | null }>;
  }

  let items = $state<Item[]>([]);
  let loading = $state(false);
  let error = $state("");
  let done = $state(false);
  /** How far back the feed has read, for the note under it. */
  let readBack = $state<number | null>(null);

  const signedIn = $derived(!!auth.current);
  // Signed out, the feed is this server's own public posts.
  const scope = $derived<Scope>(signedIn ? (scopeOnly ?? prefs.scope) : "local");
  const kinds = $derived(kindsOnly ?? prefs.kinds);
  const sort = $derived<Sort>(bare ? "new" : prefs.sort);
  /** A Mastodon list in place of a scope: its people's statuses only. */
  const list = $derived(signedIn && !bare && !only ? prefs.list : "");
  let lists = $state<MList[]>([]);
  $effect(() => {
    if (signedIn && !bare && !only) mastodon.lists().then((l) => (lists = l), () => (lists = []));
  });

  function listSource(id: string): Source {
    let max: string | undefined;
    return {
      floor: Infinity,
      done: false,
      active: () => kinds.includes("posts") || kinds.includes("photos"),
      async page() {
        const page = await mastodon.listTimeline(id, max);
        max = page.at(-1)?.id ?? max;
        const items = page
          .filter((s) => prefs.replies || !s.in_reply_to_id)
          .map((s): Item => {
            const o = s.reblog ?? s;
            return { key: `s${o.id}`, at: Date.parse(s.created_at), points: o.favourites_count + o.reblogs_count, comments: o.replies_count, kind: statusKind(s), type: "status", s };
          })
          .filter((i) => kinds.includes(i.kind));
        return { items, oldest: oldestOf(page.map((s) => Date.parse(s.created_at))) };
      },
    };
  }

  $effect(() => {
    if (preset === "local") untrack(() => prefs.set("scope", "local"));
    if (preset === "communities") untrack(() => prefs.onlyKind("communities"));
  });

  /** Posts with pictures are photos, Pixelfed-style; the rest are posts. */
  const statusKind = (s: MStatus): Kind => ((s.reblog ?? s).media_attachments.some((m) => m.type === "image" || m.type === "gifv") ? "photos" : "posts");

  /** What signed-out visitors may see: this server's own people and communities. */
  const isLocalStatus = (s: MStatus) => !(s.reblog ?? s).account.acct.includes("@") && !s.account.acct.includes("@");

  const oldestOf = (times: number[]) => (times.length ? Math.min(...times) : null);

  /** This server's own sources read as `here`: the reaching scopes take its local feed. */
  const here = (): "following" | "local" | "all" => (scope === "following" ? "following" : "local");

  function statusSource(): Source {
    let max: string | undefined;
    return {
      floor: Infinity,
      done: false,
      active: () => kinds.includes("posts") || kinds.includes("photos"),
      async page() {
        const page = await (here() === "following" ? mastodon.home(max) : mastodon.local(max));
        max = page.at(-1)?.id ?? max;
        const items = page
          .filter((s) => (signedIn || isLocalStatus(s)) && (prefs.replies || !s.in_reply_to_id))
          .map((s): Item => {
            const o = s.reblog ?? s;
            return { key: `s${o.id}`, at: Date.parse(s.created_at), points: o.favourites_count + o.reblogs_count, comments: o.replies_count, kind: statusKind(s), type: "status", s };
          })
          .filter((i) => kinds.includes(i.kind));
        return { items, oldest: oldestOf(page.map((s) => Date.parse(s.created_at))) };
      },
    };
  }

  function communitySource(): Source {
    let page = 1;
    return {
      floor: Infinity,
      done: false,
      active: () => kinds.includes("communities"),
      async page() {
        const type_ = here() === "following" ? "Subscribed" : "Local";
        const { posts } = await lemmy.posts({ type_, sort: "New", page: page++ });
        const items = posts
          .filter((v) => signedIn || v.community.local)
          .map((v): Item => ({
            key: `f${v.post.id}`,
            at: Date.parse(v.post.published),
            points: v.counts.score,
            comments: v.counts.comments,
            active: v.counts.newest_comment_time ? Date.parse(v.counts.newest_comment_time) : null,
            kind: "communities",
            type: "community",
            v,
          }));
        return { items, oldest: oldestOf(posts.map((v) => Date.parse(v.post.published))) };
      },
    };
  }

  function videoSource(): Source {
    let start = 0;
    return {
      floor: Infinity,
      done: false,
      active: () => kinds.includes("videos"),
      async page() {
        const { data } = here() === "following" ? await peertube.subscriptions(start) : await peertube.videos(start, true);
        start += data.length;
        const items = data
          .filter((v) => signedIn || v.isLocal)
          // Views count a little: a video watched a lot but liked little still did well.
          .map((video): Item => ({ key: `v${video.id}`, at: Date.parse(video.publishedAt), points: video.likes - video.dislikes + Math.floor(video.views / 25), comments: 0, kind: "videos", type: "video", video }));
        return { items, oldest: oldestOf(data.map((v) => Date.parse(v.publishedAt))) };
      },
    };
  }

  /** Another server's own public timelines, read the same way. */
  function remoteSources(srv: Server): Source[] {
    const out: Source[] = [];
    const d = srv.domain;
    if (srv.apis.includes("mastodon")) {
      let max: string | undefined;
      out.push({
        floor: Infinity,
        done: false,
        active: () => kinds.includes("posts") || kinds.includes("photos"),
        async page() {
          const page = await remoteGet<MStatus[]>(d, "/api/v1/timelines/public", { local: "true", limit: 20, max_id: max });
          max = page.at(-1)?.id ?? max;
          const items = page
            .map((raw) => fromMastodon(raw, d))
            .filter((s) => prefs.replies || !s.in_reply_to_id)
            .map((s): Item => {
              const o = s.reblog ?? s;
              return { key: `${d}:s${o.id}`, origin: d, at: Date.parse(s.created_at), points: o.favourites_count + o.reblogs_count, comments: o.replies_count, kind: statusKind(s), type: "status", s };
            })
            .filter((i) => kinds.includes(i.kind));
          return { items, oldest: oldestOf(page.map((s) => Date.parse(s.created_at))) };
        },
      });
    }
    if (srv.apis.includes("lemmy")) {
      let pageNo = 1;
      out.push({
        floor: Infinity,
        done: false,
        active: () => kinds.includes("communities"),
        async page() {
          const { posts } = await remoteGet<{ posts: LPostView[] }>(d, "/api/v3/post/list", { type_: "Local", sort: "New", limit: 20, page: pageNo++ });
          const items = posts.map(fromLemmy).map((v): Item => ({
            key: `${d}:f${v.post.id}`,
            origin: d,
            at: Date.parse(v.post.published),
            points: v.counts.score,
            comments: v.counts.comments,
            active: v.counts.newest_comment_time ? Date.parse(v.counts.newest_comment_time) : null,
            kind: "communities",
            type: "community",
            v,
          }));
          return { items, oldest: oldestOf(posts.map((v) => Date.parse(v.post.published))) };
        },
      });
    }
    if (srv.apis.includes("peertube")) {
      let start = 0;
      out.push({
        floor: Infinity,
        done: false,
        active: () => kinds.includes("videos"),
        async page() {
          const { data } = await remoteGet<{ data: PTVideo[] }>(d, "/api/v1/videos", { isLocal: "true", sort: "-publishedAt", count: 20, start });
          start += data.length;
          const items = data.map((v) => fromPeerTube(v, d)).map((video): Item => ({ key: `${d}:v${video.id}`, origin: d, at: Date.parse(video.publishedAt), points: video.likes - video.dislikes + Math.floor(video.views / 25), comments: 0, kind: "videos", type: "video", video }));
          return { items, oldest: oldestOf(data.map((v) => Date.parse(v.publishedAt))) };
        },
      });
    }
    return out;
  }

  /** The other servers a reaching feed reads, for the note under it. */
  let reading = $state<Server[]>([]);

  let sources: Source[] = [];
  /** Read but not placed yet: older than some source has reached. */
  let pending: Item[] = [];
  let placed = new Set<string>();

  /** Everything newer than this has been read from every source. */
  const watermark = () => {
    const live = sources.filter((s) => s.active() && !s.done);
    return live.length ? Math.max(...live.map((s) => s.floor)) : -Infinity;
  };

  /** Reads the next page from the sources holding the feed back. */
  async function round(mine: number) {
    const mark = watermark();
    const behind = sources.filter((s) => s.active() && !s.done && s.floor === mark);
    await Promise.all(
      behind.map(async (source) => {
        try {
          // A service that hangs is left out rather than holding the feed back.
          const { items: page, oldest } = await Promise.race([
            source.page(),
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error("A service took too long to answer.")), 15000)),
          ]);
          // A load replaced while this page was on its way keeps out of the new one.
          if (mine !== generation) return;
          if (oldest === null) source.done = true;
          else source.floor = Math.min(source.floor, oldest);
          pending.push(...page);
        } catch (e) {
          // One service failing leaves the others' posts showing; another
          // server that won't answer is just left out.
          source.done = true;
          if (!(source as Source & { remote?: boolean }).remote) error = e instanceof Error ? e.message : String(e);
        }
      }),
    );
  }

  /** Places what every source has now read past, in the chosen order. */
  function place(): number {
    const mark = watermark();
    const from = windowStart(sort);
    const ready = pending.filter((i) => i.at >= mark);
    pending = pending.filter((i) => i.at < mark);
    // A community post or video also comes as a status; it shows once, as itself.
    const others = new Set([...ready, ...pending, ...items].filter((i) => i.type !== "status").map((i) => i.key.slice(1)));
    // A video also comes as a community post (its channel's) and a status: it shows once, as a video.
    const videos = new Set([...ready, ...pending, ...items].filter((i) => i.type === "video").map((i) => i.key.slice(1)));
    // A post and a boost of it (or two boosts) share a key: the first one in shows, once.
    // Svelte's keyed list throws on a repeated key, which would stop the whole feed.
    const fresh: Item[] = [];
    for (const i of ready) {
      if (i.at < from || placed.has(i.key) || (i.type === "status" && others.has(i.key.slice(1))) || (i.type === "community" && videos.has(i.key.slice(1)))) continue;
      placed.add(i.key);
      fresh.push(i);
    }
    items = [...items, ...rank(fresh, sort)];
    readBack = mark === -Infinity ? null : Math.max(mark, from);
    return fresh.length;
  }

  /** Each reset starts a new load; an older one still running stops touching the feed. */
  let generation = 0;

  async function more(reset = false) {
    if (loading && !reset) return;
    const mine = reset ? ++generation : generation;
    const stale = () => mine !== generation;
    loading = true;
    if (reset) {
      items = [];
      error = "";
      done = false;
      readBack = null;
      pending = [];
      placed = new Set();
      reading = [];
      if (only) {
        const srv = await lookupServer(only).catch(() => null);
        if (stale()) return;
        reading = srv ? [srv] : [];
        sources = srv ? remoteSources(srv) : [];
        if (!srv?.apis.length) error = !srv || srv.checked === false ? `palm couldn't reach ${only} just now; try again shortly.` : `palm can't read ${only}'s posts: it doesn't answer a Mastodon, Lemmy or PeerTube API.`;
      } else if (list) {
        sources = [listSource(list)];
      } else {
        sources = [statusSource(), communitySource(), videoSource()];
        if (scope === "servers" || scope === "seen") {
          const list = await serverList(scope === "servers" ? "following" : "seen").catch(() => [] as Server[]);
          if (stale()) return;
          reading = list.filter((srv) => srv.apis.length);
          for (const srv of reading) for (const src of remoteSources(srv)) sources.push(Object.assign(src, { remote: true }));
        }
      }
    }
    try {
      // Ranked sorts read further before placing, so "Top this week" is the week's.
      const want = sort === "new" ? 15 : 25;
      const from = windowStart(sort);
      let added = 0;
      for (let rounds = 0; rounds < 12 && added < want; rounds++) {
        await round(mine);
        if (stale()) return;
        added += place();
        if (watermark() < from || watermark() === -Infinity) break;
      }
      done = watermark() === -Infinity || watermark() < from;
    } catch (e) {
      if (!stale()) error = e instanceof Error ? e.message : String(e);
    } finally {
      if (!stale()) loading = false;
    }
  }

  $effect(() => {
    void scope;
    void only;
    void list;
    void kinds.join();
    void prefs.replies;
    void sort;
    void auth.current?.id;
    untrack(() => more(true));
  });

  const LABELS: Record<Kind, string> = { posts: "Posts", photos: "Photos", communities: "Communities", videos: "Videos" };
</script>

<svelte:head><title>{site.name}</title></svelte:head>

{#if !bare}
<div class="filters" role="toolbar" aria-label="Feed filters">
  {#if signedIn && !only}
    <label class="scope">
      <span class="sr">Show posts from</span>
      <select
        value={list ? `list:${list}` : prefs.scope}
        onchange={(e) => {
          const v = e.currentTarget.value;
          if (v.startsWith("list:")) prefs.setList(v.slice(5));
          else (prefs.setList(""), prefs.set("scope", v as Scope));
        }}
      >
        {#each SCOPES as sc (sc)}<option value={sc}>{scopeLabel(sc, site.domain)}</option>{/each}
        {#if lists.length}
          <optgroup label="Lists">{#each lists as l (l.id)}<option value="list:{l.id}">{l.title}</option>{/each}</optgroup>
        {/if}
      </select>
      <Icon name="chevron" size={14} />
    </label>
  {/if}
  <label class="scope sort">
    <span class="sr">Sort by</span>
    <select value={prefs.sort} onchange={(e) => prefs.set("sort", e.currentTarget.value as Sort)}>
      {#each SORTS as o (o)}<option value={o}>{SORT_LABELS[o]}</option>{/each}
    </select>
    <Icon name="chevron" size={14} />
  </label>
  <div class="chips-row">
    {#each KINDS as k (k)}
      <button class="chip" aria-pressed={kinds.includes(k)} onclick={() => prefs.toggleKind(k)} ondblclick={() => prefs.onlyKind(k)}>{LABELS[k]}</button>
    {/each}
    {#if kinds.includes("posts") || kinds.includes("photos")}
      <button class="chip" aria-pressed={prefs.replies} onclick={() => prefs.setReplies(!prefs.replies)}>Replies</button>
    {/if}
  </div>
</div>

{/if}

{#if signedIn && scope === "following" && !list && !bare && !only}<Stories />{/if}

{#if !signedIn && !bare && !only}
  <div class="card welcome">
    <div>
      <strong>{site.name}</strong>
      {#if site.description}<p class="muted">{site.description}</p>{/if}
      <p class="muted">What's public on {site.domain}. Sign in to follow people, join communities and post.</p>
    </div>
    <button class="btn primary" onclick={() => beginSignIn()}>Sign in</button>
  </div>
{/if}

{#snippet broken()}<div class="card broken meta">This post couldn't be shown.</div>{/snippet}

{#each items as item (item.key)}
  <svelte:boundary failed={broken}>
  {#if item.type === "status"}
    <StatusCard status={item.s} origin={item.origin} />
  {:else if item.type === "community"}
    <CommunityPostCard view={item.v} origin={item.origin} />
  {:else}
    <VideoCard video={item.video} origin={item.origin} />
  {/if}
  </svelte:boundary>
{/each}

{#if error}<div class="error">{error}</div>{/if}
{#if !loading && !items.length && !error}
  <div class="empty">
    {#if scope === "following"}Nothing here yet. Follow people, join communities or subscribe to channels (try Explore), and their posts show up here.
    {:else}Nothing here yet.{/if}
  </div>
{/if}
{#if reading.length && !only}
  <p class="meta back">Also reading {reading.length === 1 ? reading[0]!.domain : `${reading.length} other servers`}{reading.length > 1 ? `: ${reading.map((r) => r.domain).join(", ")}` : ""}.</p>
{/if}
{#if items.length && readBack !== null && readBack > 0}
  <p class="meta back">Showing posts back to {new Date(readBack).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}{sort !== "new" ? `, ranked ${SORT_LABELS[sort].toLowerCase()} in stretches as you load more` : ""}.</p>
{/if}
{#if items.length && !done}
  <button class="btn quiet more" disabled={loading} onclick={() => more()}>{loading ? "Loading…" : "Load more"}</button>
{:else if loading}
  <div class="empty">Loading…</div>
{/if}

<style>
  /* The two menus on one line, the kind chips on the next. */
  .filters { display: flex; flex-wrap: wrap; gap: 6px; padding-bottom: 2px; }
  .filters .scope { flex: 1 1 140px; }
  .filters .scope select { width: 100%; }
  .filters .chips-row { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; flex-basis: 100%; }
  .broken { padding: 10px var(--pad); }
  .filters .chip { flex-shrink: 0; }
  /* A kind that's on is tinted; one that's off is just an outline. */
  .filters .chip { border: 1px solid transparent; }
  .filters .chip[aria-pressed="true"] { background: var(--accent-soft); color: var(--accent); border-color: color-mix(in srgb, var(--accent) 35%, transparent); }
  .filters .chip[aria-pressed="false"] { background: none; border-color: var(--line); color: var(--muted); font-weight: 500; }
  .scope { position: relative; display: inline-flex; align-items: center; flex-shrink: 0; }
  .scope select {
    appearance: none; min-height: 32px; padding: 0 28px 0 12px; border-radius: var(--radius-sm);
    background: var(--ink); color: var(--bg); border: 0; font-size: 13px; font-weight: 600; cursor: pointer;
  }
  .scope :global(svg) { position: absolute; right: 8px; color: var(--bg); pointer-events: none; }
  .welcome { display: flex; gap: 16px; align-items: center; justify-content: space-between; padding: var(--pad) calc(var(--pad) + 4px); }
  .welcome p { margin: 4px 0 0; font-size: 14px; }
  .more { align-self: center; margin-top: 8px; }
  .sort select { background: var(--chip); color: var(--ink); }
  .sort :global(svg) { color: var(--ink); }
  .back { text-align: center; margin: 4px 0 0; }
  @media (max-width: 760px) { .welcome { flex-direction: column; align-items: flex-start; } }
</style>
