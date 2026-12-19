<script lang="ts" module>
  import { readSaved, save } from "../lib/saved.ts";
  import type { LCommentView as CachedComment, LCommunityView as CachedCommunity, LPostView as CachedPost, PTVideo as CachedVideo } from "../lib/api.ts";

  type Seen = { view: CachedPost | null; community: CachedCommunity | null; video: CachedVideo | null; comments: CachedComment[]; highlight?: number };

  /**
   * Threads opened before: this visit's in memory, and the last 50 in the
   * browser (lib/saved.ts). One opened again shows at once, and the fresh copy
   * replaces it when it comes; when palm can't be reached, the copy stays.
   */
  const opened = new Map<string, Seen>();
  function keep(key: string, entry: Seen) {
    opened.delete(key);
    opened.set(key, entry);
    while (opened.size > 30) opened.delete(opened.keys().next().value!);
    void save(`thread:${key}`, entry);
  }
  async function recall(key: string): Promise<Seen | undefined> {
    return opened.get(key) ?? (await readSaved<Seen>(`thread:${key}`));
  }
</script>

<script lang="ts">
  import Editor from "../components/Editor.svelte";
  import { lightbox } from "../lib/lightbox.svelte.ts";
  import { untrack } from "svelte";
  import Avatar from "../components/Avatar.svelte";
  import HumanBadge from "../components/HumanBadge.svelte";
  import Comments, { tree } from "../components/Comments.svelte";
  import Icon from "../components/Icon.svelte";
  import Edited from "../components/Edited.svelte";
  import ItemMenu from "../components/ItemMenu.svelte";
  import VideoCard from "../components/VideoCard.svelte";
  import { COMMENT_DEPTH, acctOf, ago, count, isImageLink, lemmy, peertube, type LCommentView, type LCommunityView, type LPostView, type PTVideo, ApiError } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { fromLemmyPost, player, videoSpot, type Playable } from "../lib/player.svelte.ts";
  import { router } from "../lib/router.svelte.ts";
  import { site } from "../lib/site.svelte.ts";
  import { personUrl } from "../lib/humans.svelte.ts";
  import { markdown } from "../lib/sanitize.ts";
  import { crossPost } from "../lib/crosspost.ts";
  import { resolveHref } from "../lib/remote.ts";

  let { id, commentId }: { id?: string; commentId?: string } = $props();

  let view = $state<LPostView | null>(null);
  let community = $state<LCommunityView | null>(null);
  let video = $state<PTVideo | null>(null);
  let comments = $state<LCommentView[]>([]);
  let channelVideos = $state<PTVideo[]>([]);
  let error = $state("");
  let sort = $state("Top");
  let draft = $state("");
  /** The reply box, shown once asked for. */
  let writing = $state(false);
  let sending = $state(false);
  let highlight = $state<number | undefined>(undefined);
  let rating = $state<"like" | "dislike" | "none">("none");
  let remoteLink = $state<string | null>(null);

  async function load() {
    error = "";
    remoteLink = null;
    // Per person: votes and saves in a copy are the viewer's.
    const which = commentId ? `c${commentId}` : `p${id}`;
    const key = `${auth.current?.id ?? "-"}:${which}`;
    const seen = await recall(key);
    // Moved on to another thread while the copy was read.
    if ((commentId ? `c${commentId}` : `p${id}`) !== which) return;
    if (seen) {
      ({ view, community, video, comments } = seen);
      highlight = seen.highlight;
    } else {
      view = null;
      video = null;
      comments = [];
    }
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
      if (view || video) keep(key, { view, community, video, comments, ...(highlight ? { highlight } : {}) });
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }

  let commentsLoading = $state(false);
  let commentsFailed = $state(false);
  /** Why the last read of the comments failed, as palm said. */
  let commentsError = $state("");

  /**
   * Another server's thread: palm fetches its comments from their origin when it's
   * opened, waits up to 2.5 s for them and finishes the rest after answering. A
   * slow origin leaves the first answer short, so read again while palm catches up.
   */
  async function loadComments(postId: string) {
    commentsLoading = true;
    commentsFailed = false;
    const expected = () => view?.counts.comments ?? 0;
    let got: LCommentView[] | null = null;
    for (const wait of [0, 2500, 5000, 10000]) {
      if (wait) await new Promise((r) => setTimeout(r, wait));
      if (String(view?.post.id ?? video?.id) !== postId) return;
      const res = await lemmy.comments(postId, sort).catch((e: unknown) => ((commentsError = e instanceof ApiError ? `${e.status} ${e.message}` : e instanceof Error ? e.message : String(e)), null));
      if (res) got = res.comments;
      // Enough (with the replies waiting under the deepest ones), or palm's own post: done.
      const waiting = (got ?? []).reduce((n, c) => n + (c.comment.path.split(".").length - 1 === COMMENT_DEPTH ? c.counts.child_count : 0), 0);
      if (got && (got.length + waiting >= expected() || view?.post.local)) break;
    }
    commentsLoading = false;
    if (got) comments = got;
    else commentsFailed = true;
    if (highlight) await reachHighlight(postId);
    if (highlight) requestAnimationFrame(() => document.getElementById(`c${highlight}`)?.scrollIntoView({ block: "center" }));
  }

  /** Brings in the replies under one comment, to COMMENT_DEPTH below it. */
  async function loadMore(parentId: number) {
    const postId = view?.post.id ?? video?.id;
    if (!postId) return;
    const res = await lemmy.comments(postId, sort, parentId);
    const have = new Set(comments.map((c) => c.comment.id));
    comments = [...comments, ...res.comments.filter((c) => !have.has(c.comment.id))];
  }

  /** A linked comment deeper than the first load: open the branches down to it. */
  async function reachHighlight(postId: string) {
    if (!highlight || comments.some((c) => c.comment.id === highlight)) return;
    const target = await lemmy.comment(highlight).catch(() => null);
    if (!target) return;
    const chain = target.comment_view.comment.path.split(".").slice(1).map(Number);
    for (let i = 0; i < 10 && !comments.some((c) => c.comment.id === highlight); i++) {
      if (String(view?.post.id ?? video?.id) !== postId) return;
      // The deepest comment on the way that's here already.
      const at = [...chain].reverse().find((id) => comments.some((c) => c.comment.id === id));
      if (at === undefined) return;
      const before = comments.length;
      await loadMore(at).catch(() => undefined);
      if (comments.length === before) return;
    }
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
      writing = false;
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

  /** Arriving with this post's video already playing (opened from the floating player), it plays here. */
  function claimSpot(node: HTMLElement, video: Playable) {
    $effect(() => {
      if (player.current?.id === video.id) player.claim(video, node);
    });
  }

  const crossed = $derived(view ? crossPost(view.post.body) : null);
  /** A Lemmy post whose link is a video file, playable here. */
  const postVideo = $derived(view && !video ? fromLemmyPost(view.post, view.creator, `/post/${view.post.id}`) : null);

  /** A new post in another community pointing back here, as lemmy-ui writes one: the original's address, then its body quoted. */
  const crossPostHref = $derived.by(() => {
    if (!view) return "";
    const p = view.post;
    const original = p.ap_id;
    const quoted = (crossed ? crossed.rest : (p.body ?? "")).trim().split("\n").map((l) => `> ${l}`).join("\n");
    const body = `cross-posted from: ${original}${quoted.replace(/^> $/, "") ? `\n\n${quoted}` : ""}`;
    const q = new URLSearchParams({ kind: "community", title: p.name, body, ...(p.url ? { url: p.url } : {}) });
    return `/compose?${q}`;
  });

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
    </div>
    <footer class="actions video-actions">
      <span class="votes">
        <button class:on={rating === "like"} aria-pressed={rating === "like"} aria-label="Like" onclick={() => rate("like")}><Icon name="up" size={16} /></button>
        <span class:on={rating === "like"} class:down={rating === "dislike"}>{count(video.likes + (rating === "like" && video.userRating !== "like" ? 1 : 0))}</span>
        <button class:down={rating === "dislike"} aria-pressed={rating === "dislike"} aria-label="Dislike" onclick={() => rate("dislike")}><Icon name="down" size={16} /></button>
      </span>
      <span aria-label="{video.views} views"><Icon name="eye" size={16} />{count(video.views)}</span>
      {#if view}<a href="#new-comment" aria-label="Comments, {view.counts.comments}"><Icon name="comments" size={16} />{count(view.counts.comments)}</a>{/if}
      {#if view}<button class:on={view.saved} aria-pressed={view.saved} aria-label={view.saved ? "Saved" : "Save"} onclick={savePost}><Icon name="bookmark" size={16} /></button>{/if}
      <button aria-label="Share" onclick={share}><Icon name="share" size={16} /></button>
    </footer>
    <div class="desc card">
      <div class="meta">{ago(video.publishedAt)} · on PeerTube{#if video.streamingPlaylists?.[0]} · {video.streamingPlaylists[0].files.map((f) => f.resolution.label).join(", ")}{/if}</div>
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
    <!-- As the list cards have it: who posted, in which community. -->
    <header class="where">
      <a href="/@{acctOf(view.creator)}" class="who"><Avatar src={view.creator.avatar} name={view.creator.display_name || view.creator.name} size={40} /></a>
      <span class="names">
        <span class="line1"><a href="/@{acctOf(view.creator)}" class="name">{view.creator.display_name || view.creator.name}</a><HumanBadge url={personUrl(view.creator.actor_id, site.domain)} />{#if view.creator_is_admin}<span class="role admin">admin</span>{/if}{#if view.creator_is_moderator}<span class="role mod">mod</span>{/if}<span class="muted">{" in "}</span><a class="community" href="/c/{acctOf(view.community)}">{view.community.title || view.community.name}</a></span>
        <a class="meta" href="/c/{acctOf(view.community)}">!{acctOf(view.community)}</a>
      </span>
      <span class="meta when">{ago(view.post.published)}{#if view.post.updated}<Edited id={view.post.id} at={view.post.updated} />{/if}</span>
    </header>
    <h1>{view.post.name}</h1>
    {#if view.post.url && isImageLink(view.post)}
      <!-- A picture post: the picture, whatever else the post says. -->
      <button class="pic-button" aria-label="View picture" onclick={() => lightbox.open([{ src: view!.post.url!, alt: view!.post.alt_text ?? view!.post.name, original: view!.post.url ?? null }])}>
        <img class="pic" src={view.post.thumbnail_url ?? view.post.url} alt={view.post.alt_text ?? ""} />
      </button>
    {:else if postVideo}
      <!-- A video post (its link is a video file): plays in palm's player. -->
      <div class="video-spot" use:videoSpot use:claimSpot={postVideo}>
        <button class="video-still" aria-label="Play {view.post.name}" onclick={(e) => player.playHere(postVideo!, (e.currentTarget as HTMLElement).parentElement!)}>
          {#if view.post.thumbnail_url}<img src={view.post.thumbnail_url} alt="" />{/if}
          <span class="play" aria-hidden="true"><Icon name="play" size={32} /></span>
        </button>
      </div>
    {:else if view.post.url}
      <!-- A link post: its preview card, as in the feed, with the full address. -->
      <a class="link-card" href={view.post.url} target="_blank" rel="noopener">
        {#if view.post.thumbnail_url}<img src={view.post.thumbnail_url} alt="" loading="lazy" />{:else}<span class="glyph"><Icon name="link" size={18} /></span>{/if}
        <span class="lc-text">
          {#if view.post.embed_title}<strong>{view.post.embed_title}</strong>{/if}
          {#if view.post.embed_description}<span class="lc-desc">{view.post.embed_description}</span>{/if}
          <span class="meta">{view.post.url.replace(/^https?:\/\/(www\.)?/, "")}</span>
        </span>
      </a>
    {:else if view.post.thumbnail_url}
      <button class="pic-button" aria-label="View picture" onclick={() => lightbox.open([{ src: view!.post.thumbnail_url!, alt: view!.post.alt_text ?? view!.post.name, original: null }])}>
        <img class="pic" src={view.post.thumbnail_url} alt={view.post.alt_text ?? ""} />
      </button>
    {/if}
    {#if crossed}
      <!-- The original, opened here (fetched in if palm doesn't have it). -->
      <a class="crossed-card" href={resolveHref(crossed.from)}>
        <Icon name="boost" size={16} />
        <span><strong>Cross-posted from {crossed.label}</strong><span class="meta">{crossed.from.replace(/^https?:\/\//, "")}</span></span>
      </a>
    {/if}
    {#if crossed ? crossed.rest : view.post.body}<div class="content body">{@html markdown(crossed ? crossed.rest : view.post.body)}</div>{/if}
    <footer class="actions">
      <span class="votes">
        <button class:on={view.my_vote === 1} aria-pressed={view.my_vote === 1} aria-label="Upvote" onclick={() => votePost(1)}><Icon name="up" size={16} /></button>
        <span class:on={view.my_vote === 1} class:down={view.my_vote === -1}>{count(view.counts.score)}</span>
        <button class:down={view.my_vote === -1} aria-pressed={view.my_vote === -1} aria-label="Downvote" onclick={() => votePost(-1)}><Icon name="down" size={16} /></button>
      </span>
      <a href="#new-comment" aria-label="Comments, {view.counts.comments}"><Icon name="comments" size={16} />{count(view.counts.comments)}</a>
      <button class:on={view.saved} aria-pressed={view.saved} aria-label={view.saved ? "Saved" : "Save"} onclick={savePost}><Icon name="bookmark" size={16} /></button>
      <a href={crossPostHref} aria-label="Cross-post to another community" title="Cross-post"><Icon name="boost" size={16} /></a>
      <button aria-label="Share" onclick={share}><Icon name="share" size={16} /></button>
      {#if auth.current}<ItemMenu target={{ kind: "post", view }} onchange={(t) => {
        if (t.kind !== "post") return;
        if (t.view.post.deleted) return history.length > 1 ? history.back() : router.go("/", true);
        view = t.view;
      }} />{/if}
    </footer>
  </article>
{/if}

{#if view || video}
  <section class="card discussion">
    {#if auth.current}
      {#if writing || draft}
      <form class="new" onsubmit={send}>
        <label class="meta" for="new-comment">comment as {auth.current.acct}@{location.host}</label>
        <Editor id="new-comment" autofocus markdown bind:value={draft} placeholder="Add a comment" />
        <div class="row"><button class="btn primary" disabled={sending || !draft.trim()}>Comment</button><button type="button" class="btn quiet" onclick={() => ((writing = false), (draft = ""))}>Cancel</button></div>
      </form>
      {:else}
        <!-- The box opens when wanted, so the thread starts sooner. -->
        <button class="open-box" onclick={() => (writing = true)}>Add a comment…</button>
      {/if}
    {:else}
      <p class="muted">Sign in to comment. <button class="btn" onclick={() => beginSignIn()}>Sign in</button></p>
    {/if}
    <div class="bar meta">
      <span>{comments.length} comments{#if commentsLoading && comments.length < (view?.counts.comments ?? 0)} · loading more…{/if}{#if commentsFailed} · <button class="retry" title={commentsError} onclick={() => loadComments(String(view?.post.id ?? video?.id))}>couldn't load{comments.length ? " new ones" : ""}{commentsError ? ` (${commentsError.slice(0, 60)})` : ""}, retry</button>{/if}</span>
      <span class="grow"></span>
      sort:
      {#each ["Top", "New", "Old"] as s (s)}
        <button class:on={sort === s} onclick={() => ((sort = s), loadComments(String(view?.post.id ?? video?.id)))}>{s.toLowerCase()}</button>
      {/each}
    </div>
    <Comments nodes={nodes} postId={view?.post.id ?? video!.id} opId={view?.creator.id ?? -1} {highlight} onreply={(c) => (comments = [...comments, c])} onmore={loadMore} />
  </section>
{:else if !error && !remoteLink}
  <div class="empty">Loading…</div>
{/if}

<style>
  .retry { color: var(--accent); font: inherit; padding: 0; text-decoration: underline; }
  .link-card { display: flex; align-items: center; gap: 12px; margin-top: 10px; border: 1px solid var(--line); border-radius: var(--radius-sm); overflow: hidden; color: var(--ink); }
  .link-card:hover { text-decoration: none; border-color: var(--ink-2); }
  .link-card img, .link-card .glyph { width: 96px; height: 96px; object-fit: cover; flex-shrink: 0; background: var(--sunk); display: flex; align-items: center; justify-content: center; color: var(--muted); }
  .lc-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; padding: 8px 10px 8px 0; font-size: 14px; line-height: 1.35; }
  .lc-text .meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .lc-desc { color: var(--ink-2); font-size: 13px; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .video-spot { position: relative; margin-top: 10px; aspect-ratio: 16 / 9; background: #26272a; border-radius: var(--radius-sm); overflow: hidden; }
  .video-still { position: relative; display: block; width: 100%; height: 100%; padding: 0; background: none; }
  .video-still img { width: 100%; height: 100%; object-fit: cover; }
  .video-still .play { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: #fff; filter: drop-shadow(0 1px 4px rgb(0 0 0 / 0.5)); }
  .crossed-card { display: flex; align-items: center; gap: 10px; margin: 10px 0 4px; padding: 10px 12px; border: 1px solid var(--line); border-radius: var(--radius-sm); color: var(--ink); background: var(--sunk); }
  .crossed-card:hover { text-decoration: none; border-color: var(--ink-2); }
  .crossed-card > span { display: flex; flex-direction: column; min-width: 0; line-height: 1.3; font-size: 14px; }
  .crossed-card .meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .watch h1 { margin: 0; font-size: 21px; line-height: 1.3; }
  .row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin: 12px 0; }
  .channel { display: flex; align-items: center; gap: 10px; color: var(--ink); }
  .channel > span { display: flex; flex-direction: column; line-height: 1.3; }
  .grow { flex: 1; }
  .video-actions { margin: 4px 0 2px; }
  .video-actions > span:not(.votes) { display: inline-flex; align-items: center; gap: 5px; padding: 0 8px; min-height: 34px; }
  .desc { padding: var(--pad); background: var(--sunk); }
  .desc .content { margin-top: 6px; font-size: 14px; }
  .watch h2 { font-size: 16px; margin: 18px 0 8px; }
  .next { display: flex; flex-direction: column; gap: var(--gap); }
  .thread { padding: var(--pad) calc(var(--pad) + 4px); }
  .where { display: flex; align-items: center; gap: 10px; }
  .where .who { flex-shrink: 0; }
  .names { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.25; }
  .line1 { font-size: 15px; overflow-wrap: anywhere; }
  .name { color: var(--ink); font-weight: 600; }
  .names a.meta { color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .where .when { align-self: flex-start; }
  .role { margin-left: 5px; font-size: 11px; font-weight: 600; font-family: var(--mono, monospace); }
  .role.admin { color: var(--danger, #b3261e); }
  .role.mod { color: var(--accent); }
  .community { font-weight: 600; color: var(--community); }
  .thread h1 { margin: 8px 0 0; font-size: 22px; line-height: 1.3; }
  .pic { margin-top: 10px; border-radius: var(--radius-sm); max-height: 520px; }
  .body { margin-top: 10px; }
  .thread > .actions { margin: 8px -8px 0; }
  .on { color: var(--accent) !important; font-weight: 600; }
  .down { color: var(--danger) !important; }
  .discussion { padding: var(--pad) calc(var(--pad) + 4px) calc(var(--pad) + 4px); }
  .new { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; }
  .bar { display: flex; align-items: center; gap: 8px; padding: 6px 0; border-bottom: 1px solid var(--line-soft); }
  .bar button.on { color: var(--ink); font-weight: 600; text-decoration: underline; }
  .pic-button { display: block; padding: 0; width: 100%; cursor: zoom-in; }
  .open-box { display: block; width: 100%; text-align: left; padding: 10px 12px; border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--card, transparent); color: var(--muted); font: inherit; }
  .new .row { display: flex; gap: 8px; }
</style>
