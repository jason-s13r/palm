<script lang="ts">
  import { appendUnique } from "../lib/unique.ts";
  import { untrack } from "svelte";
  import CommentRow from "../components/CommentRow.svelte";
  import CommunityPostCard from "../components/CommunityPostCard.svelte";
  import { lemmy, type LCommentView, type LPostView } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";

  /** Posts and comments you voted on, and posts you hid, as Lemmy apps list them. */
  type Tab = "up" | "down" | "hidden";
  let tab = $state<Tab>("up");
  let posts = $state<LPostView[]>([]);
  let comments = $state<LCommentView[]>([]);
  let page = $state(1);
  let loading = $state(false);
  let done = $state(false);

  async function load(reset = false) {
    if (loading || !auth.current) return;
    loading = true;
    const at = reset ? 1 : page + 1;
    try {
      if (tab === "hidden") {
        const { posts: got } = await lemmy.posts({ type_: "All", sort: "New", page: at, show_hidden: true });
        posts = appendUnique(reset ? [] : posts, got.filter((v) => v.hidden), (v) => v.post.id);
        if (reset) comments = [];
        done = got.length < 20;
      } else {
        const score = tab === "up" ? 1 : -1;
        const [p, c] = await Promise.all([
          lemmy.posts({ type_: "All", sort: "New", page: at, ...(score > 0 ? { liked_only: true } : { disliked_only: true }) }),
          lemmy.votedComments(score, at),
        ]);
        posts = appendUnique(reset ? [] : posts, p.posts, (v) => v.post.id);
        comments = appendUnique(reset ? [] : comments, c.comments, (x) => x.comment.id);
        done = p.posts.length < 20 && c.comments.length < 20;
      }
      page = at;
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    void tab;
    void auth.current?.id;
    untrack(() => load(true));
  });

  async function unhide(v: LPostView) {
    await lemmy.hidePost(v.post.id, false).catch(() => undefined);
    posts = posts.filter((x) => x.post.id !== v.post.id);
  }
</script>

<svelte:head><title>Your votes</title></svelte:head>

{#if !auth.current}
  <div class="card pad"><p>Sign in to see your votes.</p><button class="btn primary" onclick={() => beginSignIn()}>Sign in</button></div>
{:else}
  <div class="chips">
    <button class="chip" aria-pressed={tab === "up"} onclick={() => (tab = "up")}>Upvoted</button>
    <button class="chip" aria-pressed={tab === "down"} onclick={() => (tab = "down")}>Downvoted</button>
    <button class="chip" aria-pressed={tab === "hidden"} onclick={() => (tab = "hidden")}>Hidden</button>
  </div>
  {#each posts as v (v.post.id)}
    <CommunityPostCard view={v} />
    {#if tab === "hidden"}<button class="btn quiet unhide" onclick={() => unhide(v)}>Unhide “{v.post.name}”</button>{/if}
  {/each}
  {#if comments.length}<h2>Comments</h2>{/if}
  {#each comments as c (c.comment.id)}<CommentRow view={c} />{/each}
  {#if !loading && !posts.length && !comments.length}<div class="empty">Nothing here yet.</div>{/if}
  {#if loading}<div class="empty">Loading…</div>{/if}
  {#if !done && !loading && (posts.length || comments.length)}<button class="btn quiet more" onclick={() => load()}>Load more</button>{/if}
{/if}

<style>
  .pad { padding: var(--pad) calc(var(--pad) + 4px); }
  h2 { margin: 8px 4px 0; font-size: 12px; font-weight: 600; letter-spacing: 0.5px; text-transform: uppercase; color: var(--muted); }
  .unhide { align-self: flex-start; }
  .more { align-self: center; }
</style>
