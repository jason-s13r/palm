<script lang="ts">
  import { acctOf, ago, count, lemmy, type LPostView } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import Icon from "./Icon.svelte";

  let { view: given, showCommunity = true }: { view: LPostView; showCommunity?: boolean } = $props();
  // A vote or save replaces the view locally; a new view from the parent replaces it again.
  let local = $state<LPostView | null>(null);
  $effect(() => {
    void given;
    local = null;
  });
  const v = $derived(local ?? given);

  const p = $derived(v.post);
  const host = $derived(p.url ? new URL(p.url).host : null);

  async function vote(dir: 1 | -1) {
    if (!auth.current) return beginSignIn();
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
    const was = v;
    local = { ...v, saved: !v.saved };
    try {
      local = (await lemmy.savePost(p.id, !was.saved)).post_view;
    } catch {
      local = was;
    }
  }
</script>

<article class="card forum">
  <div class="votes mono">
    <button aria-label="Upvote" aria-pressed={v.my_vote === 1} class:on={v.my_vote === 1} onclick={() => vote(1)}><Icon name="up" size={16} /></button>
    <span class:on={v.my_vote === 1} class:down={v.my_vote === -1}>{count(v.counts.score)}</span>
    <button aria-label="Downvote" aria-pressed={v.my_vote === -1} class:down={v.my_vote === -1} onclick={() => vote(-1)}><Icon name="down" size={16} /></button>
  </div>
  <div class="main">
    <div class="where">
      <span class="tag-forum">FORUM</span>
      {#if showCommunity}<a class="community mono" href="/c/{acctOf(v.community)}">!{acctOf(v.community)}</a>{/if}
    </div>
    <h2><a href="/post/{p.id}">{p.name}</a>{#if host}<span class="meta host">({host})</span>{/if}</h2>
    <div class="actions">
      <a href="/@{acctOf(v.creator)}">{acctOf(v.creator)}</a>
      <span>· {ago(p.published)}</span>
      <a href="/post/{p.id}" class="strong">{count(v.counts.comments)} comments</a>
      <button class:on={v.saved} aria-pressed={v.saved} onclick={save}>{v.saved ? "saved" : "save"}</button>
    </div>
  </div>
  {#if p.thumbnail_url}
    <a class="thumb" href={p.url ?? `/post/${p.id}`} target={p.url ? "_blank" : undefined} rel="noopener"><img src={p.thumbnail_url} alt="" loading="lazy" /></a>
  {:else if p.url}
    <a class="thumb link" href={p.url} target="_blank" rel="noopener" aria-label="Open link"><Icon name="link" size={18} /></a>
  {/if}
</article>

<style>
  .forum { display: flex; }
  .votes { width: 44px; flex-shrink: 0; display: flex; flex-direction: column; align-items: center; padding-top: 6px; background: var(--sunk); font-size: 12px; font-weight: 600; }
  .votes button { width: 44px; height: 28px; display: flex; align-items: center; justify-content: center; color: var(--muted); }
  .on { color: var(--accent) !important; }
  .down { color: var(--danger) !important; }
  .main { flex: 1; min-width: 0; padding: 9px var(--pad) 4px; }
  .where { display: flex; align-items: center; gap: 6px; }
  .community { font-size: 12px; font-weight: 600; color: var(--forum); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  h2 { margin: 6px 0 0; font-size: calc(var(--text) + 1px); line-height: 1.3; font-weight: 600; }
  h2 a { color: var(--ink); }
  .host { margin-left: 6px; font-weight: 400; }
  .actions { margin-left: -8px; }
  .actions span { padding: 0 2px; display: inline-flex; align-items: center; }
  .strong { font-weight: 600; }
  .thumb { width: 72px; height: 72px; margin: var(--pad) var(--pad) var(--pad) 0; flex-shrink: 0; border: 1px solid var(--line); border-radius: var(--radius-sm); overflow: hidden; display: flex; align-items: center; justify-content: center; background: var(--sunk); color: var(--muted); }
  .thumb img { width: 100%; height: 100%; object-fit: cover; }
</style>
