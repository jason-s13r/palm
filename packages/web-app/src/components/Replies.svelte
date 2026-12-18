<script lang="ts" module>
  import type { MStatus } from "../lib/api.ts";

  export interface ReplyNode {
    status: MStatus;
    children: ReplyNode[];
  }

  /** A status's descendants as a tree, by what each replies to. */
  export function replyTree(rootId: string, all: MStatus[]): ReplyNode[] {
    // Direct messages belong in Chat, not in a thread.
    const descendants = all.filter((s) => s.visibility !== "direct");
    const byId = new Map<string, ReplyNode>(descendants.map((s) => [s.id, { status: s, children: [] }]));
    const roots: ReplyNode[] = [];
    for (const s of descendants) {
      const node = byId.get(s.id)!;
      const parent = s.in_reply_to_id && s.in_reply_to_id !== rootId ? byId.get(s.in_reply_to_id) : undefined;
      (parent ? parent.children : roots).push(node);
    }
    return roots;
  }
</script>

<script lang="ts">
  import HumanBadge from "./HumanBadge.svelte";
  import Editor from "./Editor.svelte";
  import { ago, count, mastodon, statusHref, VISIBILITY } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { sanitize } from "../lib/sanitize.ts";
  import Avatar from "./Avatar.svelte";
  import Icon from "./Icon.svelte";
  import Edited from "./Edited.svelte";
  import ItemMenu from "./ItemMenu.svelte";
  import Replies from "./Replies.svelte";

  /** openDepth: how many levels start open; deeper replies start collapsed. */
  let {
    nodes,
    opId,
    onreply,
    openDepth = Infinity,
  }: { nodes: ReplyNode[]; opId: string; onreply: (status: MStatus) => void; openDepth?: number } = $props();

  // Set by hand once tapped; until then, open or collapsed by depth.
  let folded = $state<Record<string, boolean>>({});
  /** Replies edited or deleted here, from their ⋯ menu. */
  let changed = $state<Record<string, MStatus>>({});
  const isFolded = (id: string) => folded[id] ?? openDepth <= 0;
  let replyingTo = $state<string | null>(null);
  let draft = $state("");
  let sending = $state(false);
  /** Each reply's favourite, boost and save, as changed here (the thread isn't reloaded). */
  type Marks = { favourited: boolean; favourites_count: number; reblogged: boolean; reblogs_count: number; bookmarked: boolean };
  let marks = $state<Record<string, Marks>>({});
  const marksOf = (s: MStatus): Marks =>
    marks[s.id] ?? { favourited: !!s.favourited, favourites_count: s.favourites_count, reblogged: !!s.reblogged, reblogs_count: s.reblogs_count, bookmarked: !!s.bookmarked };

  async function toggle(s: MStatus, kind: "favourite" | "reblog" | "bookmark") {
    if (!auth.current) return beginSignIn();
    const was = marksOf(s);
    const next = { ...was };
    if (kind === "favourite") (next.favourited = !was.favourited), (next.favourites_count += was.favourited ? -1 : 1);
    if (kind === "reblog") (next.reblogged = !was.reblogged), (next.reblogs_count += was.reblogged ? -1 : 1);
    if (kind === "bookmark") next.bookmarked = !was.bookmarked;
    marks[s.id] = next;
    try {
      const on = kind === "favourite" ? next.favourited : kind === "reblog" ? next.reblogged : next.bookmarked;
      const updated = await mastodon[kind](s.id, on);
      // A boost answers with the boost; the post it boosted carries the counts.
      const u = kind === "reblog" && updated.reblog ? updated.reblog : updated;
      marks[s.id] = { favourited: !!u.favourited, favourites_count: u.favourites_count, reblogged: !!u.reblogged, reblogs_count: u.reblogs_count, bookmarked: !!u.bookmarked };
    } catch {
      marks[s.id] = was;
    }
  }

  async function send(parent: MStatus) {
    if (!draft.trim()) return;
    sending = true;
    try {
      const mention = parent.account.acct === auth.current?.acct ? "" : `@${parent.account.acct} `;
      const posted = await mastodon.publish({ status: mention + draft.trim(), visibility: parent.visibility === "direct" ? "direct" : "public", in_reply_to_id: parent.id });
      draft = "";
      replyingTo = null;
      onreply(posted);
    } finally {
      sending = false;
    }
  }
</script>

{#each nodes as node (node.status.id)}
  {@const s = changed[node.status.id] ?? node.status}
  {@const m = marksOf(s)}
  <div class="reply">
    <div class="head meta">
      <button class="fold" aria-label={isFolded(s.id) ? "Expand thread" : "Collapse thread"} onclick={() => (folded[s.id] = !isFolded(s.id))}>[{isFolded(s.id) ? "+" : "−"}]</button>
      <Avatar src={s.account.avatar} name={s.account.display_name || s.account.username} size={20} />
      <a class="who" href="/@{s.account.acct}">{s.account.display_name || s.account.username}</a><HumanBadge url={s.account.url} />
      {#if s.account.id === opId}<span class="op">op</span>{/if}
      <span>@{s.account.acct} · {ago(s.created_at)}</span>{#if s.edited_at}<Edited id={s.id} at={s.edited_at} />{/if}
      {#if s.visibility !== "public" && VISIBILITY[s.visibility]}<span class="vis" title={VISIBILITY[s.visibility]!.label} role="img" aria-label={VISIBILITY[s.visibility]!.label}><Icon name={VISIBILITY[s.visibility]!.icon} size={12} /></span>{/if}
      {#if isFolded(s.id) && node.children.length}<span>· {node.children.length} replies hidden</span>{/if}
    </div>
    {#if !isFolded(s.id)}
      <div class="content">{@html sanitize(s.content)}</div>
      {#if s.media_attachments.length}
        <div class="pics">
          {#each s.media_attachments.filter((m) => m.type === "image") as m (m.id)}<a href={m.url} target="_blank" rel="noopener"><img src={m.preview_url ?? m.url} alt={m.description ?? ""} loading="lazy" /></a>{/each}
        </div>
      {/if}
      <div class="actions">
        <button aria-label="Reply, {s.replies_count}" aria-expanded={replyingTo === s.id} onclick={() => (auth.current ? (replyingTo = replyingTo === s.id ? null : s.id) : beginSignIn())}><Icon name="reply" size={15} />{count(s.replies_count)}</button>
        {#if s.visibility === "public" || s.visibility === "unlisted"}
          <button class:on={m.reblogged} aria-pressed={m.reblogged} aria-label="Boost" onclick={() => toggle(s, "reblog")}><Icon name="boost" size={15} />{count(m.reblogs_count)}</button>
        {/if}
        <button class:on={m.favourited} aria-pressed={m.favourited} aria-label="Favourite" onclick={() => toggle(s, "favourite")}><Icon name="heart" size={15} />{count(m.favourites_count)}</button>
        <button class:on={m.bookmarked} aria-pressed={m.bookmarked} aria-label="Save" onclick={() => toggle(s, "bookmark")}><Icon name="bookmark" size={15} /></button>
        <a href={statusHref(s)} aria-label="Link to this reply"><Icon name="link" size={15} /></a>
        {#if auth.current}<ItemMenu size={15} target={{ kind: "status", status: s }} onchange={(t) => t.kind === "status" && (changed[s.id] = t.status)} />{/if}
      </div>
      {#if replyingTo === s.id}
        <form class="form" onsubmit={(e) => (e.preventDefault(), send(s))}>
          <label class="sr" for="r{s.id}">Reply to {s.account.acct}</label>
          <Editor id="r{s.id}" autofocus bind:value={draft} />
          <div><button class="btn primary" disabled={sending || !draft.trim()}>Reply</button> <button type="button" class="btn quiet" onclick={() => (replyingTo = null)}>Cancel</button></div>
        </form>
      {/if}
      {#if node.children.length}
        <div class="children"><Replies nodes={node.children} {opId} {onreply} openDepth={openDepth - 1} /></div>
      {/if}
    {/if}
  </div>
{/each}

<style>
  .reply { padding-top: 10px; }
  .head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .fold { color: var(--muted); font-family: var(--mono); }
  .who { color: var(--ink); font-weight: 600; font-family: var(--font); }
  .op { color: var(--accent); font-weight: 600; }
  .content { margin-top: 4px; }
  .pics { display: flex; gap: 6px; margin-top: 6px; }
  .pics img { width: 120px; height: 90px; object-fit: cover; border-radius: var(--radius-sm); }
  .actions { margin-left: -8px; }
  .actions button, .actions a { min-height: 30px; }
  .on { color: var(--accent) !important; }
  .children { margin-left: 4px; padding-left: 12px; border-left: 2px solid var(--line); }
  .form { display: flex; flex-direction: column; gap: 6px; margin: 4px 0 8px; }
  .vis { display: inline-flex; align-self: center; }
</style>
