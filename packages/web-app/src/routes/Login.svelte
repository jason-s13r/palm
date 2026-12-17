<script lang="ts">
  import { auth, beginSignIn, finishSignIn } from "../lib/auth.svelte.ts";
  import { router } from "../lib/router.svelte.ts";
  import { site } from "../lib/site.svelte.ts";

  let { callback }: { callback: boolean } = $props();
  let error = $state("");

  $effect(() => {
    if (!callback) return;
    finishSignIn().then(
      (next) => router.go(next, true),
      (e: unknown) => (error = e instanceof Error ? e.message : String(e)),
    );
  });
</script>

<svelte:head><title>Sign in</title></svelte:head>

<section class="card pad">
  {#if callback && !error}
    <p>Signing you in…</p>
  {:else}
    <h1>Sign in to {site.name}</h1>
    {#if error}<div class="error">{error}</div>{/if}
    {#if auth.current}<p class="muted">You're signed in as @{auth.current.acct}. You can add another account.</p>{/if}
    <p class="muted">palm's sign-in page asks for your username and password, then brings you back here.</p>
    <button class="btn primary" onclick={() => beginSignIn("/")}>Continue to sign in</button>
  {/if}
</section>

<style>
  .pad { padding: calc(var(--pad) + 8px); display: flex; flex-direction: column; gap: 10px; align-items: flex-start; }
  h1 { margin: 0; font-size: 21px; }
</style>
