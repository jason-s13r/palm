<script lang="ts">
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { prefs } from "../lib/prefs.svelte.ts";
  import { site } from "../lib/site.svelte.ts";
  import Avatar from "./Avatar.svelte";

  let { onclose }: { onclose: () => void } = $props();
  const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
</script>

<div class="menu card" role="menu">
  {#if auth.current}
    <a role="menuitem" class="me" href="/me" onclick={onclose}>
      <Avatar src={auth.current.avatar} name={auth.current.displayName} size={40} />
      <span><strong>{auth.current.displayName}</strong><span class="meta">@{auth.current.acct}@{site.domain}</span></span>
    </a>
    {#each auth.accounts.filter((a) => a.id !== auth.current?.id) as other (other.id)}
      <button role="menuitem" onclick={() => (auth.switchTo(other.id), onclose())}>
        <Avatar src={other.avatar} name={other.displayName} size={22} /> Switch to @{other.acct}
      </button>
    {/each}
    <button role="menuitem" onclick={() => beginSignIn()}>Add an account</button>
    <hr />
    <a role="menuitem" href="/saved" onclick={onclose}>Saved</a>
    <a role="menuitem" href="/communities" onclick={onclose}>Communities</a>
    <a role="menuitem" href="/creator" onclick={onclose}>Your videos</a>
    <a role="menuitem" href="/votes" onclick={onclose}>Your votes</a>
    <a role="menuitem" href="/lists" onclick={onclose}>Lists</a>
    <a role="menuitem" href="/blocks" onclick={onclose}>Blocked and muted</a>
    {#if auth.current?.admin}<a role="menuitem" href="/admin" onclick={onclose}>Admin</a>{/if}
    <a role="menuitem" href="/settings/profile" onclick={onclose}>Settings</a>
  {:else}
    <button role="menuitem" class="strong" onclick={() => beginSignIn()}>Sign in</button>
    <hr />
    <a role="menuitem" href="/explore" onclick={onclose}>Explore</a>
    <a role="menuitem" href="/videos" onclick={onclose}>Videos</a>
  {/if}
  <div class="prefs">
    <span class="label">Theme</span>
    <div class="seg">
      {#each ["light", "dark", "auto"] as const as t (t)}
        <button aria-pressed={prefs.theme === t} onclick={() => prefs.set("theme", t)}>{cap(t)}</button>
      {/each}
    </div>
    <span class="label">Density</span>
    <div class="seg">
      {#each ["roomy", "default", "compact"] as const as d (d)}
        <button aria-pressed={prefs.density === d} onclick={() => prefs.set("density", d)}>{cap(d)}</button>
      {/each}
    </div>
  </div>
  <a role="menuitem" href="/about" onclick={onclose}>About {site.name}</a>
  {#if auth.current}
    <button role="menuitem" class="danger" onclick={() => (auth.current && auth.signOut(auth.current.id), onclose())}>Sign out</button>
  {/if}
</div>

<style>
  .menu { position: absolute; right: max(12px, calc((100% - 1180px) / 2 + 16px)); top: 60px; width: 300px; padding: 4px 0; box-shadow: 0 10px 30px rgb(0 0 0 / 0.16); font-size: 14px; z-index: 40; }
  .menu > a, .menu > button { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 40px; padding: 0 14px; color: var(--ink); text-align: left; }
  .menu > a:hover, .menu > button:hover { background: var(--sunk); text-decoration: none; }
  .me { padding: 10px 14px !important; }
  .me > span { display: flex; flex-direction: column; line-height: 1.3; min-width: 0; }
  .me .meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  hr { border: 0; border-top: 1px solid var(--line-soft); margin: 4px 0; }
  .prefs { padding: 8px 14px 10px; border-top: 1px solid var(--line-soft); border-bottom: 1px solid var(--line-soft); margin: 4px 0; display: flex; flex-direction: column; gap: 6px; }
  .label { font-size: 11px; font-weight: 600; letter-spacing: 0.5px; text-transform: uppercase; color: var(--muted); }
  .strong { font-weight: 600; color: var(--accent) !important; }
  .danger { color: var(--danger) !important; }
  @media (max-width: 760px) {
    .menu { left: 8px; right: 8px; width: auto; top: 58px; }
  }
</style>
