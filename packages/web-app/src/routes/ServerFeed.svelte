<script lang="ts">
  import Feed from "./Feed.svelte";
  import ServerDirectory from "../components/ServerDirectory.svelte";
  import { server as lookupServer } from "../lib/remote.ts";
  import { site } from "../lib/site.svelte.ts";

  /** One other server: its own public posts, and the communities or channels it offers. */
  let { domain }: { domain: string } = $props();

  let apis = $state<string[]>([]);
  let tab = $state<"posts" | "communities" | "channels">("posts");
  $effect(() => {
    const d = domain;
    // This server answers Lemmy's and PeerTube's APIs itself.
    apis = d === site.domain ? ["lemmy", "peertube"] : [];
    // ?tab=communities (or channels) opens on that directory.
    const asked = new URLSearchParams(location.search).get("tab");
    tab = asked === "communities" || asked === "channels" ? asked : "posts";
    if (d !== site.domain) lookupServer(d).then((s) => d === domain && (apis = s?.apis ?? []), () => {});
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
    <nav class="tabbar tabs" aria-label="{domain}'s sections">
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
  .tabs { border-top: 1px solid var(--line); }
</style>
