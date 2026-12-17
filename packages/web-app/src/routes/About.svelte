<script lang="ts">
  import { markdown } from "../lib/sanitize.ts";
  import { site } from "../lib/site.svelte.ts";

  interface AboutData {
    changelogs: { name: string; title: string; text: string }[];
    libraries: { name: string; version: string; license: string; homepage: string; usedBy: string; licenseText: string }[];
  }

  let data = $state<AboutData | null>(null);
  let error = $state("");
  let tab = $state<"changes" | "libraries">("changes");
  let pkg = $state("worker");

  $effect(() => {
    // Built with the app: every package's changelog and the libraries palm ships.
    fetch("/_palm/app/about.json")
      .then((r) => (r.ok ? (r.json() as Promise<AboutData>) : Promise.reject(new Error(`about.json: ${r.status}`))))
      .then((d) => (data = d), (e: unknown) => (error = String(e)));
  });

  const current = $derived(data?.changelogs.find((c) => c.name === pkg) ?? data?.changelogs[0]);
  /** Changelogs are Markdown with headings; the app's Markdown keeps them readable. */
  const rendered = $derived(current ? markdown(current.text.replace(/^# .*\n/, "")) : "");
</script>

<svelte:head><title>About palm</title></svelte:head>

<section class="card pad">
  <h1>About {site.name}</h1>
  {#if site.description}<p>{site.description}</p>{/if}
  <p class="muted">
    {site.domain} runs <a href="https://github.com/jason-s13r/palm" target="_blank" rel="noopener">palm</a>{site.version ? ` ${site.version}` : ""}:
    one ActivityPub identity, used from Lemmy, Mastodon, Pixelfed and PeerTube apps, and from this web app. palm is released into the public domain (the Unlicense).
  </p>
  <nav class="chips">
    <button class="chip" aria-pressed={tab === "changes"} onclick={() => (tab = "changes")}>Changelogs</button>
    <button class="chip" aria-pressed={tab === "libraries"} onclick={() => (tab = "libraries")}>Libraries and licences</button>
  </nav>
</section>

{#if error}<div class="error">{error}</div>{/if}

{#if data && tab === "changes"}
  <section class="card pad">
    <label class="field">Package
      <select bind:value={pkg}>
        {#each data.changelogs as c (c.name)}<option value={c.name}>{c.title}</option>{/each}
      </select>
    </label>
    <div class="content log">{@html rendered}</div>
  </section>
{:else if data}
  <section class="card pad">
    <p class="muted">palm is built on these open-source libraries. Each keeps its own licence; the full texts are below.</p>
    <table>
      <thead><tr><th>Library</th><th>Version</th><th>Licence</th><th>Used by</th></tr></thead>
      <tbody>
        {#each data.libraries as l (l.name)}
          <tr>
            <td>{#if l.homepage}<a href={l.homepage} target="_blank" rel="noopener">{l.name}</a>{:else}{l.name}{/if}</td>
            <td class="mono">{l.version}</td>
            <td>{l.license}</td>
            <td class="muted">{l.usedBy}</td>
          </tr>
        {/each}
      </tbody>
    </table>
    {#each data.libraries.filter((l) => l.licenseText) as l (l.name)}
      <details>
        <summary>{l.name} licence</summary>
        <pre>{l.licenseText}</pre>
      </details>
    {/each}
  </section>
{:else if !error}
  <div class="empty">Loading…</div>
{/if}

<style>
  .pad { padding: var(--pad) calc(var(--pad) + 4px); }
  h1 { margin: 0 0 8px; font-size: 21px; }
  .chips { margin-top: 10px; }
  .log { margin-top: 14px; font-size: 14px; }
  .log :global(h4) { margin: 18px 0 6px; font-size: 15px; }
  .log :global(ul) { padding-left: 20px; }
  table { width: 100%; border-collapse: collapse; font-size: 14px; margin: 10px 0 16px; }
  th, td { text-align: left; padding: 6px 8px 6px 0; border-bottom: 1px solid var(--line-soft); vertical-align: top; }
  th { font-size: 12px; color: var(--muted); font-weight: 600; }
  details { border-top: 1px solid var(--line-soft); padding: 8px 0; }
  summary { cursor: pointer; font-size: 14px; }
  pre { white-space: pre-wrap; font-size: 12px; background: var(--sunk); padding: 10px; border-radius: var(--radius-sm); max-height: 320px; overflow: auto; }
</style>
