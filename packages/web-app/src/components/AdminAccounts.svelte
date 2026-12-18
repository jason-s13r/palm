<script lang="ts">
  import { palm, type AdminPerson } from "../lib/api.ts";
  import { makeActorKeys, makeActorKeySets } from "../lib/actor-keys.ts";
  import { auth } from "../lib/auth.svelte.ts";
  import { site } from "../lib/site.svelte.ts";

  /**
   * What the CLI does, here: people, communities, signing keys, invites and
   * spare keys. Keys are made in this browser and sent to palm, which keeps
   * them as the CLI's are kept.
   */
  let {
    section,
    onnotice,
    onerror,
  }: { section: "people" | "communities" | "invites"; onnotice: (text: string) => void; onerror: (text: string) => void } = $props();

  type Community = Awaited<ReturnType<typeof palm.admin.communities>>[number];
  type Invite = Awaited<ReturnType<typeof palm.admin.invites>>[number];

  let people = $state<AdminPerson[]>([]);
  let q = $state("");
  let communities = $state<Community[]>([]);
  let invites = $state<Invite[]>([]);
  let spare = $state<number | null>(null);
  let busy = $state<string | null>(null);
  let open = $state<string | null>(null);

  // New person.
  let newName = $state("");
  let newPassword = $state("");
  let newAdmin = $state(false);
  let shownPassword = $state<{ username: string; password: string } | null>(null);
  // New community.
  let communityName = $state("");
  let communityTitle = $state("");
  let communityDescription = $state("");
  // Invites and spare keys.
  let inviteCount = $state(1);
  let newCodes = $state<string[]>([]);
  let spareCount = $state(5);
  // Per person.
  let aliasText = $state("");
  let moveTarget = $state("");
  let importVia = $state<"" | "mastodon" | "lemmy">("");
  let importFile = $state<HTMLInputElement>();

  const joinLink = (code: string) => `${location.origin}/join/${code}`;
  const fail = (e: unknown) => onerror(e instanceof Error ? e.message : String(e));

  async function run(label: string, task: () => Promise<unknown>, done?: string) {
    busy = label;
    try {
      await task();
      if (done) onnotice(done);
    } catch (e) {
      fail(e);
    } finally {
      busy = null;
    }
  }

  const loadPeople = () => run("people", async () => (people = await palm.admin.people(q.trim())));
  const loadRest = async () => {
    const [c, i, s] = await Promise.all([palm.admin.communities(), palm.admin.invites(), palm.admin.spareKeys()]);
    communities = c;
    invites = i;
    spare = s.count;
  };

  $effect(() => {
    if (section === "people") void loadPeople();
    else void loadRest().catch(fail);
  });

  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  const search = () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => void loadPeople(), 300);
  };

  async function createPerson(e: SubmitEvent) {
    e.preventDefault();
    const username = newName.trim().toLowerCase();
    if (!username) return;
    await run("create-person", async () => {
      const keys = await makeActorKeys();
      const made = await palm.admin.createPerson({ username, keys, admin: newAdmin, ...(newPassword ? { password: newPassword } : {}) });
      if (made.password) shownPassword = { username, password: made.password };
      newName = "";
      newPassword = "";
      newAdmin = false;
      await loadPeople();
    }, `Created @${username}@${site.domain}.`);
  }

  function toggle(p: AdminPerson) {
    open = open === p.id ? null : p.id;
    aliasText = p.also_known_as.join("\n");
    moveTarget = p.moved_to ?? "";
  }

  const newKeys = (p: AdminPerson) => {
    if (!confirm(`Give @${p.username} new signing keys? Other servers fetch the new public key the next time they check a signature; posts already signed stay valid where they were checked.`)) return;
    return run("keys", async () => {
      await palm.admin.personKeys(p.id, await makeActorKeys());
      await loadPeople();
    }, `New signing keys for @${p.username}.`);
  };

  const saveAliases = (p: AdminPerson) =>
    run("aliases", async () => {
      const list = aliasText.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
      await palm.admin.aliases(p.id, list);
      await loadPeople();
    }, `Saved @${p.username}'s aliases.`);

  const move = (p: AdminPerson) => {
    const target = moveTarget.trim();
    if (target && !confirm(`Move @${p.username}'s followers to ${target}? That account has to list this one as an alias first. The move goes out on the next cron run and can't be taken back once sent.`)) return;
    return run("move", async () => {
      await palm.admin.move(p.id, target || null);
      await loadPeople();
    }, target ? `@${p.username} moves to ${target} on the next cron run.` : `Cancelled @${p.username}'s move.`);
  };

  const setRole = (p: AdminPerson) => {
    const next = p.role === "admin" ? "user" : "admin";
    if (!confirm(next === "admin" ? `Make @${p.username} an admin of ${site.domain}?` : `Take @${p.username}'s admin role away?`)) return;
    return run("role", async () => {
      await palm.admin.role(p.id, next);
      await loadPeople();
    }, `@${p.username} is ${next === "admin" ? "an admin" : "no longer an admin"}.`);
  };

  async function exportPerson(p: AdminPerson) {
    await run("export", async () => {
      const data = await palm.admin.exportPerson(p.id);
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${p.username}@${site.domain}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    });
  }

  async function importFollows(p: AdminPerson) {
    const file = importFile?.files?.[0];
    if (!file) return onerror("Pick a following_accounts.csv, a Lemmy settings export or a palm export first.");
    await run("import", async () => {
      const result = await palm.admin.importFollows(p.id, await file.text(), importVia || undefined);
      if (importFile) importFile.value = "";
      onnotice(`Queued ${result.queued} follows for @${p.username}: the cron sends 5 every 10 minutes (about ${result.hours} h).`);
    });
  }

  const remove = (p: AdminPerson) => {
    const keep = confirm(`Keep @${p.username}'s posts? OK keeps them up (with the account gone); Cancel removes them too.`);
    if (!confirm(`Delete @${p.username}? They can't sign in again, the name stays taken, and other servers are told on the next cron run.`)) return;
    return run("delete", async () => {
      await palm.admin.remove(p.id, keep);
      open = null;
      await loadPeople();
    }, `Deleted @${p.username}.`);
  };

  async function createCommunity(e: SubmitEvent) {
    e.preventDefault();
    const name = communityName.trim().toLowerCase();
    if (!name) return;
    await run("create-community", async () => {
      await palm.admin.createCommunity({
        name,
        keys: await makeActorKeys(),
        ...(communityTitle.trim() ? { title: communityTitle.trim() } : {}),
        ...(communityDescription.trim() ? { description: communityDescription.trim() } : {}),
      });
      communityName = communityTitle = communityDescription = "";
      await loadRest();
    }, `Created !${name}@${site.domain}.`);
  }

  const communityKeys = (c: Community) => {
    if (!confirm(`Give !${c.name} new signing keys?`)) return;
    return run("community-keys", async () => {
      await palm.admin.communityKeys(c.id, await makeActorKeys());
      await loadRest();
    }, `New signing keys for !${c.name}.`);
  };

  let making = $state(0);
  async function createInvites(e: SubmitEvent) {
    e.preventDefault();
    const count = Math.min(Math.max(Math.floor(inviteCount) || 1, 1), 20);
    await run("invites", async () => {
      making = 0;
      const sets = await makeActorKeySets(count, (n) => (making = n));
      newCodes = (await palm.admin.createInvites(sets)).codes;
      await loadRest();
    }, `Made ${count} invite${count === 1 ? "" : "s"}.`);
  }

  const withdraw = (code: string) =>
    run("withdraw", async () => {
      await palm.admin.withdrawInvite(code);
      await loadRest();
    }, "Invite withdrawn.");

  async function addSpare(e: SubmitEvent) {
    e.preventDefault();
    const count = Math.min(Math.max(Math.floor(spareCount) || 1, 1), 50);
    await run("spare", async () => {
      making = 0;
      const sets = await makeActorKeySets(count, (n) => (making = n));
      spare = (await palm.admin.addSpareKeys(sets)).count;
    }, `Added ${count} spare key sets.`);
  }

  const copy = (text: string) => navigator.clipboard?.writeText(text).then(() => onnotice("Copied."), () => undefined);
  const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString() : "");
</script>

{#if section === "people"}
<section class="card list">
  <h2>People</h2>
  <form class="add" onsubmit={createPerson}>
    <input bind:value={newName} placeholder="username" aria-label="New person's username" autocapitalize="none" maxlength="20" />
    <input bind:value={newPassword} type="password" placeholder="password (or one is made)" aria-label="Their password" autocomplete="new-password" />
    <label class="check"><input type="checkbox" bind:checked={newAdmin} /> admin</label>
    <button class="btn quiet" disabled={!newName.trim() || busy === "create-person"}>{busy === "create-person" ? "Making keys…" : "Create"}</button>
  </form>
  {#if shownPassword}
    <div class="shown">
      <p>@{shownPassword.username}'s password, shown once: <span class="mono">{shownPassword.password}</span></p>
      <div class="actions">
        <button class="btn quiet" onclick={() => copy(shownPassword!.password)}>Copy</button>
        <button class="btn quiet" onclick={() => (shownPassword = null)}>Done</button>
      </div>
    </div>
  {/if}
  <div class="add">
    <input bind:value={q} oninput={search} placeholder="Find someone" aria-label="Find a person" />
  </div>
  {#each people as p (p.id)}
    <div class="row">
      <span class="grow">
        <a class="mono" href="/@{p.username}">@{p.username}</a>
        {#if p.role === "admin"}<span class="tag">admin</span>{/if}
        {#if p.deleted}<span class="tag danger">deleted</span>{:else if p.banned}<span class="tag danger">banned</span>{/if}
        {#if p.moved_to}<span class="tag">moved</span>{/if}
        {#if p.keys.length < 2}<span class="tag danger">{p.keys.length ? "missing a key" : "no keys"}</span>{/if}
        <span class="meta sub">{p.display_name ?? ""} · joined {day(p.created_at)}</span>
      </span>
      <button class="btn quiet" aria-expanded={open === p.id} onclick={() => toggle(p)}>{open === p.id ? "Close" : "Manage"}</button>
    </div>
    {#if open === p.id}
      <div class="manage">
        <div class="actions">
          <button class="btn quiet" disabled={!!busy} onclick={() => newKeys(p)}>{busy === "keys" ? "Making keys…" : "New signing keys"}</button>
          {#if p.id !== auth.current?.id}<button class="btn quiet" disabled={!!busy} onclick={() => setRole(p)}>{p.role === "admin" ? "Remove admin" : "Make admin"}</button>{/if}
          <button class="btn quiet" disabled={!!busy} onclick={() => exportPerson(p)}>Export</button>
          {#if p.id !== auth.current?.id && !p.deleted}<button class="btn quiet danger" disabled={!!busy} onclick={() => remove(p)}>Delete</button>{/if}
        </div>
        <label class="field">
          <span>Aliases: the accounts @{p.username} moved here from, one per line (needed before a Move to here)</span>
          <textarea bind:value={aliasText} rows="2" placeholder="https://old.example/users/name"></textarea>
        </label>
        <div class="actions"><button class="btn quiet" disabled={!!busy} onclick={() => saveAliases(p)}>Save aliases</button></div>
        <label class="field">
          <span>Move followers to another account (its actor ID; it must list this one as an alias)</span>
          <input bind:value={moveTarget} placeholder="https://new.example/users/name" />
        </label>
        <div class="actions"><button class="btn quiet" disabled={!!busy} onclick={() => move(p)}>{moveTarget.trim() ? "Move" : p.moved_to ? "Cancel move" : "Move"}</button></div>
        <label class="field">
          <span>Import follows: Mastodon's following_accounts.csv, a Lemmy settings export, or a palm export</span>
          <input bind:this={importFile} type="file" accept=".csv,.json,text/csv,application/json" />
        </label>
        <div class="actions">
          <select bind:value={importVia} aria-label="Show the follows in">
            <option value="">People as follows, communities as subscriptions</option>
            <option value="mastodon">All as Mastodon follows</option>
            <option value="lemmy">All as Lemmy subscriptions</option>
          </select>
          <button class="btn quiet" disabled={!!busy} onclick={() => importFollows(p)}>Import</button>
        </div>
      </div>
    {/if}
  {:else}
    {#if busy !== "people"}<p class="empty">No one found.</p>{/if}
  {/each}
</section>
{:else if section === "communities"}
<section class="card list">
  <h2>Communities</h2>
  <form class="add wrap" onsubmit={createCommunity}>
    <input bind:value={communityName} placeholder="name" aria-label="New community's name" autocapitalize="none" maxlength="20" />
    <input bind:value={communityTitle} placeholder="title" aria-label="Its title" maxlength="100" />
    <input class="wide" bind:value={communityDescription} placeholder="description (optional)" aria-label="Its description" />
    <button class="btn quiet" disabled={!communityName.trim() || busy === "create-community"}>{busy === "create-community" ? "Making keys…" : "Create"}</button>
  </form>
  {#each communities as c (c.id)}
    <div class="row">
      <span class="grow"><a class="mono" href="/c/{c.name}">!{c.name}</a> <span class="meta sub">{c.title}</span>{#if c.keys.length < 2}<span class="tag danger">{c.keys.length ? "missing a key" : "no keys"}</span>{/if}</span>
      <button class="btn quiet" disabled={!!busy} onclick={() => communityKeys(c)}>New keys</button>
    </div>
  {:else}
    <p class="empty">None yet.</p>
  {/each}
</section>
{:else}
<section class="card list">
  <h2>Invites</h2>
  <p class="meta">Each signs up one account: send the link (it opens a sign-up page here), or the code for a Lemmy app's application answer or a Mastodon app's reason. Each carries signing keys made here for whoever uses it.</p>
  <form class="add" onsubmit={createInvites}>
    <input type="number" min="1" max="20" bind:value={inviteCount} aria-label="How many invites" class="num" />
    <button class="btn quiet" disabled={busy === "invites"}>{busy === "invites" ? `Making keys ${making}/${inviteCount}…` : "Make invites"}</button>
  </form>
  {#if newCodes.length}
    <div class="shown">
      {#each newCodes as code (code)}<p class="mono">{joinLink(code)}</p>{/each}
      <div class="actions"><button class="btn quiet" onclick={() => copy(newCodes.map(joinLink).join("\n"))}>Copy links</button><button class="btn quiet" onclick={() => copy(newCodes.join("\n"))}>Copy codes</button><button class="btn quiet" onclick={() => (newCodes = [])}>Done</button></div>
    </div>
  {/if}
  {#each invites as i (i.code)}
    <div class="row">
      <span class="grow"><span class="mono">{i.code}</span> <span class="meta sub">{i.used_at ? `used by @${i.used_by ?? "someone"} on ${day(i.used_at)}` : `made ${day(i.created_at)}`}</span></span>
      {#if !i.used_at}
        <button class="btn quiet" onclick={() => copy(joinLink(i.code))} title="The link opens a sign-up page; apps take the code itself">Copy link</button>
        <button class="btn quiet danger" disabled={!!busy} onclick={() => withdraw(i.code)}>Withdraw</button>
      {/if}
    </div>
  {:else}
    <p class="empty">None.</p>
  {/each}
</section>

<section class="card list">
  <h2>Spare keys</h2>
  <p class="meta">Key sets for communities people create from Lemmy apps, which can't make keys themselves. {spare ?? "…"} left.</p>
  <form class="add" onsubmit={addSpare}>
    <input type="number" min="1" max="50" bind:value={spareCount} aria-label="How many key sets" class="num" />
    <button class="btn quiet" disabled={busy === "spare"}>{busy === "spare" ? `Making keys ${making}/${spareCount}…` : "Add spare keys"}</button>
  </form>
</section>
{/if}

<style>
  .list { display: flex; flex-direction: column; }
  h2 { margin: 0; padding: 12px var(--pad) 6px; font-size: 12px; font-weight: 600; letter-spacing: 0.5px; text-transform: uppercase; color: var(--muted); }
  .list > .meta { padding: 0 var(--pad); margin: 0 0 6px; font-size: 13px; }
  .add { display: flex; gap: 8px; padding: 6px var(--pad) 10px; align-items: center; }
  .add.wrap { flex-wrap: wrap; }
  .add input:not([type="checkbox"]), select, textarea, .field input {
    flex: 1;
    min-width: 0;
    min-height: 38px;
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    padding: 0 10px;
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: 14px;
  }
  textarea { padding: 8px 10px; resize: vertical; width: 100%; box-sizing: border-box; }
  .add .wide { flex-basis: 100%; }
  .add .num { flex: 0 0 72px; }
  .check { display: inline-flex; align-items: center; gap: 4px; font-size: 13px; white-space: nowrap; }
  .btn { font-family: inherit; white-space: nowrap; }
  .row { display: flex; align-items: center; gap: 8px; padding: 8px var(--pad); border-top: 1px solid var(--line-soft); font-size: 14px; }
  .grow { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .sub { display: block; margin: 2px 0 0; font-size: 12px; }
  .tag { display: inline-block; margin-left: 4px; padding: 0 6px; border-radius: 999px; background: var(--chip); font-size: 11px; color: var(--ink-2); }
  .tag.danger { color: var(--danger, #b3261e); }
  .manage { display: flex; flex-direction: column; gap: 8px; padding: 8px var(--pad) 12px; background: var(--sunk); }
  .field { display: flex; flex-direction: column; gap: 4px; font-size: 13px; color: var(--ink-2); }
  .actions { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
  .shown { margin: 0 var(--pad) 10px; padding: 8px 10px; border-radius: var(--radius-sm); background: var(--accent-soft); font-size: 14px; }
  .shown p { margin: 0 0 4px; overflow-wrap: anywhere; }
  .empty { padding: 8px var(--pad) 12px; }
</style>
