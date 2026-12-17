<script lang="ts">
  import { untrack } from "svelte";
  import { count } from "../lib/api.ts";
  import { remoteGet } from "../lib/remote.ts";

  /** PeerTube servers, from JoinPeerTube's index, to browse and find channels on. */
  interface Listed {
    id: number;
    host: string;
    name: string;
    shortDescription?: string;
    totalUsers: number;
    totalLocalVideos: number;
  }

  const INDEX = "instances.joinpeertube.org";
  let sort = $state<"-totalUsers" | "-totalLocalVideos">("-totalUsers");
  let search = $state("");
  let list = $state<Listed[]>([]);
  let loading = $state(false);
  let error = $state("");
  let done = $state(false);

  async function load(reset = false) {
    if (loading) return;
    loading = true;
    error = "";
    try {
      const { data } = await remoteGet<{ data: Listed[] }>(INDEX, "/api/v1/instances", { start: reset ? 0 : list.length, count: 20, sort, search: search.trim() || undefined, healthy: "true" });
      list = reset ? data : [...list, ...data.filter((d) => !list.some((x) => x.id === d.id))];
      done = data.length < 20;
    } catch (e) {
      error = `JoinPeerTube's index didn't answer: ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    void sort;
    untrack(() => load(true));
  });
</script>

<svelte:head><title>PeerTube servers</title></svelte:head>

<section class="card pad">
  <h1>PeerTube servers</h1>
  <form class="search" onsubmit={(e) => (e.preventDefault(), load(true))}>
    <input type="search" bind:value={search} placeholder="Search PeerTube servers" aria-label="Search PeerTube servers" />
    <button class="btn primary">Search</button>
  </form>
  <div class="chips">
    <button class="chip" aria-pressed={sort === "-totalUsers"} onclick={() => (sort = "-totalUsers")}>Most people</button>
    <button class="chip" aria-pressed={sort === "-totalLocalVideos"} onclick={() => (sort = "-totalLocalVideos")}>Most videos</button>
  </div>
  <p class="meta">From <a href="https://joinpeertube.org/browse-content" target="_blank" rel="noopener">JoinPeerTube</a>'s index.</p>
</section>

{#if error}<div class="error">{error}</div>{/if}
<section class="card list">
  {#each list as s (s.id)}
    <div class="row">
      <div class="grow">
        <strong>{s.name}</strong>
        <span class="meta">{s.host} · {count(s.totalLocalVideos)} videos · {count(s.totalUsers)} people</span>
        {#if s.shortDescription}<span class="desc">{s.shortDescription}</span>{/if}
        <span class="links"><a href="/servers/{s.host}">Browse videos</a> · <a href="/servers/{s.host}/about">About</a></span>
      </div>
    </div>
  {/each}
  {#if loading}<p class="empty">Loading…</p>{/if}
  {#if list.length && !done && !loading}<button class="btn quiet more" onclick={() => load()}>Load more</button>{/if}
</section>

<style>
  .pad { padding: var(--pad) calc(var(--pad) + 4px); display: flex; flex-direction: column; gap: 10px; }
  h1 { margin: 0; font-size: 21px; }
  .search { display: flex; gap: 8px; }
  .search input { flex: 1; min-width: 0; min-height: 40px; border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 0 12px; }
  .meta { margin: 0; }
  .list { display: flex; flex-direction: column; }
  .row { padding: 12px var(--pad); border-top: 1px solid var(--line-soft); }
  .row:first-child { border-top: 0; }
  .grow { display: flex; flex-direction: column; gap: 3px; font-size: 14px; }
  .desc { color: var(--ink-2); display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .links { font-weight: 600; }
  .more { display: block; margin: 8px auto 12px; }
  .empty { padding: 12px var(--pad); }
</style>
