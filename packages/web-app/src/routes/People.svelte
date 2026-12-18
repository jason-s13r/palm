<script lang="ts">
  import { untrack } from "svelte";
  import Avatar from "../components/Avatar.svelte";
  import HumanBadge from "../components/HumanBadge.svelte";
  import { count, mastodon, type MAccount } from "../lib/api.ts";
  import { site } from "../lib/site.svelte.ts";
  import { homeAccount, homePeople } from "../lib/remote.ts";

  let { acct, list }: { acct: string; list: "followers" | "following" } = $props();

  let owner = $state<MAccount | null>(null);
  let people = $state<MAccount[]>([]);
  let loading = $state(false);
  let done = $state(false);
  let error = $state("");
  /** For someone on another server: their own server's view, when it shares one. */
  let home = $state<{ account: MAccount; domain: string } | null>(null);
  let homeTried = $state(false);

  const normal = $derived(acct.endsWith(`@${site.domain}`) ? acct.slice(0, -site.domain.length - 1) : acct);

  async function load(reset = false) {
    if (!owner || loading) return;
    loading = true;
    try {
      if (normal.includes("@") && reset) {
        // Ask their own server first: palm only knows the people it has met.
        if (!homeTried) {
          home = await homeAccount(normal);
          homeTried = true;
          if (home) owner = { ...owner, followers_count: home.account.followers_count, following_count: home.account.following_count };
        }
        if (home) {
          const got = await homePeople(home.domain, home.account.id, list).catch(() => null);
          if (got) {
            people = got;
            done = true;
            return;
          }
        }
      }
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
    home = null;
    homeTried = false;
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
  {#if owner}
    <!-- Whose lists these are: the profile's header, shortened. -->
    <a class="banner" href="/@{acct}" aria-hidden="true" tabindex="-1" style:background-image={owner.header && !owner.header.endsWith("/header.png") ? `url(${owner.header})` : undefined}></a>
    <div class="head">
      <a class="pic" href="/@{acct}"><Avatar src={owner.avatar} name={owner.display_name || owner.username} size={56} /></a>
      <a class="owner" href="/@{acct}">
        <strong>{owner.display_name || owner.username}<HumanBadge url={owner.url} size={18} /></strong>
        <span class="meta">@{owner.acct.includes("@") ? owner.acct : `${owner.acct}@${site.domain}`}</span>
      </a>
      <div class="stats meta"><a href="/@{acct}"><strong>{count(owner.statuses_count)}</strong> posts</a><a href="/@{acct}/following"><strong>{count(owner.following_count)}</strong> following</a><a href="/@{acct}/followers"><strong>{count(owner.followers_count)}</strong> followers</a></div>
    </div>
  {/if}
  <nav class="tabs" aria-label="People">
    <a href="/@{acct}/followers" data-replace aria-current={list === "followers" ? "page" : undefined}>Followers</a>
    <a href="/@{acct}/following" data-replace aria-current={list === "following" ? "page" : undefined}>Following</a>
  </nav>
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
  {#if home && people.length >= 40}<a class="btn quiet more" href="https://{home.domain}/@{home.account.username}/{list}" data-external>See all on {home.domain}</a>{/if}
  {#if people.length && !done && !loading}<button class="btn quiet more" onclick={() => load()}>Load more</button>{/if}
  {#if error}<div class="error">{error}</div>{/if}
</section>

<style>
  .banner { display: block; height: 72px; background: var(--chip) center / cover; }
  .head { padding: 0 calc(var(--pad) + 4px) var(--pad); }
  .pic { display: block; margin-top: -30px; width: 64px; padding: 4px; background: var(--surface); border-radius: 24%; position: relative; }
  .owner { display: flex; flex-direction: column; margin-top: 6px; color: var(--ink); line-height: 1.3; }
  .owner strong { font-size: 18px; }
  .stats { display: flex; gap: 16px; margin-top: 10px; }
  .stats a { color: inherit; }
  .stats strong { color: var(--ink); }
  .tabs { display: grid; grid-template-columns: 1fr 1fr; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); }
  .tabs a { min-height: 44px; display: flex; align-items: center; justify-content: center; color: var(--muted); font-size: 14px; }
  .tabs a[aria-current="page"] { color: var(--ink); font-weight: 600; box-shadow: inset 0 -2px 0 var(--ink); }
  ul { list-style: none; margin: 0; padding: 0; }
  li { border-top: 1px solid var(--line-soft); }
  li:first-child { border-top: 0; }
  .person { display: flex; gap: 10px; align-items: center; padding: 10px calc(var(--pad) + 4px); color: var(--ink); }
  .names { display: flex; flex-direction: column; min-width: 0; line-height: 1.25; font-size: 14px; }
  .names .meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .more { display: block; width: fit-content; margin: 8px auto 12px; }
</style>
