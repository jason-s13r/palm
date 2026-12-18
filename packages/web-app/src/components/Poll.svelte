<script lang="ts">
  import { mastodon, type MPoll } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";

  /** A Mastodon poll: its options to pick from, or the results once you've voted or it's closed. */
  let { poll: given, mine = false }: { poll: MPoll; mine?: boolean } = $props();

  let updated = $state<MPoll | null>(null);
  $effect(() => {
    void given;
    updated = null;
  });
  const poll = $derived(updated ?? given);
  let picked = $state<number[]>([]);
  let busy = $state(false);
  let error = $state("");
  let showResults = $state(false);

  const closed = $derived(poll.expired || (poll.expires_at !== null && Date.parse(poll.expires_at) <= Date.now()));
  const results = $derived(closed || poll.voted || mine || showResults || !auth.current);
  const total = $derived(poll.multiple ? (poll.voters_count ?? poll.votes_count) : poll.votes_count);
  const top = $derived(Math.max(0, ...poll.options.map((o) => o.votes_count ?? 0)));

  function pick(i: number) {
    picked = poll.multiple ? (picked.includes(i) ? picked.filter((x) => x !== i) : [...picked, i]) : [i];
  }

  async function vote(e: SubmitEvent) {
    e.preventDefault();
    if (!auth.current) return beginSignIn();
    if (!picked.length) return;
    busy = true;
    error = "";
    try {
      updated = await mastodon.vote(poll.id, picked);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }

  function left(iso: string) {
    const s = Math.round((Date.parse(iso) - Date.now()) / 1000);
    if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min left`;
    if (s < 86400) return `${Math.round(s / 3600)} h left`;
    return `${Math.round(s / 86400)} d left`;
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<form class="poll" onsubmit={vote} onclick={(e) => e.stopPropagation()}>
  {#each poll.options as o, i (i)}
    {@const n = o.votes_count ?? 0}
    {@const pct = total ? Math.round((n / total) * 100) : 0}
    {#if results}
      <div class="result" class:lead={n > 0 && n === top}>
        <span class="bar" style:width="{pct}%"></span>
        <span class="pct">{pct}%</span>
        <span class="label">{o.title}{#if poll.own_votes?.includes(i)} <span class="mine" title="Your vote">✓</span>{/if}</span>
      </div>
    {:else}
      <label class="choice">
        <input type={poll.multiple ? "checkbox" : "radio"} name="poll-{poll.id}" checked={picked.includes(i)} onchange={() => pick(i)} />
        <span>{o.title}</span>
      </label>
    {/if}
  {/each}
  {#if error}<p class="error">{error}</p>{/if}
  <p class="meta foot">
    {#if !results}<button class="btn quiet small" disabled={busy || !picked.length}>Vote</button>{/if}
    {#if !results}<button type="button" class="link" onclick={() => (showResults = true)}>See results</button> · {:else if showResults && !poll.voted && !closed}<button type="button" class="link" onclick={() => (showResults = false)}>Hide results</button> · {/if}
    {total} {poll.multiple ? (total === 1 ? "person" : "people") : total === 1 ? "vote" : "votes"} · {closed ? "closed" : poll.expires_at ? left(poll.expires_at) : "open"}{#if poll.multiple} · pick any{/if}
  </p>
</form>

<style>
  .poll { display: flex; flex-direction: column; gap: 6px; margin: 8px 0 4px; cursor: auto; }
  .choice { display: flex; align-items: center; gap: 10px; padding: 8px 12px; border: 1px solid var(--line); border-radius: var(--radius-sm); font-size: 15px; cursor: pointer; }
  .choice:has(input:checked) { border-color: var(--accent); background: var(--accent-soft); }
  .result { position: relative; display: flex; align-items: center; gap: 10px; padding: 7px 12px; border-radius: var(--radius-sm); overflow: hidden; font-size: 15px; }
  .bar { position: absolute; inset: 0 auto 0 0; background: var(--chip); border-radius: var(--radius-sm); }
  .lead .bar { background: var(--accent-soft); }
  .pct, .label { position: relative; }
  .pct { min-width: 38px; font-family: var(--mono); font-size: 13px; font-weight: 600; color: var(--ink-2); }
  .lead .label { font-weight: 600; }
  .mine { color: var(--accent); }
  .foot { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin: 2px 0 0; }
  .small { padding: 4px 12px; min-height: 0; }
  .link { background: none; border: 0; padding: 0; font: inherit; color: var(--accent); cursor: pointer; }
  .error { margin: 0; }
</style>
