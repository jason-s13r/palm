<script lang="ts">
  import Editor from "../components/Editor.svelte";
  import Replies, { replyTree, type ReplyNode } from "../components/Replies.svelte";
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
  /** Which hidden groups are open, by "before:id" or "after:id" of the path post they sit beside. */
  let opened = $state<Record<string, boolean>>({});

  function show(s: MStatus, ctx: { ancestors: MStatus[]; descendants: MStatus[] }) {
        status = s;
        ancestors = ctx.ancestors.filter((a) => a.visibility !== "direct");
        descendants = ctx.descendants;
        others = [];
        opened = {};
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
  /**
   * Beside each post on the path, the replies its parent got before and after
   * it, each with its own replies, in the order they were posted.
   */
  const asides = $derived.by(() => {
    const path = status ? [...ancestors, status] : [];
    const byParent = new Map<string, MStatus[]>();
    for (const o of others) if (o.in_reply_to_id) byParent.set(o.in_reply_to_id, [...(byParent.get(o.in_reply_to_id) ?? []), o]);
    const nodeOf = (x: MStatus): ReplyNode => ({ status: x, children: (byParent.get(x.id) ?? []).sort(byTime).map(nodeOf) });
    const out = new Map<string, { before: ReplyNode[]; after: ReplyNode[] }>();
    for (let i = 1; i < path.length; i++) {
      const here = path[i]!;
      const siblings = (byParent.get(path[i - 1]!.id) ?? []).sort(byTime);
      out.set(here.id, {
        before: siblings.filter((x) => byTime(x, here) < 0).map(nodeOf),
        after: siblings.filter((x) => byTime(x, here) > 0).map(nodeOf),
      });
    }
    return out;
  });
  const byTime = (a: MStatus, b: MStatus) => Date.parse(a.created_at) - Date.parse(b.created_at) || Number(a.id) - Number(b.id);
  const sizeOf = (nodes: ReplyNode[]): number => nodes.reduce((n, x) => n + 1 + sizeOf(x.children), 0);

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
  {#each [...ancestors, status] as a, i (a.id)}
    {@const aside = asides.get(a.id)}
    {#if aside?.before.length}{@render hidden(`before:${a.id}`, aside.before, "earlier", true)}{/if}
    {#if i < ancestors.length}
      <div class="step"><StatusCard status={a} /></div>
    {:else}
      <div class:step-end={ancestors.length > 0}><StatusCard {status} detail /></div>
    {/if}
    {#if aside?.after.length && i < ancestors.length}{@render hidden(`after:${a.id}`, aside.after, "later", true)}{/if}
  {/each}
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
  {#if status && asides.get(status.id)?.after.length}{@render hidden(`after:${status.id}`, asides.get(status.id)!.after, "later", false)}{/if}
{:else}
  <div class="empty">Loading…</div>
{/if}

{#snippet hidden(key: string, nodes: ReplyNode[], when: string, onPath: boolean)}
  <!-- Replies off the path, where they fall in time: hidden until asked for. -->
  <div class="aside" class:step={onPath && !opened[key]}>
    <button class="others meta" aria-expanded={!!opened[key]} onclick={() => (opened[key] = !opened[key])}>
      {opened[key] ? "Hide" : "Show"} {sizeOf(nodes)} {when} {sizeOf(nodes) === 1 ? "reply" : "replies"}
    </button>
    {#if opened[key]}
      <div class="card discussion"><Replies {nodes} opId={(ancestors[0] ?? status)!.account.id} onreply={(s) => (others = [...others, s])} /></div>
    {/if}
  </div>
{/snippet}

<style>
  .pad { padding: var(--pad) calc(var(--pad) + 4px); }
  /* The path: a line across each gap, from one post on it to the next. */
  .step, .step-end { position: relative; }
  .step::after {
    content: ""; position: absolute; left: calc(var(--pad) + 18px); bottom: calc(-1 * var(--gap));
    width: 2px; height: var(--gap); background: var(--line);
  }
  .others { display: block; width: 100%; padding: 2px 0 2px calc(var(--pad) + 34px); background: none; border: 0; text-align: left; font: inherit; color: var(--accent); cursor: pointer; }
  .aside { display: flex; flex-direction: column; gap: 6px; }
  .aside.step::after { bottom: calc(-1 * var(--gap)); height: calc(100% + 2 * var(--gap)); }
  .discussion { padding: var(--pad) calc(var(--pad) + 4px) calc(var(--pad) + 4px); }
  .new { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; }
  .bar { padding: 6px 0; border-bottom: 1px solid var(--line-soft); }
  .open-box { display: block; width: 100%; text-align: left; padding: 10px 12px; border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--card, transparent); color: var(--muted); font: inherit; }
  .new .row { display: flex; gap: 8px; }
</style>
