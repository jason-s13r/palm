<script lang="ts">
  import Avatar from "../components/Avatar.svelte";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { player } from "../lib/player.svelte.ts";
  import { prefs } from "../lib/prefs.svelte.ts";
  import { site } from "../lib/site.svelte.ts";
</script>

<svelte:head><title>You</title></svelte:head>

{#if auth.current}
  <section class="card list">
    <a class="me" href="/@{auth.current.acct}">
      <Avatar src={auth.current.avatar} name={auth.current.displayName} size={48} />
      <span><strong>{auth.current.displayName}</strong><span class="meta">@{auth.current.acct}@{site.domain}</span></span>
      <span class="go">Profile</span>
    </a>
    {#each auth.accounts.filter((a) => a.id !== auth.current?.id) as other (other.id)}
      <button class="row" onclick={() => auth.switchTo(other.id)}>
        <Avatar src={other.avatar} name={other.displayName} size={28} /><span class="mono grow">@{other.acct}</span><span class="go">Switch</span>
      </button>
    {/each}
    <button class="row" onclick={() => beginSignIn()}>Add an account</button>
  </section>
{:else}
  <section class="card list pad">
    <p>You're not signed in.</p>
    <button class="btn primary" onclick={() => beginSignIn()}>Sign in</button>
  </section>
{/if}

<nav class="card list">
  {#if auth.current}
    <a class="row" href="/saved">Saved</a>
    <a class="row" href="/notifications">Notifications</a>
  {/if}
  <button class="row" onclick={() => (player.showQueue = true)} disabled={!player.queue.length}>Queue<span class="meta end">{player.queue.length}</span></button>
</nav>

<section class="card pad prefs">
  <span class="label">Density</span>
  <div class="seg">
    {#each ["roomy", "default", "compact"] as const as d (d)}
      <button aria-pressed={prefs.density === d} onclick={() => prefs.set("density", d)}>{d[0]!.toUpperCase() + d.slice(1)}</button>
    {/each}
  </div>
  <span class="label">Theme</span>
  <div class="seg">
    {#each ["light", "dark", "auto"] as const as t (t)}
      <button aria-pressed={prefs.theme === t} onclick={() => prefs.set("theme", t)}>{t[0]!.toUpperCase() + t.slice(1)}</button>
    {/each}
  </div>
</section>

<nav class="card list">
  {#if auth.current}<a class="row" href="/settings/profile">Settings<span class="end">›</span></a>{/if}
  <a class="row" href="/about">About palm<span class="end">›</span></a>
</nav>

{#if auth.current}
  <button class="btn quiet danger signout" onclick={() => auth.current && auth.signOut(auth.current.id)}>Sign out</button>
{/if}
<p class="meta foot">palm {site.version} · {site.domain}</p>

<style>
  .list { display: flex; flex-direction: column; }
  .pad { padding: var(--pad); }
  .me { display: flex; align-items: center; gap: 12px; padding: 12px; color: var(--ink); }
  .me > span:nth-child(2) { flex: 1; display: flex; flex-direction: column; line-height: 1.3; }
  .row { display: flex; align-items: center; gap: 10px; min-height: 46px; padding: 0 12px; border-top: 1px solid var(--line-soft); color: var(--ink); text-align: left; font-size: 15px; width: 100%; }
  .list > .row:first-child { border-top: 0; }
  .grow { flex: 1; }
  .go { color: var(--accent); font-weight: 600; font-size: 13px; }
  .end { margin-left: auto; color: var(--muted); }
  .prefs { display: flex; flex-direction: column; gap: 8px; }
  .label { font-size: 12px; font-weight: 600; color: var(--muted); }
  .signout { width: 100%; min-height: 44px; }
  .foot { text-align: center; }
</style>
