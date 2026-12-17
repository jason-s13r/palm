<script lang="ts">
  import ServerFigures from "../components/ServerFigures.svelte";

  let { domain }: { domain: string } = $props();
</script>

<svelte:head><title>About {domain}</title></svelte:head>

<section class="card pad">
  <p class="meta"><a href="/servers/{domain}">← {domain}'s posts</a></p>
  <h1>About {domain}</h1>
  {#key domain}<ServerFigures {domain} />{/key}
  <p><a href="https://{domain}" target="_blank" rel="noopener">Open {domain}</a></p>
</section>

<style>
  .pad { padding: var(--pad) calc(var(--pad) + 4px); }
  h1 { margin: 4px 0 8px; font-size: 21px; overflow-wrap: anywhere; }
  .meta { margin: 0; }
</style>
