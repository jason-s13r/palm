<script lang="ts">
  import { ago, count, duration, type PTVideo } from "../lib/api.ts";
  import { player } from "../lib/player.svelte.ts";
  import { resolveHref } from "../lib/remote.ts";
  import { tapToOpen } from "../lib/tap.ts";
  import Avatar from "./Avatar.svelte";
  import Icon from "./Icon.svelte";

  /** origin: the other server this came from; it opens through palm, fetched in on the way. */
  let { video, compact = false, origin }: { video: PTVideo; compact?: boolean; origin?: string | undefined } = $props();
  const href = $derived(origin ? resolveHref(video.url ?? `https://${origin}/videos/watch/${video.uuid}`) : `/post/${video.id}`);
  const remote = $derived(!!video.channel.host && !video.isLocal);
  const channel = $derived(remote ? `${video.channel.name}@${video.channel.host}` : video.channel.name);
  const queued = $derived(player.queue.some((v) => v.id === video.id));
  const avatar = $derived(video.channel.avatars?.[0]?.fileUrl ?? video.channel.avatars?.[0]?.path);
  const channelHref = $derived(`/c/${remote ? `${video.channel.name}@${video.channel.host}` : video.channel.name}`);
  const toggleQueue = () => (queued ? player.remove(video.id) : player.enqueue(video));
</script>

{#if compact}
  <article class="card row" use:tapToOpen={href}>
    <a class="thumb small" {href} aria-label="Watch {video.name}, {duration(video.duration)}">
      {#if video.thumbnailPath}<img src={video.thumbnailPath} alt="" loading="lazy" />{/if}
      <span class="dur mono">{duration(video.duration)}</span>
    </a>
    <div class="info">
      <h2><a {href}>{video.name}</a></h2>
      <div class="meta"><a class="meta" href={channelHref}>{channel}</a><br />{count(video.views)} views · {ago(video.publishedAt)}</div>
    </div>
  </article>
{:else}
  <article class="card video" use:tapToOpen={href}>
    <header>
      <a href={channelHref} class="who"><Avatar src={avatar} name={video.channel.displayName || video.channel.name} size={36} /></a>
      <span class="names">
        <a class="name" href={channelHref}>{video.channel.displayName || video.channel.name}</a>
        <a class="meta" href={channelHref}>{channel}</a>
      </span>
      <a class="meta when" {href}>{ago(video.publishedAt)}</a>
    </header>
    <a class="thumb" {href} aria-label="Watch {video.name}, {duration(video.duration)}">
      {#if video.thumbnailPath}<img src={video.thumbnailPath} alt="" loading="lazy" />{/if}
      <span class="play"><Icon name="play" size={28} /></span>
      <span class="dur mono">{duration(video.duration)}</span>
    </a>
    <h2><a {href}>{video.name}</a></h2>
    <footer class="actions">
      <span aria-label="{video.views} views"><Icon name="eye" size={16} />{count(video.views)}</span>
      <span aria-label="{video.likes} likes"><Icon name="heart" size={16} />{count(video.likes)}</span>
      <a {href} aria-label="Comments"><Icon name="comments" size={16} /></a>
      {#if !origin}<button class:on={queued} aria-pressed={queued} onclick={toggleQueue}><Icon name="queue" size={16} />{queued ? "queued" : "queue"}</button>{/if}
    </footer>
  </article>
{/if}

<style>
  .video { padding: var(--pad) var(--pad) 2px; }
  header { display: flex; align-items: center; gap: 10px; }
  .names { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.25; }
  .name { font-size: 14px; font-weight: 600; color: var(--ink); }
  a.meta { color: var(--muted); }
  .who { flex-shrink: 0; }
  .names .meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .when { align-self: flex-start; }
  .thumb { position: relative; display: block; margin: 10px calc(var(--pad) * -1) 0; aspect-ratio: 16 / 9; background: #26272a; overflow: hidden; }
  :global(:root[data-density="compact"]) .thumb:not(.small) { margin: 8px 0 0; max-width: var(--media-max); }
  .thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .play { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: #fff; filter: drop-shadow(0 1px 4px rgb(0 0 0 / 0.5)); }
  .dur { position: absolute; right: 6px; bottom: 6px; background: rgb(0 0 0 / 0.8); color: #fff; font-size: 11px; padding: 0 4px; border-radius: 3px; }
  h2 { margin: 8px 0 0; font-size: calc(var(--text) + 1px); font-weight: 600; line-height: 1.3; }
  h2 a { color: var(--ink); }
  footer { margin: 2px -8px 0; }
  footer > span { min-height: 34px; padding: 0 8px; display: inline-flex; align-items: center; gap: 5px; }
  .on { color: var(--accent) !important; font-weight: 600; }
  .row { display: flex; gap: 10px; padding: 8px; }
  .small { margin: 0; width: 160px; flex-shrink: 0; border-radius: var(--radius-sm); }
  .info { min-width: 0; }
  .info h2 { margin: 0; font-size: 14px; }
  .info .meta { margin-top: 4px; line-height: 1.5; }
</style>
