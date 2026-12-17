<script lang="ts">
  import { untrack } from "svelte";
  import VideoCard from "../components/VideoCard.svelte";
  import Feed from "./Feed.svelte";
  import { peertube, type PTVideo } from "../lib/api.ts";
  import { auth } from "../lib/auth.svelte.ts";
  import { player } from "../lib/player.svelte.ts";
  import { site } from "../lib/site.svelte.ts";

  /** Subscriptions and this server come from palm; the reaching two read other servers too (newest first). */
  type Scope = "subscriptions" | "local" | "servers" | "seen";
  let chosen = $state<Scope>("subscriptions");
  /** PeerTube's own sorts, as its apps offer them. */
  const SORTS = [
    ["-publishedAt", "Newest"],
    ["-hot", "Hottest"],
    ["-trending", "Trending"],
    ["-views", "Most views"],
    ["-likes", "Most likes"],
  ] as const;
  let sort = $state<string>("-publishedAt");
  let videos = $state<PTVideo[]>([]);
  let loading = $state(false);
  let done = $state(false);
  let error = $state("");

  const signedIn = $derived(!!auth.current);
  const scope = $derived<Scope>(signedIn ? chosen : "local");

  const reaching = $derived(scope === "servers" || scope === "seen");

  async function load(reset = false) {
    if (loading || reaching) return;
    loading = true;
    error = "";
    try {
      const start = reset ? 0 : videos.length;
      const { data } = scope === "subscriptions" ? await peertube.subscriptions(start, sort) : await peertube.videos(start, scope === "local", sort);
      const page = signedIn ? data : data.filter((v) => v.isLocal);
      videos = reset ? page : [...videos, ...page.filter((v) => !videos.some((x) => x.id === v.id))];
      done = data.length === 0;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    void scope;
    void sort;
    void auth.current?.id;
    untrack(() => load(true));
  });
</script>

<svelte:head><title>Videos</title></svelte:head>

<div class="chips">
  {#if signedIn}
    <button class="chip" aria-pressed={scope === "subscriptions"} onclick={() => (chosen = "subscriptions")}>Subscriptions</button>
    <button class="chip" aria-pressed={scope === "local"} onclick={() => (chosen = "local")}>{site.domain}</button>
    <button class="chip" aria-pressed={scope === "servers"} onclick={() => (chosen = "servers")}>Servers you follow</button>
    <button class="chip" aria-pressed={scope === "seen"} onclick={() => (chosen = "seen")}>Servers palm has seen</button>
  {/if}
  {#if !reaching}<label class="sort">
    <span class="sr">Sort videos</span>
    <select bind:value={sort}>{#each SORTS as [v, label] (v)}<option value={v}>{label}</option>{/each}</select>
  </label>{/if}
  {#if signedIn}<a class="chip" href="/creator">Your videos</a>{/if}
  <a class="chip" href="/peertube-servers">PeerTube servers</a>
  {#if player.queue.length}
    <button class="chip" onclick={() => (player.showQueue = true)}>Queue · {player.queue.length}</button>
  {/if}
</div>

{#if reaching}
  {#key scope}<Feed kindsOnly={["videos"]} scopeOnly={scope === "servers" ? "servers" : "seen"} bare />{/key}
{:else}
<div class="grid">
  {#each videos as v (v.id)}<VideoCard video={v} />{/each}
</div>

{#if error}<div class="error">{error}</div>{/if}
{#if !loading && !videos.length && !error}
  <div class="empty">
    {#if scope === "subscriptions"}No videos from your subscriptions yet. <a href="/explore">Find channels in Explore</a>.{:else}No videos yet.{/if}
  </div>
{/if}
{#if videos.length && !done}<button class="btn quiet more" disabled={loading} onclick={() => load()}>{loading ? "Loading…" : "Load more"}</button>{/if}
{/if}

<style>
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: var(--gap); }
  .more { align-self: center; }
  .sort select { min-height: 32px; padding: 0 10px; border-radius: var(--radius-sm); border: 0; background: var(--chip); color: var(--ink); font-size: 13px; font-weight: 600; }
</style>
