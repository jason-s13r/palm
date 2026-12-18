<script lang="ts">
  import Avatar from "../components/Avatar.svelte";
  import StatusCard from "../components/StatusCard.svelte";
  import { mastodon, type MAccount, type MStatus } from "../lib/api.ts";
  import { router } from "../lib/router.svelte.ts";

  let { q }: { q: string } = $props();
  let accounts = $state<MAccount[]>([]);
  let statuses = $state<MStatus[]>([]);
  let hashtags = $state<{ name: string }[]>([]);
  let loading = $state(false);
  let error = $state("");

  $effect(() => {
    const query = q.trim();
    if (!query) return;
    // A lone #tag opens the tag's page.
    const lone = /^#([\p{L}\p{N}_]+)$/u.exec(query);
    if (lone) {
      router.go(`/tags/${encodeURIComponent(lone[1]!)}`, true);
      return;
    }
    loading = true;
    error = "";
    mastodon.search(query).then(
      (r) => {
        accounts = r.accounts;
        statuses = r.statuses;
        hashtags = r.hashtags ?? [];
        loading = false;
      },
      (e: unknown) => {
        error = e instanceof Error ? e.message : String(e);
        loading = false;
      },
    );
  });
</script>

<svelte:head><title>Search: {q}</title></svelte:head>

<h1 class="title">Results for “{q}”</h1>
{#if error}<div class="error">{error}</div>{/if}
{#if accounts.length}
  <section class="card people">
    {#each accounts as a (a.id)}
      <a href="/@{a.acct}" class="person">
        <Avatar src={a.avatar} name={a.display_name || a.username} size={36} />
        <span><strong>{a.display_name || a.username}</strong><span class="meta">@{a.acct}</span></span>
      </a>
    {/each}
  </section>
{/if}
{#if hashtags.length}
  <div class="chips tags">{#each hashtags.slice(0, 12) as h (h.name)}<a class="chip" href="/tags/{encodeURIComponent(h.name)}">#{h.name}</a>{/each}</div>
{/if}
{#each statuses as s (s.id)}<StatusCard status={s} />{/each}
{#if !loading && !accounts.length && !statuses.length && !hashtags.length && !error}<div class="empty">Nothing found. Try a full handle (name@server) or paste a post's address.</div>{/if}
{#if loading}<div class="empty">Searching…</div>{/if}

<style>
  .title { margin: 0 0 4px; font-size: 20px; }
  .people { display: flex; flex-direction: column; }
  .person { display: flex; gap: 10px; align-items: center; padding: 10px var(--pad); color: var(--ink); border-top: 1px solid var(--line-soft); }
  .person:first-child { border-top: 0; }
  .person > span { display: flex; flex-direction: column; line-height: 1.3; }
</style>
