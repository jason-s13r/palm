<script lang="ts" module>
  import type { MStatus } from "../lib/api.ts";

  export interface ReplyNode {
    status: MStatus;
    children: ReplyNode[];
  }

  /** A status's descendants as a tree, by what each replies to. */
  export function replyTree(rootId: string, descendants: MStatus[]): ReplyNode[] {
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
  import { ago, count, mastodon, statusHref } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { sanitize } from "../lib/sanitize.ts";
  import Avatar from "./Avatar.svelte";
  import Icon from "./Icon.svelte";
  import Replies from "./Replies.svelte";

  let { nodes, opId, onreply }: { nodes: ReplyNode[]; opId: string; onreply: (status: MStatus) => void } = $props();

  let collapsed = $state<Record<string, boolean>>({});
  let replyingTo = $state<string | null>(null);
  let draft = $state("");
  let sending = $state(false);
  let favs = $state<Record<string, { on: boolean; n: number }>>({});

  const favOf = (s: MStatus) => favs[s.id] ?? { on: !!s.favourited, n: s.favourites_count };

  async function favourite(s: MStatus) {
    if (!auth.current) return beginSignIn();
    const was = favOf(s);
    favs[s.id] = { on: !was.on, n: was.n + (was.on ? -1 : 1) };
    try {
      const updated = await mastodon.favourite(s.id, !was.on);
      favs[s.id] = { on: !!updated.favourited, n: updated.favourites_count };
    } catch {
      favs[s.id] = was;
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
  {@const s = node.status}
  {@const fav = favOf(s)}
  <div class="reply">
    <div class="head meta">
      <button class="fold" aria-label={collapsed[s.id] ? "Expand thread" : "Collapse thread"} onclick={() => (collapsed[s.id] = !collapsed[s.id])}>[{collapsed[s.id] ? "+" : "−"}]</button>
      <Avatar src={s.account.avatar} name={s.account.display_name || s.account.username} size={20} />
      <a class="who" href="/@{s.account.acct}">{s.account.display_name || s.account.username}</a>
      {#if s.account.id === opId}<span class="op">op</span>{/if}
      <span>@{s.account.acct} · {ago(s.created_at)}</span>
      {#if collapsed[s.id] && node.children.length}<span>· {node.children.length} replies hidden</span>{/if}
    </div>
    {#if !collapsed[s.id]}
      <div class="content">{@html sanitize(s.content)}</div>
      {#if s.media_attachments.length}
        <div class="pics">
          {#each s.media_attachments.filter((m) => m.type === "image") as m (m.id)}<a href={m.url} target="_blank" rel="noopener"><img src={m.preview_url ?? m.url} alt={m.description ?? ""} loading="lazy" /></a>{/each}
        </div>
      {/if}
      <div class="actions">
        <button class:on={fav.on} aria-pressed={fav.on} aria-label="Favourite" onclick={() => favourite(s)}><Icon name="heart" size={14} />{count(fav.n)}</button>
        <button onclick={() => (auth.current ? (replyingTo = replyingTo === s.id ? null : s.id) : beginSignIn())}><Icon name="reply" size={14} />reply</button>
        <a href={statusHref(s)}>link</a>
      </div>
      {#if replyingTo === s.id}
        <form class="form" onsubmit={(e) => (e.preventDefault(), send(s))}>
          <label class="sr" for="r{s.id}">Reply to {s.account.acct}</label>
          <textarea id="r{s.id}" rows="3" bind:value={draft}></textarea>
          <div><button class="btn primary" disabled={sending || !draft.trim()}>Reply</button> <button type="button" class="btn quiet" onclick={() => (replyingTo = null)}>Cancel</button></div>
        </form>
      {/if}
      {#if node.children.length}
        <div class="children"><Replies nodes={node.children} {opId} {onreply} /></div>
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
  .form textarea { width: 100%; border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 8px; }
</style>
