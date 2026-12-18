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

  type Sheet = "details" | "edit" | "report" | "ban" | "confirm-delete";
  let menu = $state<"more" | "mod" | null>(null);
  let menuAt = $state<{ top?: number; bottom?: number; right: number }>({ right: 8 });
  let sheet = $state<Sheet | null>(null);
  let button = $state<HTMLButtonElement>();
  let modButton = $state<HTMLButtonElement>();
  let busy = $state(false);
  let error = $state("");
  let note = $state("");
  let noteTimer: ReturnType<typeof setTimeout> | undefined;
  let mod = $state(false);
  let votes = $state<LVote[] | null>(null);
  let favourites = $state<MAccount[] | null>(null);
  let boosts = $state<MAccount[] | null>(null);
  // Editing and reasons.
  let title = $state("");
  let text = $state("");
  let reason = $state("");

  const me = $derived(auth.current);
  const lemmyItem = $derived(target.kind === "status" ? null : target.view);
  const creator = $derived<LPerson | null>(lemmyItem ? lemmyItem.creator : null);
  /** Whoever wrote it, by palm's account ID, for a ban. */
  const author = $derived(
    target.kind === "status" ? { id: Number(target.status.account.id), acct: target.status.account.acct } : creator ? { id: creator.id, acct: acctOf(creator) } : null,
  );
  const mine = $derived(
    !!me && (target.kind === "status" ? target.status.account.id === me.id : !!creator && creator.local && String(creator.id) === me.id),
  );
  const communityId = $derived(target.kind === "post" ? target.view.community.id : target.kind === "comment" ? (target.view.post.community_id ?? null) : null);
  const removed = $derived(target.kind === "post" ? !!target.view.post.removed : target.kind === "comment" ? target.view.comment.removed : false);
  const published = $derived(target.kind === "status" ? target.status.created_at : target.kind === "post" ? target.view.post.published : target.view.comment.published);
  const edited = $derived(target.kind === "status" ? target.status.edited_at : target.kind === "post" ? target.view.post.updated : target.view.comment.updated);
  const original = $derived(target.kind === "status" ? target.status.url ?? target.status.uri : target.kind === "post" ? target.view.post.ap_id : target.view.comment.ap_id);
  const local = $derived(!!original && new URL(original).host === location.host);

  // Whether this person moderates here: admins do, and moderators of the community (asked once per account).
  $effect(() => {
    const who = me;
    const id = communityId;
    if (!who) return void (mod = false);
    if (who.admin) return void (mod = true);
    // A status outside any community: its moderators are this server's admins.
    if (target.kind === "status") return void (mod = false);
    if (id === null) return void (mod = false);
    void moderatesFor(who.id).then((ids) => (mod = ids.has(id)));
  });

  function show(which: "more" | "mod") {
    if (menu === which) return void (menu = null);
    const r = (which === "mod" ? modButton : button)!.getBoundingClientRect();
    const below = window.innerHeight - r.bottom;
    const right = Math.max(8, window.innerWidth - r.right);
    menuAt = below < 320 && r.top > below ? { bottom: window.innerHeight - r.top + 4, right } : { top: r.bottom + 4, right };
    error = "";
    menu = which;
  }
  const closeMenu = () => (menu = null);
  const close = () => ((sheet = null), (menu = null), (error = ""));
  function openSheet(which: Sheet) {
    menu = null;
    error = "";
    sheet = which;
  }
  function flash(text: string) {
    note = text;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => (note = ""), 2500);
  }

  const full = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

  async function run(task: () => Promise<unknown>, done: string, closeAfter = true) {
    busy = true;
    error = "";
    try {
      await task();
      if (done) flash(done);
      if (closeAfter) close();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      // A failure from the dropdown shows in the sheet.
      if (!sheet) sheet = "details";
    } finally {
      busy = false;
    }
  }

  /** Details: votes for moderators (who and which way), favourites and boosts for statuses. */
  async function details() {
    openSheet("details");
    votes = favourites = boosts = null;
    const t = target;
    try {
      if (t.kind === "status") [favourites, boosts] = await Promise.all([mastodon.favouritedBy(t.status.id), mastodon.rebloggedBy(t.status.id)]);
      else if (mod) votes = await lemmy.votes(t.kind, t.kind === "post" ? t.view.post.id : t.view.comment.id);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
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
    openSheet("edit");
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
      "Reported.",
    ).then(() => (reason = ""));
  }

  function setRemoved(on: boolean) {
    const t = target;
    const why = reason.trim() || undefined;
    return run(
      async () => {
        if (t.kind === "status") {
          // palm's remove takes any post by its ID; like a post's, it deletes and tells other servers.
          await lemmy.setRemoved("post", Number(t.status.id), on, why);
          onchange?.({ kind: "status", status: { ...t.status, content: "<p>[deleted]</p>", media_attachments: [], card: null } });
        } else if (t.kind === "post") {
          await lemmy.setRemoved("post", t.view.post.id, on, why);
          // palm removes by deleting (other servers are told), so the post goes from lists.
          onchange?.({ kind: "post", view: { ...t.view, post: { ...t.view.post, removed: on, deleted: on } } });
        } else {
          await lemmy.setRemoved("comment", t.view.comment.id, on, why);
          onchange?.({ kind: "comment", view: { ...t.view, comment: { ...t.view.comment, removed: on } } });
        }
      },
      on ? "Removed." : "Restored.",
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
    if (!author) return;
    const person = author;
    const why = reason.trim() || undefined;
    return run(
      () => (site ? lemmy.ban(person.id, true) : lemmy.banFromCommunity(communityId!, person.id, true, why)),
      site ? `@${person.acct} is banned from this server.` : `@${person.acct} is banned from the community.`,
    ).then(() => (reason = ""));
  }

  function keys(e: KeyboardEvent) {
    if (e.key === "Escape" && (menu || sheet)) close();
  }
</script>

<svelte:window onkeydown={keys} onscroll={() => menu && closeMenu()} onresize={() => menu && closeMenu()} />

<span class="anchor">
  {#if mod}<button bind:this={modButton} class="more" aria-label="Moderate" title="Moderate" aria-haspopup="menu" aria-expanded={menu === "mod"} onclick={(e) => (e.stopPropagation(), show("mod"))}><Icon name="shield" {size} /></button>{/if}
  <button bind:this={button} class="more" aria-label="More" aria-haspopup="menu" aria-expanded={menu === "more"} onclick={(e) => (e.stopPropagation(), show("more"))}><Icon name="more" {size} /></button>
  {#if note}<span class="toast" role="status">{note}</span>{/if}
</span>

{#if menu === "more"}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="catch" onclick={(e) => (e.stopPropagation(), closeMenu())}></div>
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div class="dropdown" role="menu" tabindex="-1" style:top={menuAt.top != null ? `${menuAt.top}px` : null} style:bottom={menuAt.bottom != null ? `${menuAt.bottom}px` : null} style:right="{menuAt.right}px" onclick={(e) => e.stopPropagation()}>
    <button role="menuitem" onclick={details}><Icon name="info" size={16} />{target.kind === "status" ? "Details, favourites & boosts" : mod ? "Details & votes" : "Details"}</button>
    {#if original && !local}<a role="menuitem" href={original} data-external target="_blank" rel="noopener" onclick={closeMenu}><Icon name="globe" size={16} />Open on {new URL(original).host}</a>{/if}
    {#if mine}
      <hr />
      <button role="menuitem" onclick={startEdit} disabled={busy}><Icon name="edit" size={16} />Edit</button>
      <button role="menuitem" class="danger" onclick={() => openSheet("confirm-delete")}><Icon name="trash" size={16} />Delete</button>
    {:else if me}
      <hr />
      <button role="menuitem" onclick={() => ((reason = ""), openSheet("report"))}><Icon name="warn" size={16} />Report</button>
    {/if}
  </div>
{:else if menu === "mod" && mod}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="catch" onclick={(e) => (e.stopPropagation(), closeMenu())}></div>
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div class="dropdown" role="menu" tabindex="-1" style:top={menuAt.top != null ? `${menuAt.top}px` : null} style:bottom={menuAt.bottom != null ? `${menuAt.bottom}px` : null} style:right="{menuAt.right}px" onclick={(e) => e.stopPropagation()}>
      {#if removed}
        <button role="menuitem" onclick={() => setRemoved(false)} disabled={busy}><Icon name="eye" size={16} />Restore</button>
      {:else}
        <button role="menuitem" class="danger" onclick={() => setRemoved(true)} disabled={busy}><Icon name="eyeoff" size={16} />Remove</button>
      {/if}
      {#if target.kind === "post"}
        <button role="menuitem" onclick={() => lock(!target.view.post.locked)} disabled={busy}><Icon name="lock" size={16} />{target.view.post.locked ? "Unlock comments" : "Lock comments"}</button>
        <button role="menuitem" onclick={() => feature(!target.view.post.featured_community)} disabled={busy}><Icon name="bookmark" size={16} />{target.view.post.featured_community ? "Unpin" : "Pin in community"}</button>
      {/if}
      {#if !mine && author}<button role="menuitem" class="danger" onclick={() => ((reason = ""), openSheet("ban"))}><Icon name="users" size={16} />Ban @{author.acct}…</button>{/if}
  </div>
{/if}

{#if sheet}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="scrim" onclick={(e) => (e.stopPropagation(), close())}></div>
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
  <div class="sheet card" role="dialog" aria-modal="true" aria-label="About this {target.kind === 'status' ? 'post' : target.kind}" tabindex="-1" onclick={(e) => e.stopPropagation()}>
    <header>
      <strong>{sheet === "edit" ? "Edit" : sheet === "report" ? "Report" : sheet === "ban" ? `Ban @${author?.acct ?? ""}` : sheet === "confirm-delete" ? "Delete?" : target.kind === "comment" ? "Comment details" : "Post details"}</strong>
      <button class="icon" aria-label="Close" onclick={close}><Icon name="close" size={18} /></button>
    </header>
    {#if error}<p class="error">{error}</p>{/if}

    {#if sheet === "details"}
      <dl>
        <div><dt>Posted</dt><dd>{full(published)}</dd></div>
        {#if edited}<div><dt>Edited</dt><dd>{full(edited)}</dd></div>{/if}
        {#if target.kind === "post"}
          <div><dt>Votes</dt><dd>▲ {target.view.counts.upvotes} · ▼ {target.view.counts.downvotes} · score {target.view.counts.score}</dd></div>
          <div><dt>Comments</dt><dd>{target.view.counts.comments}</dd></div>
          <div><dt>Community</dt><dd><a href="/c/{acctOf(target.view.community)}" onclick={close}>!{acctOf(target.view.community)}</a></dd></div>
          {#if target.view.post.locked || target.view.post.featured_community}<div><dt>State</dt><dd>{[target.view.post.locked && "locked", target.view.post.featured_community && "pinned"].filter(Boolean).join(", ")}</dd></div>{/if}
        {:else if target.kind === "comment"}
          <div><dt>Score</dt><dd>{target.view.counts.score}</dd></div>
          <div><dt>Replies</dt><dd>{target.view.counts.child_count}</dd></div>
          <div><dt>On</dt><dd><a href="/post/{target.view.post.id}" onclick={close}>{target.view.post.name}</a></dd></div>
        {:else}
          <div><dt>Visibility</dt><dd>{target.status.visibility}</dd></div>
          <div><dt>Favourites</dt><dd>{target.status.favourites_count}</dd></div>
          <div><dt>Boosts</dt><dd>{target.status.reblogs_count}</dd></div>
          {#if target.status.application?.name}<div><dt>Posted with</dt><dd>{target.status.application.name}</dd></div>{/if}
          {#if target.status.language}<div><dt>Language</dt><dd>{target.status.language}</dd></div>{/if}
        {/if}
        {#if original}<div><dt>{local ? "Address" : "Original"}</dt><dd><a href={original} data-external target="_blank" rel="noopener">{original.replace(/^https?:\/\//, "")}</a></dd></div>{/if}
      </dl>

      {#if target.kind === "status"}
        {#each [["Favourited by", favourites], ["Boosted by", boosts]] as const as [label, list] (label)}
          <p class="section">{label}</p>
          {#if list === null}<p class="meta pad">Loading…</p>
          {:else if !list.length}<p class="meta pad">Nobody palm knows of.</p>
          {:else}
            <ul class="people">
              {#each list as p (p.id)}<li><Avatar src={p.avatar} name={p.display_name || p.username} size={28} /><a href="/@{p.acct}" onclick={close}>{p.display_name || p.username}<span class="meta"> @{p.acct}</span></a></li>{/each}
            </ul>
          {/if}
        {/each}
      {:else if mod}
        <p class="section">Who voted</p>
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
                {#if v.creator.id}<a href="/@{acctOf(v.creator)}" onclick={close}>{v.creator.display_name || v.creator.name}<span class="meta"> @{acctOf(v.creator)}</span></a>
                {:else}<a href={v.creator.actor_id} data-external>{v.creator.display_name || v.creator.name}</a>{/if}
              </li>
            {/each}
          </ul>
        {/if}
      {/if}
    {:else if sheet === "edit"}
      <form class="form" onsubmit={(e) => (e.preventDefault(), saveEdit())}>
        {#if target.kind === "post"}<label>Title <input bind:value={title} required maxlength="200" /></label>{/if}
        <label>{target.kind === "post" ? "Body" : "Text"} <textarea bind:value={text} rows="8"></textarea></label>
        <div class="row"><button class="btn primary" disabled={busy || (target.kind === "post" ? !title.trim() : !text.trim())}>Save</button><button type="button" class="btn quiet" onclick={close}>Cancel</button></div>
      </form>
    {:else if sheet === "report"}
      <form class="form" onsubmit={(e) => (e.preventDefault(), report())}>
        <label>What's wrong with it? <textarea bind:value={reason} rows="3" required placeholder="Spam, harassment, breaks a rule…"></textarea></label>
        <p class="meta">This server's moderators see the report{local || !original ? "" : `, and ${new URL(original).host} is told too`}.</p>
        <div class="row"><button class="btn primary" disabled={busy || !reason.trim()}>Report</button><button type="button" class="btn quiet" onclick={close}>Cancel</button></div>
      </form>
    {:else if sheet === "ban" && author}
      <form class="form" onsubmit={(e) => e.preventDefault()}>
        <label>Reason (optional) <input bind:value={reason} /></label>
        <div class="row">
          {#if communityId !== null}<button type="button" class="btn danger" disabled={busy} onclick={() => ban(false)}>Ban from the community</button>{/if}
          {#if me?.admin}<button type="button" class="btn danger" disabled={busy} onclick={() => ban(true)}>Ban from this server</button>{/if}
        </div>
      </form>
    {:else if sheet === "confirm-delete"}
      <p class="pad">Delete this {target.kind === "comment" ? "comment" : "post"}? Other servers are told to delete their copies too.</p>
      <div class="row pad"><button class="btn danger" disabled={busy} onclick={remove}>Delete</button><button class="btn quiet" onclick={close}>Cancel</button></div>
    {/if}
  </div>
{/if}

<style>
  .anchor { position: relative; display: inline-flex; margin-left: auto; }
  .more { display: inline-flex; align-items: center; padding: 4px; color: var(--muted); background: none; border: 0; cursor: pointer; }
  .toast { position: absolute; right: 0; bottom: calc(100% + 4px); white-space: nowrap; padding: 4px 8px; border-radius: 6px; background: var(--ink); color: var(--bg); font-family: var(--font); font-size: 12px; pointer-events: none; }
  .catch { position: fixed; inset: 0; z-index: 58; }
  .dropdown {
    position: fixed; z-index: 59; min-width: 210px; max-width: calc(100vw - 16px); padding: 4px 0;
    display: flex; flex-direction: column; background: var(--surface); border: 1px solid var(--line);
    border-radius: var(--radius-sm); box-shadow: 0 6px 24px rgb(0 0 0 / 0.15);
    font-family: var(--font); line-height: 1.3; text-align: left; cursor: auto;
  }
  .dropdown > button, .dropdown > a {
    display: flex; align-items: center; gap: 10px; padding: 9px 14px; background: none; border: 0;
    font: inherit; font-size: 14px; color: var(--ink); text-align: left; cursor: pointer; white-space: nowrap;
  }
  .dropdown > button:hover, .dropdown > a:hover { background: var(--sunk); text-decoration: none; }
  .dropdown hr { margin: 4px 0; border: 0; border-top: 1px solid var(--line-soft); }
  .scrim { position: fixed; inset: 0; z-index: 60; background: rgb(0 0 0 / 0.35); }
  .sheet {
    position: fixed; z-index: 61; left: 50%; bottom: 0; transform: translateX(-50%);
    width: min(520px, 100%); max-height: 85dvh; overflow-y: auto; box-sizing: border-box;
    border-radius: 16px 16px 0 0; padding: 4px 0 calc(12px + env(safe-area-inset-bottom));
    font-family: var(--font); font-size: 15px; line-height: 1.4; color: var(--ink); text-align: left; cursor: auto;
  }
  @media (min-width: 700px) { .sheet { bottom: auto; top: 12vh; border-radius: 16px; } }
  header { display: flex; align-items: center; gap: 8px; padding: 10px var(--pad); position: sticky; top: 0; background: inherit; }
  header strong { flex: 1; font-size: 17px; }
  .icon { background: none; border: 0; padding: 4px; color: var(--ink-2); cursor: pointer; display: inline-flex; }
  dl { margin: 0; padding: 0 var(--pad) 8px; font-size: 14px; }
  dl div { display: flex; gap: 12px; padding: 4px 0; }
  dt { flex: 0 0 96px; color: var(--muted); }
  dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
  .danger { color: var(--danger, #b3261e) !important; }
  .section { margin: 6px 0 0; padding: 10px var(--pad) 4px; border-top: 1px solid var(--line-soft); font-size: 12px; font-weight: 600; letter-spacing: 0.5px; text-transform: uppercase; color: var(--muted); }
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
  .error { margin: 0 var(--pad) 6px; }
</style>
