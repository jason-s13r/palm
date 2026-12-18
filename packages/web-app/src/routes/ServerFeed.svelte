<script lang="ts">
  import Feed from "./Feed.svelte";
  import ServerDirectory from "../components/ServerDirectory.svelte";
  import { server as lookupServer } from "../lib/remote.ts";

  /** One other server: its own public posts, and the communities or channels it offers. */
  let { domain }: { domain: string } = $props();

  let apis = $state<string[]>([]);
  let tab = $state<"posts" | "communities" | "channels">("posts");
  $effect(() => {
    const d = domain;
    apis = [];
    tab = "posts";
    lookupServer(d).then((s) => d === domain && (apis = s?.apis ?? []), () => {});
  });
  const tabs = $derived([
    ["posts", "Posts"] as const,
    ...(apis.includes("lemmy") ? [["communities", "Communities"] as const] : []),
    ...(apis.includes("peertube") ? [["channels", "Channels"] as const] : []),
  ]);
</script>

<svelte:head><title>{domain}</title></svelte:head>

<section class="card">
  <div class="pad">
    <h1>{domain}</h1>
    <p class="meta">Read from {domain} directly. Following, joining, voting or replying fetches things into palm first.</p>
    <p><a href="/servers/{domain}/about">About {domain}</a> · <a href="https://{domain}" target="_blank" rel="noopener">Open {domain}</a></p>
  </div>
  {#if tabs.length > 1}
    <nav class="tabs" aria-label="{domain}'s sections" style:grid-template-columns="repeat({tabs.length}, minmax(0, 1fr))">
      {#each tabs as [id, label] (id)}<button aria-pressed={tab === id} onclick={() => (tab = id)}>{label}</button>{/each}
    </nav>
  {/if}
</section>
{#key domain}
  {#if tab === "posts"}<Feed server={domain} />{:else}<ServerDirectory {domain} kind={tab} />{/if}
{/key}

<style>
  .pad { padding: var(--pad) calc(var(--pad) + 4px); }
  h1 { margin: 0 0 4px; font-size: 21px; overflow-wrap: anywhere; }
  p { margin: 4px 0 0; }
  .tabs { display: grid; border-top: 1px solid var(--line); }
  .tabs button { min-height: 44px; font-size: 14px; color: var(--muted); }
  .tabs button[aria-pressed="true"] { color: var(--ink); font-weight: 600; box-shadow: inset 0 -2px 0 var(--ink); }
</style>
