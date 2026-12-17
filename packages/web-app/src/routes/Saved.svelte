<script lang="ts">
  import StatusCard from "../components/StatusCard.svelte";
  import { mastodon, type MStatus } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";

  let list = $state<MStatus[]>([]);
  let loaded = $state(false);

  $effect(() => {
    void auth.current?.id;
    if (!auth.current) return;
    mastodon.bookmarks().then((x) => ((list = x), (loaded = true)), () => (loaded = true));
  });
</script>

<svelte:head><title>Saved</title></svelte:head>

{#if !auth.current}
  <div class="card pad"><p>Sign in to see what you've saved.</p><button class="btn primary" onclick={() => beginSignIn()}>Sign in</button></div>
{:else}
  <h1 class="title">Saved</h1>
  {#each list as s (s.id)}<StatusCard status={s} />{/each}
  {#if loaded && !list.length}<div class="empty">Nothing saved yet. Use the bookmark on a post, or the bookmark on a community post.</div>{/if}
{/if}

<style>
  .pad { padding: var(--pad); }
  .title { margin: 0 0 4px; font-size: 20px; }
</style>
