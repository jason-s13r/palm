<script lang="ts">
  import { untrack } from "svelte";
  import CommunityPostCard from "../components/CommunityPostCard.svelte";
  import Icon from "../components/Icon.svelte";
  import StatusCard from "../components/StatusCard.svelte";
  import Stories from "../components/Stories.svelte";
  import VideoCard from "../components/VideoCard.svelte";
  import { lemmy, mastodon, peertube, type LPostView, type MStatus, type PTVideo } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { KINDS, prefs, type Kind, type Scope } from "../lib/prefs.svelte.ts";
  import { site } from "../lib/site.svelte.ts";

  let { preset }: { preset?: "local" | "communities" | undefined } = $props();

  type Item = { key: string; at: number; kind: Kind } & ({ type: "status"; s: MStatus } | { type: "community"; v: LPostView } | { type: "video"; video: PTVideo });

  let items = $state<Item[]>([]);
  let loading = $state(false);
  let error = $state("");
  let done = $state(false);

  // Paging cursors for each source.
  let statusMax: string | undefined;
  let statusDone = false;
  let communityPage = 1;
  let communityDone = false;
  let videoStart = 0;
  let videoDone = false;

  const signedIn = $derived(!!auth.current);
  // Signed out, the feed is this server's own public posts.
  const scope = $derived<Scope>(signedIn ? prefs.scope : "local");
  const kinds = $derived(prefs.kinds);

  $effect(() => {
    if (preset === "local") untrack(() => prefs.set("scope", "local"));
    if (preset === "communities") untrack(() => prefs.onlyKind("communities"));
  });

  /** Posts with pictures are photos, Pixelfed-style; the rest are posts. */
  const statusKind = (s: MStatus): Kind => ((s.reblog ?? s).media_attachments.some((m) => m.type === "image" || m.type === "gifv") ? "photos" : "posts");

  /** What signed-out visitors may see: this server's own people and communities. */
  const isLocalStatus = (s: MStatus) => !(s.reblog ?? s).account.acct.includes("@") && !s.account.acct.includes("@");

  async function loadStatuses(): Promise<Item[]> {
    if (statusDone || !(kinds.includes("posts") || kinds.includes("photos"))) return [];
    const page = await (scope === "following" ? mastodon.home(statusMax) : scope === "local" ? mastodon.local(statusMax) : mastodon.known(statusMax));
    statusMax = page.at(-1)?.id ?? statusMax;
    if (!page.length) statusDone = true;
    return page
      .filter((s) => (signedIn || isLocalStatus(s)) && (prefs.replies || !s.in_reply_to_id))
      .map((s) => ({ key: `s${s.id}`, at: Date.parse(s.created_at), kind: statusKind(s), type: "status" as const, s }))
      .filter((i) => kinds.includes(i.kind));
  }

  async function loadCommunityPosts(): Promise<Item[]> {
    if (communityDone || !kinds.includes("communities")) return [];
    const type_ = scope === "following" ? "Subscribed" : scope === "local" ? "Local" : "All";
    const { posts } = await lemmy.posts({ type_, page: communityPage }).catch(() => ({ posts: [] as LPostView[] }));
    communityPage++;
    if (!posts.length) communityDone = true;
    return posts
      .filter((v) => signedIn || v.community.local)
      .map((v) => ({ key: `f${v.post.id}`, at: Date.parse(v.post.published), kind: "communities" as const, type: "community" as const, v }));
  }

  async function loadVideos(): Promise<Item[]> {
    if (videoDone || !kinds.includes("videos")) return [];
    const { data } =
      scope === "following" ? await peertube.subscriptions(videoStart) : await peertube.videos(videoStart, scope === "local").catch(() => ({ data: [] as PTVideo[] }));
    videoStart += data.length;
    if (!data.length) videoDone = true;
    return data
      .filter((v) => signedIn || v.isLocal)
      .map((video) => ({ key: `v${video.id}`, at: Date.parse(video.publishedAt), kind: "videos" as const, type: "video" as const, video }));
  }

  /**
   * Takes turns between the kinds, each newest first, so a busy community
   * or a run of videos doesn't push everything else off the page.
   */
  function interleave(lists: Item[][]): Item[] {
    const queues = lists.map((l) => [...l].sort((a, b) => b.at - a.at)).filter((q) => q.length);
    const out: Item[] = [];
    while (queues.some((q) => q.length)) {
      // Each round, the kinds go in order of their newest item.
      const round = queues.filter((q) => q.length).sort((a, b) => b[0]!.at - a[0]!.at);
      for (const q of round) out.push(q.shift()!);
    }
    return out;
  }

  async function more(reset = false) {
    if (loading) return;
    loading = true;
    error = "";
    if (reset) {
      items = [];
      done = false;
      statusMax = undefined;
      statusDone = communityDone = videoDone = false;
      communityPage = 1;
      videoStart = 0;
    }
    try {
      const [statuses, communityPosts, videos] = await Promise.all([loadStatuses(), loadCommunityPosts(), loadVideos()]);
      // A community post or video also appears as a status; it shows once, as itself.
      const others = new Set([...communityPosts.map((i) => i.key.slice(1)), ...videos.map((i) => i.key.slice(1)), ...items.filter((i) => i.type !== "status").map((i) => i.key.slice(1))]);
      const byKind = (k: Kind) => statuses.filter((i) => i.kind === k && !others.has((i.type === "status" ? (i.s.reblog ?? i.s) : null)?.id ?? ""));
      const next = interleave([byKind("posts"), byKind("photos"), communityPosts, videos]);
      const seen = new Set(items.map((i) => i.key));
      items = [...items, ...next.filter((i) => !seen.has(i.key))];
      done = statusDone && communityDone && videoDone;
      if (!next.length && !done) done = true;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    void scope;
    void kinds.join();
    void prefs.replies;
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
  @media (max-width: 760px) { .welcome { flex-direction: column; align-items: flex-start; } }
</style>
