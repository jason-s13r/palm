<script lang="ts">
  import Editor from "../components/Editor.svelte";
  import Replies, { replyTree } from "../components/Replies.svelte";
  import StatusCard from "../components/StatusCard.svelte";
  import { directHref, lemmy, mastodon, type MStatus } from "../lib/api.ts";
  import { router } from "../lib/router.svelte.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { textOf } from "../lib/sanitize.ts";
  import { site } from "../lib/site.svelte.ts";

  let { id }: { id: string } = $props();

  let status = $state<MStatus | null>(null);
  let ancestors = $state<MStatus[]>([]);
  let descendants = $state<MStatus[]>([]);
  let error = $state("");
  let draft = $state("");
  /** The reply box, shown once asked for. */
  let writing = $state(false);
  let sending = $state(false);

  $effect(() => {
    const want = id;
    status = null;
    error = "";
    Promise.all([mastodon.status(want), mastodon.context(want).catch(() => ({ ancestors: [], descendants: [] }))]).then(
      ([s, ctx]) => {
        // Signed out, the app shows this server's own posts; others link to their home.
        if (!auth.current && s.account.acct.includes("@")) {
          error = "remote";
          status = s;
          return;
        }
        // A direct message opens as its conversation in Chat.
        if (s.visibility === "direct") {
          router.go(directHref(s, auth.current?.id), true);
          return;
        }
        // Part of a community's thread (a Lemmy post or comment): it opens as that thread.
        const root = ctx.ancestors[0] ?? s;
        if (/^<p><strong>[^<]+<\/strong><\/p>/.test(root.content)) {
          void communityThread(s).then((to) => (to ? router.go(to, true) : show(s, ctx)));
          return;
        }
        show(s, ctx);
      },
      (e: unknown) => (error = e instanceof Error ? e.message : String(e)),
    );
  });

  /** The thread page for a status in a community's thread, or null when it isn't one (a person community's are statuses). */
  async function communityThread(s: MStatus): Promise<string | null> {
    try {
      if (!s.in_reply_to_id) {
        const { post_view } = await lemmy.post(s.id);
        return post_view.community.id > 0 && post_view.community.id < 1_000_000_000 ? `/post/${s.id}` : null;
      }
      const { comment_view } = await lemmy.comment(s.id);
      const community = comment_view.post.community_id ?? 0;
      return community > 0 && community < 1_000_000_000 ? `/comment/${s.id}` : null;
    } catch {
      return null;
    }
  }

  // The rest of a thread when this is a reply in it: replies off the path from
  // its first post to this one, hidden until asked for.
  let others = $state<MStatus[]>([]);
  let showOthers = $state(false);

  function show(s: MStatus, ctx: { ancestors: MStatus[]; descendants: MStatus[] }) {
        status = s;
        ancestors = ctx.ancestors.filter((a) => a.visibility !== "direct");
        descendants = ctx.descendants;
        others = [];
        showOthers = false;
        const first = ancestors[0];
        if (first) {
          const shown = new Set([s.id, ...ancestors.map((a) => a.id), ...ctx.descendants.map((d) => d.id)]);
          void mastodon
            .context(first.id)
            .then((all) => status?.id === s.id && (others = all.descendants.filter((d) => !shown.has(d.id) && d.visibility !== "direct")))
            .catch(() => {});
        }
        // The page's address shows the real author, whatever link led here.
        const right = `/@${s.account.acct}/${s.id}`;
        if (location.pathname !== right) history.replaceState(null, "", right);
  }

  const tree = $derived(status ? replyTree(status.id, descendants) : []);
  const otherTree = $derived(ancestors[0] ? replyTree(ancestors[0].id, others) : []);

  async function reply(e: SubmitEvent) {
    e.preventDefault();
    if (!status || !draft.trim()) return;
    sending = true;
    try {
      const mention = status.account.acct === auth.current?.acct ? "" : `@${status.account.acct} `;
      const posted = await mastodon.publish({ status: mention + draft.trim(), visibility: status.visibility, in_reply_to_id: status.id });
      descendants = [...descendants, posted];
      draft = "";
      writing = false;
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      sending = false;
    }
  }
</script>

<svelte:head><title>{status ? `${status.account.display_name || status.account.username}: ${textOf(status.content).slice(0, 60)}` : "Post"}</title></svelte:head>

{#if error === "remote" && status}
  <div class="card pad">
    <p>This post is from {status.account.acct.split("@")[1]}. It's shown here to people signed in to {site.domain}.</p>
    <p><a href={status.url ?? status.uri} data-external>Open it on {status.account.acct.split("@")[1]}</a> · <button class="btn" onclick={() => beginSignIn()}>Sign in</button></p>
  </div>
{:else if error}
  <div class="error">{error}</div>
{:else if status}
  <!-- The path from the thread's first post to this one, joined by a line. -->
  {#each ancestors as a (a.id)}<div class="step"><StatusCard status={a} /></div>{/each}
  <div class:step-end={ancestors.length > 0}><StatusCard {status} detail /></div>
  <section class="card discussion">
    {#if auth.current}
      {#if writing || draft}
      <form class="new" onsubmit={reply}>
        <label class="meta" for="reply">reply as {auth.current.acct}</label>
        <Editor id="reply" autofocus bind:value={draft} placeholder="Write a reply" />
        <div class="row"><button class="btn primary" disabled={sending || !draft.trim()}>Reply</button><button type="button" class="btn quiet" onclick={() => ((writing = false), (draft = ""))}>Cancel</button></div>
      </form>
      {:else}
        <!-- The box opens when wanted, so the thread starts sooner. -->
        <button class="open-box" onclick={() => (writing = true)}>Write a reply…</button>
      {/if}
    {:else}
      <p class="muted">Sign in to reply. <button class="btn" onclick={() => beginSignIn()}>Sign in</button></p>
    {/if}
    <div class="bar meta">{descendants.length} replies</div>
    <Replies nodes={tree} opId={status.account.id} onreply={(s) => (descendants = [...descendants, s])} />
  </section>
  {#if others.length}
    <section class="card discussion">
      <button class="others meta" aria-expanded={showOthers} onclick={() => (showOthers = !showOthers)}>
        {showOthers ? "Hide" : "Show"} {others.length} other {others.length === 1 ? "reply" : "replies"} in this thread
      </button>
      {#if showOthers}
        <Replies nodes={otherTree} opId={ancestors[0]!.account.id} onreply={(s) => (others = [...others, s])} />
      {/if}
    </section>
  {/if}
{:else}
  <div class="empty">Loading…</div>
{/if}

<style>
  .pad { padding: var(--pad) calc(var(--pad) + 4px); }
  /* The path, as Twitter draws it: a line from under each avatar, across the gap, into the next. */
  .step, .step-end { position: relative; }
  .step :global(.card), .step-end :global(.card) { position: relative; }
  .step :global(.card)::before, .step-end :global(.card)::before {
    content: ""; position: absolute; left: calc(var(--pad) + 17px); width: 2px; background: var(--line);
  }
  .step :global(.card)::before { top: calc(var(--pad) + 42px); bottom: 0; }
  .step-end :global(.card)::before { top: 0; height: calc(var(--pad) - 4px); }
  .step::after {
    content: ""; position: absolute; left: calc(var(--pad) + 18px); bottom: calc(-1 * var(--gap));
    width: 2px; height: var(--gap); background: var(--line);
  }
  .others { display: block; width: 100%; padding: 4px 0; background: none; border: 0; text-align: left; font: inherit; color: var(--accent); cursor: pointer; }
  .discussion { padding: var(--pad) calc(var(--pad) + 4px) calc(var(--pad) + 4px); }
  .new { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; }
  .bar { padding: 6px 0; border-bottom: 1px solid var(--line-soft); }
  .open-box { display: block; width: 100%; text-align: left; padding: 10px 12px; border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--card, transparent); color: var(--muted); font: inherit; }
  .new .row { display: flex; gap: 8px; }
</style>
