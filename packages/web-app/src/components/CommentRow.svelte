<script lang="ts">
  import Avatar from "./Avatar.svelte";
  import HumanBadge from "./HumanBadge.svelte";
  import Icon from "./Icon.svelte";
  import Share from "./Share.svelte";
  import Edited from "./Edited.svelte";
  import ItemMenu from "./ItemMenu.svelte";
  import { acctOf, ago, count, lemmy, type LCommentView } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { markdown } from "../lib/sanitize.ts";
  import { tapToOpen } from "../lib/tap.ts";

  /** One comment out of its thread, as a profile or a vote list shows it: laid out as a status card is. */
  let { view: given }: { view: LCommentView } = $props();
  let changed = $state<LCommentView | null>(null);
  $effect(() => {
    void given;
    changed = null;
  });
  const view = $derived(changed ?? given);
  const href = $derived(`/comment/${view.comment.id}`);
  const who = $derived(view.creator.display_name || view.creator.name);

  let mine = $state<{ my: number; score: number } | null>(null);
  const sc = $derived(mine ?? { my: view.my_vote ?? 0, score: view.counts.score });

  async function vote(dir: 1 | -1) {
    if (!auth.current) return beginSignIn();
    const was = sc;
    const my = was.my === dir ? 0 : dir;
    mine = { my, score: was.score - was.my + my };
    try {
      const { comment_view } = await lemmy.voteComment(view.comment.id, my);
      mine = { my: comment_view.my_vote ?? my, score: comment_view.counts.score };
    } catch {
      mine = was;
    }
  }
</script>

<article class="card comment" use:tapToOpen={href}>
  <header>
    <a href="/@{acctOf(view.creator)}" class="who">
      <Avatar src={view.creator.avatar} name={who} size={36} />
      <span class="names">
        <strong>{who}<HumanBadge url={view.creator.actor_id} />{#if view.creator_is_admin}<span class="role admin">admin</span>{/if}{#if view.creator_is_moderator}<span class="role mod">mod</span>{/if}</strong>
        <span class="meta">@{acctOf(view.creator)}</span>
      </span>
    </a>
    <span class="meta when"><a href={href}>{ago(view.comment.published)}</a>{#if view.comment.updated}<Edited id={view.comment.id} at={view.comment.updated} />{/if}</span>
  </header>
  <a class="meta on" href="/post/{view.post.id}"><Icon name="reply" size={12} /> on <span class="title">{view.post.name}</span></a>
  <div class="content">{@html markdown(view.comment.content)}</div>
  <footer class="actions">
    <span class="votes">
      <button class:on={sc.my === 1} aria-pressed={sc.my === 1} aria-label="Upvote" onclick={() => vote(1)}><Icon name="up" size={16} /></button>
      <span class:on={sc.my === 1} class:down={sc.my === -1} aria-label="{sc.score} points">{count(sc.score)}</span>
      <button class:down={sc.my === -1} aria-pressed={sc.my === -1} aria-label="Downvote" onclick={() => vote(-1)}><Icon name="down" size={16} /></button>
    </span>
    <a href={href} aria-label="Replies, {view.counts.child_count}"><Icon name="comments" size={16} />{count(view.counts.child_count)}</a>
    <Share url={href} />
    {#if auth.current}<ItemMenu target={{ kind: "comment", view }} onchange={(t) => t.kind === "comment" && (changed = t.view)} />{/if}
  </footer>
</article>

<style>
  .comment { padding: var(--pad) var(--pad) 2px; }
  header { display: flex; align-items: center; gap: 10px; }
  .who { display: flex; align-items: center; gap: 10px; color: var(--ink); min-width: 0; flex: 1; }
  .who:hover { text-decoration: none; }
  .names { display: flex; flex-direction: column; line-height: 1.25; min-width: 0; }
  .names strong { font-size: 14px; font-weight: 600; }
  .names .meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .when { align-self: flex-start; }
  .when > a { color: inherit; }
  .on { display: flex; align-items: center; gap: 4px; margin-top: 6px; min-width: 0; }
  .on .title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
  .content { margin-top: 8px; display: -webkit-box; -webkit-line-clamp: 8; line-clamp: 8; -webkit-box-orient: vertical; overflow: hidden; }
  .content :global(p) { margin: 0.3em 0; }
  .role { margin-left: 5px; font-size: 11px; font-weight: 600; font-family: var(--mono, monospace); }
  .role.admin { color: var(--danger, #b3261e); }
  .role.mod { color: var(--accent); }
</style>
