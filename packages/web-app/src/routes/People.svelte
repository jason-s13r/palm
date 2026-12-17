<script lang="ts">
  import { untrack } from "svelte";
  import Avatar from "../components/Avatar.svelte";
  import HumanBadge from "../components/HumanBadge.svelte";
  import { mastodon, type MAccount } from "../lib/api.ts";
  import { site } from "../lib/site.svelte.ts";

  let { acct, list }: { acct: string; list: "followers" | "following" } = $props();

  let owner = $state<MAccount | null>(null);
  let people = $state<MAccount[]>([]);
  let loading = $state(false);
  let done = $state(false);
  let error = $state("");

  const normal = $derived(acct.endsWith(`@${site.domain}`) ? acct.slice(0, -site.domain.length - 1) : acct);

  async function load(reset = false) {
    if (!owner || loading) return;
    loading = true;
    try {
      const max = reset ? undefined : people.at(-1)?.id;
      const page = await (list === "followers" ? mastodon.followers(owner.id, max) : mastodon.following(owner.id, max));
      people = reset ? page : [...people, ...page.filter((p) => !people.some((x) => x.id === p.id))];
      done = page.length < 40;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    const want = normal;
    owner = null;
    people = [];
    error = "";
    mastodon.lookup(want).then((a) => (owner = a), (e: unknown) => (error = String(e)));
  });

  $effect(() => {
    void list;
    if (owner) untrack(() => load(true));
  });
</script>

<svelte:head><title>{list === "followers" ? "Followers" : "Following"} · @{normal}</title></svelte:head>

<section class="card">
  <nav class="tabs" aria-label="People">
    <a href="/@{acct}/followers" aria-current={list === "followers" ? "page" : undefined}>Followers</a>
    <a href="/@{acct}/following" aria-current={list === "following" ? "page" : undefined}>Following</a>
  </nav>
  {#if owner}<p class="meta who-of"><a href="/@{acct}">{owner.display_name || owner.username}</a></p>{/if}
  <ul>
    {#each people as p (p.id)}
      <li>
        <a href="/@{p.acct}" class="person">
          <Avatar src={p.avatar} name={p.display_name || p.username} size={40} />
          <span class="names"><strong>{p.display_name || p.username}<HumanBadge url={p.url} /></strong><span class="meta">@{p.acct}</span></span>
        </a>
      </li>
    {/each}
  </ul>
  {#if !loading && owner && !people.length}<p class="empty">{list === "followers" ? "No followers yet." : "Not following anyone yet."}</p>{/if}
  {#if loading}<p class="empty">Loading…</p>{/if}
  {#if people.length && !done && !loading}<button class="btn quiet more" onclick={() => load()}>Load more</button>{/if}
  {#if error}<div class="error">{error}</div>{/if}
</section>

<style>
  .tabs { display: grid; grid-template-columns: 1fr 1fr; border-bottom: 1px solid var(--line); }
  .tabs a { min-height: 44px; display: flex; align-items: center; justify-content: center; color: var(--muted); font-size: 14px; }
  .tabs a[aria-current="page"] { color: var(--ink); font-weight: 600; box-shadow: inset 0 -2px 0 var(--ink); }
  .who-of { margin: 0; padding: 10px calc(var(--pad) + 4px) 4px; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { border-top: 1px solid var(--line-soft); }
  li:first-child { border-top: 0; }
  .person { display: flex; gap: 10px; align-items: center; padding: 10px calc(var(--pad) + 4px); color: var(--ink); }
  .names { display: flex; flex-direction: column; min-width: 0; line-height: 1.25; font-size: 14px; }
  .names .meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .more { display: block; margin: 8px auto 12px; }
</style>
