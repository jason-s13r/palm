<script lang="ts">
  import { untrack } from "svelte";
  import ForumCard from "../components/ForumCard.svelte";
  import StatusCard from "../components/StatusCard.svelte";
  import VideoCard from "../components/VideoCard.svelte";
  import { lemmy, mastodon, peertube, type LPostView, type MStatus, type PTVideo } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { site } from "../lib/site.svelte.ts";

  type Tab = "following" | "local" | "forums" | "videos";
  let { tab }: { tab: Tab } = $props();

  type Item = { key: string; at: number } & ({ kind: "status"; s: MStatus } | { kind: "forum"; v: LPostView } | { kind: "video"; video: PTVideo });

  let items = $state<Item[]>([]);
  let loading = $state(false);
  let error = $state("");
  let done = $state(false);
  let sort = $state<"New" | "Hot" | "TopDay">("New");
  let videoScope = $state<"subscriptions" | "all">("subscriptions");

  // Paging cursors for each source.
  let statusMax: string | undefined;
  let forumPage = 1;
  let videoStart = 0;

  const signedIn = $derived(!!auth.current);
  const effective = $derived<Tab>(tab === "following" && !signedIn ? "local" : tab);

  const fromStatus = (s: MStatus): Item => ({ key: `s${s.id}`, at: Date.parse(s.created_at), kind: "status", s });
  const fromForum = (v: LPostView): Item => ({ key: `f${v.post.id}`, at: Date.parse(v.post.published), kind: "forum", v });
  const fromVideo = (video: PTVideo): Item => ({ key: `v${video.id}`, at: Date.parse(video.publishedAt), kind: "video", video });

  async function more(reset = false) {
    if (loading) return;
    loading = true;
    error = "";
    if (reset) {
      items = [];
      done = false;
      statusMax = undefined;
      forumPage = 1;
      videoStart = 0;
    }
    try {
      const next: Item[] = [];
      if (effective === "following" || effective === "local") {
        const [statuses, forum] = await Promise.all([
          effective === "following" ? mastodon.home(statusMax) : mastodon.local(statusMax),
          lemmy.posts({ type_: effective === "following" ? "Subscribed" : "Local", page: forumPage }).then((x) => x.posts, () => []),
        ]);
        statusMax = statuses.at(-1)?.id ?? statusMax;
        forumPage++;
        const forumIds = new Set(forum.map((v) => String(v.post.id)));
        next.push(...forum.map(fromForum), ...statuses.filter((s) => !forumIds.has((s.reblog ?? s).id)).map(fromStatus));
        if (!statuses.length && !forum.length) done = true;
      } else if (effective === "forums") {
        const { posts } = await lemmy.posts({ type_: signedIn ? "Subscribed" : "All", sort, page: forumPage });
        forumPage++;
        next.push(...posts.map(fromForum));
        if (!posts.length) done = true;
      } else {
        const { data } = signedIn && videoScope === "subscriptions" ? await peertube.subscriptions(videoStart) : await peertube.videos(videoStart);
        videoStart += data.length;
        next.push(...data.map(fromVideo));
        if (!data.length) done = true;
      }
      const seen = new Set(items.map((i) => i.key));
      const merged = [...items, ...next.filter((i) => !seen.has(i.key))];
      // Forum sorts other than New keep Lemmy's order; everything else is newest first.
      items = effective === "forums" && sort !== "New" ? merged : merged.sort((a, b) => b.at - a.at);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    void effective;
    void sort;
    void videoScope;
    void auth.current?.id;
    untrack(() => more(true));
  });

  const TABS: [Tab, string, string][] = [
    ["following", "Following", "/home"],
    ["local", "Local", "/local"],
    ["forums", "Forums", "/forums"],
    ["videos", "Videos", "/videos"],
  ];
</script>

<svelte:head><title>{site.name}</title></svelte:head>

<nav class="chips tabs" aria-label="Feeds">
  {#each TABS as [t, label, href] (t)}
    {#if t !== "following" || signedIn}
      <a class="chip" {href} aria-current={effective === t ? "page" : undefined}>{label}</a>
    {/if}
  {/each}
  <span class="grow"></span>
  {#if effective === "forums"}
    {#each [["New", "New"], ["Hot", "Hot"], ["TopDay", "Top today"]] as const as [value, label] (value)}
      <button class="chip" aria-pressed={sort === value} onclick={() => (sort = value)}>{label}</button>
    {/each}
  {:else if effective === "videos" && signedIn}
    <button class="chip" aria-pressed={videoScope === "subscriptions"} onclick={() => (videoScope = "subscriptions")}>Subscriptions</button>
    <button class="chip" aria-pressed={videoScope === "all"} onclick={() => (videoScope = "all")}>All</button>
  {/if}
</nav>

{#if !signedIn && tab === "following"}
  <div class="card welcome">
    <div>
      <strong>{site.name}</strong>
      {#if site.description}<p class="muted">{site.description}</p>{/if}
      <p class="muted">You're seeing what's public here. Sign in to follow people, join communities and post.</p>
    </div>
    <button class="btn primary" onclick={() => beginSignIn()}>Sign in</button>
  </div>
{/if}

{#each items as item (item.key)}
  {#if item.kind === "status"}
    <StatusCard status={item.s} />
  {:else if item.kind === "forum"}
    <ForumCard view={item.v} />
  {:else}
    <VideoCard video={item.video} />
  {/if}
{/each}

{#if error}<div class="error">{error}</div>{/if}
{#if !loading && !items.length && !error}
  <div class="empty">
    {#if effective === "following"}Nothing here yet. Follow people or join communities, and their posts show up here.
    {:else if effective === "videos" && videoScope === "subscriptions"}No videos from your subscriptions yet.
    {:else}Nothing here yet.{/if}
  </div>
{/if}
{#if items.length && !done}
  <button class="btn quiet more" disabled={loading} onclick={() => more()}>{loading ? "Loading…" : "Load more"}</button>
{:else if loading}
  <div class="empty">Loading…</div>
{/if}

<style>
  .tabs { align-items: center; margin-bottom: 2px; }
  .grow { flex: 1; }
  .welcome { display: flex; gap: 16px; align-items: center; justify-content: space-between; padding: var(--pad) calc(var(--pad) + 4px); }
  .welcome p { margin: 4px 0 0; font-size: 14px; }
  .more { align-self: center; margin-top: 8px; }
  @media (max-width: 760px) { .welcome { flex-direction: column; align-items: flex-start; } }
</style>
