<script lang="ts">
  import Avatar from "../components/Avatar.svelte";
  import Icon from "../components/Icon.svelte";
  import { acctOf, lemmy, type LCommunityView } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { favourites } from "../lib/favourites.svelte.ts";

  let joined = $state<LCommunityView[]>([]);
  let loading = $state(true);
  let error = $state("");

  $effect(() => {
    if (!auth.current) return;
    loading = true;
    lemmy.communities("Subscribed").then(
      (x) => ((joined = x.communities), (loading = false)),
      (e: unknown) => ((error = String(e)), (loading = false)),
    );
  });

  const label = (c: LCommunityView) => c.community.title || c.community.name;
  const sorted = $derived([...joined].sort((a, b) => acctOf(a.community).localeCompare(acctOf(b.community))));
  const starred = $derived(sorted.filter((c) => favourites.has(acctOf(c.community))));
  /** A–Z by the community's name, as Voyager lists them. */
  const groups = $derived.by(() => {
    const out = new Map<string, LCommunityView[]>();
    for (const c of sorted) {
      const first = c.community.name[0]?.toUpperCase() ?? "#";
      const key = /[A-Z]/.test(first) ? first : "#";
      out.set(key, [...(out.get(key) ?? []), c]);
    }
    return [...out];
  });
</script>

<svelte:head><title>Communities</title></svelte:head>

{#snippet row(c: LCommunityView)}
  {@const acct = acctOf(c.community)}
  <li>
    <a href="/c/{acct}" class="who">
      <Avatar src={c.community.icon} name={label(c)} size={36} />
      <span class="names"><strong>{label(c)}</strong><span class="meta">!{acct}</span></span>
    </a>
    <button class="star" class:on={favourites.has(acct)} aria-pressed={favourites.has(acct)} aria-label="Favourite {label(c)}" onclick={() => favourites.toggle(acct)}>★</button>
  </li>
{/snippet}

{#if !auth.current}
  <div class="card pad"><p>Sign in to see the communities you've joined.</p><button class="btn primary" onclick={() => beginSignIn()}>Sign in</button></div>
{:else}
  <section class="card">
    <h1>Communities</h1>
    <nav class="feeds" aria-label="Community feeds">
      <a href="/forums"><Icon name="comments" size={18} /> All your communities' posts</a>
      <a href="/explore"><Icon name="compass" size={18} /> Find communities</a>
    </nav>
    {#if starred.length}
      <h2>Favourites</h2>
      <ul>{#each starred as c (c.community.id)}{@render row(c)}{/each}</ul>
    {/if}
    {#each groups as [letter, list] (letter)}
      <h2>{letter}</h2>
      <ul>{#each list as c (c.community.id)}{@render row(c)}{/each}</ul>
    {/each}
    {#if !loading && !joined.length}<p class="empty">You haven't joined any communities yet. <a href="/explore">Explore</a> has some.</p>{/if}
    {#if loading}<p class="empty">Loading…</p>{/if}
    {#if error}<div class="error">{error}</div>{/if}
  </section>
{/if}

<style>
  .pad { padding: var(--pad) calc(var(--pad) + 4px); }
  h1 { margin: 0; padding: var(--pad) calc(var(--pad) + 4px) 8px; font-size: 21px; }
  h2 { margin: 0; padding: 6px calc(var(--pad) + 4px); font-size: 13px; color: var(--muted); background: var(--sunk); }
  .feeds { display: flex; flex-direction: column; padding: 0 0 8px; }
  .feeds a { display: flex; gap: 10px; align-items: center; padding: 10px calc(var(--pad) + 4px); color: var(--ink); font-size: 14px; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { display: flex; align-items: center; gap: 8px; padding: 8px calc(var(--pad) + 4px); border-top: 1px solid var(--line-soft); }
  .who { flex: 1; min-width: 0; display: flex; gap: 10px; align-items: center; color: var(--ink); }
  .names { display: flex; flex-direction: column; min-width: 0; line-height: 1.25; font-size: 14px; }
  .names .meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .star { font-size: 20px; color: var(--line); min-width: 40px; min-height: 40px; }
  .star.on { color: #e0a800; }
</style>
