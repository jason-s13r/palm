<script lang="ts">
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { openResolved } from "../lib/remote.ts";

  /** Something on another server, by its address: palm fetches it in, then shows it. */
  let { url }: { url: string } = $props();
  let failed = $state(false);

  $effect(() => {
    const want = url;
    failed = false;
    if (!auth.current || !want) return;
    openResolved(want).then((ok) => (failed = !ok), () => (failed = true));
  });
</script>

<svelte:head><title>Opening…</title></svelte:head>

<div class="card pad">
  {#if !auth.current}
    <p>Sign in to open posts from other servers here.</p>
    <button class="btn primary" onclick={() => beginSignIn()}>Sign in</button>
  {:else if failed}
    <p>palm couldn't fetch this one.</p>
  {:else}
    <p class="muted">Fetching it from its server…</p>
  {/if}
  {#if url}<p><a href={url} target="_blank" rel="noopener">Open it on {(() => { try { return new URL(url).host; } catch { return "its server"; } })()}</a></p>{/if}
</div>

<style>
  .pad { padding: var(--pad) calc(var(--pad) + 4px); }
</style>
