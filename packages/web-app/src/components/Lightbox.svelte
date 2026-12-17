<script lang="ts">
  import { lightbox } from "../lib/lightbox.svelte.ts";
  import Icon from "./Icon.svelte";

  const pic = $derived(lightbox.pictures[lightbox.index]);
  let startX = 0;

  function key(e: KeyboardEvent) {
    if (!pic) return;
    if (e.key === "Escape") lightbox.close();
    else if (e.key === "ArrowRight") lightbox.step(1);
    else if (e.key === "ArrowLeft") lightbox.step(-1);
  }
</script>

<svelte:window onkeydown={key} />

{#if pic}
  <div
    class="lightbox"
    role="dialog"
    aria-modal="true"
    aria-label={pic.alt || "Picture"}
    tabindex="-1"
    onclick={(e) => e.target === e.currentTarget && lightbox.close()}
    onkeydown={() => undefined}
    ontouchstart={(e) => (startX = e.touches[0]?.clientX ?? 0)}
    ontouchend={(e) => {
      const dx = (e.changedTouches[0]?.clientX ?? 0) - startX;
      if (Math.abs(dx) > 50) lightbox.step(dx < 0 ? 1 : -1);
    }}
  >
    <img src={pic.src} alt={pic.alt ?? ""} />
    {#if pic.alt}<p class="alt">{pic.alt}</p>{/if}
    <div class="bar">
      <span class="mono">{lightbox.pictures.length > 1 ? `${lightbox.index + 1} / ${lightbox.pictures.length}` : ""}</span>
      <a href={pic.original ?? pic.src} target="_blank" rel="noopener">Open original</a>
      <button aria-label="Close" onclick={() => lightbox.close()}><Icon name="close" size={22} /></button>
    </div>
    {#if lightbox.pictures.length > 1}
      <button class="nav prev" aria-label="Previous picture" onclick={() => lightbox.step(-1)}>‹</button>
      <button class="nav next" aria-label="Next picture" onclick={() => lightbox.step(1)}>›</button>
    {/if}
  </div>
{/if}

<style>
  .lightbox { position: fixed; inset: 0; z-index: 100; background: rgb(0 0 0 / 0.92); display: flex; align-items: center; justify-content: center; }
  img { max-width: 100vw; max-height: 100dvh; object-fit: contain; }
  .bar { position: absolute; top: 0; left: 0; right: 0; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: max(10px, env(safe-area-inset-top)) 12px 10px; color: #fff; background: linear-gradient(rgb(0 0 0 / 0.6), transparent); }
  .bar a { color: #fff; font-size: 14px; margin-left: auto; }
  .bar button { color: #fff; min-width: 44px; min-height: 44px; display: flex; align-items: center; justify-content: center; }
  .alt { position: absolute; bottom: 0; left: 0; right: 0; margin: 0; padding: 12px 16px max(12px, env(safe-area-inset-bottom)); color: #eee; font-size: 14px; background: linear-gradient(transparent, rgb(0 0 0 / 0.7)); }
  .nav { position: absolute; top: 50%; transform: translateY(-50%); color: #fff; font-size: 40px; width: 48px; height: 72px; }
  .prev { left: 4px; }
  .next { right: 4px; }
</style>
