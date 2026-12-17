<script lang="ts">
  import ServerFigures from "../components/ServerFigures.svelte";
  import { acctOf, ago, lemmy, type LPerson, type LReport } from "../lib/api.ts";
  import { auth } from "../lib/auth.svelte.ts";
  import { markdown } from "../lib/sanitize.ts";
  import { site } from "../lib/site.svelte.ts";

  /**
   * The admin side: open reports (remove what was reported, ban its author,
   * or close the report), banned people, and blocked servers. palm's admins
   * use the same API Lemmy apps' admin screens do. Invites and new accounts
   * stay with the CLI (pnpm palm invite create).
   */
  let reports = $state<(LReport & { kind: "post" | "comment" })[]>([]);
  let banned = $state<LPerson[]>([]);
  let blocked = $state<string[]>([]);
  let newBlock = $state("");
  let banName = $state("");
  let error = $state("");
  let notice = $state("");
  let loading = $state(true);

  const isAdmin = $derived(!!auth.current?.admin);

  async function load() {
    loading = true;
    error = "";
    try {
      const [p, c, b, i] = await Promise.all([lemmy.postReports(), lemmy.commentReports(), lemmy.banned(), lemmy.instances()]);
      reports = [...p.post_reports.map((r) => ({ ...r, kind: "post" as const })), ...c.comment_reports.map((r) => ({ ...r, kind: "comment" as const }))].sort(
        (a, b) => Date.parse((b.post_report ?? b.comment_report)!.published) - Date.parse((a.post_report ?? a.comment_report)!.published),
      );
      banned = b.banned.map((x) => x.person);
      blocked = i.federated_instances.blocked.map((x) => x.domain).sort();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    if (isAdmin) load();
  });

  const reportOf = (r: LReport) => (r.post_report ?? r.comment_report)!;
  const authorOf = (r: LReport & { kind: string }) => (r.kind === "post" ? r.post_creator : r.comment_creator);

  async function act(what: string, run: () => Promise<unknown>) {
    error = "";
    try {
      await run();
      notice = what;
      await load();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }

  const resolve = (r: LReport & { kind: "post" | "comment" }) => act("Report closed.", () => lemmy.resolveReport(r.kind, reportOf(r).id));
  const removeIt = (r: LReport & { kind: "post" | "comment" }) =>
    act(`Removed the ${r.kind}.`, async () => {
      await lemmy.remove(r.kind, r.kind === "post" ? r.post.id : r.comment!.id, reportOf(r).reason);
      await lemmy.resolveReport(r.kind, reportOf(r).id);
    });
  const banAuthor = (r: LReport & { kind: "post" | "comment" }) => {
    const who = authorOf(r);
    if (!who || !confirm(`Ban ${acctOf(who)}? Their posts stay unless you remove them.`)) return;
    return act(`Banned ${acctOf(who)}.`, () => lemmy.ban(who.id, true));
  };
  const unban = (p: LPerson) => act(`Unbanned ${acctOf(p)}.`, () => lemmy.ban(p.id, false));

  async function banByName(e: SubmitEvent) {
    e.preventDefault();
    const name = banName.trim().replace(/^@/, "");
    if (!name) return;
    const found = await lemmy.person(name).catch(() => null);
    if (!found) return void (error = `There's no one called ${name} that palm knows.`);
    if (!confirm(`Ban ${acctOf(found.person_view.person)}?`)) return;
    banName = "";
    await act(`Banned ${acctOf(found.person_view.person)}.`, () => lemmy.ban(found.person_view.person.id, true));
  }

  async function block(e: SubmitEvent) {
    e.preventDefault();
    const domain = newBlock.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    if (!domain || blocked.includes(domain)) return;
    if (!confirm(`Block ${domain}? palm stops taking anything from it and sends it nothing.`)) return;
    newBlock = "";
    await act(`Blocked ${domain}.`, () => lemmy.setBlockedServers([...blocked, domain]));
  }
  const unblock = (domain: string) => act(`Unblocked ${domain}.`, () => lemmy.setBlockedServers(blocked.filter((d) => d !== domain)));
</script>

<svelte:head><title>Admin</title></svelte:head>

{#if !isAdmin}
  <div class="card pad"><p>Only {site.domain}'s admins see this page.</p></div>
{:else}
  <section class="card pad">
    <h1>Admin</h1>
    <ServerFigures />
    <p class="meta">Invites and new accounts are made with the CLI: <span class="mono">pnpm palm invite create</span>.</p>
  </section>
  {#if notice}<div class="card pad notice">{notice}</div>{/if}
  {#if error}<div class="error">{error}</div>{/if}

  <section class="card list">
    <h2>Open reports</h2>
    {#each reports as r (r.kind + reportOf(r).id)}
      {@const author = authorOf(r)}
      <div class="report">
        <p class="meta">{r.kind === "post" ? "Post" : "Comment"} by {author ? acctOf(author) : "someone"} · reported by {acctOf(r.creator)} · {ago(reportOf(r).published)}</p>
        <p class="reason">“{reportOf(r).reason}”</p>
        <a class="target" href={r.kind === "post" ? `/post/${r.post.id}` : `/comment/${r.comment!.id}`}>
          {#if r.kind === "post"}<strong>{r.post.name}</strong>{:else}<span class="content">{@html markdown(r.comment!.content)}</span>{/if}
        </a>
        <div class="actions">
          <button class="btn quiet danger" onclick={() => removeIt(r)}>Remove {r.kind}</button>
          {#if author}<button class="btn quiet danger" onclick={() => banAuthor(r)}>Ban author</button>{/if}
          <button class="btn quiet" onclick={() => resolve(r)}>Close report</button>
        </div>
      </div>
    {:else}
      {#if !loading}<p class="empty">No open reports.</p>{/if}
    {/each}
  </section>

  <section class="card list">
    <h2>Banned people</h2>
    <form class="add" onsubmit={banByName}>
      <input bind:value={banName} placeholder="name or name@server" aria-label="Who to ban" />
      <button class="btn quiet danger" disabled={!banName.trim()}>Ban</button>
    </form>
    {#each banned as p (p.id)}
      <div class="row"><span class="grow mono">{acctOf(p)}</span><button class="btn quiet" onclick={() => unban(p)}>Unban</button></div>
    {:else}
      {#if !loading}<p class="empty">No one.</p>{/if}
    {/each}
  </section>

  <section class="card list">
    <h2>Blocked servers</h2>
    <form class="add" onsubmit={block}>
      <input bind:value={newBlock} placeholder="example.com" aria-label="Server to block" />
      <button class="btn quiet danger" disabled={!newBlock.trim()}>Block</button>
    </form>
    {#each blocked as d (d)}
      <div class="row"><span class="grow mono">{d}</span><button class="btn quiet" onclick={() => unblock(d)}>Unblock</button></div>
    {:else}
      {#if !loading}<p class="empty">None.</p>{/if}
    {/each}
  </section>
{/if}

<style>
  .pad { padding: var(--pad) calc(var(--pad) + 4px); }
  h1 { margin: 0 0 4px; font-size: 21px; }
  .meta { margin: 8px 0 0; }
  .notice { font-size: 14px; }
  .list { display: flex; flex-direction: column; }
  h2 { margin: 0; padding: 12px var(--pad) 6px; font-size: 12px; font-weight: 600; letter-spacing: 0.5px; text-transform: uppercase; color: var(--muted); }
  .report { padding: 10px var(--pad); border-top: 1px solid var(--line-soft); display: flex; flex-direction: column; gap: 6px; }
  .report .meta { margin: 0; }
  .reason { margin: 0; font-weight: 600; font-size: 14px; }
  .target { color: var(--ink); background: var(--sunk); border-radius: var(--radius-sm); padding: 8px 10px; font-size: 14px; }
  .content { display: -webkit-box; -webkit-line-clamp: 4; line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
  .actions { display: flex; gap: 6px; flex-wrap: wrap; }
  .actions .btn, .add .btn { font-family: inherit; }
  .add { display: flex; gap: 8px; padding: 6px var(--pad) 10px; }
  .add input { flex: 1; min-width: 0; min-height: 38px; border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 0 10px; background: var(--surface); color: var(--ink); }
  .row { display: flex; align-items: center; gap: 8px; padding: 8px var(--pad); border-top: 1px solid var(--line-soft); font-size: 14px; }
  .grow { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .empty { padding: 8px var(--pad) 12px; }
</style>
