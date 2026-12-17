<script lang="ts">
  import { untrack } from "svelte";
  import ForumCard from "../components/ForumCard.svelte";
  import { acctOf, count, lemmy, type LCommunityView, type LPerson, type LPostView } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { markdown } from "../lib/sanitize.ts";

  let { name }: { name: string } = $props();

  let community = $state<LCommunityView | null>(null);
  let mods = $state<LPerson[]>([]);
  let posts = $state<LPostView[]>([]);
  let sort = $state("Hot");
  let page = 1;
  let loading = $state(false);
  let done = $state(false);
  let error = $state("");

  $effect(() => {
    const want = name;
    community = null;
    error = "";
    lemmy.community(want).then(
      (x) => {
        community = x.community_view;
        mods = x.moderators.map((m) => m.moderator);
      },
      (e: unknown) => (error = e instanceof Error ? e.message : String(e)),
    );
  });

  async function load(reset = false) {
    if (loading) return;
    loading = true;
    if (reset) {
      page = 1;
      posts = [];
    }
    try {
      const x = await lemmy.posts({ community_name: name, sort, page, type_: "All" });
      page++;
      posts = [...posts, ...x.posts];
      done = !x.posts.length;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    void name;
    void sort;
    untrack(() => load(true));
  });

  async function join() {
    if (!auth.current) return beginSignIn();
    if (!community) return;
    community = (await lemmy.follow(community.community.id, community.subscribed !== "Subscribed")).community_view;
  }
</script>

<svelte:head><title>{community ? `!${acctOf(community.community)}` : "Community"}</title></svelte:head>

{#if error}<div class="error">{error}</div>{/if}
{#if community}
  <section class="card head">
    <div class="band"></div>
    <div class="body">
      <div class="top">
        <div>
          <h1>{community.community.title || community.community.name}</h1>
          <div class="meta">!{acctOf(community.community)}</div>
        </div>
        <button class="btn {community.subscribed === 'Subscribed' ? 'quiet' : 'primary'}" onclick={join}>
          {community.subscribed === "Subscribed" ? "Joined" : community.subscribed === "Pending" ? "Pending" : "Join"}
        </button>
      </div>
      {#if community.community.description}<div class="content desc">{@html markdown(community.community.description)}</div>{/if}
      <div class="meta stats">
        <span>{count(community.counts.subscribers)} subscribers</span><span>{count(community.counts.posts)} posts</span>
        {#if mods.length}<span>mods: {#each mods as m, i (m.id)}{i ? ", " : ""}<a href="/@{acctOf(m)}">{m.name}</a>{/each}</span>{/if}
      </div>
    </div>
  </section>
  <div class="chips">
    {#each [["Hot", "Hot"], ["New", "New"], ["TopWeek", "Top week"], ["Active", "Active"]] as const as [value, label] (value)}
      <button class="chip" aria-pressed={sort === value} onclick={() => (sort = value)}>{label}</button>
    {/each}
  </div>
{/if}
{#each posts as v (v.post.id)}<ForumCard view={v} showCommunity={false} />{/each}
{#if !loading && !posts.length && community}<div class="empty">No posts here yet.</div>{/if}
{#if posts.length && !done}<button class="btn quiet more" disabled={loading} onclick={() => load()}>{loading ? "Loading…" : "Load more"}</button>{/if}

<style>
  .band { height: 40px; background: var(--forum); }
  .body { padding: var(--pad) calc(var(--pad) + 4px); }
  .top { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; }
  h1 { margin: 0; font-size: 21px; }
  .desc { margin-top: 8px; font-size: 14px; }
  .stats { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 10px; }
  .more { align-self: center; }
</style>
