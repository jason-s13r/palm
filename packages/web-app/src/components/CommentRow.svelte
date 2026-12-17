<script lang="ts">
  import { acctOf, ago, count, type LCommentView } from "../lib/api.ts";
  import { markdown } from "../lib/sanitize.ts";
  import { tapToOpen } from "../lib/tap.ts";

  /** One comment out of its thread, as a profile or a vote list shows it. */
  let { view }: { view: LCommentView } = $props();
  const href = $derived(`/comment/${view.comment.id}`);
</script>

<article class="card comment" use:tapToOpen={href}>
  <p class="meta">
    <a href="/@{acctOf(view.creator)}">{view.creator.display_name || view.creator.name}</a> on
    <a href="/post/{view.post.id}">{view.post.name}</a> · <a href={href}>{ago(view.comment.published)}</a> · {count(view.counts.score)} points
  </p>
  <div class="content">{@html markdown(view.comment.content)}</div>
</article>

<style>
  .comment { padding: 10px var(--pad); }
  .meta { margin: 0 0 4px; }
  .content { font-size: 14px; display: -webkit-box; -webkit-line-clamp: 6; line-clamp: 6; -webkit-box-orient: vertical; overflow: hidden; }
  .content :global(p) { margin: 0.3em 0; }
</style>
