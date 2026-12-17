<script lang="ts">
  import Replies, { replyTree } from "../components/Replies.svelte";
  import StatusCard from "../components/StatusCard.svelte";
  import { mastodon, type MStatus } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { textOf } from "../lib/sanitize.ts";
  import { site } from "../lib/site.svelte.ts";

  let { id }: { id: string } = $props();

  let status = $state<MStatus | null>(null);
  let ancestors = $state<MStatus[]>([]);
  let descendants = $state<MStatus[]>([]);
  let error = $state("");
  let draft = $state("");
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
        status = s;
        ancestors = ctx.ancestors;
        descendants = ctx.descendants;
        // The page's address shows the real author, whatever link led here.
        const right = `/@${s.account.acct}/${s.id}`;
        if (location.pathname !== right) history.replaceState(null, "", right);
      },
      (e: unknown) => (error = e instanceof Error ? e.message : String(e)),
    );
  });

  const tree = $derived(status ? replyTree(status.id, descendants) : []);

  async function reply(e: SubmitEvent) {
    e.preventDefault();
    if (!status || !draft.trim()) return;
    sending = true;
    try {
      const mention = status.account.acct === auth.current?.acct ? "" : `@${status.account.acct} `;
      const posted = await mastodon.publish({ status: mention + draft.trim(), visibility: status.visibility === "direct" ? "direct" : "public", in_reply_to_id: status.id });
      descendants = [...descendants, posted];
      draft = "";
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
  {#each ancestors as a (a.id)}<div class="ancestor"><StatusCard status={a} /></div>{/each}
  <StatusCard {status} detail />
  <section class="card discussion">
    {#if auth.current}
      <form class="new" onsubmit={reply}>
        <label class="meta" for="reply">reply as {auth.current.acct}</label>
        <textarea id="reply" rows="3" bind:value={draft}></textarea>
        <div><button class="btn primary" disabled={sending || !draft.trim()}>Reply</button></div>
      </form>
    {:else}
      <p class="muted">Sign in to reply. <button class="btn" onclick={() => beginSignIn()}>Sign in</button></p>
    {/if}
    <div class="bar meta">{descendants.length} replies</div>
    <Replies nodes={tree} opId={status.account.id} onreply={(s) => (descendants = [...descendants, s])} />
  </section>
{:else}
  <div class="empty">Loading…</div>
{/if}

<style>
  .pad { padding: var(--pad) calc(var(--pad) + 4px); }
  .ancestor { opacity: 0.85; }
  .discussion { padding: var(--pad) calc(var(--pad) + 4px) calc(var(--pad) + 4px); }
  .new { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; }
  .new textarea { width: 100%; border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 8px; }
  .bar { padding: 6px 0; border-bottom: 1px solid var(--line-soft); }
</style>
