<script lang="ts">
  import Avatar from "../components/Avatar.svelte";
  import { mastodon, type MAccount } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";

  /** The people you've blocked or muted, to take either back. */
  let blocked = $state<MAccount[]>([]);
  let muted = $state<MAccount[]>([]);
  let loading = $state(true);

  $effect(() => {
    if (!auth.current) return;
    Promise.all([mastodon.blocks(), mastodon.mutes()]).then(
      ([b, m]) => ((blocked = b), (muted = m), (loading = false)),
      () => (loading = false),
    );
  });

  async function unblock(a: MAccount) {
    await mastodon.block(a.id, false).catch(() => undefined);
    blocked = blocked.filter((x) => x.id !== a.id);
  }
  async function unmute(a: MAccount) {
    await mastodon.mute(a.id, false).catch(() => undefined);
    muted = muted.filter((x) => x.id !== a.id);
  }
</script>

<svelte:head><title>Blocked and muted</title></svelte:head>

{#snippet row(a: MAccount, action: string, act: (a: MAccount) => void)}
  <div class="person">
    <Avatar src={a.avatar} name={a.display_name || a.username} size={36} />
    <a class="grow" href="/@{a.acct}"><strong>{a.display_name || a.username}</strong><span class="meta">@{a.acct}</span></a>
    <button class="btn quiet" onclick={() => act(a)}>{action}</button>
  </div>
{/snippet}

{#if !auth.current}
  <div class="card pad"><p>Sign in to see who you've blocked.</p><button class="btn primary" onclick={() => beginSignIn()}>Sign in</button></div>
{:else}
  <section class="card list">
    <h2>Blocked</h2>
    {#each blocked as a (a.id)}{@render row(a, "Unblock", unblock)}{:else}{#if !loading}<p class="empty">No one.</p>{/if}{/each}
  </section>
  <section class="card list">
    <h2>Muted</h2>
    {#each muted as a (a.id)}{@render row(a, "Unmute", unmute)}{:else}{#if !loading}<p class="empty">No one.</p>{/if}{/each}
  </section>
  <p class="meta note">Blocking someone also stops them following you; muting just hides their posts from you. Either is on their profile's ⋯ menu.</p>
{/if}

<style>
  .pad { padding: var(--pad) calc(var(--pad) + 4px); }
  .list { display: flex; flex-direction: column; }
  h2 { margin: 0; padding: 12px var(--pad) 6px; font-size: 12px; font-weight: 600; letter-spacing: 0.5px; text-transform: uppercase; color: var(--muted); }
  .person { display: flex; align-items: center; gap: 10px; padding: 8px var(--pad); border-top: 1px solid var(--line-soft); }
  .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; color: var(--ink); font-size: 14px; line-height: 1.25; }
  .empty { padding: 8px var(--pad) 12px; }
  .note { padding: 0 4px; }
</style>
