<script lang="ts">
  /** What a human badge means: how far along vouches this person is from you, and the levels. */
  import { humanCard } from "../lib/human-card.svelte.ts";
  import Icon from "./Icon.svelte";

  const host = (u: string) => u.replace(/^https?:\/\//, "");
  /** A fediverse profile's page here, for its vouch lists. */
  function profileOf(url: string): string | null {
    const u = new URL(url);
    const m = /^\/@([^/@]+)$/.exec(u.pathname);
    if (!m) return null;
    return u.host === location.host ? `/@${m[1]}` : `/@${m[1]}@${u.host}`;
  }
  const o = $derived(humanCard.open);
  const LEVELS = [
    { hops: 0, label: "You", text: "Your own human.json." },
    { hops: 1, label: "1 hop", text: "You vouch for them yourself." },
    { hops: 2, label: "2 hops", text: "Someone you vouch for vouches for them." },
    { hops: 3, label: "3–5 hops", text: "Further along: a vouch for a vouch for a vouch, up to 5." },
  ];
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && humanCard.close()} />

{#if o}
  <button class="scrim" aria-label="Close" onclick={() => humanCard.close()}></button>
  <div class="card sheet" role="dialog" aria-label="Human vouches">
    <header>
      <span class="badge hop-{Math.min(o.human.hops, 3)}"><Icon name="human" size={18} />{#if o.human.hops >= 2}<span class="n">{o.human.hops}</span>{/if}</span>
      <div>
        <strong>{o.human.hops === 0 ? "This is you" : o.human.hops === 1 ? "You vouch for them" : `${o.human.hops} hops from you`}</strong>
        <span class="meta">{host(o.url)}</span>
      </div>
      <button class="x" aria-label="Close" onclick={() => humanCard.close()}><Icon name="close" size={18} /></button>
    </header>
    <p>
      {#if o.human.hops === 0}
        Your human.json says which people and sites you vouch for as written by a human.
      {:else if o.human.hops === 1}
        They're in your human.json: you vouched for them as a human.
      {:else}
        You vouch for <strong>{o.human.via ? host(o.human.via) : "someone"}</strong>, and following vouches on from there reaches them in {o.human.hops} steps.
      {/if}
    </p>
    <ol class="levels">
      {#each LEVELS as l (l.hops)}
        <li class:here={Math.min(o.human.hops, 3) === l.hops}>
          <span class="badge small hop-{l.hops}"><Icon name="human" size={12} />{#if l.hops >= 2}<span class="n">{l.hops === 3 ? "3+" : l.hops}</span>{/if}</span>
          <span><strong>{l.label}</strong> {l.text}</span>
        </li>
      {/each}
    </ol>
    <p class="meta">No badge means no chain of vouches from you reaches them yet, or palm hasn't finished looking. palm reads human.json files as it needs them, so far-off chains can take a few page loads to show.</p>
    <p class="links">
      {#if profileOf(o.url)}<a href="{profileOf(o.url)}/vouches" onclick={() => humanCard.close()}>Their vouches</a> · {/if}
      <a href="/settings/vouches" onclick={() => humanCard.close()}>Your vouches</a> · <a href="https://codeberg.org/robida/human.json" target="_blank" rel="noopener">About human.json</a></p>
  </div>
{/if}

<style>
  .scrim { position: fixed; inset: 0; z-index: 50; background: rgb(0 0 0 / 0.35); }
  .sheet { position: fixed; z-index: 51; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(400px, calc(100% - 24px)); max-height: calc(100vh - 48px); overflow-y: auto; padding: 16px 18px; box-shadow: 0 20px 50px rgb(0 0 0 / 0.3); font-size: 14px; }
  header { display: flex; align-items: center; gap: 12px; }
  header > div { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.3; }
  header strong { font-size: 16px; }
  .x { width: 36px; height: 36px; display: flex; align-items: center; justify-content: center; color: var(--ink-2); margin: -6px -8px 0 0; align-self: flex-start; }
  p { margin: 12px 0 0; line-height: 1.45; }
  .levels { list-style: none; margin: 14px 0 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
  .levels li { display: flex; gap: 10px; align-items: flex-start; padding: 6px 8px; border-radius: var(--radius-sm); }
  .levels li.here { background: var(--sunk); }
  .badge { display: inline-flex; align-items: center; justify-content: center; gap: 2px; min-width: 32px; height: 32px; padding: 0 6px; border-radius: 16px; font-weight: 700; flex-shrink: 0; }
  .badge.small { min-width: 22px; height: 20px; border-radius: 10px; padding: 0 4px; font-size: 10px; margin-top: 1px; }
  .badge :global(svg) { stroke-width: 2.4; }
  .n { font-family: var(--mono); }
  .hop-0 { background: var(--ink); color: var(--bg); }
  .hop-1 { background: var(--accent); color: var(--accent-ink); }
  .hop-2 { background: var(--community); color: #fff; }
  .hop-3 { background: none; color: var(--muted); box-shadow: inset 0 0 0 1.5px currentColor; }
  .links { font-size: 13px; }
</style>
