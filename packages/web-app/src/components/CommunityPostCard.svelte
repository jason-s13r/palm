<script lang="ts">
  import { acctOf, ago, count, hostOf, isImageLink, lemmy, type LPostView } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { lightbox } from "../lib/lightbox.svelte.ts";
  import { localPost, resolveHref } from "../lib/remote.ts";
  import { tapToOpen } from "../lib/tap.ts";
  import { crossPost } from "../lib/crosspost.ts";
  import { markdown, textOf } from "../lib/sanitize.ts";
  import { personUrl } from "../lib/humans.svelte.ts";
  import { site } from "../lib/site.svelte.ts";
  import Avatar from "./Avatar.svelte";
  import HumanBadge from "./HumanBadge.svelte";
  import Icon from "./Icon.svelte";
  import Share from "./Share.svelte";
  import Edited from "./Edited.svelte";
  import ItemMenu from "./ItemMenu.svelte";
  import { fromLemmyPost, lengthOf, player, videoSpot } from "../lib/player.svelte.ts";
  import { duration as clock } from "../lib/api.ts";

  /** origin: the other server this came from, read from its own public timeline. */
  let { view: given, showCommunity = true, detail = false, origin }: { view: LPostView; showCommunity?: boolean; detail?: boolean; origin?: string | undefined } = $props();

  // A vote or save replaces the view locally; a new view from the parent replaces it again.
  let local = $state<LPostView | null>(null);
  $effect(() => {
    void given;
    local = null;
  });
  const v = $derived(local ?? given);
  const p = $derived(v.post);
  const href = $derived(origin && !local ? resolveHref(p.ap_id) : `/post/${p.id}`);

  /** Another server's post palm doesn't hold yet: fetched in before acting. */
  async function here(): Promise<boolean> {
    if (!origin || local) return true;
    const found = await localPost(v).catch(() => null);
    if (found) local = found;
    return !!found;
  }
  const host = $derived(p.url ? hostOf(p.url) : null);
  // An image post shows its picture like a photo; a link shows a preview.
  /** The video as the player takes it, when its file plays straight off. */
  const playable = $derived(p.embed_video_url || p.url ? fromLemmyPost(p, v.creator, href, origin || !p.local ? undefined : p.id) : null);
  const queued = $derived(!!playable && player.queue.some((x) => x.id === playable.id));
  let length = $state(0);
  $effect(() => {
    length = 0;
    const file = playable?.file;
    if (file) void lengthOf(file).then((n) => file === playable?.file && (length = n));
  });
  const isImage = $derived(isImageLink(p));
  const crossed = $derived(crossPost(p.body));
  const bodyText = $derived(crossed ? crossed.rest : p.body);
  const excerpt = $derived(bodyText ? textOf(markdown(bodyText).replace(/<\/(p|li|h4|pre|blockquote)>/g, " </$1>")).replace(/\s+/g, " ").slice(0, 280) : "");

  async function vote(dir: 1 | -1) {
    if (!auth.current) return beginSignIn();
    if (!(await here())) return;
    const was = v;
    const score = v.my_vote === dir ? 0 : dir;
    local = { ...v, my_vote: score, counts: { ...v.counts, score: v.counts.score - (was.my_vote ?? 0) + score } };
    try {
      local = (await lemmy.votePost(p.id, score)).post_view;
    } catch {
      local = was;
    }
  }

  async function save() {
    if (!auth.current) return beginSignIn();
    if (!(await here())) return;
    const was = v;
    local = { ...v, saved: !v.saved };
    try {
      local = (await lemmy.savePost(p.id, !was.saved)).post_view;
    } catch {
      local = was;
    }
  }
</script>

<article class="card post" class:gone={v.post.deleted} use:tapToOpen={detail ? null : href}>
  {#if crossed}
    <!-- A cross-post shows where it came from, as a boost shows who boosted it. -->
    <div class="crossed meta"><Icon name="boost" size={14} /> cross-posted from <a href={resolveHref(crossed.from)}>{crossed.label}</a></div>
  {/if}
  <header>
    <a href="/@{acctOf(v.creator)}" class="who">
      <Avatar src={v.creator.avatar} name={v.creator.display_name || v.creator.name} size={36} />
    </a>
    <span class="names">
      <span class="line1"><a href="/@{acctOf(v.creator)}" class="name">{v.creator.display_name || v.creator.name}</a><HumanBadge url={personUrl(v.creator.actor_id, site.domain)} />{#if v.creator_is_admin}<span class="role admin">admin</span>{/if}{#if v.creator_is_moderator}<span class="role mod">mod</span>{/if}{#if showCommunity}<span class="muted">{" in "}</span><a class="community" href="/c/{acctOf(v.community)}">{v.community.title || v.community.name}</a>{/if}</span>
      {#if showCommunity}<a class="meta" href="/c/{acctOf(v.community)}">!{acctOf(v.community)}</a>{:else}<a class="meta" href="/@{acctOf(v.creator)}">@{acctOf(v.creator)}</a>{/if}
    </span>
    <span class="meta when"><a href={href}>{ago(p.published)}</a>{#if p.updated && !origin}<Edited id={p.id} at={p.updated} />{/if}</span>
  </header>

  <h2><a href={href}>{p.name}</a></h2>
  {#if excerpt}<p class="excerpt">{excerpt}</p>{/if}

  {#if p.embed_video_url}
    <!-- A video (a PeerTube upload): its still, opening the watch page. -->
    {#if playable}
      <div class="media video" use:videoSpot>
        <button class="still" aria-label="Play {p.name}" onclick={(e) => player.playHere(playable, (e.currentTarget as HTMLElement).parentElement!)}>
          {#if p.thumbnail_url}<img src={p.thumbnail_url} alt="" loading="lazy" />{/if}
          <span class="play" aria-hidden="true"><Icon name="play" size={28} /></span>
          {#if length}<span class="dur mono">{clock(length)}</span>{/if}
        </button>
      </div>
    {:else}
      <a class="media video" href={href} aria-label="Watch {p.name}">
        {#if p.thumbnail_url}<img src={p.thumbnail_url} alt="" loading="lazy" />{/if}
        <span class="play" aria-hidden="true"><Icon name="play" size={28} /></span>
      </a>
    {/if}
  {:else if isImage}
    <button class="media" aria-label="View picture" onclick={() => lightbox.open([{ src: p.url!, alt: p.alt_text ?? p.name, original: p.url ?? null }])}>
      <img src={p.thumbnail_url ?? p.url} alt={p.alt_text ?? ""} loading="lazy" />
    </button>
  {:else if p.url}
    <a class="link-card" href={p.url} target="_blank" rel="noopener">
      {#if p.thumbnail_url}<img src={p.thumbnail_url} alt="" loading="lazy" />{:else}<span class="glyph"><Icon name="link" size={18} /></span>{/if}
      <span class="meta">{host}</span>
    </a>
  {/if}

  <footer class="actions">
    <span class="votes">
      <button class:on={v.my_vote === 1} aria-pressed={v.my_vote === 1} aria-label="Upvote" onclick={() => vote(1)}><Icon name="up" size={16} /></button>
      <span class:on={v.my_vote === 1} class:down={v.my_vote === -1}>{count(v.counts.score)}</span>
      <button class:down={v.my_vote === -1} aria-pressed={v.my_vote === -1} aria-label="Downvote" onclick={() => vote(-1)}><Icon name="down" size={16} /></button>
    </span>
    <a href={href} aria-label="Comments, {v.counts.comments}"><Icon name="comments" size={16} />{count(v.counts.comments)}</a>
    <button class:on={v.saved} aria-pressed={v.saved} aria-label="Save" onclick={save}><Icon name="bookmark" size={16} /></button>
    {#if playable}<button class:on={queued} aria-pressed={queued} aria-label={queued ? "Remove from the queue" : "Add to the queue"} onclick={() => (queued ? player.remove(playable.id) : player.enqueue({ ...playable, duration: Math.round(length) }))}><Icon name="queue" size={16} />{queued ? "queued" : "queue"}</button>{/if}
    <Share url={href} title={p.name} />
    {#if !origin && auth.current}<ItemMenu target={{ kind: "post", view: v }} onchange={(t) => t.kind === "post" && (local = t.view)} />{/if}
  </footer>
</article>

<style>
  .gone { display: none; }
  .post { padding: var(--pad) var(--pad) 2px; }
  header { display: flex; align-items: center; gap: 10px; }
  .who { flex-shrink: 0; }
  .names { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.25; }
  .line1 { font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .name { color: var(--ink); font-weight: 600; }
  .community { color: var(--community); font-weight: 600; }
  .names a.meta { color: var(--muted); }
  .names .meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .when { align-self: flex-start; }
  .when > a { color: inherit; }
  h2 { margin: 8px 0 0; font-size: calc(var(--text) + 1px); line-height: 1.3; font-weight: 600; }
  h2 a { color: var(--ink); }
  .crossed { display: flex; align-items: center; gap: 6px; margin-bottom: 8px; flex-wrap: wrap; }
  .excerpt { margin: 4px 0 0; color: var(--ink-2); font-size: 14px; display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .media { display: block; width: calc(100% + var(--pad) * 2); padding: 0; margin: 10px calc(var(--pad) * -1) 0; cursor: zoom-in; }
  .media.video { position: relative; aspect-ratio: 16 / 9; background: #26272a; overflow: hidden; }
  .media.video img { width: 100%; height: 100%; max-height: none; }
  .dur { position: absolute; right: 8px; bottom: 8px; background: rgb(0 0 0 / 0.8); color: #fff; font-size: 12px; padding: 1px 5px; border-radius: 4px; }
  .media.video .still { display: block; width: 100%; height: 100%; padding: 0; }
  .play { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: #fff; filter: drop-shadow(0 1px 4px rgb(0 0 0 / 0.5)); }
  .media img { display: block; width: 100%; max-height: 640px; object-fit: cover; background: var(--sunk); }
  :global(:root[data-density="compact"]) .media { margin: 8px 0 0; max-width: var(--media-max); }
  .link-card { display: flex; align-items: center; gap: 10px; margin-top: 10px; border: 1px solid var(--line); border-radius: var(--radius-sm); overflow: hidden; color: var(--ink); }
  .link-card img, .glyph { width: 72px; height: 72px; object-fit: cover; flex-shrink: 0; background: var(--sunk); display: flex; align-items: center; justify-content: center; color: var(--muted); }
  footer { margin: 2px -8px 0; }
  .votes { display: inline-flex; align-items: center; }
  .votes button { padding: 0 6px !important; }
  .on { color: var(--accent) !important; font-weight: 600; }
  .down { color: var(--danger) !important; font-weight: 600; }
  .role { margin-left: 5px; font-size: 11px; font-weight: 600; font-family: var(--mono, monospace); }
  .role.admin { color: var(--danger, #b3261e); }
  .role.mod { color: var(--accent); }
</style>
