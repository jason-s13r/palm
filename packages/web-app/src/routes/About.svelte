<script lang="ts">
  import { markdown } from "../lib/sanitize.ts";
  import { site } from "../lib/site.svelte.ts";
  import ServerFigures from "../components/ServerFigures.svelte";

  interface AboutData {
    release: { version: string; date: string; unreleased?: boolean; packages: { name: string; version: string; notes: string }[] };
    libraries: { name: string; version: string; license: string; homepage: string; usedBy: string; licenseText: string }[];
  }

  let data = $state<AboutData | null>(null);
  let error = $state("");

  $effect(() => {
    // Built with the app: this release's notes and the libraries palm ships.
    // Asked for by version, so a copy cached from an earlier release isn't shown after an update.
    const v = site.version;
    if (!v) return;
    fetch(`/_palm/app/about.json?v=${encodeURIComponent(v)}`)
      .then((r) => (r.ok ? (r.json() as Promise<AboutData>) : Promise.reject(new Error(`about.json: ${r.status}`))))
      .then((d) => (data = d), (e: unknown) => (error = String(e)));
  });

  /** Release notes are Markdown with "### Features"-style headings. */
  const notes = (text: string) => markdown(text.replace(/^### /gm, "#### "));
</script>

<svelte:head><title>About {site.name}</title></svelte:head>

<section class="card pad">
  <h1>About {site.name}</h1>
  {#if site.description}<p>{site.description}</p>{/if}
  <p class="muted">
    {site.domain} runs <a href="https://github.com/jason-s13r/palm" target="_blank" rel="noopener">palm</a>{site.version ? ` ${site.version}` : ""}:
    one ActivityPub identity, used from Lemmy, Mastodon, Pixelfed and PeerTube apps, and from this web app. palm is released into the public domain (the Unlicense).
  </p>
</section>

<section class="card pad">
  <h2 class="figures-title">{site.domain} in figures</h2>
  <ServerFigures />
</section>

{#if error}<div class="error">{error}</div>{/if}

{#if data}
  <section class="card list">
    <h2>{data.release.unreleased ? "Since the last release" : "What's new in palm"} {data.release.version} <span class="meta">{data.release.date}</span></h2>
    {#if data.release.unreleased}<p class="meta preview">A build of main between releases: what the next release has so far, from its commits.</p>{/if}
    {#each data.release.packages as pkg, i (pkg.name)}
      <details open={i === 0}>
        <summary><span class="name">{pkg.name}</span><span class="meta">{pkg.version}</span></summary>
        <div class="content notes">{@html notes(pkg.notes)}</div>
      </details>
    {/each}
    <a class="more" href="https://github.com/jason-s13r/palm/releases" target="_blank" rel="noopener">Earlier releases on GitHub</a>
  </section>

  <section class="card list">
    <h2>Libraries and licences</h2>
    <p class="muted intro">palm is built on these open-source libraries. Each keeps its own licence.</p>
    {#each data.libraries as l (l.name)}
      <details>
        <summary><span class="name">{l.name}</span><span class="meta">{l.version} · {l.license}</span></summary>
        <div class="lib">
          <p class="meta">Used by {l.usedBy}{#if l.homepage}{" · "}<a href={l.homepage} target="_blank" rel="noopener">project page</a>{/if}</p>
          {#if l.licenseText}<pre>{l.licenseText}</pre>{/if}
        </div>
      </details>
    {/each}
  </section>
{:else if !error}
  <div class="empty">Loading…</div>
{/if}

<style>
  .preview { margin: 0; padding: 0 var(--pad) 8px; font-size: 12px; }
  .pad { padding: var(--pad) calc(var(--pad) + 4px); }
  .figures-title { padding: 0; }
  h1 { margin: 0 0 8px; font-size: 21px; }
  .list { display: flex; flex-direction: column; }
  h2 { margin: 0; padding: 14px calc(var(--pad) + 4px) 8px; font-size: 15px; font-weight: 600; display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
  .intro { margin: 0; padding: 0 calc(var(--pad) + 4px) 8px; font-size: 14px; }
  details { border-top: 1px solid var(--line-soft); }
  summary { cursor: pointer; display: flex; align-items: baseline; gap: 10px; padding: 10px calc(var(--pad) + 4px); list-style: none; }
  summary::-webkit-details-marker { display: none; }
  summary::before { content: "▸"; color: var(--muted); font-size: 12px; transition: transform 0.15s; }
  details[open] > summary::before { transform: rotate(90deg); }
  @media (prefers-reduced-motion: reduce) { summary::before { transition: none; } }
  .name { font-weight: 600; font-size: 14px; overflow-wrap: anywhere; }
  .notes, .lib { padding: 0 calc(var(--pad) + 4px) 12px 34px; font-size: 14px; }
  .notes :global(h4) { margin: 8px 0 4px; font-size: 13px; color: var(--muted); }
  .notes :global(ul) { margin: 0; padding-left: 18px; }
  .lib p { margin: 0 0 8px; }
  pre { white-space: pre-wrap; font-size: 12px; background: var(--sunk); padding: 10px; border-radius: var(--radius-sm); max-height: 320px; overflow: auto; margin: 0; }
  .more { display: block; padding: 10px calc(var(--pad) + 4px) 14px; border-top: 1px solid var(--line-soft); font-size: 14px; }
</style>
