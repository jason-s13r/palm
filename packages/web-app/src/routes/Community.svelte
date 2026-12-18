<script lang="ts">
  import VideoCard from "../components/VideoCard.svelte";
  import Avatar from "../components/Avatar.svelte";
  import Editor from "../components/Editor.svelte";
  import Icon from "../components/Icon.svelte";
  import { appendUnique } from "../lib/unique.ts";
  import { untrack } from "svelte";
  import CommunityPostCard from "../components/CommunityPostCard.svelte";
  import { acctOf, count, lemmy, peertube, type LCommunityView, type LPerson, type LPostView, type PTChannel, type PTVideo } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { markdown } from "../lib/sanitize.ts";
  import { site } from "../lib/site.svelte.ts";

  let { name }: { name: string } = $props();

  let community = $state<LCommunityView | null>(null);
  let mods = $state<LPerson[]>([]);
  let posts = $state<LPostView[]>([]);
  /** Set when this community is a PeerTube channel: its videos get a tab of their own. */
  let channel = $state<(PTChannel & { videosCount?: number }) | null>(null);
  let tab = $state<"videos" | "posts">("posts");
  let videos = $state<PTVideo[]>([]);
  let videosTotal = $state(0);
  let videosLoading = $state(false);
  async function loadVideos(reset = false) {
    if (!community || videosLoading) return;
    videosLoading = true;
    try {
      const r = await peertube.channelVideosPage(acctOf(community.community), reset ? 0 : videos.length);
      videos = reset ? r.data : [...videos, ...r.data.filter((v) => !videos.some((x) => x.id === v.id))];
      videosTotal = r.total;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      videosLoading = false;
    }
  }
  $effect(() => {
    if (channel && tab === "videos") untrack(() => loadVideos(true));
  });
  let sort = $state("Hot");
  let page = 1;
  let loading = $state(false);
  let done = $state(false);
  let error = $state("");

  const remote = $derived(name.includes("@"));

  $effect(() => {
    const want = name;
    community = null;
    channel = null;
    tab = "posts";
    videos = [];
    if (!auth.current && remote) return;
    error = "";
    lemmy.community(want).then(
      (x) => {
        community = x.community_view;
        mods = x.moderators.map((m) => m.moderator);
        // A PeerTube channel is a community here too: palm's PeerTube API says whether this one has videos.
        const c = x.community_view.community;
        peertube.channel(acctOf(c)).then(
          (ch) => {
            if (want !== name) return;
            if (c.actor_id.includes("/video-channels/") || (ch.videosCount ?? 0) > 0) {
              channel = ch;
              tab = "videos";
            }
          },
          () => {},
        );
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
      posts = appendUnique(posts, x.posts, (v) => v.post.id);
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
    if (!auth.current && remote) return;
    untrack(() => load(true));
  });

  /** Its moderators (and admins) edit a local community here: a PeerTube channel is one too. */
  const canEdit = $derived(!!community && community.community.local && !!auth.current && (auth.current.admin || mods.some((m) => m.local && m.name === auth.current?.acct)));
  let editing = $state(false);
  let saving = $state(false);
  let aboutOpen = $state(false);
  let draft = $state({ title: "", description: "", icon: "", banner: "" });
  function startEdit() {
    if (!community) return;
    const c = community.community;
    draft = { title: c.title, description: c.description ?? "", icon: c.icon ?? "", banner: c.banner ?? "" };
    editing = true;
  }
  async function pick(which: "icon" | "banner", e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      draft[which] = await lemmy.uploadImage(file);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
  }
  async function saveEdit(e: SubmitEvent) {
    e.preventDefault();
    if (!community || saving) return;
    saving = true;
    error = "";
    try {
      community = (await lemmy.editCommunity({ community_id: community.community.id, title: draft.title, description: draft.description, icon: draft.icon, banner: draft.banner })).community_view;
      editing = false;
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      saving = false;
    }
  }

  async function askAgain() {
    if (!community) return;
    community = (await lemmy.follow(community.community.id, true)).community_view;
  }
  async function cancelRequest() {
    if (!community) return;
    community = (await lemmy.follow(community.community.id, false)).community_view;
  }

  async function join() {
    if (!auth.current) return beginSignIn();
    if (!community) return;
    community = (await lemmy.follow(community.community.id, community.subscribed !== "Subscribed")).community_view;
  }
</script>

<svelte:head><title>{community ? `!${acctOf(community.community)}` : "Community"}</title></svelte:head>

{#if !auth.current && remote}
  <div class="card pad">
    <p>!{name} is a community on {name.split("@")[1]}. Communities from other servers show here once you're signed in to {site.domain}.</p>
    <p><a href="https://{name.split("@")[1]}/c/{name.split("@")[0]}" data-external>Open it on {name.split("@")[1]}</a></p>
  </div>
{:else if error}<div class="error">{error}</div>{/if}
{#if community}
  <section class="card head">
    <div class="band" style:background-image={community.community.banner ? `url(${community.community.banner})` : undefined}></div>
    <div class="body">
      <div class="top">
        {#if community.community.icon}<span class="icon"><Avatar src={community.community.icon} name={community.community.title} size={48} /></span>{/if}
        <div class="names">
          <h1>{community.community.title || community.community.name}</h1>
          <div class="meta">!{acctOf(community.community)}</div>
          {#if channel}<div class="kind">PeerTube channel{#if channel.ownerAccount}{" · by "}<a href="/@{channel.ownerAccount.host === location.host ? channel.ownerAccount.name : `${channel.ownerAccount.name}@${channel.ownerAccount.host}`}">{channel.ownerAccount.name}</a>{/if}</div>{/if}
        </div>
        {#if canEdit && !editing}<button class="btn quiet" onclick={startEdit}>Edit</button>{/if}
{#if community.subscribed === "Pending"}
          <!-- Waiting for the other server to accept: ask again (the same request, resent) or give up. -->
          <span class="pending">
            <button class="btn quiet" title="Sent again: the request or its answer may have gone missing" onclick={askAgain}>Ask again</button>
            <button class="btn quiet" onclick={cancelRequest}>Cancel request</button>
          </span>
        {:else}
                  <button class="btn {community.subscribed === 'Subscribed' ? 'quiet' : 'primary'}" onclick={join}>
          {community.subscribed === "Subscribed" ? (channel ? "Subscribed" : "Joined") : channel ? "Subscribe" : "Join"}
        </button>
        {/if}
      </div>
      {#if editing}
        <form class="edit stack" onsubmit={saveEdit}>
          <label class="field">Title<input bind:value={draft.title} maxlength="100" required /></label>
          <div class="field"><span>Sidebar <span class="muted">Markdown</span></span><Editor markdown bind:value={draft.description} rows={5} label="Sidebar" /></div>
          <div class="pics">
            {#each [["icon", "Icon"], ["banner", "Banner"]] as const as [which, label] (which)}
              <div class="pic">
                <span class="label">{label}</span>
                {#if draft[which]}<img class={which} src={draft[which]} alt="" />{:else}<span class="none meta">None</span>{/if}
                <span class="row">
                  <label class="btn quiet">Choose<input class="sr" type="file" accept="image/*" onchange={(e) => pick(which, e)} /></label>
                  {#if draft[which]}<button type="button" class="btn quiet" onclick={() => (draft[which] = "")}>Remove</button>{/if}
                </span>
              </div>
            {/each}
          </div>
          <p class="meta">Saved here at once, and sent to the servers of everyone subscribed.</p>
          <div class="row"><button class="btn primary" disabled={saving}>{saving ? "Saving…" : "Save"}</button><button type="button" class="btn quiet" onclick={() => (editing = false)}>Cancel</button></div>
        </form>
      {:else if community.community.description && community.community.description.length < 280}
        <div class="content desc">{@html markdown(community.community.description)}</div>
      {:else if community.community.description}
        <!-- A long sidebar, folded to a few lines until opened. -->
        <details class="about" bind:open={aboutOpen}>
          <summary><div class="content desc" class:folded={!aboutOpen}>{@html markdown(community.community.description)}</div><span class="more meta">{aboutOpen ? "Show less" : "Show more"}</span></summary>
        </details>
      {/if}
      {#if auth.current && !editing}
        <a class="btn primary new-post" href="/compose?to=community-{community.community.id}"><Icon name="plus" size={16} />{channel ? "Upload or post" : "New post"}</a>
      {/if}
      <div class="meta stats">
        <span>{count(channel ? Math.max(channel.followersCount, community.counts.subscribers) : community.counts.subscribers)} subscribers</span>{#if channel?.videosCount !== undefined}<span>{count(channel.videosCount)} videos</span>{/if}<span>{count(community.counts.posts)} posts</span>
        {#if mods.length}<span>mods: {#each mods as m, i (m.id)}{i ? ", " : ""}<a href="/@{acctOf(m)}">{m.name}</a>{/each}</span>{/if}
      </div>
    </div>
    {#if channel}
      <nav class="tabs" aria-label="Channel">
        <button aria-pressed={tab === "videos"} onclick={() => (tab = "videos")}>Videos</button>
        <button aria-pressed={tab === "posts"} onclick={() => (tab = "posts")}>Posts and comments</button>
      </nav>
    {/if}
  </section>
  {#if tab === "videos"}
    <div class="grid">{#each videos as v (v.id)}<VideoCard video={v} />{/each}</div>
    {#if videosLoading}<div class="empty">Loading…</div>{:else if !videos.length}<div class="empty">No videos palm knows of yet.{#if !community.community.local} Older ones show once palm has heard of them.{/if}</div>{/if}
    {#if videos.length < videosTotal && !videosLoading}<button class="btn quiet more" onclick={() => loadVideos()}>Load more</button>{/if}
  {:else}
  <div class="chips">
    {#each [["Hot", "Hot"], ["New", "New"], ["TopWeek", "Top week"], ["Active", "Active"]] as const as [value, label] (value)}
      <button class="chip" aria-pressed={sort === value} onclick={() => (sort = value)}>{label}</button>
    {/each}
  </div>
  {/if}
{/if}
{#if tab === "posts"}
{#each posts as v (v.post.id)}<CommunityPostCard view={v} showCommunity={false} />{/each}
{#if !loading && !posts.length && community}<div class="empty">No posts here yet.</div>{/if}
{#if posts.length && !done}<button class="btn quiet more" disabled={loading} onclick={() => load()}>{loading ? "Loading…" : "Load more"}</button>{/if}
{/if}

<style>
  .pad { padding: var(--pad) calc(var(--pad) + 4px); }
  .band { height: 40px; background: var(--community) center / cover; }
  .band[style] { height: 110px; }
  .icon { flex-shrink: 0; }
  .kind { margin-top: 4px; font-size: 13px; color: var(--ink-2); }
  .tabs { display: grid; grid-template-columns: 1fr 1fr; border-top: 1px solid var(--line); }
  .tabs button { min-height: 44px; font-size: 14px; color: var(--muted); }
  .tabs button[aria-pressed="true"] { color: var(--ink); font-weight: 600; box-shadow: inset 0 -2px 0 var(--ink); }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: var(--gap); }
  .edit { margin-top: 12px; display: flex; flex-direction: column; gap: 12px; }
  .pics { display: grid; grid-template-columns: 1fr 2fr; gap: 12px; }
  .pic { display: flex; flex-direction: column; gap: 6px; font-size: 13px; font-weight: 600; color: var(--ink-2); }
  .pic img { border-radius: var(--radius-sm); object-fit: cover; background: var(--sunk); }
  .pic img.icon { width: 64px; height: 64px; }
  .pic img.banner { width: 100%; height: 64px; }
  .pic .none { height: 64px; display: flex; align-items: center; }
  .row { display: flex; gap: 8px; flex-wrap: wrap; }
  .body { padding: var(--pad) calc(var(--pad) + 4px); }
  .top { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; }
  .top .names { flex: 1; min-width: 0; }
  .top .names .meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .top .btn { flex-shrink: 0; }
  .pending { display: flex; flex-direction: column; gap: 6px; flex-shrink: 0; }
  .pending .btn { min-height: 34px; font-size: 13px; }
  h1 { margin: 0; font-size: 21px; }
  .desc { margin-top: 8px; font-size: 14px; }
  .about summary { list-style: none; cursor: pointer; }
  .about summary::-webkit-details-marker { display: none; }
  .desc.folded { max-height: 4.6em; overflow: hidden; mask-image: linear-gradient(#000 55%, transparent); }
  .more { display: inline-block; margin-top: 2px; text-decoration: underline; }
  .new-post { display: inline-flex; align-items: center; gap: 6px; margin-top: 10px; align-self: flex-start; width: fit-content; }
  .stats { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 10px; }
  .more { align-self: center; }
</style>
