<script lang="ts">
  import AdminAccounts from "../components/AdminAccounts.svelte";
  import ServerFigures from "../components/ServerFigures.svelte";
  import { acctOf, ago, lemmy, palm, type LPerson, type LReport } from "../lib/api.ts";
  import { auth } from "../lib/auth.svelte.ts";
  import { markdown } from "../lib/sanitize.ts";
  import { site } from "../lib/site.svelte.ts";
  import type { AdminPage } from "../lib/router.svelte.ts";
  import AdminVideo from "../components/AdminVideo.svelte";

  let { page }: { page: AdminPage } = $props();

  const PAGES: { page: AdminPage; label: string }[] = [
    { page: "overview", label: "Overview" },
    { page: "people", label: "People" },
    { page: "communities", label: "Communities" },
    { page: "invites", label: "Invites & keys" },
    { page: "reports", label: "Reports" },
    { page: "moderation", label: "Bans & blocks" },
    { page: "servers", label: "Servers" },
    { page: "video", label: "Video" },
  ];

  /**
   * The admin side: open reports (remove what was reported, ban its author,
   * or close the report), banned people, and blocked servers. palm's admins
   * use the same API Lemmy apps' admin screens do. People, communities,
   * signing keys and invites (the CLI's commands) are in AdminAccounts.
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

  /** What palm has cached about other servers: their documents, keys and signature style. */
  type Cached = { host: string; counts: Record<string, number>; total: number; missingKeys: number };
  let cached = $state<Cached[] | null>(null);
  let cacheFilter = $state("");
  let clearing = $state<string | null>(null);
  const shownCache = $derived((cached ?? []).filter((c) => !cacheFilter.trim() || c.host.includes(cacheFilter.trim().toLowerCase())).slice(0, 50));

  async function loadCache() {
    cached = (await palm.cachedServers().catch(() => ({ servers: [] }))).servers;
  }

  async function clearCache(host?: string) {
    if (!host && !confirm("Forget what palm has cached about every other server? It fetches it again as needed.")) return;
    clearing = host ?? "*";
    try {
      const { cleared } = await palm.clearCache(host);
      notice = `Cleared ${cleared} cached ${cleared === 1 ? "entry" : "entries"}${host ? ` for ${host}` : ""}.`;
      await loadCache();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      clearing = null;
    }
  }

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
    void page;
    notice = "";
    error = "";
    if (isAdmin && (page === "overview" || page === "reports" || page === "moderation")) load();
    if (isAdmin && page === "servers") void loadCache();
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
  <section class="card pad head">
    <h1>Admin</h1>
    <nav class="tabs" aria-label="Admin pages">
      {#each PAGES as p (p.page)}
        <a href={p.page === "overview" ? "/admin" : `/admin/${p.page}`} aria-current={page === p.page ? "page" : undefined}>{p.label}{#if p.page === "reports" && reports.length} <span class="count">{reports.length}</span>{/if}</a>
      {/each}
    </nav>
  </section>
  {#if notice}<div class="card pad notice">{notice}</div>{/if}
  {#if error}<div class="error">{error}</div>{/if}

  {#if page === "overview"}
  <section class="card pad">
    <ServerFigures />
    <p class="meta">{reports.length ? `${reports.length} open report${reports.length === 1 ? "" : "s"}. ` : "No open reports. "}<a href="/admin/reports">Reports</a> · <a href="/admin/people">People</a> · <a href="/admin/invites">Invites</a> · <a href="/admin/video">Video</a></p>
  </section>
  {:else if page === "people" || page === "communities" || page === "invites"}
  <AdminAccounts section={page} onnotice={(t) => ((notice = t), (error = ""))} onerror={(t) => ((error = t), (notice = ""))} />
  {:else if page === "video"}
  <AdminVideo onnotice={(t) => ((notice = t), (error = ""))} onerror={(t) => ((error = t), (notice = ""))} />
  {:else if page === "reports"}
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
  {:else if page === "moderation"}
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
  {:else if page === "servers"}
  <section class="card list">
    <h2>Cached servers</h2>
    <p class="meta">Other servers' actors, keys and signature style, as palm keeps them. Clearing one makes palm fetch it again: the fix for signatures that keep failing, such as a key cached as missing.</p>
    <div class="add">
      <input bind:value={cacheFilter} placeholder="Find a server" aria-label="Find a cached server" />
      <button class="btn quiet danger" disabled={clearing !== null} onclick={() => clearCache()}>{clearing === "*" ? "Clearing…" : "Clear all"}</button>
    </div>
    {#if cached === null}
      <p class="empty">Loading…</p>
    {:else}
      {#each shownCache as c (c.host)}
        <div class="row">
          <span class="grow">
            <span class="mono">{c.host}</span>
            <span class="meta cache-counts">{Object.entries(c.counts).map(([k, n]) => `${n} ${k}`).join(" · ")}{#if c.missingKeys}{" · "}<strong class="missing">{c.missingKeys} key{c.missingKeys === 1 ? "" : "s"} missing</strong>{/if}</span>
          </span>
          <button class="btn quiet" disabled={clearing !== null} onclick={() => clearCache(c.host)}>{clearing === c.host ? "Clearing…" : "Clear"}</button>
        </div>
      {:else}
        <p class="empty">Nothing cached.</p>
      {/each}
      {#if (cached?.length ?? 0) > shownCache.length}<p class="meta">{(cached?.length ?? 0) - shownCache.length} more: search to find one.</p>{/if}
    {/if}
  </section>
  {/if}
{/if}

<style>
  .head { padding-bottom: 6px; }
  .tabs { display: flex; gap: 4px; overflow-x: auto; margin: 8px -4px 0; padding-bottom: 4px; scrollbar-width: none; }
  .tabs a { flex-shrink: 0; padding: 6px 12px; border-radius: 999px; color: var(--ink-2); font-size: 14px; white-space: nowrap; }
  .tabs a[aria-current="page"] { background: var(--ink); color: var(--bg); font-weight: 600; }
  .tabs .count { display: inline-block; min-width: 16px; padding: 0 5px; border-radius: 999px; background: var(--danger, #b3261e); color: #fff; font-size: 11px; text-align: center; }
  .list > .meta { padding: 0 var(--pad); margin: 0 0 6px; font-size: 13px; }
  .cache-counts { display: block; margin: 2px 0 0; font-size: 12px; }
  .missing { color: var(--danger, #b3261e); }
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
