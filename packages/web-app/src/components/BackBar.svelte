<script lang="ts">
  import { back, parentOf, router } from "../lib/router.svelte.ts";
  import Icon from "./Icon.svelte";

  const shown = $derived(parentOf(router.route) !== null);
</script>

{#if shown}
  <nav class="backbar" aria-label="Back">
    <button type="button" onclick={back}><Icon name="back" size={20} />Back</button>
  </nav>
{/if}

<style>
  .backbar { margin-bottom: calc(-1 * var(--gap) + 4px); }
  button { display: inline-flex; align-items: center; gap: 4px; min-height: 40px; padding: 0 12px 0 6px; margin-left: -6px; border-radius: var(--radius-sm); color: var(--ink); font-size: 15px; font-weight: 500; }
  button:hover { background: var(--chip); }
</style>
