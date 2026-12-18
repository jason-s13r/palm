<script lang="ts">
  /**
   * The one <video> for the whole app, so playback carries on while you
   * browse. On the playing video's own page it's the page's player; anywhere
   * else it floats as a small picture-in-picture window. The queue has its own
   * button and sheet.
   */
  import { duration } from "../lib/api.ts";
  import { pageOf, player, sourceOf } from "../lib/player.svelte.ts";
  import { auth } from "../lib/auth.svelte.ts";
  import { prefs } from "../lib/prefs.svelte.ts";
  import { router } from "../lib/router.svelte.ts";
  import Icon from "./Icon.svelte";

  let el = $state<HTMLVideoElement>();
  let hls: { destroy(): void } | null = null;
  let loadedId: number | null = null;
  let length = $state(0);
  /** The mini player's controls show for a few seconds after a tap. */
  let controls = $state(false);
  let hideTimer: ReturnType<typeof setTimeout> | undefined;

  const v = $derived(player.current);
  // On the current video's own page the player is the page's big player.
  // A page with its own spot for the video (a post's page) plays it there instead.
  const full = $derived(!!v && router.path.replace(/\/+$/, "") === pageOf(v) && player.anchorFor !== v.id);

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

  // Inline: the video plays in the card it was tapped in while that card is
  // mostly on screen, by moving this one <video> into it (moving an element
  // within the page doesn't stop it playing). Otherwise it floats.
  let frameEl = $state<HTMLDivElement>();
  let sectionEl = $state<HTMLElement>();
  let anchorSeen = $state(false);
  $effect(() => {
    const spot = player.anchor;
    anchorSeen = false;
    if (!spot) return;
    const io = new IntersectionObserver(([e]) => (anchorSeen = !!e && e.intersectionRatio >= 0.35), { threshold: [0, 0.35, 0.7, 1] });
    io.observe(spot);
    return () => io.disconnect();
  });
  const inline = $derived(!!v && !full && !!player.anchor && player.anchorFor === v.id && anchorSeen);
  $effect(() => {
    if (!frameEl || !sectionEl) return;
    if (inline && player.anchor) {
      if (frameEl.parentElement !== player.anchor) player.anchor.appendChild(frameEl);
    } else if (frameEl.parentElement !== sectionEl) sectionEl.prepend(frameEl);
  });
  $effect(() => {
    player.dock = () => {
      if (frameEl && sectionEl && frameEl.parentElement !== sectionEl) sectionEl.prepend(frameEl);
    };
    return () => (player.dock = null);
  });

  // With "keep playing" off, leaving the page it was started on (other than for its own page) stops it.
  $effect(() => {
    if (v && !full && !prefs.keepPlaying && router.path !== player.from) player.close();
  });

  function poke() {
    controls = true;
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => (controls = false), 3000);
  }

  const toggle = () => (el?.paused ? el.play() : el?.pause());
  const left = $derived(player.queue.length - player.index - 1);
  const total = $derived(length || v?.duration || 0);
  const progress = $derived(total ? Math.min(100, (player.time / total) * 100) : 0);
</script>

<section bind:this={sectionEl} class="player" class:full class:mini={!full} class:nobar={!auth.current} hidden={!v || inline} aria-label={full ? "Video player" : "Now playing"}>
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div bind:this={frameEl} class="frame" class:inline onclick={() => !full && !inline && poke()}>
    <!-- svelte-ignore a11y_media_has_caption -->
    <video
      bind:this={el}
      controls={full || inline}
      playsinline
      onplay={() => (player.playing = true)}
      onpause={() => (player.playing = false)}
      onended={() => player.next()}
      onloadedmetadata={(e) => (length = Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
      ontimeupdate={(e) => (player.time = e.currentTarget.currentTime)}
      poster={v?.previewPath ?? v?.thumbnailPath ?? undefined}
    ></video>
    {#if !full && !inline && v}
      <div class="overlay" class:shown={controls || !player.playing}>
        <a class="corner tl" href={pageOf(v)} aria-label="Open {v.name}"><Icon name="expand" size={16} /></a>
        <button class="corner tr" aria-label="Close player" onclick={(e) => (e.stopPropagation(), player.close())}><Icon name="close" size={16} /></button>
        <div class="mid">
          <button aria-label={player.playing ? "Pause" : "Play"} onclick={(e) => (e.stopPropagation(), toggle(), poke())}><Icon name={player.playing ? "pause" : "play"} size={26} /></button>
          {#if left > 0}<button aria-label="Next in queue" onclick={(e) => (e.stopPropagation(), player.next(), poke())}><Icon name="next" size={22} /></button>{/if}
        </div>
        <span class="time mono">{duration(player.time)} / {duration(total)}</span>
      </div>
      <span class="progress" style:width="{progress}%"></span>
    {/if}
  </div>
</section>

{#if player.queue.length}
  <button class="queue-btn" class:nobar={!auth.current} class:raised={!!v && !full} aria-label="Play queue, {player.queue.length} videos" aria-expanded={player.showQueue} onclick={() => (player.showQueue = !player.showQueue)}>
    <Icon name="queue" size={20} /><span class="count mono">{player.queue.length}</span>
  </button>
{/if}

{#if player.showQueue}
  <button class="scrim" aria-label="Close the queue" onclick={() => (player.showQueue = false)}></button>
  <section class="sheet" aria-label="Play queue">
    <header>
      <strong>Up next</strong>
      <span class="meta">{player.queue.length} {player.queue.length === 1 ? "video" : "videos"}</span>
      <span class="grow"></span>
      {#if player.index > 0}<button class="btn quiet" onclick={() => player.clear(true)}>Clear played</button>{/if}
      <button class="btn quiet" onclick={() => player.clear()}>Clear</button>
      <button class="x" aria-label="Close" onclick={() => (player.showQueue = false)}><Icon name="close" size={18} /></button>
    </header>
    <ol>
      {#each player.queue as item, i (item.id)}
        <li class:now={i === player.index} class:done={i < player.index}>
          <button class="item" onclick={() => (player.index = i)}>
            <span class="thumb">{#if item.thumbnailPath}<img src={item.thumbnailPath} alt="" loading="lazy" />{/if}{#if i === player.index}<span class="playing"><Icon name={player.playing ? "pause" : "play"} size={14} /></span>{/if}</span>
            <span class="info"><span class="name">{item.name}</span><span class="meta">{item.channel.displayName || item.channel.name}{item.duration ? ` · ${duration(item.duration)}` : ""}</span></span>
          </button>
          <button class="rm" aria-label="Remove {item.name} from the queue" onclick={() => player.remove(item.id)}><Icon name="close" size={14} /></button>
        </li>
      {/each}
    </ol>
  </section>
{/if}

<style>
  .player[hidden] { display: none; }
  /* Playing in a card: over its still, the size of it. */
  .frame.inline { position: absolute; inset: 0; z-index: 3; background: #000; }
  .frame.inline video { display: block; width: 100%; height: 100%; object-fit: contain; background: #000; }
  .full { width: 100%; margin-bottom: var(--gap); }
  .full .frame { background: #000; border-radius: var(--radius); overflow: hidden; }
  .full video { display: block; width: 100%; aspect-ratio: 16 / 9; background: #000; }

  /* The floating picture-in-picture window. */
  .mini { position: fixed; z-index: 30; right: 16px; bottom: 16px; width: 320px; border-radius: 10px; overflow: hidden; background: #000; box-shadow: 0 10px 30px rgb(0 0 0 / 0.35); }
  .mini .frame { position: relative; }
  .mini video { display: block; width: 100%; aspect-ratio: 16 / 9; background: #000; }
  .overlay { position: absolute; inset: 0; background: rgb(0 0 0 / 0.4); color: #fff; opacity: 0; transition: opacity 0.15s; pointer-events: none; }
  .overlay.shown { opacity: 1; pointer-events: auto; }
  .corner { position: absolute; top: 4px; width: 32px; height: 32px; border-radius: 6px; display: flex; align-items: center; justify-content: center; color: #fff; }
  .tl { left: 4px; }
  .tr { right: 4px; }
  .mid { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; gap: 14px; pointer-events: none; }
  .mid button { pointer-events: auto; width: 44px; height: 44px; border-radius: 50%; background: rgb(0 0 0 / 0.45); color: #fff; display: flex; align-items: center; justify-content: center; }
  .time { position: absolute; left: 8px; bottom: 6px; font-size: 11px; }
  .progress { position: absolute; left: 0; bottom: 0; height: 3px; background: var(--accent); }

  /* The queue: its own round button, and a sheet. */
  .queue-btn { position: fixed; z-index: 30; left: 16px; bottom: 16px; height: 44px; padding: 0 14px; border-radius: 22px; display: flex; align-items: center; gap: 6px; background: var(--ink); color: var(--surface); box-shadow: 0 6px 20px rgb(0 0 0 / 0.25); }
  .queue-btn .count { font-size: 13px; font-weight: 600; }
  .scrim { position: fixed; inset: 0; z-index: 40; background: rgb(0 0 0 / 0.35); }
  .sheet { position: fixed; z-index: 41; left: 50%; bottom: 0; transform: translateX(-50%); width: min(560px, 100%); max-height: 70vh; display: flex; flex-direction: column; background: var(--surface); border-radius: 14px 14px 0 0; box-shadow: 0 -10px 40px rgb(0 0 0 / 0.25); padding-bottom: env(safe-area-inset-bottom); }
  .sheet header { display: flex; align-items: center; gap: 8px; padding: 12px 10px 10px 16px; border-bottom: 1px solid var(--line-soft); }
  .sheet .grow { flex: 1; }
  .sheet .x { width: 36px; height: 36px; display: flex; align-items: center; justify-content: center; color: var(--ink-2); }
  .sheet ol { list-style: none; margin: 0; padding: 6px 0; overflow-y: auto; }
  .sheet li { display: flex; align-items: center; }
  .sheet .item { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; padding: 6px 6px 6px 16px; text-align: left; color: var(--ink); }
  .sheet .thumb { position: relative; flex-shrink: 0; width: 88px; aspect-ratio: 16 / 9; border-radius: 6px; overflow: hidden; background: var(--sunk); }
  .sheet .thumb img { width: 100%; height: 100%; object-fit: cover; }
  .sheet .playing { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: rgb(0 0 0 / 0.45); color: #fff; }
  .sheet .info { min-width: 0; display: flex; flex-direction: column; line-height: 1.3; }
  .sheet .name { font-size: 14px; overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; }
  .sheet .now .name { font-weight: 600; }
  .sheet .done { opacity: 0.55; }
  .sheet .rm { width: 40px; height: 40px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; color: var(--muted); }

  @media (max-width: 760px) {
    .mini { width: 200px; right: 10px; bottom: calc(66px + env(safe-area-inset-bottom)); border-radius: 8px; }
    .mini.nobar { bottom: calc(10px + env(safe-area-inset-bottom)); }
    .queue-btn { left: 10px; bottom: calc(66px + env(safe-area-inset-bottom)); }
    .queue-btn.nobar { bottom: calc(10px + env(safe-area-inset-bottom)); }
  }
</style>
