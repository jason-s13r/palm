<script lang="ts">
  import Avatar from "../components/Avatar.svelte";
  import { mastodon, type MAccount, type MList } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { prefs } from "../lib/prefs.svelte.ts";
  import { router } from "../lib/router.svelte.ts";

  /** Mastodon's lists: groups of people you follow, each a feed of its own. */
  let lists = $state<MList[]>([]);
  let open = $state<string | null>(null);
  let members = $state<MAccount[]>([]);
  let title = $state("");
  let q = $state("");
  let found = $state<MAccount[]>([]);
  let error = $state("");

  const load = () => mastodon.lists().then((l) => (lists = l), (e: unknown) => (error = String(e)));
  $effect(() => {
    if (auth.current) load();
  });

  async function create(e: SubmitEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    const made = await mastodon.createList(title.trim()).catch((err: unknown) => ((error = String(err)), null));
    title = "";
    if (made) (lists = [...lists, made]), show(made.id);
  }

  async function show(id: string) {
    open = open === id ? null : id;
    members = [];
    found = [];
    q = "";
    if (open) members = await mastodon.listAccounts(id).catch(() => []);
  }

  async function search() {
    found = q.trim() ? (await mastodon.searchFollowing(q.trim()).catch(() => [])).filter((a) => !members.some((m) => m.id === a.id)) : [];
  }

  async function add(a: MAccount) {
    if (!open) return;
    await mastodon.addToList(open, a.id).catch((e: unknown) => (error = String(e)));
    members = [...members, a];
    found = found.filter((f) => f.id !== a.id);
  }

  async function remove(a: MAccount) {
    if (!open) return;
    await mastodon.removeFromList(open, a.id).catch((e: unknown) => (error = String(e)));
    members = members.filter((m) => m.id !== a.id);
  }

  async function rename(l: MList) {
    const next = prompt("Rename the list", l.title)?.trim();
    if (!next || next === l.title) return;
    const done = await mastodon.renameList(l.id, next).catch(() => null);
    if (done) lists = lists.map((x) => (x.id === l.id ? done : x));
  }

  async function drop(l: MList) {
    if (!confirm(`Delete the list “${l.title}”? The people in it stay followed.`)) return;
    await mastodon.deleteList(l.id).catch((e: unknown) => (error = String(e)));
    lists = lists.filter((x) => x.id !== l.id);
    if (prefs.list === l.id) prefs.setList("");
    if (open === l.id) open = null;
  }

  function view(l: MList) {
    prefs.setList(l.id);
    router.go("/");
  }
</script>

<svelte:head><title>Lists</title></svelte:head>

{#if !auth.current}
  <div class="card pad"><p>Sign in to make lists.</p><button class="btn primary" onclick={() => beginSignIn()}>Sign in</button></div>
{:else}
  <section class="card pad">
    <h1>Lists</h1>
    <p class="meta">Groups of people you follow. Each one is a feed you can pick on Home.</p>
    <form class="row-form" onsubmit={create}>
      <input bind:value={title} placeholder="New list's name" aria-label="New list's name" maxlength="100" />
      <button class="btn primary" disabled={!title.trim()}>Make list</button>
    </form>
  </section>
  {#if error}<div class="error">{error}</div>{/if}
  {#each lists as l (l.id)}
    <section class="card">
      <div class="head">
        <button class="name" aria-expanded={open === l.id} onclick={() => show(l.id)}>{l.title}</button>
        <button class="btn quiet" onclick={() => view(l)}>Show feed</button>
        <button class="btn quiet" onclick={() => rename(l)}>Rename</button>
        <button class="btn quiet danger" onclick={() => drop(l)}>Delete</button>
      </div>
      {#if open === l.id}
        <div class="body">
          <form class="row-form" onsubmit={(e) => (e.preventDefault(), search())}>
            <input bind:value={q} placeholder="Add someone you follow" aria-label="Find someone you follow" oninput={search} />
          </form>
          {#each found as a (a.id)}
            <div class="person"><Avatar src={a.avatar} name={a.display_name || a.username} size={32} /><span class="grow">{a.display_name || a.username} <span class="meta">@{a.acct}</span></span><button class="btn quiet" onclick={() => add(a)}>Add</button></div>
          {/each}
          {#each members as a (a.id)}
            <div class="person"><Avatar src={a.avatar} name={a.display_name || a.username} size={32} /><a class="grow" href="/@{a.acct}">{a.display_name || a.username} <span class="meta">@{a.acct}</span></a><button class="btn quiet" onclick={() => remove(a)}>Remove</button></div>
          {:else}
            <p class="meta">No one in this list yet.</p>
          {/each}
        </div>
      {/if}
    </section>
  {:else}
    <p class="empty">No lists yet.</p>
  {/each}
{/if}

<style>
  .pad { padding: var(--pad) calc(var(--pad) + 4px); display: flex; flex-direction: column; gap: 10px; }
  h1 { margin: 0; font-size: 21px; }
  .meta { margin: 0; }
  .row-form { display: flex; gap: 8px; }
  .row-form input { flex: 1; min-width: 0; min-height: 40px; border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 0 12px; background: var(--surface); color: var(--ink); }
  .head { display: flex; align-items: center; gap: 6px; padding: 8px var(--pad); flex-wrap: wrap; }
  .name { flex: 1; text-align: left; font-weight: 600; font-size: 15px; min-height: 40px; color: var(--ink); }
  .body { padding: 0 var(--pad) 12px; display: flex; flex-direction: column; gap: 8px; }
  .person { display: flex; align-items: center; gap: 10px; font-size: 14px; }
  .grow { flex: 1; min-width: 0; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
