<script lang="ts">
  import { mastodon } from "../lib/api.ts";
  import { sanitize } from "../lib/sanitize.ts";
  import Icon from "./Icon.svelte";

  /** An "edited" label beside a post's or comment's time; it opens the earlier versions palm kept. */
  let { id, at }: { id: string | number; at: string } = $props();

  type Version = Awaited<ReturnType<typeof mastodon.history>>[number];
  let open = $state(false);
  let versions = $state<Version[] | null>(null);
  let error = $state("");

  async function show(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    open = true;
    error = "";
    versions = null;
    try {
      versions = (await mastodon.history(id)).reverse();
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
  }
  const close = () => (open = false);
  const full = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
</script>

<svelte:window onkeydown={(e) => open && e.key === "Escape" && close()} />

<button class="edited" title="Edited {full(at)}: see earlier versions" onclick={show}>edited</button>

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="scrim" onclick={(e) => (e.stopPropagation(), close())}></div>
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
  <div class="sheet card" role="dialog" aria-modal="true" aria-label="Edit history" tabindex="-1" onclick={(e) => e.stopPropagation()}>
    <header>
      <strong>Edit history</strong>
      <button class="icon" aria-label="Close" onclick={close}><Icon name="close" size={18} /></button>
    </header>
    {#if error}<p class="error">{error}</p>
    {:else if versions === null}<p class="meta pad">Loading…</p>
    {:else}
      {#if versions.length < 2}<p class="meta pad">It was edited before palm saw it, so there are no earlier versions here.</p>{/if}
      <ol>
        {#each versions as v, i (i)}
          <li>
            <p class="when meta">{i === 0 ? "Current" : i === versions.length - 1 ? "Original" : "Earlier"} · {full(v.created_at)}</p>
            {#if v.title}<p class="title">{v.title}</p>{/if}
            {#if v.link_url}<p class="meta link">{v.link_url}</p>{/if}
            {#if v.spoiler_text}<p class="meta">CW: {v.spoiler_text}</p>{/if}
            <div class="content">{@html sanitize(v.content)}</div>
          </li>
        {/each}
      </ol>
    {/if}
  </div>
{/if}

<style>
  .edited {
    display: inline; margin-left: 5px; padding: 0; background: none; border: 0; cursor: pointer;
    font-family: var(--mono, monospace); font-size: 11px; font-weight: 600; color: var(--muted);
  }
  .edited:hover { color: var(--ink-2); text-decoration: underline; }
  .scrim { position: fixed; inset: 0; z-index: 60; background: rgb(0 0 0 / 0.35); }
  .sheet {
    position: fixed; z-index: 61; left: 50%; bottom: 0; transform: translateX(-50%);
    width: min(560px, 100%); max-height: 85dvh; overflow-y: auto; box-sizing: border-box;
    border-radius: 16px 16px 0 0; padding: 4px 0 calc(12px + env(safe-area-inset-bottom));
    font-family: var(--font); font-size: 15px; line-height: 1.45; color: var(--ink); text-align: left; cursor: auto; white-space: normal;
  }
  @media (min-width: 700px) { .sheet { bottom: auto; top: 10vh; border-radius: 16px; } }
  header { display: flex; align-items: center; gap: 8px; padding: 10px var(--pad); position: sticky; top: 0; background: inherit; }
  header strong { flex: 1; font-size: 17px; }
  .icon { background: none; border: 0; padding: 4px; color: var(--ink-2); cursor: pointer; display: inline-flex; }
  ol { list-style: none; margin: 0; padding: 0; }
  li { padding: 10px var(--pad); border-top: 1px solid var(--line-soft); }
  li:first-child { border-top: 0; }
  li p { margin: 0 0 4px; }
  .title { font-weight: 600; }
  .link { overflow-wrap: anywhere; }
  .pad { padding: 4px var(--pad); margin: 0; }
  .error { margin: 0 var(--pad) 6px; }
</style>
