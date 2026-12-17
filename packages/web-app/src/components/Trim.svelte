<script lang="ts">
  import { duration as clock } from "../lib/api.ts";

  /**
   * A new start and end for a video. The cut itself is PeerTube's studio
   * edit, done after upload by the server's runner.
   */
  let { src, start = $bindable(0), end = $bindable(0), length = $bindable(0) }: { src: string; start?: number; end?: number; length?: number } = $props();

  let player = $state<HTMLVideoElement | null>(null);

  function loaded(e: Event) {
    length = Math.floor((e.currentTarget as HTMLVideoElement).duration || 0);
    if (!end || end > length) end = length;
  }
  const seek = (t: number) => player && (player.currentTime = t);
</script>

<div class="trim">
  <!-- svelte-ignore a11y_media_has_caption -->
  <video bind:this={player} {src} preload="metadata" controls playsinline onloadedmetadata={loaded}></video>
  {#if length}
    <label>Start <span class="mono">{clock(start)}</span>
      <input type="range" min="0" max={length} step="1" bind:value={start} oninput={() => ((start = Math.min(start, end - 1)), seek(start))} />
    </label>
    <label>End <span class="mono">{clock(end)}</span>
      <input type="range" min="0" max={length} step="1" bind:value={end} oninput={() => ((end = Math.max(end, start + 1)), seek(end))} />
    </label>
    <p class="meta">Keeps {clock(end - start)} of {clock(length)}. The server's runner cuts it after upload, at the nearest keyframe, then makes its renditions again.</p>
  {/if}
</div>

<style>
  .trim { display: flex; flex-direction: column; gap: 8px; }
  video { width: 100%; max-height: 280px; background: #000; border-radius: var(--radius-sm); }
  label { display: grid; grid-template-columns: 52px 56px 1fr; align-items: center; gap: 8px; font-size: 14px; }
  input { accent-color: var(--accent); }
  .meta { margin: 0; }
</style>
