<script lang="ts">
  import Icon from "./Icon.svelte";

  /** Shares a link with the system's share sheet, or copies it where there's none. */
  let { url, title = "", size = 16 }: { url: string; title?: string; size?: number } = $props();
  let copied = $state(false);

  async function share(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const full = new URL(url, location.origin).href;
    if (navigator.share) {
      await navigator.share({ url: full, title }).catch(() => {});
      return;
    }
    await navigator.clipboard?.writeText(full).catch(() => {});
    copied = true;
    setTimeout(() => (copied = false), 1500);
  }
</script>

<button class="share" aria-label={copied ? "Link copied" : "Share"} title={copied ? "Link copied" : "Share"} onclick={share}><Icon name={copied ? "link" : "share"} {size} />{#if copied}<span class="done">copied</span>{/if}</button>

<style>
  .done { font-size: 11px; margin-left: 2px; }
</style>
