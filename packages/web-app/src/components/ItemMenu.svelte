<script lang="ts" module>
  import { lemmy as lemmyApi } from "../lib/api.ts";

  /** The communities the signed-in person moderates, asked once per account. */
  const moderating = new Map<string, Promise<Set<number>>>();
  export function moderatesFor(accountId: string): Promise<Set<number>> {
    let found = moderating.get(accountId);
    if (!found) {
      found = lemmyApi.moderates().then((ids) => new Set(ids), () => new Set<number>());
      moderating.set(accountId, found);
    }
    return found;
  }
</script>

<script lang="ts">
  import { acctOf, lemmy, mastodon, type LCommentView, type LPerson, type LPostView, type LVote, type MAccount, type MStatus } from "../lib/api.ts";
  import { auth } from "../lib/auth.svelte.ts";
  import Avatar from "./Avatar.svelte";
  import Icon from "./Icon.svelte";

  /**
   * The ⋯ on a post, comment or status: what's known about it (when, edits,
   * votes and who cast them, where it came from), what you can do to your own
   * (edit, delete), reporting someone else's, and moderation for the
   * community's moderators and this server's admins.
   */
  export type MenuTarget = { kind: "post"; view: LPostView } | { kind: "comment"; view: LCommentView } | { kind: "status"; status: MStatus };

  let { target, onchange, size = 16 }: { target: MenuTarget; onchange?: (next: MenuTarget) => void; size?: number } = $props();

  type Mode = "menu" | "votes" | "favourites" | "boosts" | "edit" | "report" | "ban" | "confirm-delete";
  let open = $state(false);
  let mode = $state<Mode>("menu");
  let busy = $state(false);
  let error = $state("");
  let note = $state("");
  let mod = $state(false);
  let votes = $state<LVote[] | null>(null);
  let people = $state<MAccount[] | null>(null);
  // Editing and reasons.
  let title = $state("");
  let text = $state("");
  let reason = $state("");

  const me = $derived(auth.current);
  const lemmyItem = $derived(target.kind === "status" ? null : target.view);
  const creator = $derived<LPerson | null>(lemmyItem ? lemmyItem.creator : null);
  const mine = $derived(
    !!me && (target.kind === "status" ? target.status.account.id === me.id : !!creator && creator.local && String(creator.id) === me.id),
  );
  const communityId = $derived(target.kind === "post" ? target.view.community.id : target.kind === "comment" ? (target.view.post.community_id ?? null) : null);
  const removed = $derived(target.kind === "post" ? !!target.view.post.removed : target.kind === "comment" ? target.view.comment.removed : false);
  const published = $derived(target.kind === "status" ? target.status.created_at : target.kind === "post" ? target.view.post.published : target.view.comment.published);
  const edited = $derived(target.kind === "status" ? target.status.edited_at : target.kind === "post" ? target.view.post.updated : target.view.comment.updated);
  const original = $derived(target.kind === "status" ? target.status.url ?? target.status.uri : target.kind === "post" ? target.view.post.ap_id : target.view.comment.ap_id);
  const local = $derived(!!original && new URL(original).host === location.host);
  const link = $derived(
    target.kind === "status" ? `${location.origin}/@${target.status.account.acct}/${target.status.id}` : target.kind === "post" ? `${location.origin}/post/${target.view.post.id}` : `${location.origin}/comment/${target.view.comment.id}`,
  );

  async function show() {
    open = true;
    mode = "menu";
    error = note = "";
    mod = !!me && (me.admin || (communityId !== null && (await moderatesFor(me.id)).has(communityId)));
  }
  const close = () => ((open = false), (mode = "menu"));

  const full = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

  async function run(task: () => Promise<unknown>, done: string, closeAfter = false) {
    busy = true;
    error = "";
    try {
      await task();
      note = done;
      mode = "menu";
      if (closeAfter) close();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      busy = false;
    }
  }

  async function showVotes() {
    if (!lemmyItem) return;
    mode = "votes";
    votes = null;
    await run(async () => (votes = await lemmy.votes(target.kind as "post" | "comment", target.kind === "post" ? target.view.post.id : (target as { view: LCommentView }).view.comment.id)), "");
    mode = "votes";
  }

  async function showPeople(which: "favourites" | "boosts") {
    if (target.kind !== "status") return;
    const id = target.status.id;
    mode = which;
    people = null;
    await run(async () => (people = await (which === "favourites" ? mastodon.favouritedBy(id) : mastodon.rebloggedBy(id))), "");
    mode = which;
  }

  async function startEdit() {
    error = "";
    if (target.kind === "post") {
      title = target.view.post.name;
      text = target.view.post.body ?? "";
    } else if (target.kind === "comment") text = target.view.comment.content;
    else {
      const id = target.status.id;
      busy = true;
      try {
        text = (await mastodon.statusSource(id)).text;
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
        return;
      } finally {
        busy = false;
      }
    }
    mode = "edit";
  }

  function saveEdit() {
    const t = target;
    return run(
      async () => {
        if (t.kind === "post") onchange?.({ kind: "post", view: (await lemmy.editPost({ post_id: t.view.post.id, name: title.trim(), body: text })).post_view });
        else if (t.kind === "comment") onchange?.({ kind: "comment", view: (await lemmy.editComment(t.view.comment.id, text)).comment_view });
        else onchange?.({ kind: "status", status: await mastodon.editStatus(t.status.id, text, t.status.spoiler_text) });
      },
      "Saved.",
      true,
    );
  }

  function remove() {
    const t = target;
    return run(
      async () => {
        if (t.kind === "status") {
          await mastodon.deleteStatus(t.status.id);
          onchange?.({ kind: "status", status: { ...t.status, content: "<p>[deleted]</p>", media_attachments: [], card: null } });
        } else if (t.kind === "post") {
          await lemmy.deleteItem("post", t.view.post.id, true);
          onchange?.({ kind: "post", view: { ...t.view, post: { ...t.view.post, deleted: true } } });
        } else {
          await lemmy.deleteItem("comment", t.view.comment.id, true);
          onchange?.({ kind: "comment", view: { ...t.view, comment: { ...t.view.comment, deleted: true } } });
        }
      },
      "Deleted.",
      true,
    );
  }

  function report() {
    const t = target;
    const why = reason.trim();
    return run(
      () =>
        t.kind === "status"
          ? mastodon.reportStatus(t.status.account.id, t.status.id, why)
          : lemmy.report(t.kind, t.kind === "post" ? t.view.post.id : t.view.comment.id, why),
      "Reported to this server's moderators.",
    ).then(() => (reason = ""));
  }

  function setRemoved(on: boolean) {
    const t = target;
    if (t.kind === "status") return;
    const why = reason.trim() || undefined;
    return run(
      async () => {
        if (t.kind === "post") {
          await lemmy.setRemoved("post", t.view.post.id, on, why);
          // palm removes by deleting (other servers are told), so the post goes from lists.
          onchange?.({ kind: "post", view: { ...t.view, post: { ...t.view.post, removed: on, deleted: on } } });
        } else {
          await lemmy.setRemoved("comment", t.view.comment.id, on, why);
          onchange?.({ kind: "comment", view: { ...t.view, comment: { ...t.view.comment, removed: on } } });
        }
      },
      on ? "Removed." : "Restored.",
      on,
    );
  }

  function lock(on: boolean) {
    if (target.kind !== "post") return;
    const id = target.view.post.id;
    return run(async () => onchange?.({ kind: "post", view: (await lemmy.lock(id, on)).post_view }), on ? "Locked: no new comments." : "Unlocked.");
  }

  function feature(on: boolean) {
    if (target.kind !== "post") return;
    const id = target.view.post.id;
    return run(async () => onchange?.({ kind: "post", view: (await lemmy.feature(id, on)).post_view }), on ? "Pinned in the community." : "Unpinned.");
  }

  function ban(site: boolean) {
    if (!creator) return;
    const person = creator;
    const why = reason.trim() || undefined;
    return run(
      () => (site ? lemmy.ban(person.id, true) : lemmy.banFromCommunity(communityId!, person.id, true, why)),
      site ? `@${acctOf(person)} is banned from this server.` : `@${acctOf(person)} is banned from the community.`,
    ).then(() => (reason = ""));
  }

  async function copy() {
    await navigator.clipboard?.writeText(link).catch(() => {});
    note = "Link copied.";
  }

  function keys(e: KeyboardEvent) {
    if (open && e.key === "Escape") close();
  }
</script>

<svelte:window onkeydown={keys} />

<button class="more" aria-label="More" aria-haspopup="dialog" aria-expanded={open} onclick={(e) => (e.stopPropagation(), show())}><Icon name="more" {size} /></button>

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="scrim" onclick={close}></div>
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
  <div class="sheet card" role="dialog" aria-modal="true" aria-label="About this {target.kind === 'status' ? 'post' : target.kind}" tabindex="-1" onclick={(e) => e.stopPropagation()}>
    <header>
      {#if mode !== "menu"}<button class="icon" aria-label="Back" onclick={() => ((mode = "menu"), (error = ""))}><Icon name="back" size={18} /></button>{/if}
      <strong>{mode === "votes" ? "Votes" : mode === "favourites" ? "Favourited by" : mode === "boosts" ? "Boosted by" : mode === "edit" ? "Edit" : mode === "report" ? "Report" : mode === "ban" ? "Ban" : mode === "confirm-delete" ? "Delete?" : target.kind === "comment" ? "Comment" : "Post"}</strong>
      <button class="icon" aria-label="Close" onclick={close}><Icon name="close" size={18} /></button>
    </header>
    {#if error}<p class="error">{error}</p>{/if}
    {#if note && mode === "menu"}<p class="note">{note}</p>{/if}

    {#if mode === "menu"}
      <dl>
        <div><dt>Posted</dt><dd>{full(published)}</dd></div>
        {#if edited}<div><dt>Edited</dt><dd>{full(edited)}</dd></div>{/if}
        {#if target.kind === "post"}
          <div><dt>Votes</dt><dd>▲ {target.view.counts.upvotes} · ▼ {target.view.counts.downvotes} · score {target.view.counts.score}</dd></div>
          <div><dt>Community</dt><dd><a href="/c/{acctOf(target.view.community)}">!{acctOf(target.view.community)}</a></dd></div>
          {#if target.view.post.locked || target.view.post.featured_community}<div><dt>State</dt><dd>{[target.view.post.locked && "locked", target.view.post.featured_community && "pinned"].filter(Boolean).join(", ")}</dd></div>{/if}
        {:else if target.kind === "comment"}
          <div><dt>Score</dt><dd>{target.view.counts.score} · {target.view.counts.child_count} {target.view.counts.child_count === 1 ? "reply" : "replies"}</dd></div>
          <div><dt>On</dt><dd><a href="/post/{target.view.post.id}">{target.view.post.name}</a></dd></div>
        {:else}
          <div><dt>Visibility</dt><dd>{target.status.visibility}</dd></div>
          {#if target.status.application?.name}<div><dt>Posted with</dt><dd>{target.status.application.name}</dd></div>{/if}
          {#if target.status.language}<div><dt>Language</dt><dd>{target.status.language}</dd></div>{/if}
        {/if}
        {#if removed}<div><dt>Moderation</dt><dd class="danger">removed by a moderator</dd></div>{/if}
      </dl>

      <div class="items">
        {#if target.kind === "status"}
          <button onclick={() => showPeople("favourites")}><Icon name="heart" size={16} />Favourited by <span class="meta">{target.status.favourites_count}</span></button>
          <button onclick={() => showPeople("boosts")}><Icon name="boost" size={16} />Boosted by <span class="meta">{target.status.reblogs_count}</span></button>
        {:else if mod}
          <button onclick={showVotes}><Icon name="up" size={16} />Who voted</button>
        {/if}
        <button onclick={copy}><Icon name="link" size={16} />Copy link</button>
        {#if original && !local}<a href={original} data-external target="_blank" rel="noopener"><Icon name="globe" size={16} />Open on {new URL(original).host}</a>{/if}

        {#if mine}
          <button onclick={startEdit} disabled={busy}><Icon name="edit" size={16} />Edit</button>
          <button class="danger" onclick={() => (mode = "confirm-delete")}><Icon name="trash" size={16} />Delete</button>
        {:else if me}
          <button onclick={() => ((mode = "report"), (reason = ""))}><Icon name="warn" size={16} />Report</button>
        {/if}

        {#if mod && lemmyItem}
          <p class="section">Moderation</p>
          {#if removed}
            <button onclick={() => setRemoved(false)} disabled={busy}><Icon name="eye" size={16} />Restore</button>
          {:else}
            <button class="danger" onclick={() => setRemoved(true)} disabled={busy}><Icon name="eyeoff" size={16} />Remove</button>
          {/if}
          {#if target.kind === "post"}
            <button onclick={() => lock(!target.view.post.locked)} disabled={busy}><Icon name="lock" size={16} />{target.view.post.locked ? "Unlock comments" : "Lock comments"}</button>
            <button onclick={() => feature(!target.view.post.featured_community)} disabled={busy}><Icon name="bookmark" size={16} />{target.view.post.featured_community ? "Unpin" : "Pin in community"}</button>
          {/if}
          {#if !mine && creator}<button class="danger" onclick={() => ((mode = "ban"), (reason = ""))}><Icon name="shield" size={16} />Ban @{acctOf(creator)}…</button>{/if}
        {/if}
      </div>
    {:else if mode === "votes"}
      {#if votes === null}
        <p class="meta pad">Loading…</p>
      {:else if !votes.length}
        <p class="meta pad">No votes palm knows of. Votes cast on other servers reach palm only when they're sent here.</p>
      {:else}
        <ul class="people">
          {#each votes as v (v.creator.actor_id)}
            <li>
              <span class="vote" class:down={v.score < 0}>{v.score > 0 ? "▲" : "▼"}</span>
              <Avatar src={v.creator.avatar} name={v.creator.name} size={28} />
              {#if v.creator.id}<a href="/@{acctOf(v.creator)}">{v.creator.display_name || v.creator.name}<span class="meta"> @{acctOf(v.creator)}</span></a>
              {:else}<a href={v.creator.actor_id} data-external>{v.creator.display_name || v.creator.name}</a>{/if}
            </li>
          {/each}
        </ul>
        <p class="meta pad">▲ {votes.filter((v) => v.score > 0).length} · ▼ {votes.filter((v) => v.score < 0).length} of those palm has heard</p>
      {/if}
    {:else if mode === "favourites" || mode === "boosts"}
      {#if people === null}
        <p class="meta pad">Loading…</p>
      {:else if !people.length}
        <p class="meta pad">Nobody palm knows of.</p>
      {:else}
        <ul class="people">
          {#each people as p (p.id)}
            <li><Avatar src={p.avatar} name={p.display_name || p.username} size={28} /><a href="/@{p.acct}">{p.display_name || p.username}<span class="meta"> @{p.acct}</span></a></li>
          {/each}
        </ul>
      {/if}
    {:else if mode === "edit"}
      <form class="form" onsubmit={(e) => (e.preventDefault(), saveEdit())}>
        {#if target.kind === "post"}<label>Title <input bind:value={title} required maxlength="200" /></label>{/if}
        <label>{target.kind === "post" ? "Body" : "Text"} <textarea bind:value={text} rows="8"></textarea></label>
        <div class="row"><button class="btn primary" disabled={busy || (target.kind === "post" ? !title.trim() : !text.trim())}>Save</button></div>
      </form>
    {:else if mode === "report"}
      <form class="form" onsubmit={(e) => (e.preventDefault(), report())}>
        <label>What's wrong with it? <textarea bind:value={reason} rows="3" required placeholder="Spam, harassment, breaks a rule…"></textarea></label>
        <p class="meta">This server's moderators see the report{local ? "" : `, and ${new URL(original!).host} is told too`}.</p>
        <div class="row"><button class="btn primary" disabled={busy || !reason.trim()}>Report</button></div>
      </form>
    {:else if mode === "ban" && creator}
      <form class="form" onsubmit={(e) => e.preventDefault()}>
        <label>Reason (optional) <input bind:value={reason} /></label>
        <div class="row">
          {#if communityId !== null}<button type="button" class="btn danger" disabled={busy} onclick={() => ban(false)}>Ban from the community</button>{/if}
          {#if me?.admin}<button type="button" class="btn danger" disabled={busy} onclick={() => ban(true)}>Ban from this server</button>{/if}
        </div>
      </form>
    {:else if mode === "confirm-delete"}
      <p class="pad">Delete this {target.kind === "comment" ? "comment" : "post"}? Other servers are told to delete their copies too.</p>
      <div class="row pad"><button class="btn danger" disabled={busy} onclick={remove}>Delete</button><button class="btn quiet" onclick={() => (mode = "menu")}>Cancel</button></div>
    {/if}
  </div>
{/if}

<style>
  .more { display: inline-flex; align-items: center; padding: 4px; margin-left: auto; color: var(--muted); background: none; border: 0; cursor: pointer; }
  .scrim { position: fixed; inset: 0; z-index: 60; background: rgb(0 0 0 / 0.35); }
  .sheet {
    position: fixed; z-index: 61; left: 50%; bottom: 0; transform: translateX(-50%);
    width: min(520px, 100%); max-height: 85dvh; overflow-y: auto; box-sizing: border-box;
    border-radius: 16px 16px 0 0; padding: 4px 0 calc(12px + env(safe-area-inset-bottom));
    text-align: left; cursor: auto;
  }
  @media (min-width: 700px) { .sheet { bottom: auto; top: 12vh; border-radius: 16px; } }
  header { display: flex; align-items: center; gap: 8px; padding: 8px var(--pad); position: sticky; top: 0; background: inherit; }
  header strong { flex: 1; font-size: 16px; }
  .icon { background: none; border: 0; padding: 4px; color: var(--ink-2); cursor: pointer; display: inline-flex; }
  dl { margin: 0; padding: 0 var(--pad) 6px; font-size: 14px; }
  dl div { display: flex; gap: 12px; padding: 4px 0; }
  dt { flex: 0 0 96px; color: var(--muted); }
  dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
  .items { display: flex; flex-direction: column; border-top: 1px solid var(--line-soft); padding-top: 4px; }
  .items > button, .items > a {
    display: flex; align-items: center; gap: 12px; padding: 11px var(--pad); background: none; border: 0;
    font: inherit; font-size: 15px; color: var(--ink); text-align: left; cursor: pointer;
  }
  .items > button:hover, .items > a:hover { background: var(--sunk); text-decoration: none; }
  .items .meta { margin-left: auto; }
  .danger { color: var(--danger, #b3261e) !important; }
  .section { margin: 8px 0 0; padding: 8px var(--pad) 2px; border-top: 1px solid var(--line-soft); font-size: 12px; font-weight: 600; letter-spacing: 0.5px; text-transform: uppercase; color: var(--muted); }
  .people { list-style: none; margin: 0; padding: 0; }
  .people li { display: flex; align-items: center; gap: 10px; padding: 7px var(--pad); border-top: 1px solid var(--line-soft); font-size: 14px; }
  .people a { color: var(--ink); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .vote { width: 14px; color: var(--accent); }
  .vote.down { color: var(--danger, #b3261e); }
  .form { display: flex; flex-direction: column; gap: 10px; padding: 4px var(--pad) 8px; }
  .form label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; color: var(--ink-2); }
  .form input, .form textarea { border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 8px 10px; background: var(--surface); color: var(--ink); font: inherit; font-size: 15px; }
  .row { display: flex; gap: 8px; flex-wrap: wrap; }
  .pad { padding: 4px var(--pad); margin: 0; }
  .note { margin: 0 var(--pad) 6px; padding: 6px 10px; border-radius: var(--radius-sm); background: var(--accent-soft); font-size: 14px; }
  .error { margin: 0 var(--pad) 6px; }
</style>
