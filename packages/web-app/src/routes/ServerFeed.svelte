<script lang="ts">
  import Feed from "./Feed.svelte";

  /** One other server's own public posts, communities and videos, as Explore's "browse a server" opens them. */
  let { domain }: { domain: string } = $props();
</script>

<svelte:head><title>{domain}</title></svelte:head>

<section class="card pad">
  <h1>{domain}</h1>
  <p class="meta">This server's own public posts, read from it directly. Following, voting or replying fetches a post into palm first.</p>
  <p><a href="/servers/{domain}/about">About {domain}</a> · <a href="https://{domain}" target="_blank" rel="noopener">Open {domain}</a></p>
</section>
{#key domain}<Feed server={domain} />{/key}

<style>
  .pad { padding: var(--pad) calc(var(--pad) + 4px); }
  h1 { margin: 0 0 4px; font-size: 21px; overflow-wrap: anywhere; }
  p { margin: 4px 0 0; }
</style>
