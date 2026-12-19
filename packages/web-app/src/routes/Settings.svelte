<script lang="ts">
  import NavList from "../components/NavList.svelte";

  import { push } from "../lib/push.svelte.ts";
  import { mastodon } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { prefs, SCOPES, scopeLabel } from "../lib/prefs.svelte.ts";
  import { site } from "../lib/site.svelte.ts";
  import { textOf } from "../lib/sanitize.ts";
  import { vouches } from "../lib/vouches.svelte.ts";

  let { section }: { section: string } = $props();


  let displayName = $state("");
  let note = $state("");
  /** Profile fields (links, pronouns...): four rows, as Mastodon has. */
  let fields = $state<{ name: string; value: string }[]>([]);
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
      fields = Array.from({ length: 4 }, (_, i) => ({ name: a.source?.fields?.[i]?.name ?? "", value: a.source?.fields?.[i]?.value ?? "" }));
    }, () => undefined);
  });

  let vouchUrl = $state("");
  let vouchError = $state("");
  let vouchBusy = $state(false);

  $effect(() => {
    if (section === "vouches" && auth.current) vouches.load(true);
    if (section === "notifications") void push.check();
  });

  async function addVouch(e: SubmitEvent) {
    e.preventDefault();
    vouchError = "";
    vouchBusy = true;
    try {
      await vouches.add(/^[a-z]+:\/\//i.test(vouchUrl.trim()) ? vouchUrl.trim() : `https://${vouchUrl.trim()}`);
      vouchUrl = "";
    } catch (err) {
      vouchError = err instanceof Error ? err.message : String(err);
    } finally {
      vouchBusy = false;
    }
  }

  async function saveProfile(e: SubmitEvent) {
    e.preventDefault();
    saving = true;
    saved = "";
    error = "";
    try {
      const a = await mastodon.updateProfile({ display_name: displayName, note, fields: fields.filter((f) => f.name.trim() || f.value.trim()), ...(avatar ? { avatar } : {}), ...(header ? { header } : {}) });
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
    {#if section === ""}
      <h1 class="title">Settings</h1>
      <NavList
        groups={[
          { title: "You", items: [
            { href: "/settings/profile", label: "Profile", icon: "user" },
            { href: "/settings/account", label: "Account", icon: "lock", detail: auth.current?.acct },
            { href: "/settings/vouches", label: "Human vouches", icon: "human" },
          ] },
          { title: "This app", items: [
            { href: "/settings/appearance", label: "Appearance", icon: "eye" },
            { href: "/settings/notifications", label: "Notifications", icon: "bell" },
          ] },
          { title: "What you see", items: [
            { href: "/blocks", label: "Blocked and muted", icon: "eyeoff" },
            { href: "/lists", label: "Lists", icon: "menu" },
            { href: "/votes", label: "Your votes", icon: "up" },
            { href: "/creator", label: "Your videos", icon: "video" },
          ] },
          { items: auth.current?.admin ? [{ href: "/admin", label: "Admin", icon: "shield" }] : [] },
        ]}
      />
    {/if}

    {#if section === "profile"}
      <form class="card pad stack" onsubmit={saveProfile}>
        <h1>Profile</h1>
        <label class="field">Display name<input bind:value={displayName} maxlength="30" /></label>
        <label class="field">Bio<textarea rows="4" bind:value={note} maxlength="500"></textarea></label>
        <fieldset class="fields">
          <legend>Profile fields</legend>
          <p class="meta">Shown on your profile in every app: a website, pronouns, where else you are. Web addresses become links.</p>
          {#each fields as f, i (i)}
            <div class="frow">
              <input aria-label="Field {i + 1} label" placeholder="Label" maxlength="255" bind:value={f.name} />
              <input aria-label="Field {i + 1} content" placeholder="Content" maxlength="2047" bind:value={f.value} />
            </div>
          {/each}
        </fieldset>
        <label class="field">Picture<input type="file" accept="image/*" onchange={(e) => (avatar = e.currentTarget.files?.[0] ?? null)} /></label>
        <label class="field">Header<input type="file" accept="image/*" onchange={(e) => (header = e.currentTarget.files?.[0] ?? null)} /></label>
        <div class="row"><button class="btn primary" disabled={saving}>{saving ? "Saving…" : "Save"}</button><span class="muted">{saved}</span></div>
        {#if error}<div class="error">{error}</div>{/if}
      </form>
    {:else if section === "notifications"}
      <section class="card pad stack">
        <h1>Notifications</h1>
        <p class="meta">Push notifications in this browser: chat messages, mentions, replies, follows and favourites. Each browser and device is set up on its own.</p>
        {#if push.state === "on"}
          <p>On for this browser.</p>
          <button class="btn" disabled={push.busy} onclick={() => push.disable()}>Turn off</button>
        {:else if push.state === "denied"}
          <p>This browser has blocked notifications from {location.host}. Allow them in the browser's site settings, then come back here.</p>
        {:else if push.state === "needs-install"}
          <p>On iPhone and iPad, notifications work once palm is on your Home Screen: tap Share, then Add to Home Screen, and open it from there.</p>
        {:else if push.state === "unsupported"}
          <p>This browser can't receive push notifications.</p>
        {:else}
          <button class="btn primary" disabled={push.busy} onclick={() => push.enable().catch((e: Error) => alert(e.message))}>Turn on notifications</button>
        {/if}
      </section>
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
            {#each SCOPES as sc (sc)}<option value={sc}>{scopeLabel(sc, site.domain)}</option>{/each}
          </select>
        </label>
      </section>
    {:else if section === "vouches"}
      <section class="card pad stack">
        <h1>Human vouches</h1>
        <p class="muted">
          Sites you vouch for as written by a human, published in your
          {#if vouches.humanJson}<a href={vouches.humanJson} data-external>human.json</a>{:else}human.json{/if}
          (<a href="https://codeberg.org/robida/human.json" target="_blank" rel="noopener">what's this?</a>). A vouch covers every page under its address.
          Vouch for people here from their profiles, or add any site below. Removing a vouch takes it back.
        </p>
        <form class="row add" onsubmit={addVouch}>
          <input type="text" inputmode="url" autocapitalize="off" spellcheck="false" placeholder="https://example.com/~you" bind:value={vouchUrl} aria-label="Site address" />
          <button class="btn primary" disabled={vouchBusy || !vouchUrl.trim()}>Vouch</button>
        </form>
        {#if vouchError}<div class="error">{vouchError}</div>{/if}
        {#if vouches.list.length}
          <ul class="vouches">
            {#each vouches.list as v (v.url)}
              <li>
                <a class="mono" href={v.url} target="_blank" rel="noopener">{v.url.replace(/^https:\/\//, "")}</a>
                <span class="meta">since {v.vouched_at}</span>
                <button class="btn quiet danger" onclick={() => vouches.remove(v.url).catch((err: unknown) => (vouchError = String(err)))}>Remove</button>
              </li>
            {/each}
          </ul>
        {:else if vouches.loadedFor}
          <p class="meta">You haven't vouched for anyone yet.</p>
        {/if}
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
  .fields { border: 0; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 8px; }
  .fields legend { font-size: 13px; font-weight: 600; color: var(--ink-2); padding: 0; margin-bottom: 2px; }
  .fields .meta { margin: 0; }
  .frow { display: grid; grid-template-columns: 2fr 3fr; gap: 6px; }
  .frow input { min-width: 0; min-height: 40px; border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 6px 10px; background: var(--surface); color: var(--ink); font-size: 15px; }
  .settings { display: flex; flex-direction: column; gap: var(--gap); }
  .pad { padding: var(--pad) calc(var(--pad) + 4px); }
  .stack { display: flex; flex-direction: column; gap: 14px; }
  h1 { margin: 0; font-size: 21px; }
  .stack > p { margin: 0; }
  .row { display: flex; align-items: center; gap: 10px; }
  .setting { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding-top: 12px; border-top: 1px solid var(--line-soft); }
  .setting > div:first-child { display: flex; flex-direction: column; gap: 2px; font-size: 14px; }
  .setting .seg { min-width: 240px; }
  .setting input[type="checkbox"] { width: 22px; height: 22px; accent-color: var(--accent); }
  .setting select { min-height: 36px; border: 1px solid var(--line); border-radius: var(--radius-sm); }
  .add input { flex: 1; min-width: 0; min-height: 40px; padding: 0 10px; border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--surface); color: var(--ink); }
  .vouches { list-style: none; margin: 0; padding: 0; }
  .vouches li { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 10px 0; border-top: 1px solid var(--line-soft); }
  .vouches a { flex: 1; min-width: 0; overflow-wrap: anywhere; font-size: 14px; }
  @media (max-width: 600px) { .setting { flex-direction: column; align-items: stretch; } .setting .seg { min-width: 0; } }
  .title { margin: 4px var(--pad) 0; font-size: 24px; }
</style>
