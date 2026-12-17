<script lang="ts">
  import Avatar from "../components/Avatar.svelte";
  import Trim from "../components/Trim.svelte";
  import { ago, bytes, count, duration, peertube, type PTChannel, type PTVideo } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";

  /** PeerTube's creator side: your channels, your videos, the storage left, and trims. */
  let channels = $state<(PTChannel & { videosCount?: number })[]>([]);
  let videos = $state<PTVideo[]>([]);
  let quota = $state<{ used: number; total: number } | null>(null);
  let studio = $state(false);
  let error = $state("");
  let loading = $state(true);
  let trimming = $state<PTVideo | null>(null);
  let cutStart = $state(0);
  let cutEnd = $state(0);
  let cutLength = $state(0);
  let notice = $state("");

  $effect(() => {
    if (!auth.current) return;
    loading = true;
    Promise.all([peertube.me(), peertube.quotaUsed(), peertube.myVideos(), peertube.config().catch(() => ({ videoStudio: { enabled: false } }))]).then(
      async ([me, used, mine, config]) => {
        quota = { used: used.videoQuotaUsed, total: me.videoQuota };
        videos = mine.data;
        studio = !!config.videoStudio?.enabled;
        channels = (await peertube.accountChannels(me.account.name).catch(() => ({ data: [] }))).data;
        loading = false;
      },
      (e: unknown) => ((error = e instanceof Error ? e.message : String(e)), (loading = false)),
    );
  });

  async function cut() {
    if (!trimming) return;
    const end = cutEnd > 0 && cutEnd < cutLength ? cutEnd : undefined;
    try {
      await peertube.cut(trimming.id, cutStart > 0 ? cutStart : undefined, end);
      notice = `“${trimming.name}” is queued for trimming. It plays as it was until the runner's done.`;
      trimming = null;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }

  /** Lists don't carry files; the video's own details do. */
  let trimSrc = $state("");
  async function openTrim(v: PTVideo) {
    trimming = v;
    cutStart = 0;
    cutEnd = 0;
    trimSrc = "";
    const full = (await peertube.video(v.id).catch(() => null)) as (PTVideo & { files?: { fileUrl: string }[] }) | null;
    trimSrc = full?.files?.[0]?.fileUrl ?? "";
    if (!trimSrc) error = "palm couldn't find this video's file to preview.";
  }
</script>

<svelte:head><title>Your videos</title></svelte:head>

{#if !auth.current}
  <div class="card pad"><p>Sign in to see your videos.</p><button class="btn primary" onclick={() => beginSignIn()}>Sign in</button></div>
{:else}
  <section class="card pad">
    <div class="head">
      <h1>Your videos</h1>
      <a class="btn primary" href="/compose?kind=video">Publish</a>
    </div>
    {#if quota}
      {@const share = quota.total > 0 ? Math.min(1, quota.used / quota.total) : 0}
      <div class="quota" role="meter" aria-valuemin="0" aria-valuemax={quota.total} aria-valuenow={quota.used} aria-label="Storage used">
        <span style:width="{share * 100}%"></span>
      </div>
      <p class="meta">{bytes(quota.used)} used{quota.total > 0 ? ` of ${bytes(quota.total)} · ${bytes(Math.max(0, quota.total - quota.used))} left` : ""}</p>
    {/if}
  </section>

  {#if notice}<div class="card pad notice">{notice}</div>{/if}
  {#if error}<div class="error">{error}</div>{/if}

  {#if channels.length}
    <section class="card list">
      <h2>Your channels</h2>
      {#each channels as ch (ch.id)}
        <a class="row" href="/c/{ch.name}">
          <Avatar src={ch.avatars?.[0]?.fileUrl ?? ch.avatars?.[0]?.path} name={ch.displayName || ch.name} size={40} />
          <span class="grow"><strong>{ch.displayName || ch.name}</strong><span class="meta">{ch.videosCount !== undefined ? `${count(ch.videosCount)} videos · ` : ""}{count(ch.followersCount)} followers</span></span>
        </a>
      {/each}
    </section>
  {/if}

  <section class="card list">
    <h2>Videos</h2>
    {#each videos as v (v.id)}
      <div class="row video">
        <a class="thumb" href="/post/{v.id}">
          {#if v.thumbnailPath}<img src={v.thumbnailPath} alt="" loading="lazy" />{/if}
          <span class="dur mono">{duration(v.duration)}</span>
        </a>
        <div class="grow">
          <a href="/post/{v.id}"><strong>{v.name}</strong></a>
          <span class="meta">{count(v.views)} views · {(v as PTVideo & { privacy?: { label: string } }).privacy?.label ?? "Public"} · {ago(v.publishedAt)}</span>
          {#if studio}<button class="btn quiet small" onclick={() => openTrim(v)}>Trim</button>{/if}
        </div>
      </div>
      {#if trimming?.id === v.id}
        <div class="trimmer">
          {#if trimSrc}<Trim src={trimSrc} bind:start={cutStart} bind:end={cutEnd} bind:length={cutLength} />{/if}
          <div class="actions"><button class="btn quiet" onclick={() => (trimming = null)}>Cancel</button><button class="btn primary" onclick={cut}>Trim</button></div>
        </div>
      {/if}
    {:else}
      {#if !loading}<p class="empty">No videos yet. <a href="/compose?kind=video">Publish one</a>.</p>{/if}
    {/each}
    {#if loading}<p class="empty">Loading…</p>{/if}
  </section>
{/if}

<style>
  .pad { padding: var(--pad) calc(var(--pad) + 4px); }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  h1 { margin: 0; font-size: 21px; }
  .quota { height: 8px; border-radius: 4px; background: var(--sunk); overflow: hidden; margin-top: 14px; }
  .quota span { display: block; height: 100%; background: var(--accent); }
  .meta { margin: 6px 0 0; }
  .notice { font-size: 14px; }
  .list { display: flex; flex-direction: column; }
  h2 { margin: 0; padding: 12px var(--pad) 6px; font-size: 12px; font-weight: 600; letter-spacing: 0.5px; text-transform: uppercase; color: var(--muted); }
  .row { display: flex; align-items: center; gap: 10px; padding: 10px var(--pad); border-top: 1px solid var(--line-soft); color: var(--ink); }
  .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; font-size: 14px; }
  .grow a { color: var(--ink); }
  .thumb { position: relative; width: 128px; aspect-ratio: 16 / 9; flex-shrink: 0; border-radius: var(--radius-sm); overflow: hidden; background: #26272a; }
  .thumb img { width: 100%; height: 100%; object-fit: cover; }
  .dur { position: absolute; right: 4px; bottom: 4px; background: rgb(0 0 0 / 0.8); color: #fff; font-size: 11px; padding: 0 4px; border-radius: 3px; }
  .small { align-self: flex-start; min-height: 30px; padding: 0 10px; margin-top: 4px; }
  .trimmer { padding: 0 var(--pad) 12px; display: flex; flex-direction: column; gap: 8px; }
  .actions { display: flex; justify-content: flex-end; gap: 8px; }
  .empty { padding: 12px var(--pad); }
</style>
