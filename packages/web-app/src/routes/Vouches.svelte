<script lang="ts">
  /** Someone's human.json vouches, both ways: who they vouch for as human, and who vouches for them. */
  import ProfileHead from "../components/ProfileHead.svelte";
  import HumanBadge from "../components/HumanBadge.svelte";
  import Icon from "../components/Icon.svelte";
  import { mastodon, palm, type MAccount } from "../lib/api.ts";
  import { site } from "../lib/site.svelte.ts";

  let { acct, list }: { acct: string; list: "vouches" | "vouched-by" } = $props();

  let owner = $state<MAccount | null>(null);
  let data = $state<{ vouches: string[] | null; vouched_by: string[] } | null>(null);
  let error = $state("");
  const normal = $derived(acct.endsWith(`@${site.domain}`) ? acct.slice(0, -site.domain.length - 1) : acct);

  $effect(() => {
    const want = normal;
    owner = null;
    data = null;
    error = "";
    mastodon.lookup(want).then(
      (a) => {
        owner = a;
        palm.vouchesOf(a.url).then((d) => want === normal && (data = d), (e: unknown) => (error = String(e)));
      },
      (e: unknown) => (error = String(e)),
    );
  });

  /** Where a vouched-for URL opens: a fediverse profile opens here; anything else is a website. */
  function place(url: string): { href: string; label: string; sub: string; external: boolean } {
    const u = new URL(url);
    const m = /^\/@([^/@]+)$/.exec(u.pathname);
    if (m) {
      const name = decodeURIComponent(m[1]!);
      const handle = u.host === site.domain ? name : `${name}@${u.host}`;
      return { href: `/@${handle}`, label: `@${handle}`, sub: u.host, external: false };
    }
    return { href: url, label: u.host + (u.pathname === "/" ? "" : u.pathname), sub: "website", external: true };
  }

  const items = $derived(data ? (list === "vouches" ? (data.vouches ?? []) : data.vouched_by) : []);
</script>

<svelte:head><title>{list === "vouches" ? "Vouches for" : "Vouched for by"} · @{normal}</title></svelte:head>

<section class="card">
  {#if owner}<ProfileHead {owner} {acct} />{/if}
  <nav class="tabs" aria-label="Human vouches">
    <a href="/@{acct}/vouches" data-replace aria-current={list === "vouches" ? "page" : undefined}>Vouches for{data?.vouches ? ` · ${data.vouches.length}` : ""}</a>
    <a href="/@{acct}/vouched-by" data-replace aria-current={list === "vouched-by" ? "page" : undefined}>Vouched for by{data ? ` · ${data.vouched_by.length}` : ""}</a>
  </nav>
  <ul>
    {#each items as url (url)}
      {@const p = place(url)}
      <li>
        <a href={p.href} data-external={p.external ? "" : undefined} target={p.external ? "_blank" : undefined} rel={p.external ? "noopener" : undefined}>
          <span class="glyph"><Icon name={p.external ? "globe" : "user"} size={18} /></span>
          <span class="names"><strong>{p.label}<HumanBadge {url} /></strong><span class="meta">{p.sub}</span></span>
        </a>
      </li>
    {/each}
  </ul>
  {#if !data && !error}<p class="empty">Loading…</p>{/if}
  {#if data && !items.length}
    <p class="empty">
      {#if list === "vouches"}{data.vouches === null ? "palm couldn't find a human.json for them." : "They don't vouch for anyone yet."}
      {:else}palm doesn't know of anyone vouching for them yet.{/if}
    </p>
  {/if}
  {#if list === "vouched-by" && data}<p class="meta note">From the people here and the human.json files palm has read: others may vouch for them too.</p>{/if}
  {#if error}<div class="error">{error}</div>{/if}
</section>

<style>
  .tabs { display: grid; grid-template-columns: 1fr 1fr; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); }
  .tabs a { min-height: 44px; display: flex; align-items: center; justify-content: center; color: var(--muted); font-size: 14px; }
  .tabs a[aria-current="page"] { color: var(--ink); font-weight: 600; box-shadow: inset 0 -2px 0 var(--ink); }
  ul { list-style: none; margin: 0; padding: 0; }
  li { border-top: 1px solid var(--line-soft); }
  li:first-child { border-top: 0; }
  li a { display: flex; gap: 10px; align-items: center; padding: 10px calc(var(--pad) + 4px); color: var(--ink); }
  li a:hover { background: var(--sunk); text-decoration: none; }
  .glyph { width: 40px; height: 40px; flex-shrink: 0; border-radius: 24%; background: var(--chip); display: flex; align-items: center; justify-content: center; color: var(--ink-2); }
  .names { display: flex; flex-direction: column; min-width: 0; line-height: 1.25; font-size: 14px; }
  .names strong { overflow-wrap: anywhere; }
  .note { padding: 0 calc(var(--pad) + 4px) var(--pad); margin: 0; }
</style>
