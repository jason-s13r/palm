<script lang="ts">
  import { mastodon } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { prefs } from "../lib/prefs.svelte.ts";
  import { textOf } from "../lib/sanitize.ts";

  let { section }: { section: string } = $props();

  const SECTIONS: [string, string][] = [
    ["profile", "Profile"],
    ["appearance", "Appearance"],
    ["account", "Account & sign-in"],
  ];

  let displayName = $state("");
  let note = $state("");
  let avatar = $state<File | null>(null);
  let header = $state<File | null>(null);
  let saving = $state(false);
  let saved = $state("");
  let error = $state("");

  $effect(() => {
    if (section !== "profile" || !auth.current) return;
    mastodon.verify().then((a) => {
      displayName = a.display_name;
      note = a.source?.note ?? textOf(a.note);
    }, () => undefined);
  });

  async function saveProfile(e: SubmitEvent) {
    e.preventDefault();
    saving = true;
    saved = "";
    error = "";
    try {
      const a = await mastodon.updateProfile({ display_name: displayName, note, ...(avatar ? { avatar } : {}), ...(header ? { header } : {}) });
      if (auth.current) auth.upsert({ ...auth.current, displayName: a.display_name || a.username, avatar: a.avatar });
      saved = "Saved.";
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      saving = false;
    }
  }
</script>

<svelte:head><title>Settings</title></svelte:head>

{#if !auth.current && section !== "appearance"}
  <div class="card pad"><p>Sign in to change your settings.</p><button class="btn primary" onclick={() => beginSignIn()}>Sign in</button></div>
{:else}
  <div class="settings">
    <nav class="chips" aria-label="Settings">
      {#each SECTIONS as [id, label] (id)}<a class="chip" href="/settings/{id}" aria-current={section === id ? "page" : undefined}>{label}</a>{/each}
    </nav>

    {#if section === "profile"}
      <form class="card pad stack" onsubmit={saveProfile}>
        <h1>Profile</h1>
        <label class="field">Display name<input bind:value={displayName} maxlength="30" /></label>
        <label class="field">Bio<textarea rows="4" bind:value={note} maxlength="500"></textarea></label>
        <label class="field">Picture<input type="file" accept="image/*" onchange={(e) => (avatar = e.currentTarget.files?.[0] ?? null)} /></label>
        <label class="field">Header<input type="file" accept="image/*" onchange={(e) => (header = e.currentTarget.files?.[0] ?? null)} /></label>
        <div class="row"><button class="btn primary" disabled={saving}>{saving ? "Saving…" : "Save"}</button><span class="muted">{saved}</span></div>
        {#if error}<div class="error">{error}</div>{/if}
      </form>
    {:else if section === "appearance"}
      <section class="card pad stack">
        <h1>Appearance</h1>
        <p class="meta">Kept in this browser. Mastodon apps open this from /settings/preferences.</p>
        <div class="setting">
          <div><strong>Density</strong><span class="muted">Roomy has big photos and soft cards; Compact is rows, square, all mono.</span></div>
          <div class="seg">
            {#each ["roomy", "default", "compact"] as const as d (d)}
              <button aria-pressed={prefs.density === d} onclick={() => prefs.set("density", d)}>{d[0]!.toUpperCase() + d.slice(1)}</button>
            {/each}
          </div>
        </div>
        <div class="setting">
          <div><strong>Theme</strong><span class="muted">Auto follows your device.</span></div>
          <div class="seg">
            {#each ["light", "dark", "auto"] as const as t (t)}
              <button aria-pressed={prefs.theme === t} onclick={() => prefs.set("theme", t)}>{t[0]!.toUpperCase() + t.slice(1)}</button>
            {/each}
          </div>
        </div>
        <label class="setting">
          <div><strong>Keep videos playing while I browse</strong><span class="muted">Shrinks to a mini player with your queue when you leave the video's page.</span></div>
          <input type="checkbox" checked={prefs.keepPlaying} onchange={(e) => prefs.setKeepPlaying(e.currentTarget.checked)} />
        </label>
        <label class="setting">
          <div><strong>Home shows</strong><span class="muted">Where the Home feed draws from. The feed's own menu changes it too.</span></div>
          <select value={prefs.scope} onchange={(e) => prefs.set("scope", e.currentTarget.value as typeof prefs.scope)}>
            <option value="following">Following</option><option value="local">This server</option><option value="known">Known network</option>
          </select>
        </label>
      </section>
    {:else if section === "account"}
      <section class="card pad stack">
        <h1>Account &amp; sign-in</h1>
        <p class="muted">Signed in to this browser:</p>
        {#each auth.accounts as a (a.id)}
          <div class="setting"><span class="mono">@{a.acct}{a.id === auth.current?.id ? " (active)" : ""}</span><button class="btn quiet danger" onclick={() => auth.signOut(a.id)}>Sign out</button></div>
        {/each}
        <p class="meta">Passwords, filters and app sessions are changed from the admin CLI for now.</p>
      </section>
    {:else}
      <div class="empty">There's no settings section called “{section}”.</div>
    {/if}
  </div>
{/if}

<style>
  .settings { display: flex; flex-direction: column; gap: var(--gap); }
  .pad { padding: var(--pad) calc(var(--pad) + 4px); }
  .stack { display: flex; flex-direction: column; gap: 14px; }
  h1 { margin: 0; font-size: 21px; }
  .row { display: flex; align-items: center; gap: 10px; }
  .setting { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding-top: 12px; border-top: 1px solid var(--line-soft); }
  .setting > div:first-child { display: flex; flex-direction: column; gap: 2px; font-size: 14px; }
  .setting .seg { min-width: 240px; }
  .setting input[type="checkbox"] { width: 22px; height: 22px; accent-color: var(--accent); }
  .setting select { min-height: 36px; border: 1px solid var(--line); border-radius: var(--radius-sm); }
  @media (max-width: 600px) { .setting { flex-direction: column; align-items: stretch; } .setting .seg { min-width: 0; } }
</style>
