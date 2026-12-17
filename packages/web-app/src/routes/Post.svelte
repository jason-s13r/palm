<script lang="ts">
  import { lightbox } from "../lib/lightbox.svelte.ts";
  import { untrack } from "svelte";
  import Avatar from "../components/Avatar.svelte";
  import Comments, { tree } from "../components/Comments.svelte";
  import Icon from "../components/Icon.svelte";
  import VideoCard from "../components/VideoCard.svelte";
  import { acctOf, ago, count, lemmy, peertube, type LCommentView, type LCommunityView, type LPostView, type PTVideo } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { player } from "../lib/player.svelte.ts";
  import { router } from "../lib/router.svelte.ts";
  import { markdown } from "../lib/sanitize.ts";

  let { id, commentId }: { id?: string; commentId?: string } = $props();

  let view = $state<LPostView | null>(null);
  let community = $state<LCommunityView | null>(null);
  let video = $state<PTVideo | null>(null);
  let comments = $state<LCommentView[]>([]);
  let channelVideos = $state<PTVideo[]>([]);
  let error = $state("");
  let sort = $state("Top");
  let draft = $state("");
  let sending = $state(false);
  let highlight = $state<number | undefined>(undefined);
  let rating = $state<"like" | "dislike" | "none">("none");
  let remoteLink = $state<string | null>(null);

  async function load() {
    error = "";
    remoteLink = null;
    view = null;
    video = null;
    comments = [];
    try {
      let postId = id;
      if (commentId) {
        const { comment_view } = await lemmy.comment(commentId);
        postId = String(comment_view.comment.post_id);
        highlight = comment_view.comment.id;
      }
      const [p, vid] = await Promise.all([lemmy.post(postId!).catch(() => null), peertube.video(postId!).catch(() => null)]);
      if (!p && !vid) {
        // Not a community post or a video: it's a status, which has its own page.
        router.go(`/@_/${postId}`, true);
        return;
      }
      // Signed out, the app shows posts in this server's own communities.
      if (!auth.current && p && !p.post_view.community.local) {
        remoteLink = p.post_view.post.ap_id;
        return;
      }
      if (!auth.current && !p && vid && !vid.isLocal) {
        remoteLink = vid.url ?? null;
        return;
      }
      if (p) {
        view = p.post_view;
        community = p.community_view;
      }
      video = vid;
      if (vid) {
        rating = (vid.userRating as typeof rating) ?? "none";
        if (player.current?.id !== vid.id) player.play(vid);
        peertube
          .channelVideos(vid.channel.host && !vid.isLocal ? `${vid.channel.name}@${vid.channel.host}` : vid.channel.name)
          .then((x) => (channelVideos = x.data.filter((c) => c.id !== vid.id)), () => undefined);
      }
      await loadComments(postId!);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }

  async function loadComments(postId: string) {
    comments = (await lemmy.comments(postId, sort).catch(() => ({ comments: [] }))).comments;
    if (highlight) requestAnimationFrame(() => document.getElementById(`c${highlight}`)?.scrollIntoView({ block: "center" }));
  }

  $effect(() => {
    void id;
    void commentId;
    untrack(() => load());
  });

  async function send(e: SubmitEvent) {
    e.preventDefault();
    const postId = view?.post.id ?? video?.id;
    if (!postId || !draft.trim()) return;
    sending = true;
    try {
      const { comment_view } = await lemmy.reply(postId, draft.trim());
      comments = [...comments, comment_view];
      draft = "";
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      sending = false;
    }
  }

  async function rate(next: "like" | "dislike") {
    if (!auth.current) return beginSignIn();
    if (!video) return;
    const value = rating === next ? "none" : next;
    const was = rating;
    rating = value;
    await peertube.rate(video.id, value).catch(() => (rating = was));
  }

  const nodes = $derived(tree(comments));
  const upNext = $derived([...player.queue.slice(player.index + 1), ...channelVideos.filter((c) => !player.queue.some((q) => q.id === c.id))].slice(0, 8));

  async function votePost(dir: 1 | -1) {
    if (!auth.current) return beginSignIn();
    if (!view) return;
    const was = view;
    const score = view.my_vote === dir ? 0 : dir;
    view = { ...view, my_vote: score, counts: { ...view.counts, score: view.counts.score - (was.my_vote ?? 0) + score } };
    try {
      view = (await lemmy.votePost(was.post.id, score)).post_view;
    } catch {
      view = was;
    }
  }

  async function savePost() {
    if (!auth.current) return beginSignIn();
    if (!view) return;
    const was = view;
    view = { ...view, saved: !view.saved };
    try {
      view = (await lemmy.savePost(was.post.id, !was.saved)).post_view;
    } catch {
      view = was;
    }
  }

  function share() {
    const url = location.href;
    if (navigator.share) void navigator.share({ url, title: video?.name ?? view?.post.name ?? "" });
    else void navigator.clipboard?.writeText(url);
  }
</script>

<svelte:head><title>{video?.name ?? view?.post.name ?? "Post"}</title></svelte:head>

{#if error}<div class="error">{error}</div>{/if}
{#if remoteLink}
  <div class="card thread">
    <p>This is from another server. It shows here once you're signed in.</p>
    <p><a href={remoteLink} data-external>Open it where it was posted</a> · <button class="btn" onclick={() => beginSignIn()}>Sign in</button></p>
  </div>
{/if}

{#if video}
  <section class="watch">
    <h1>{video.name}</h1>
    <div class="row">
      <a class="channel" href={view ? `/c/${acctOf(view.community)}` : video.channel.url}>
        <Avatar src={video.channel.avatars?.[0]?.fileUrl ?? video.channel.avatars?.[0]?.path} name={video.channel.displayName} size={40} />
        <span><strong>{video.channel.displayName || video.channel.name}</strong><span class="meta">{video.channel.host && !video.isLocal ? `${video.channel.name}@${video.channel.host}` : video.channel.name}</span></span>
      </a>
      {#if view && community}
        <button class="btn {community.subscribed === 'Subscribed' ? '' : 'primary'}" onclick={async () => {
          if (!auth.current) return beginSignIn();
          community = (await lemmy.follow(view!.community.id, community!.subscribed !== "Subscribed")).community_view;
        }}>{community.subscribed === "Subscribed" ? "Subscribed" : community.subscribed === "Pending" ? "Pending" : "Subscribe"}</button>
      {/if}
      <span class="grow"></span>
      <div class="seg rate">
        <button aria-pressed={rating === "like"} onclick={() => rate("like")}>Like {count(video.likes + (rating === "like" && video.userRating !== "like" ? 1 : 0))}</button>
        <button aria-pressed={rating === "dislike"} onclick={() => rate("dislike")}>Dislike</button>
      </div>
      <button class="btn" onclick={share}>Share</button>
    </div>
    <div class="desc card">
      <div class="meta">{count(video.views)} views · {ago(video.publishedAt)} · on PeerTube{#if video.streamingPlaylists?.[0]} · {video.streamingPlaylists[0].files.map((f) => f.resolution.label).join(", ")}{/if}</div>
      {#if video.description}<div class="content">{@html markdown(video.description)}</div>{/if}
    </div>
    {#if upNext.length}
      <h2>Up next</h2>
      <div class="next">
        {#each upNext as v (v.id)}<VideoCard video={v} compact />{/each}
      </div>
    {/if}
  </section>
{:else if view}
  <article class="card thread">
    <div class="where">
      <a class="community" href="/c/{acctOf(view.community)}">{view.community.title || view.community.name}</a>
      <span class="meta">!{acctOf(view.community)}</span>
      <span class="meta">· <a href="/@{acctOf(view.creator)}">{acctOf(view.creator)}</a> · {ago(view.post.published)}</span>
    </div>
    <h1>{view.post.name}</h1>
    {#if view.post.url}
      <a class="link" href={view.post.url} target="_blank" rel="noopener"><Icon name="link" size={16} /> {view.post.url}</a>
    {/if}
    {#if view.post.thumbnail_url && !view.post.body}
      <button class="pic-button" aria-label="View picture" onclick={() => lightbox.open([{ src: /\.(jpe?g|png|gif|webp|avif)(\?|$)/i.test(view!.post.url ?? "") ? view!.post.url! : view!.post.thumbnail_url!, alt: view!.post.alt_text ?? view!.post.name, original: view!.post.url ?? null }])}>
        <img class="pic" src={view.post.thumbnail_url} alt={view.post.alt_text ?? ""} />
      </button>
    {/if}
    {#if view.post.body}<div class="content body">{@html markdown(view.post.body)}</div>{/if}
    <div class="actions votes">
      <button class:on={view.my_vote === 1} aria-pressed={view.my_vote === 1} onclick={() => votePost(1)}>▲ {count(view.counts.score)}</button>
      <button class:down={view.my_vote === -1} aria-pressed={view.my_vote === -1} onclick={() => votePost(-1)}>▼</button>
      <button class:on={view.saved} onclick={savePost}>{view.saved ? "saved" : "save"}</button>
      <button onclick={share}>share</button>
    </div>
  </article>
{/if}

{#if view || video}
  <section class="card discussion">
    {#if auth.current}
      <form class="new" onsubmit={send}>
        <label class="meta" for="new-comment">comment as {auth.current.acct}@{location.host}</label>
        <textarea id="new-comment" rows="3" bind:value={draft}></textarea>
        <div><button class="btn primary" disabled={sending || !draft.trim()}>Comment</button></div>
      </form>
    {:else}
      <p class="muted">Sign in to comment. <button class="btn" onclick={() => beginSignIn()}>Sign in</button></p>
    {/if}
    <div class="bar meta">
      <span>{comments.length} comments</span>
      <span class="grow"></span>
      sort:
      {#each ["Top", "New", "Old"] as s (s)}
        <button class:on={sort === s} onclick={() => ((sort = s), loadComments(String(view?.post.id ?? video?.id)))}>{s.toLowerCase()}</button>
      {/each}
    </div>
    <Comments nodes={nodes} postId={view?.post.id ?? video!.id} opId={view?.creator.id ?? -1} {highlight} onreply={(c) => (comments = [...comments, c])} />
  </section>
{:else if !error && !remoteLink}
  <div class="empty">Loading…</div>
{/if}

<style>
  .watch h1 { margin: 0; font-size: 21px; line-height: 1.3; }
  .row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin: 12px 0; }
  .channel { display: flex; align-items: center; gap: 10px; color: var(--ink); }
  .channel > span { display: flex; flex-direction: column; line-height: 1.3; }
  .grow { flex: 1; }
  .rate { min-width: 130px; }
  .desc { padding: var(--pad); background: var(--sunk); }
  .desc .content { margin-top: 6px; font-size: 14px; }
  .watch h2 { font-size: 16px; margin: 18px 0 8px; }
  .next { display: flex; flex-direction: column; gap: var(--gap); }
  .thread { padding: var(--pad) calc(var(--pad) + 4px); }
  .where { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .community { font-size: 12px; font-weight: 600; color: var(--community); }
  .thread h1 { margin: 8px 0 0; font-size: 22px; line-height: 1.3; }
  .link { display: inline-flex; gap: 6px; align-items: center; margin-top: 8px; font-size: 14px; word-break: break-all; }
  .pic { margin-top: 10px; border-radius: var(--radius-sm); max-height: 520px; }
  .body { margin-top: 10px; }
  .votes { margin: 8px -8px 0; }
  .on { color: var(--accent) !important; font-weight: 600; }
  .down { color: var(--danger) !important; }
  .discussion { padding: var(--pad) calc(var(--pad) + 4px) calc(var(--pad) + 4px); }
  .new { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; }
  .new textarea { width: 100%; border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 8px; }
  .bar { display: flex; align-items: center; gap: 8px; padding: 6px 0; border-bottom: 1px solid var(--line-soft); }
  .bar button.on { color: var(--ink); font-weight: 600; text-decoration: underline; }
  .pic-button { display: block; padding: 0; width: 100%; cursor: zoom-in; }
</style>
