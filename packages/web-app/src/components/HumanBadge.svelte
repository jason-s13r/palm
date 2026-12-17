<script lang="ts">
  import { humans } from "../lib/humans.svelte.ts";
  import Icon from "./Icon.svelte";

  let { url, size = 15 }: { url: string | null | undefined; size?: number } = $props();

  const human = $derived(humans.of(url));
  const host = (u: string) => u.replace(/^https?:\/\//, "");
  const title = $derived(
    !human
      ? ""
      : human.hops === 0
        ? "You (your human.json)"
        : human.hops === 1
          ? "You vouched for them as human"
          : `Human, ${human.hops} hops away: vouched for through ${human.via ? host(human.via) : "someone you vouched for"}`,
  );
</script>

{#if human}
  <span class="human hop-{Math.min(human.hops, 3)}" {title} role="img" aria-label={title}>
    <Icon name="human" size={size - 3} />
    {#if human.hops >= 2}<span class="n">{human.hops}</span>{/if}
  </span>
{/if}

<style>
  .human { display: inline-flex; align-items: center; gap: 1px; height: 17px; min-width: 17px; padding: 0 3px; border-radius: 9px; vertical-align: -3px; margin-left: 4px; font-size: 10px; font-weight: 700; line-height: 1; flex-shrink: 0; }
  .human :global(svg) { stroke-width: 2.4; }
  .hop-0 { background: var(--ink); color: var(--bg); }
  .hop-1 { background: var(--accent); color: var(--accent-ink); }
  .hop-2 { background: var(--community); color: #fff; }
  .hop-3 { background: none; color: var(--muted); box-shadow: inset 0 0 0 1.5px currentColor; }
  .n { font-family: var(--mono, ui-monospace, monospace); }
</style>
