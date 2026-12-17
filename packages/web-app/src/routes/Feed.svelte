<script lang="ts">
  import { untrack } from "svelte";
  import CommunityPostCard from "../components/CommunityPostCard.svelte";
  import Icon from "../components/Icon.svelte";
  import StatusCard from "../components/StatusCard.svelte";
  import Stories from "../components/Stories.svelte";
  import VideoCard from "../components/VideoCard.svelte";
  import { lemmy, mastodon, peertube, type LPostView, type MStatus, type PTVideo } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { rank, SORT_LABELS, windowStart, type Ranked } from "../lib/feed.ts";
  import { KINDS, prefs, SORTS, type Kind, type Scope, type Sort } from "../lib/prefs.svelte.ts";
  import { site } from "../lib/site.svelte.ts";

  let { preset }: { preset?: "local" | "communities" | undefined } = $props();

  type Item = Ranked & { key: string; kind: Kind } & ({ type: "status"; s: MStatus } | { type: "community"; v: LPostView } | { type: "video"; video: PTVideo });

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
  const scope = $derived<Scope>(signedIn ? prefs.scope : "local");
  const kinds = $derived(prefs.kinds);
  const sort = $derived<Sort>(prefs.sort);

  $effect(() => {
    if (preset === "local") untrack(() => prefs.set("scope", "local"));
    if (preset === "communities") untrack(() => prefs.onlyKind("communities"));
  });

  /** Posts with pictures are photos, Pixelfed-style; the rest are posts. */
  const statusKind = (s: MStatus): Kind => ((s.reblog ?? s).media_attachments.some((m) => m.type === "image" || m.type === "gifv") ? "photos" : "posts");

  /** What signed-out visitors may see: this server's own people and communities. */
  const isLocalStatus = (s: MStatus) => !(s.reblog ?? s).account.acct.includes("@") && !s.account.acct.includes("@");

  const oldestOf = (times: number[]) => (times.length ? Math.min(...times) : null);

  function statusSource(): Source {
    let max: string | undefined;
    return {
      floor: Infinity,
      done: false,
      active: () => kinds.includes("posts") || kinds.includes("photos"),
      async page() {
        const page = await (scope === "following" ? mastodon.home(max) : scope === "local" ? mastodon.local(max) : mastodon.known(max));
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
        const type_ = scope === "following" ? "Subscribed" : scope === "local" ? "Local" : "All";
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
        const { data } = scope === "following" ? await peertube.subscriptions(start) : await peertube.videos(start, scope === "local");
        start += data.length;
        const items = data
          .filter((v) => signedIn || v.isLocal)
          // Views count a little: a video watched a lot but liked little still did well.
          .map((video): Item => ({ key: `v${video.id}`, at: Date.parse(video.publishedAt), points: video.likes - video.dislikes + Math.floor(video.views / 25), comments: 0, kind: "videos", type: "video", video }));
        return { items, oldest: oldestOf(data.map((v) => Date.parse(v.publishedAt))) };
      },
    };
  }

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
  async function round() {
    const mark = watermark();
    const behind = sources.filter((s) => s.active() && !s.done && s.floor === mark);
    await Promise.all(
      behind.map(async (source) => {
        try {
          const { items: page, oldest } = await source.page();
          if (oldest === null) source.done = true;
          else source.floor = Math.min(source.floor, oldest);
          pending.push(...page);
        } catch (e) {
          // One service failing leaves the others' posts showing.
          source.done = true;
          error = e instanceof Error ? e.message : String(e);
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
    const fresh = ready.filter((i) => i.at >= from && !placed.has(i.key) && !(i.type === "status" && others.has(i.key.slice(1))));
    for (const i of fresh) placed.add(i.key);
    items = [...items, ...rank(fresh, sort)];
    readBack = mark === -Infinity ? null : Math.max(mark, from);
    return fresh.length;
  }

  async function more(reset = false) {
    if (loading) return;
    loading = true;
    if (reset) {
      items = [];
      error = "";
      done = false;
      readBack = null;
      pending = [];
      placed = new Set();
      sources = [statusSource(), communitySource(), videoSource()];
    }
    try {
      // Ranked sorts read further before placing, so "Top this week" is the week's.
      const want = sort === "new" ? 15 : 25;
      const from = windowStart(sort);
      let added = 0;
      for (let rounds = 0; rounds < 12 && added < want; rounds++) {
        await round();
        added += place();
        if (watermark() < from || watermark() === -Infinity) break;
      }
      done = watermark() === -Infinity || watermark() < from;
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    void scope;
    void kinds.join();
    void prefs.replies;
    void sort;
    void auth.current?.id;
    untrack(() => more(true));
  });

  const LABELS: Record<Kind, string> = { posts: "Posts", photos: "Photos", communities: "Communities", videos: "Videos" };
</script>

<svelte:head><title>{site.name}</title></svelte:head>

<div class="filters" role="toolbar" aria-label="Feed filters">
  {#if signedIn}
    <label class="scope">
      <span class="sr">Show posts from</span>
      <select value={prefs.scope} onchange={(e) => prefs.set("scope", e.currentTarget.value as Scope)}>
        <option value="following">Following</option>
        <option value="local">{site.domain}</option>
        <option value="known">Known network</option>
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
  {#each KINDS as k (k)}
    <button class="chip" aria-pressed={kinds.includes(k)} onclick={() => prefs.toggleKind(k)} ondblclick={() => prefs.onlyKind(k)}>{LABELS[k]}</button>
  {/each}
  {#if kinds.includes("posts") || kinds.includes("photos")}
    <button class="chip" aria-pressed={prefs.replies} onclick={() => prefs.setReplies(!prefs.replies)}>Replies</button>
  {/if}
</div>

{#if signedIn && scope === "following"}<Stories />{/if}

{#if !signedIn}
  <div class="card welcome">
    <div>
      <strong>{site.name}</strong>
      {#if site.description}<p class="muted">{site.description}</p>{/if}
      <p class="muted">What's public on {site.domain}. Sign in to follow people, join communities and post.</p>
    </div>
    <button class="btn primary" onclick={() => beginSignIn()}>Sign in</button>
  </div>
{/if}

{#each items as item (item.key)}
  {#if item.type === "status"}
    <StatusCard status={item.s} />
  {:else if item.type === "community"}
    <CommunityPostCard view={item.v} />
  {:else}
    <VideoCard video={item.video} />
  {/if}
{/each}

{#if error}<div class="error">{error}</div>{/if}
{#if !loading && !items.length && !error}
  <div class="empty">
    {#if scope === "following"}Nothing here yet. Follow people, join communities or subscribe to channels (try Explore), and their posts show up here.
    {:else}Nothing here yet.{/if}
  </div>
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
  .filters { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; padding-bottom: 2px; }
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
