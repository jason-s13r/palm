<script lang="ts">
  import StatusCard from "../components/StatusCard.svelte";
  import { mastodon, type MStatus } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { textOf } from "../lib/sanitize.ts";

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

{#if error}<div class="error">{error}</div>{/if}
{#if status}
  {#each ancestors as a (a.id)}<div class="ancestor"><StatusCard status={a} /></div>{/each}
  <StatusCard {status} detail />
  {#if auth.current}
    <form class="card reply" onsubmit={reply}>
      <label class="meta" for="reply">reply as {auth.current.acct}</label>
      <textarea id="reply" rows="3" bind:value={draft}></textarea>
      <div><button class="btn primary" disabled={sending || !draft.trim()}>Reply</button></div>
    </form>
  {:else}
    <div class="card reply"><span class="muted">Sign in to reply.</span> <button class="btn" onclick={() => beginSignIn()}>Sign in</button></div>
  {/if}
  {#each descendants as d (d.id)}<div class="reply-item" class:deep={d.in_reply_to_id !== status.id}><StatusCard status={d} /></div>{/each}
{:else if !error}
  <div class="empty">Loading…</div>
{/if}

<style>
  .ancestor { opacity: 0.85; }
  .reply { padding: var(--pad); display: flex; flex-direction: column; gap: 6px; }
  .reply textarea { width: 100%; border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 8px; }
  .reply-item { margin-left: 16px; }
  .reply-item.deep { margin-left: 32px; }
  @media (max-width: 760px) { .reply-item { margin-left: 8px; } .reply-item.deep { margin-left: 16px; } }
</style>
