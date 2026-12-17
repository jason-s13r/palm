<script lang="ts">
  import { duration } from "../lib/api.ts";
  import { player, sourceOf } from "../lib/player.svelte.ts";
  import { auth } from "../lib/auth.svelte.ts";
  import { prefs } from "../lib/prefs.svelte.ts";
  import { router } from "../lib/router.svelte.ts";
  import Icon from "./Icon.svelte";

  let el = $state<HTMLVideoElement>();
  let hls: { destroy(): void } | null = null;
  let loadedId: number | null = null;

  const v = $derived(player.current);
  // On the current video's own page the player is the page's big player.
  const full = $derived(!!v && router.route.name === "post" && router.route.id === String(v.id));

  $effect(() => {
    const video = v;
    const media = el;
    if (!media) return;
    if (!video) {
      media.pause();
      media.removeAttribute("src");
      hls?.destroy();
      hls = null;
      loadedId = null;
      return;
    }
    if (loadedId === video.id) return;
    loadedId = video.id;
    hls?.destroy();
    hls = null;
    const src = sourceOf(video);
    const start = () => void media.play().catch(() => (player.playing = false));
    if (src.hls && media.canPlayType("application/vnd.apple.mpegurl")) {
      media.src = src.hls;
      start();
    } else if (src.hls) {
      // hls.js only loads when a video needs it.
      void import("hls.js/light").then(({ default: Hls }) => {
        if (loadedId !== video.id) return;
        if (Hls.isSupported()) {
          const h = new Hls();
          h.loadSource(src.hls!);
          h.attachMedia(media);
          hls = h;
        } else if (src.file) media.src = src.file;
        start();
      });
    } else if (src.file) {
      media.src = src.file;
      start();
    }
    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: video.name,
        artist: video.channel.displayName || video.channel.name,
        artwork: video.thumbnailPath ? [{ src: new URL(video.thumbnailPath, location.origin).href }] : [],
      });
      navigator.mediaSession.setActionHandler("nexttrack", () => player.next());
      navigator.mediaSession.setActionHandler("previoustrack", () => player.previous());
    }
  });

  // Leaving the video's page with "keep playing" off stops it.
  $effect(() => {
    if (v && !full && !prefs.keepPlaying) player.close();
  });

  const toggle = () => (el?.paused ? el.play() : el?.pause());
  const left = $derived(player.queue.length - player.index - 1);
</script>

<section class="player" class:full class:mini={!full} class:nobar={!auth.current} hidden={!v} aria-label={full ? "Video player" : "Now playing"}>
  <div class="frame">
    <!-- svelte-ignore a11y_media_has_caption -->
    <video
      bind:this={el}
      controls={full}
      playsinline
      onplay={() => (player.playing = true)}
      onpause={() => (player.playing = false)}
      onended={() => player.next()}
      ontimeupdate={(e) => (player.time = e.currentTarget.currentTime)}
      poster={v?.previewPath ?? v?.thumbnailPath ?? undefined}
    ></video>
    {#if !full && v}
      <a class="expand" href="/post/{v.id}" aria-label="Open the video page"><Icon name="expand" size={16} /></a>
      <button class="close" aria-label="Close player" onclick={() => player.close()}><Icon name="close" size={16} /></button>
    {/if}
  </div>
  {#if !full && v}
    <div class="bar">
      <a class="title" href="/post/{v.id}">
        <strong>{v.name}</strong>
        <span class="meta">{duration(player.time)} / {duration(v.duration)}{left > 0 ? ` · ${left} up next` : ""}</span>
      </a>
      <button aria-label={player.playing ? "Pause" : "Play"} onclick={toggle}><Icon name={player.playing ? "pause" : "play"} size={20} /></button>
      <button aria-label="Next in queue" disabled={left <= 0} onclick={() => player.next()}><Icon name="next" size={20} /></button>
      <button aria-label="Queue" aria-expanded={player.showQueue} onclick={() => (player.showQueue = !player.showQueue)}><Icon name="queue" size={20} /></button>
    </div>
    {#if player.showQueue}
      <ol class="queue">
        {#each player.queue as item, i (item.id)}
          <li class:now={i === player.index} class:done={i < player.index}>
            <button onclick={() => (player.index = i)}><span class="mono">{i === player.index ? "▶" : i + 1}</span><span class="name">{item.name}</span><span class="mono">{duration(item.duration)}</span></button>
            <button class="rm" aria-label="Remove from queue" onclick={() => player.remove(item.id)}><Icon name="close" size={14} /></button>
          </li>
        {/each}
      </ol>
    {/if}
  {/if}
</section>

<style>
  .player[hidden] { display: none; }
  .full { width: 100%; margin-bottom: var(--gap); }
  .full .frame { background: #000; border-radius: var(--radius); overflow: hidden; }
  .full video { display: block; width: 100%; aspect-ratio: 16 / 9; background: #000; }
  .mini {
    position: fixed; z-index: 30; right: 16px; bottom: 16px; width: 340px;
    background: #15161a; color: #f2f1ec; border-radius: 10px; overflow: hidden;
    box-shadow: 0 10px 30px rgb(0 0 0 / 0.3);
  }
  .mini .frame { position: relative; }
  .mini video { display: block; width: 100%; aspect-ratio: 16 / 9; background: #000; }
  .expand, .close { position: absolute; top: 6px; width: 32px; height: 32px; border-radius: 6px; background: rgb(0 0 0 / 0.5); color: #fff; display: flex; align-items: center; justify-content: center; }
  .expand { left: 6px; }
  .close { right: 6px; }
  .bar { display: flex; align-items: center; gap: 2px; padding: 6px 4px 6px 12px; }
  .bar .title { flex: 1; min-width: 0; color: inherit; display: flex; flex-direction: column; line-height: 1.3; }
  .bar .title strong { font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .bar .meta { color: #a9abb0; }
  .bar button { width: 36px; height: 36px; display: flex; align-items: center; justify-content: center; color: inherit; }
  .queue { list-style: none; margin: 0; padding: 4px 0 6px; border-top: 1px solid #2c2e33; max-height: 200px; overflow-y: auto; font-size: 12px; }
  .queue li { display: flex; align-items: center; }
  .queue li > button:first-child { flex: 1; min-width: 0; display: flex; gap: 8px; padding: 5px 4px 5px 12px; text-align: left; }
  .queue .name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .queue .now { background: #23252a; font-weight: 600; }
  .queue .done { color: #8a8c91; }
  .queue .rm { width: 32px; height: 28px; display: flex; align-items: center; justify-content: center; color: #8a8c91; }
  @media (max-width: 760px) {
    .mini { left: 0; right: 0; bottom: calc(58px + env(safe-area-inset-bottom)); width: auto; border-radius: 0; display: grid; grid-template-columns: 96px 1fr; }
    .mini .frame { grid-row: 1; }
    .mini .bar { grid-row: 1; }
    .mini .queue { grid-column: 1 / -1; }
    .mini .expand, .mini .close { display: none; }
    .mini.nobar { bottom: env(safe-area-inset-bottom); }
  }
</style>
