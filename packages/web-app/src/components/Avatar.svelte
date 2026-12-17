<script lang="ts">
  let { src, name, size = 36 }: { src?: string | null | undefined; name: string; size?: number } = $props();
  let failed = $state(false);
</script>

<span class="avatar" style:width="{size}px" style:height="{size}px" style:font-size="{Math.round(size * 0.4)}px">
  {#if src && !failed}
    <img {src} alt="" loading="lazy" onerror={() => (failed = true)} />
  {:else}
    {(name || "?").slice(0, 1).toUpperCase()}
  {/if}
</span>

<style>
  .avatar {
    flex-shrink: 0;
    border-radius: 22%;
    background: var(--chip);
    color: var(--ink-2);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-weight: 600;
    overflow: hidden;
  }
  :global(:root[data-density="compact"]) .avatar { border-radius: 0; }
  img { width: 100%; height: 100%; object-fit: cover; }
</style>
