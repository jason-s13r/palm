<script lang="ts" module>
  import type { LCommentView } from "../lib/api.ts";

  export interface Node {
    view: LCommentView;
    children: Node[];
  }

  /** Lemmy's comment paths ("0.12.34") as a tree, in the order given. */
  export function tree(list: LCommentView[]): Node[] {
    const byId = new Map<number, Node>();
    const roots: Node[] = [];
    for (const view of list) byId.set(view.comment.id, { view, children: [] });
    for (const view of list) {
      const ids = view.comment.path.split(".").map(Number);
      const parent = ids.length > 2 ? byId.get(ids[ids.length - 2]!) : undefined;
      (parent ? parent.children : roots).push(byId.get(view.comment.id)!);
    }
    return roots;
  }
</script>

<script lang="ts">
  import HumanBadge from "./HumanBadge.svelte";
  import Editor from "./Editor.svelte";
  import { acctOf, ago, count, lemmy } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { markdown } from "../lib/sanitize.ts";
  import Avatar from "./Avatar.svelte";
  import Icon from "./Icon.svelte";
  import Edited from "./Edited.svelte";
  import ItemMenu from "./ItemMenu.svelte";
  import Comments from "./Comments.svelte";

  let { nodes, postId, opId, highlight, onreply }: { nodes: Node[]; postId: number; opId: number; highlight?: number | undefined; onreply: (view: LCommentView) => void } = $props();

  let collapsed = $state<Record<number, boolean>>({});
  let replyingTo = $state<number | null>(null);
  let draft = $state("");
  let sending = $state(false);
  let votes = $state<Record<number, { my: number; score: number }>>({});

  const scoreOf = (v: LCommentView) => votes[v.comment.id] ?? { my: v.my_vote ?? 0, score: v.counts.score };

  async function vote(v: LCommentView, dir: 1 | -1) {
    if (!auth.current) return beginSignIn();
    const was = scoreOf(v);
    const my = was.my === dir ? 0 : dir;
    votes[v.comment.id] = { my, score: was.score - was.my + my };
    try {
      const { comment_view } = await lemmy.voteComment(v.comment.id, my);
      votes[v.comment.id] = { my: comment_view.my_vote ?? my, score: comment_view.counts.score };
    } catch {
      votes[v.comment.id] = was;
    }
  }

  async function send(parent: LCommentView) {
    if (!draft.trim()) return;
    sending = true;
    try {
      const { comment_view } = await lemmy.reply(postId, draft.trim(), parent.comment.id);
      draft = "";
      replyingTo = null;
      onreply(comment_view);
    } finally {
      sending = false;
    }
  }
</script>

{#each nodes as node (node.view.comment.id)}
  {@const v = node.view}
  {@const sc = scoreOf(v)}
  <div class="comment" class:hl={highlight === v.comment.id} id="c{v.comment.id}">
    <div class="head meta">
      <button class="fold" aria-label={collapsed[v.comment.id] ? "Expand thread" : "Collapse thread"} onclick={() => (collapsed[v.comment.id] = !collapsed[v.comment.id])}>[{collapsed[v.comment.id] ? "+" : "−"}]</button>
      <Avatar src={v.creator.avatar} name={v.creator.name} size={20} />
      <a class="who" href="/@{acctOf(v.creator)}">{acctOf(v.creator)}</a><HumanBadge url={v.creator.actor_id} />
      {#if v.creator.id === opId}<span class="op">op</span>{/if}
      {#if v.creator_is_admin}<span class="role admin" title="An admin of {v.creator.actor_id ? new URL(v.creator.actor_id).host : 'this server'}">admin</span>{/if}
      {#if v.creator_is_moderator}<span class="role mod" title="Moderates this community">mod</span>{/if}
      <span>· {ago(v.comment.published)}</span>{#if v.comment.updated}<Edited id={v.comment.id} at={v.comment.updated} />{/if}
      {#if collapsed[v.comment.id] && node.children.length}<span>· {node.children.length} replies hidden</span>{/if}
    </div>
    {#if !collapsed[v.comment.id]}
      <div class="content">
        {#if v.comment.deleted}<p class="muted">[deleted]</p>{:else if v.comment.removed}<p class="muted">[removed]</p>{:else}{@html markdown(v.comment.content)}{/if}
      </div>
      <div class="actions">
        <span class="votes">
          <button class:on={sc.my === 1} aria-pressed={sc.my === 1} aria-label="Upvote" onclick={() => vote(v, 1)}><Icon name="up" size={15} /></button>
          <span class:on={sc.my === 1} class:down={sc.my === -1} aria-label="{sc.score} points">{count(sc.score)}</span>
          <button class:down={sc.my === -1} aria-pressed={sc.my === -1} aria-label="Downvote" onclick={() => vote(v, -1)}><Icon name="down" size={15} /></button>
        </span>
        <button aria-label="Reply" aria-expanded={replyingTo === v.comment.id} onclick={() => (auth.current ? (replyingTo = replyingTo === v.comment.id ? null : v.comment.id) : beginSignIn())}><Icon name="reply" size={15} /></button>
        <a href="/comment/{v.comment.id}" aria-label="Link to this comment"><Icon name="link" size={15} /></a>
        {#if auth.current}<ItemMenu size={15} target={{ kind: "comment", view: v }} onchange={(t) => t.kind === "comment" && Object.assign(v, t.view)} />{/if}
      </div>
      {#if replyingTo === v.comment.id}
        <form class="reply" onsubmit={(e) => (e.preventDefault(), send(v))}>
          <label class="sr" for="r{v.comment.id}">Reply to {v.creator.name}</label>
          <Editor id="r{v.comment.id}" markdown autofocus bind:value={draft} placeholder="Reply as {auth.current?.acct}" />
          <div><button class="btn primary" disabled={sending || !draft.trim()}>Reply</button> <button type="button" class="btn quiet" onclick={() => (replyingTo = null)}>Cancel</button></div>
        </form>
      {/if}
      {#if node.children.length}
        <div class="children">
          <Comments nodes={node.children} {postId} {opId} {highlight} {onreply} />
        </div>
      {/if}
    {/if}
  </div>
{/each}

<style>
  .comment { padding-top: 10px; }
  .comment.hl > .content { background: var(--accent-soft); border-radius: 4px; }
  .head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .fold { color: var(--muted); font-family: var(--mono); }
  .who { color: var(--ink); font-weight: 600; }
  .op { color: var(--community); font-weight: 600; }
  .role { font-weight: 600; }
  .role.admin { color: var(--danger, #b3261e); }
  .role.mod { color: var(--accent); }
  .content { margin: 4px 0 0; font-size: var(--text); }
  .actions { margin-left: -8px; }
  .actions button, .actions a { min-height: 30px; }
  .on { color: var(--accent) !important; }
  .down { color: var(--danger) !important; }
  .children { margin-left: 4px; padding-left: 12px; border-left: 2px solid var(--line); }
  .reply { display: flex; flex-direction: column; gap: 6px; margin: 4px 0 8px; }
</style>
