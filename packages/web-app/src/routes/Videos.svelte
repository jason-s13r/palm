<script lang="ts">
  import { untrack } from "svelte";
  import VideoCard from "../components/VideoCard.svelte";
  import { peertube, type PTVideo } from "../lib/api.ts";
  import { auth } from "../lib/auth.svelte.ts";
  import { player } from "../lib/player.svelte.ts";
  import { site } from "../lib/site.svelte.ts";

  type Scope = "subscriptions" | "local" | "known";
  let chosen = $state<Scope>("subscriptions");
  let videos = $state<PTVideo[]>([]);
  let loading = $state(false);
  let done = $state(false);
  let error = $state("");

  const signedIn = $derived(!!auth.current);
  const scope = $derived<Scope>(signedIn ? chosen : "local");

  async function load(reset = false) {
    if (loading) return;
    loading = true;
    error = "";
    try {
      const start = reset ? 0 : videos.length;
      const { data } = scope === "subscriptions" ? await peertube.subscriptions(start) : await peertube.videos(start, scope === "local");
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
    void auth.current?.id;
    untrack(() => load(true));
  });
</script>

<svelte:head><title>Videos</title></svelte:head>

<div class="chips">
  {#if signedIn}
    <button class="chip" aria-pressed={scope === "subscriptions"} onclick={() => (chosen = "subscriptions")}>Subscriptions</button>
    <button class="chip" aria-pressed={scope === "local"} onclick={() => (chosen = "local")}>{site.domain}</button>
    <button class="chip" aria-pressed={scope === "known"} onclick={() => (chosen = "known")}>Known network</button>
  {/if}
  {#if player.queue.length}
    <button class="chip" onclick={() => (player.showQueue = true)}>Queue · {player.queue.length}</button>
  {/if}
</div>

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

<style>
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: var(--gap); }
  .more { align-self: center; }
</style>
