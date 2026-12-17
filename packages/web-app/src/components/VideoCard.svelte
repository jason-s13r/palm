<script lang="ts">
  import { ago, count, duration, type PTVideo } from "../lib/api.ts";
  import { player } from "../lib/player.svelte.ts";

  let { video, compact = false }: { video: PTVideo; compact?: boolean } = $props();
  const href = $derived(`/post/${video.id}`);
  const channel = $derived(video.channel.host && !video.isLocal ? `${video.channel.name}@${video.channel.host}` : video.channel.name);
  const queued = $derived(player.queue.some((v) => v.id === video.id));
</script>

<article class="card video" class:compact>
  <a class="thumb" {href} aria-label="Watch {video.name}, {duration(video.duration)}">
    {#if video.thumbnailPath}<img src={video.thumbnailPath.startsWith("http") ? video.thumbnailPath : video.thumbnailPath} alt="" loading="lazy" />{/if}
    <span class="dur mono">{duration(video.duration)}</span>
  </a>
  <div class="info">
    <h2><a {href}>{video.name}</a></h2>
    <div class="meta">{channel}<br />{count(video.views)} views · {ago(video.publishedAt)}</div>
    <div class="actions">
      <button class:on={queued} onclick={() => (queued ? player.remove(video.id) : player.enqueue(video))}>{queued ? "queued" : "+ queue"}</button>
    </div>
  </div>
</article>

<style>
  .video { display: flex; gap: 10px; padding: 10px; }
  .thumb { position: relative; width: 168px; aspect-ratio: 16 / 9; flex-shrink: 0; border-radius: var(--radius-sm); overflow: hidden; background: #26272a; }
  .thumb img { width: 100%; height: 100%; object-fit: cover; }
  .dur { position: absolute; right: 4px; bottom: 4px; background: rgb(0 0 0 / 0.8); color: #fff; font-size: 11px; padding: 0 4px; border-radius: 3px; }
  .info { min-width: 0; }
  h2 { margin: 0; font-size: 15px; font-weight: 600; line-height: 1.3; }
  h2 a { color: var(--ink); }
  .meta { margin-top: 4px; line-height: 1.5; }
  .actions { margin-left: -8px; }
  .compact .thumb { width: 132px; }
  @media (max-width: 420px) { .thumb { width: 132px; } }
</style>
