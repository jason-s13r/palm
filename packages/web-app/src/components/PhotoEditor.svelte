<script lang="ts">
  import { bake, cropRect, cssOf, FILTERS, type Crop, type Look } from "../lib/photo-edit.ts";

  /** Edits one photo before posting: a filter and a crop, baked in on Apply. */
  let { file, onapply, oncancel }: { file: File; onapply: (edited: File) => void; oncancel: () => void } = $props();

  const src = $derived(URL.createObjectURL(file));
  let w = $state(0);
  let h = $state(0);
  let look = $state<Look>({});
  let filterName = $state("Original");
  let crop = $state<Crop>({ aspect: null, zoom: 1, x: 0, y: 0 });
  let tab = $state<"filter" | "crop">("filter");
  let busy = $state(false);
  let error = $state("");
  let frame = $state<HTMLDivElement | null>(null);

  const ASPECTS: [string, number | null][] = [["Original", null], ["Square", 1], ["4:5", 4 / 5], ["16:9", 16 / 9]];

  const rect = $derived(w && h ? cropRect(w, h, crop) : null);
  const aspect = $derived(rect ? rect.sw / rect.sh : 1);

  // Dragging moves the crop across the picture.
  let drag: { x: number; y: number } | null = null;
  function down(e: PointerEvent) {
    if (tab !== "crop") return;
    drag = { x: e.clientX, y: e.clientY };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent) {
    if (!drag || !rect || !frame) return;
    const k = rect.sw / frame.clientWidth;
    const roomX = (w - rect.sw) / 2;
    const roomY = (h - rect.sh) / 2;
    const clamp = (v: number) => Math.max(-1, Math.min(1, v));
    crop = {
      ...crop,
      x: roomX ? clamp(crop.x - ((e.clientX - drag.x) * k) / roomX) : 0,
      y: roomY ? clamp(crop.y - ((e.clientY - drag.y) * k) / roomY) : 0,
    };
    drag = { x: e.clientX, y: e.clientY };
  }

  async function apply() {
    busy = true;
    error = "";
    try {
      onapply(await bake(file, look, crop));
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      busy = false;
    }
  }
</script>

<div class="editor" role="dialog" aria-modal="true" aria-label="Edit photo">
  <header>
    <button class="btn quiet" onclick={oncancel}>Cancel</button>
    <strong>Edit</strong>
    <button class="btn primary" disabled={busy || !w} onclick={apply}>{busy ? "Saving…" : "Apply"}</button>
  </header>

  <div class="stage">
    <div
      class="frame"
      class:cropping={tab === "crop"}
      bind:this={frame}
      style:aspect-ratio={aspect}
      style:--a={aspect}
      onpointerdown={down}
      onpointermove={move}
      onpointerup={() => (drag = null)}
      onpointercancel={() => (drag = null)}
      role="presentation"
    >
      <img
        {src}
        alt=""
        draggable="false"
        onload={(e) => {
          const img = e.currentTarget as HTMLImageElement;
          w = img.naturalWidth;
          h = img.naturalHeight;
        }}
        style:filter={cssOf(look)}
        style:width={rect ? `${(w / rect.sw) * 100}%` : "100%"}
        style:left={rect ? `${(-rect.sx / rect.sw) * 100}%` : "0"}
        style:top={rect ? `${(-rect.sy / rect.sh) * 100}%` : "0"}
      />
    </div>
  </div>

  {#if tab === "filter"}
    <div class="strip" role="radiogroup" aria-label="Filter">
      {#each FILTERS as [name, l] (name)}
        <button role="radio" aria-checked={filterName === name} onclick={() => ((look = l), (filterName = name))}>
          <img {src} alt="" style:filter={cssOf(l)} />
          <span>{name}</span>
        </button>
      {/each}
    </div>
  {:else}
    <div class="crop">
      <div class="aspects">
        {#each ASPECTS as [label, a] (label)}
          <button class="chip" aria-pressed={crop.aspect === a} onclick={() => (crop = { ...crop, aspect: a, x: 0, y: 0 })}>{label}</button>
        {/each}
      </div>
      <label class="zoom">Zoom <input type="range" min="1" max="3" step="0.01" value={crop.zoom} oninput={(e) => (crop = { ...crop, zoom: Number(e.currentTarget.value) })} /></label>
      <p class="meta">Drag the picture to move the crop.</p>
    </div>
  {/if}
  {#if error}<div class="error">{error}</div>{/if}

  <nav class="tabs">
    <button aria-pressed={tab === "filter"} onclick={() => (tab = "filter")}>Filter</button>
    <button aria-pressed={tab === "crop"} onclick={() => (tab = "crop")}>Crop</button>
  </nav>
</div>

<style>
  .editor { position: fixed; inset: 0; z-index: 90; background: #111; color: #eee; display: flex; flex-direction: column; padding-bottom: env(safe-area-inset-bottom); }
  header { display: flex; align-items: center; justify-content: space-between; padding: max(10px, env(safe-area-inset-top)) 12px 10px; }
  header .quiet { color: #eee; }
  .stage { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; padding: 8px; }
  .frame { position: relative; overflow: hidden; width: min(100%, calc((100dvh - 300px) * var(--a))); touch-action: none; }
  .frame.cropping { outline: 2px solid #fff; cursor: grab; }
  .frame img { position: absolute; max-width: none; user-select: none; }
  .strip { display: flex; gap: 10px; overflow-x: auto; padding: 10px 12px; scrollbar-width: none; }
  .strip button { flex-shrink: 0; display: flex; flex-direction: column; align-items: center; gap: 4px; color: #bbb; font-size: 12px; }
  .strip img { width: 72px; height: 72px; object-fit: cover; border-radius: 6px; border: 2px solid transparent; }
  .strip button[aria-checked="true"] { color: #fff; font-weight: 600; }
  .strip button[aria-checked="true"] img { border-color: var(--accent); }
  .crop { padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
  .aspects { display: flex; gap: 6px; flex-wrap: wrap; }
  .zoom { display: flex; align-items: center; gap: 10px; font-size: 14px; }
  .zoom input { flex: 1; accent-color: var(--accent); }
  .crop .meta { margin: 0; color: #999; }
  .tabs { display: flex; justify-content: center; gap: 8px; padding: 8px 12px 12px; }
  .tabs button { padding: 8px 22px; border-radius: 20px; color: #bbb; font-weight: 600; }
  .tabs button[aria-pressed="true"] { background: #fff; color: #111; }
</style>
