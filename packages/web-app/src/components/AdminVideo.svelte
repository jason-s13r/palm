<script lang="ts">
  import { palm, type AdminVideo } from "../lib/api.ts";

  /** Video: what palm can do with uploads, storage by person and their quotas, and PeerTube's remote runners. */
  let { onnotice, onerror }: { onnotice: (text: string) => void; onerror: (text: string) => void } = $props();

  let info = $state<AdminVideo | null>(null);
  let diag = $state<{ bindings: Record<string, boolean>; backlog: Record<string, number> } | null>(null);
  let editing = $state<string | null>(null);
  let quotaText = $state("");
  let busy = $state<string | null>(null);

  const fail = (e: unknown) => onerror(e instanceof Error ? e.message : String(e));

  async function load() {
    try {
      [info, diag] = await Promise.all([palm.admin.video(), palm.admin.diagnostics()]);
    } catch (e) {
      fail(e);
    }
  }

  $effect(() => {
    void load();
  });

  const size = (bytes: number) => {
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(bytes < 10 * 1024 ** 2 ? 1 : 0)} MB`;
    return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  };
  const ago = (iso: string | null) => {
    if (!iso) return "never";
    const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
    if (s < 90) return "just now";
    if (s < 5400) return `${Math.round(s / 60)} min ago`;
    if (s < 129600) return `${Math.round(s / 3600)} h ago`;
    return `${Math.round(s / 86400)} d ago`;
  };
  const LABELS: Record<string, string> = {
    follow_imports: "Follows waiting to import",
    moves: "Moves not yet sent",
    deletes: "Deleted accounts still telling followers",
    spare_keys: "Spare key sets",
    unused_invites: "Unused invites",
    scheduled_posts: "Scheduled posts",
    media: "Uploads (R2)",
    queue: "Delivery queue",
    stream: "Cloudflare Stream",
    runner_token: "PeerTube runner token",
    media_transforms: "Media Transformations (thumbnails)",
  };

  function edit(p: AdminVideo["people"][number]) {
    editing = editing === p.id ? null : p.id;
    quotaText = p.quota_mb === null ? "" : String(p.quota_mb);
  }

  async function saveQuota(id: string, reset = false) {
    const text = quotaText.trim();
    const mb = reset || text === "" ? null : Number(text);
    if (mb !== null && (!Number.isInteger(mb) || mb < 0)) return onerror("The quota is a whole number of MB.");
    busy = id;
    try {
      await palm.admin.videoQuota(id, mb);
      editing = null;
      onnotice(mb === null ? "Back to the default quota." : `Quota set to ${mb} MB.`);
      await load();
    } catch (e) {
      fail(e);
    } finally {
      busy = null;
    }
  }

  let forName = $state("");
  let forMb = $state("");

  async function setFor() {
    const name = forName.trim().replace(/^@/, "").toLowerCase();
    busy = "for";
    try {
      const person = (await palm.admin.people(name)).find((p) => p.username.toLowerCase() === name);
      if (!person) return onerror(`No one here is called @${name}.`);
      quotaText = forMb;
      await saveQuota(person.id);
      forName = forMb = "";
    } catch (e) {
      fail(e);
    } finally {
      busy = null;
    }
  }

  async function retry(uuid: string) {
    busy = uuid;
    try {
      await palm.admin.retryJob(uuid);
      onnotice("Job back in the queue.");
      await load();
    } catch (e) {
      fail(e);
    } finally {
      busy = null;
    }
  }
</script>

{#if !info}
  <section class="card pad"><p class="meta">Loading…</p></section>
{:else}
  <section class="card list">
    <h2>Uploads</h2>
    <div class="row"><span class="grow">Video uploads</span><span>{info.uploads ? "on" : "off (no R2 bucket)"}</span></div>
    <div class="row">
      <span class="grow">Transcoding</span>
      <span>{info.transcoder === "stream" ? "Cloudflare Stream" : info.transcoder === "runner" ? "PeerTube runners" : "none (MP4 as uploaded)"}</span>
    </div>
    <div class="row"><span class="grow">Thumbnails from a frame</span><span>{info.frames ? "on" : "off"}</span></div>
    <div class="row"><span class="grow">Default quota</span><span>{info.default_quota_mb} MB</span></div>
  </section>

  <section class="card list">
    <h2>Storage by person</h2>
    {#each info.people as p (p.id)}
      {@const pct = p.quota_bytes ? Math.min(100, (p.used_bytes / p.quota_bytes) * 100) : 100}
      <div class="row">
        <span class="grow">
          @{p.username}
          {#if p.quota_mb !== null}<span class="tag">own quota</span>{/if}
          <span class="sub meta">{size(p.used_bytes)} of {size(p.quota_bytes)} · {p.videos} file{p.videos === 1 ? "" : "s"}</span>
          <span class="bar" class:full={pct >= 90}><span style="width: {pct}%"></span></span>
        </span>
        <button class="btn quiet" onclick={() => edit(p)} aria-expanded={editing === p.id}>Quota</button>
      </div>
      {#if editing === p.id}
        <form class="manage" onsubmit={(e) => (e.preventDefault(), saveQuota(p.id))}>
          <label class="field">Quota in MB (empty for the default, {info.default_quota_mb} MB)
            <input inputmode="numeric" bind:value={quotaText} placeholder={String(info.default_quota_mb)} />
          </label>
          <div class="actions">
            <button class="btn" disabled={busy === p.id}>Save</button>
            {#if p.quota_mb !== null}<button type="button" class="btn quiet" disabled={busy === p.id} onclick={() => saveQuota(p.id, true)}>Use the default</button>{/if}
          </div>
        </form>
      {/if}
    {:else}
      <p class="empty meta">Nobody has uploaded a video yet.</p>
    {/each}
    <form class="add" onsubmit={(e) => (e.preventDefault(), setFor())}>
      <input bind:value={forName} placeholder="username" autocapitalize="off" autocomplete="off" />
      <input class="num" inputmode="numeric" bind:value={forMb} placeholder="MB" />
      <button class="btn quiet" disabled={busy === "for" || !forName.trim()}>Set quota</button>
    </form>
  </section>

  {#if info.transcoder === "runner" || info.runners.length}
    <section class="card list">
      <h2>Runners</h2>
      {#each info.runners as r (r.id)}
        {@const seen = r.last_contact ? Date.now() - Date.parse(r.last_contact) : Infinity}
        <div class="row">
          <span class="dot" class:on={seen < 10 * 60_000} class:stale={seen >= 10 * 60_000 && seen < 86_400_000}></span>
          <span class="grow">
            {r.name}
            <span class="sub meta">{r.description ? `${r.description} · ` : ""}seen {ago(r.last_contact)}{r.working ? ` · ${r.working} job${r.working === 1 ? "" : "s"} running` : ""}</span>
          </span>
        </div>
      {:else}
        <p class="empty meta">No runner has registered. Register one with <code>peertube-runner register</code> and this instance's runner token.</p>
      {/each}
    </section>

    <section class="card list">
      <h2>Runner jobs</h2>
      <div class="counts">
        {#each ["pending", "processing", "errored", "completed"] as state (state)}
          <span class="count" class:bad={state === "errored" && info.jobs.counts[state]}><b>{info.jobs.counts[state] ?? 0}</b> {state}</span>
        {/each}
      </div>
      {#each info.jobs.recent as j (j.uuid)}
        <div class="row">
          <span class="grow">
            <a href="/post/{j.post_id}">{j.type.replace("vod-", "").replace("-transcoding", "")} {j.resolution}p</a>
            <span class="tag" class:danger={j.state === "errored"}>{j.state}{j.state === "processing" && j.progress !== null ? ` ${j.progress}%` : ""}</span>
            <span class="sub meta">{j.runner ? `${j.runner} · ` : ""}{ago(j.updated_at)}{j.failures ? ` · ${j.failures} failure${j.failures === 1 ? "" : "s"}` : ""}</span>
            {#if j.error}<span class="sub err">{j.error}</span>{/if}
          </span>
          {#if j.state !== "completed" && j.state !== "pending"}
            <button class="btn quiet" disabled={busy === j.uuid} onclick={() => retry(j.uuid)}>Retry</button>
          {/if}
        </div>
      {:else}
        <p class="empty meta">No jobs yet.</p>
      {/each}
    </section>
  {/if}
{/if}

{#if diag}
  <section class="card list">
    <h2>Configured</h2>
    {#each Object.entries(diag.bindings) as [name, on] (name)}
      <div class="row"><span class="dot" class:on></span><span class="grow">{LABELS[name] ?? name}</span><span class="meta">{on ? "yes" : "no"}</span></div>
    {/each}
    <h2>Waiting</h2>
    {#each Object.entries(diag.backlog) as [name, n] (name)}
      <div class="row"><span class="grow">{LABELS[name] ?? name}</span><span>{n}</span></div>
    {/each}
  </section>
{/if}

<style>
  .list { display: flex; flex-direction: column; }
  h2 { margin: 0; padding: 12px var(--pad) 6px; font-size: 12px; font-weight: 600; letter-spacing: 0.5px; text-transform: uppercase; color: var(--muted); }
  .row { display: flex; align-items: center; gap: 8px; padding: 8px var(--pad); border-top: 1px solid var(--line-soft); font-size: 14px; }
  .grow { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .sub { display: block; margin: 2px 0 0; font-size: 12px; }
  .err { color: var(--danger, #b3261e); font-family: ui-monospace, monospace; font-size: 11px; }
  .tag { display: inline-block; margin-left: 4px; padding: 0 6px; border-radius: 999px; background: var(--chip); font-size: 11px; color: var(--ink-2); }
  .tag.danger { color: var(--danger, #b3261e); }
  .bar { display: block; height: 4px; margin-top: 5px; border-radius: 2px; background: var(--chip); overflow: hidden; }
  .bar > span { display: block; height: 100%; background: var(--accent); }
  .bar.full > span { background: var(--danger, #b3261e); }
  .dot { flex-shrink: 0; width: 8px; height: 8px; border-radius: 50%; background: var(--line); }
  .dot.on { background: #2e9d5b; }
  .dot.stale { background: #d39a1c; }
  .counts { display: flex; gap: 14px; flex-wrap: wrap; padding: 4px var(--pad) 10px; font-size: 13px; color: var(--ink-2); }
  .count.bad { color: var(--danger, #b3261e); }
  .manage { display: flex; flex-direction: column; gap: 8px; padding: 8px var(--pad) 12px; background: var(--sunk); }
  .field { display: flex; flex-direction: column; gap: 4px; font-size: 13px; color: var(--ink-2); }
  .field input { min-height: 38px; border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 0 10px; background: var(--surface); color: var(--ink); font: inherit; font-size: 14px; }
  .actions { display: flex; gap: 6px; flex-wrap: wrap; }
  .btn { font-family: inherit; white-space: nowrap; }
  .empty { padding: 8px var(--pad) 12px; }
  .add { display: flex; gap: 8px; padding: 8px var(--pad) 12px; border-top: 1px solid var(--line-soft); }
  .add input { flex: 1; min-width: 0; min-height: 38px; border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 0 10px; background: var(--surface); color: var(--ink); font: inherit; font-size: 14px; }
  .add .num { flex: 0 0 80px; }
</style>
