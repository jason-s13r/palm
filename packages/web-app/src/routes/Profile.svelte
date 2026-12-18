<script lang="ts">
  import ProfileStats from "../components/ProfileStats.svelte";
  import { homeAccount } from "../lib/remote.ts";
  import { appendUnique } from "../lib/unique.ts";
  import { untrack } from "svelte";
  import Avatar from "../components/Avatar.svelte";
  import HumanBadge from "../components/HumanBadge.svelte";
  import Icon from "../components/Icon.svelte";
  import StatusCard from "../components/StatusCard.svelte";
  import CommentRow from "../components/CommentRow.svelte";
  import { count, lemmy, mastodon, statusHref, type LCommentView, type MAccount, type MList, type MRelationship, type MStatus } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { sanitize } from "../lib/sanitize.ts";
  import { site } from "../lib/site.svelte.ts";
  import { vouches } from "../lib/vouches.svelte.ts";

  let { acct }: { acct: string } = $props();

  let account = $state<MAccount | null>(null);
  let rel = $state<MRelationship | null>(null);
  let statuses = $state<MStatus[]>([]);
  let tab = $state<"posts" | "media" | "comments">("posts");
  let comments = $state<LCommentView[]>([]);
  let commentPage = $state(1);
  /** Replies tab: Lemmy comments and Mastodon replies together, newest first. */
  let replies = $state<MStatus[]>([]);
  let repliesFrom = $state<string | undefined>(undefined);
  let commentsDone = $state(false);
  let repliesDone = $state(false);
  type Reply = { key: string; at: string; comment?: LCommentView; status?: MStatus };
  const replyItems = $derived.by((): Reply[] => {
    const seen = new Set(comments.map((c) => c.comment.ap_id).filter(Boolean));
    return [
      ...comments.map((c) => ({ key: `c${c.comment.id}`, at: c.comment.published, comment: c })),
      ...replies.filter((r) => !seen.has(r.uri ?? "")).map((r) => ({ key: `s${r.id}`, at: r.created_at, status: r })),
    ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  });
  let more = $state(false);
  let lists = $state<MList[]>([]);
  let error = $state("");
  let loading = $state(false);
  let done = $state(false);

  // "jason@1j.nz" is this server's own jason.
  const normal = $derived(acct.endsWith(`@${site.domain}`) ? acct.slice(0, -site.domain.length - 1) : acct);
  const isMe = $derived(!!auth.current && account?.id === auth.current.id);

  const remote = $derived(normal.includes("@"));

  $effect(() => {
    const want = normal;
    if (!auth.current && remote) return;
    account = null;
    rel = null;
    statuses = [];
    error = "";
    mastodon.lookup(want).then(
      (a) => {
        account = a;
        // Their own server knows their counts; palm only knows what it has met.
        if (want.includes("@"))
          homeAccount(want).then((h) => {
            if (h && account?.id === a.id) account = { ...account, followers_count: h.account.followers_count, following_count: h.account.following_count, statuses_count: Math.max(h.account.statuses_count, account.statuses_count) };
          });
        if (auth.current && auth.current.id !== a.id) mastodon.relationships(a.id).then((r) => (rel = r[0] ?? null), () => undefined);
      },
      (e: unknown) => (error = e instanceof Error && /not found|404/i.test(e.message) ? "There's no one by that name here." : String(e)),
    );
  });

  async function load(reset = false) {
    if (!account || loading) return;
    loading = true;
    try {
      if (tab === "comments") {
        // Lemmy comments and Mastodon replies: each source pages on its own.
        const id = account.id;
        const at = reset ? 1 : commentPage + 1;
        const [gotComments, gotStatuses] = await Promise.all([
          !reset && commentsDone ? Promise.resolve(null) : lemmy.personComments(account.acct, at).then((x) => x.comments, () => [] as LCommentView[]),
          !reset && repliesDone ? Promise.resolve(null) : mastodon.accountPostsAndReplies(id, reset ? undefined : repliesFrom).catch(() => [] as MStatus[]),
        ]);
        if (gotComments) {
          comments = appendUnique(reset ? [] : comments, gotComments, (c) => c.comment.id);
          commentPage = at;
          commentsDone = gotComments.length < 20;
        }
        if (gotStatuses) {
          replies = appendUnique(reset ? [] : replies, gotStatuses.filter((x) => x.in_reply_to_id), (x) => x.id);
          repliesFrom = gotStatuses.at(-1)?.id ?? repliesFrom;
          repliesDone = gotStatuses.length === 0;
        }
        done = commentsDone && repliesDone;
        return;
      }
      const max = reset ? undefined : statuses.at(-1)?.id;
      const page = await mastodon.accountStatuses(account.id, max, tab === "media");
      statuses = appendUnique(reset ? [] : statuses, page, (s) => s.id);
      done = page.length === 0;
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    void tab;
    if (account) untrack(() => load(true));
  });

  $effect(() => {
    if (auth.current) untrack(() => vouches.load());
  });

  const local = $derived(!!account && !account.acct.includes("@"));
  const vouched = $derived(!!account && vouches.has(account.url));
  let vouching = $state(false);

  async function vouch() {
    if (!auth.current) return beginSignIn();
    if (!account || vouching) return;
    vouching = true;
    try {
      if (vouched) await vouches.remove(account.url);
      else await vouches.add(account.url);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      vouching = false;
    }
  }

  async function setBlock(on: boolean) {
    if (!account) return;
    if (on && !confirm(`Block @${account.acct}? They stop following you, and you stop seeing each other's posts.`)) return;
    rel = await mastodon.block(account.id, on).catch(() => rel);
    more = false;
  }
  async function setMute(on: boolean) {
    if (!account) return;
    rel = await mastodon.mute(account.id, on).catch(() => rel);
    more = false;
  }
  async function openMore() {
    more = !more;
    if (more && !lists.length) lists = await mastodon.lists().catch(() => []);
  }
  async function addToList(l: MList) {
    if (!account) return;
    await mastodon.addToList(l.id, account.id).then(
      () => (error = ""),
      (e: unknown) => (error = e instanceof Error && /follow/i.test(e.message) ? "Lists hold people you follow: follow them first." : String(e)),
    );
    more = false;
  }

  async function follow() {
    if (!auth.current) return beginSignIn();
    if (!account) return;
    rel = rel?.following || rel?.requested ? await mastodon.unfollow(account.id) : await mastodon.follow(account.id);
  }
</script>

<svelte:head><title>{account ? `${account.display_name || account.username} (@${account.acct})` : "Profile"}</title></svelte:head>

{#if !auth.current && remote}
  <div class="card pad">
    <p>@{normal} is on {normal.split("@")[1]}. People from other servers show here once you're signed in to {site.domain}.</p>
    <p><a href="https://{normal.split("@")[1]}/@{normal.split("@")[0]}" data-external>Open their profile on {normal.split("@")[1]}</a></p>
  </div>
{:else if error}<div class="error">{error}</div>{/if}
{#if account}
  <section class="card profile">
    <div class="banner" style:background-image={account.header && !account.header.endsWith("/header.png") ? `url(${account.header})` : undefined}></div>
    <div class="info">
      <div class="pic"><Avatar src={account.avatar} name={account.display_name || account.username} size={84} /></div>
      <div class="buttons">
        {#if isMe}
          <a class="btn quiet" href="/settings/profile">Edit profile</a>
        {:else}
          {#if auth.current && !account.bot}
            <button
              class="btn quiet vouch"
              aria-pressed={vouched}
              disabled={vouching}
              onclick={vouch}
              aria-label={vouched ? "Vouching for them as human. Take it back" : "Vouch for them as human"}
              title={vouched ? "In your human.json as human. Tap to take it back." : "Vouch for them as human, in your human.json"}
            ><Icon name="human" size={20} /></button>
          {/if}
          <span class="more-wrap">
            <button class="btn quiet" aria-label="More actions" aria-expanded={more} onclick={openMore}>⋯</button>
            {#if more}
              <div class="more-menu" role="menu">
                <button role="menuitem" onclick={() => setMute(!rel?.muting)}>{rel?.muting ? "Unmute" : "Mute"}</button>
                <button role="menuitem" class="danger" onclick={() => setBlock(!rel?.blocking)}>{rel?.blocking ? "Unblock" : "Block"}</button>
                {#each lists as l (l.id)}<button role="menuitem" onclick={() => addToList(l)}>Add to “{l.title}”</button>{/each}
                <a role="menuitem" href="/lists">Lists…</a>
              </div>
            {/if}
          </span>
          <button class="btn {rel?.following || rel?.requested ? 'quiet' : 'primary'}" onclick={follow}>{rel?.following ? "Following" : rel?.requested ? "Requested" : rel?.followed_by ? "Follow back" : "Follow"}</button>
        {/if}
      </div>
      <h1>{account.display_name || account.username}<HumanBadge url={account.url} size={20} />{#each account.roles ?? [] as role (role.id)}<span class="role" class:admin={/admin|owner/i.test(role.name)} style:color={role.color || null}>{role.name.toLowerCase()}</span>{/each}</h1>
      <div class="meta">@{account.acct.includes("@") ? account.acct : `${account.acct}@${site.domain}`}{#if rel?.followed_by} · follows you{/if}{#if !account.bot}{" · "}<a href="/@{account.acct}/vouches" title="Who they vouch for as human, and who vouches for them">vouches</a>{/if}{#if local && !account.bot}{" · "}<a href="/@{account.username}/human.json" data-external title="Their human.json file">human.json</a>{/if}</div>
      {#if account.note}<div class="content note">{@html sanitize(account.note)}</div>{/if}
      {#if account.fields.length}
        <dl>
          {#each account.fields as f (f.name)}
            <div><dt>{f.name}</dt><dd class="content">{@html sanitize(f.value)}{#if f.verified_at}<span class="ok" title="Verified link"> ✓</span>{/if}</dd></div>
          {/each}
        </dl>
      {/if}
      <ProfileStats {account} acct={account.acct} />
    </div>
    <nav class="tabs" aria-label="Profile sections">
      <button aria-pressed={tab === "posts"} onclick={() => (tab = "posts")}>Posts</button>
      <button aria-pressed={tab === "media"} onclick={() => (tab = "media")}>Media</button>
      <button aria-pressed={tab === "comments"} onclick={() => (tab = "comments")}>Replies</button>
    </nav>
  </section>
  {#if tab === "comments"}
    {#each replyItems as r (r.key)}
      {#if r.comment}<CommentRow view={r.comment} />{:else if r.status}<StatusCard status={r.status} />{/if}
    {/each}
    {#if !loading && !replyItems.length}<div class="empty">No replies yet.</div>{/if}
    {#if replyItems.length && !done}<button class="btn quiet more" disabled={loading} onclick={() => load()}>{loading ? "Loading…" : "Load more"}</button>{/if}
  {:else if tab === "media"}
    <!-- Pixelfed's grid: the first picture of each post, square. -->
    <div class="grid">
      {#each statuses as s (s.id)}
        {@const m = s.media_attachments[0]}
        {#if m}
          <a class="tile" href={statusHref(s)} aria-label={m.description || "Photo"}>
            {#if m.type === "image" || m.type === "gifv"}<img src={m.preview_url ?? m.url} alt={m.description ?? ""} loading="lazy" class:blur={s.sensitive} />{:else}<span class="vid">▶</span>{/if}
            {#if s.media_attachments.length > 1}<span class="several" aria-hidden="true">❐</span>{/if}
          </a>
        {/if}
      {/each}
    </div>
  {:else}
    {#each statuses as s (s.id)}<StatusCard status={s} />{/each}
  {/if}
  {#if tab !== "comments" && !loading && !statuses.length}<div class="empty">No posts yet.</div>{/if}
  {#if tab !== "comments" && statuses.length && !done}<button class="btn quiet more" disabled={loading} onclick={() => load()}>{loading ? "Loading…" : "Load more"}</button>{/if}
{:else if !error}
  <div class="empty">Loading…</div>
{/if}

<style>
  .pad { padding: var(--pad) calc(var(--pad) + 4px); }
  .banner { height: 120px; background: var(--chip) center / cover; }
  .info { padding: 0 var(--pad) var(--pad); }
  .pic { margin-top: -42px; width: 92px; padding: 4px; background: var(--surface); border-radius: 24%; position: relative; }
  .buttons { float: right; margin-top: -36px; display: flex; gap: 6px; }
  .vouch { padding: 0 10px; }
  .more-wrap { position: relative; }
  .more-menu { position: absolute; right: 0; top: calc(100% + 4px); z-index: 20; min-width: 200px; background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-sm); box-shadow: 0 6px 24px rgb(0 0 0 / 0.15); display: flex; flex-direction: column; padding: 4px 0; }
  .more-menu > * { text-align: left; padding: 10px 14px; font-size: 14px; color: var(--ink); }
  .more-menu .danger { color: var(--danger); }
  .vouch[aria-pressed="true"] { background: var(--accent); color: var(--accent-ink); border-color: var(--accent); }
  h1 { margin: 8px 0 0; font-size: 22px; }
  .note { margin-top: 10px; }
  dl { margin: 12px 0 0; border: 1px solid var(--line); border-radius: var(--radius-sm); font-size: 14px; }
  dl div { display: flex; gap: 12px; padding: 8px 12px; border-top: 1px solid var(--line-soft); }
  dl div:first-child { border-top: 0; }
  dt { width: 96px; flex-shrink: 0; color: var(--muted); }
  dd { margin: 0; min-width: 0; }
  .ok { color: var(--accent); }
  .tabs { display: grid; grid-template-columns: 1fr 1fr 1fr; border-top: 1px solid var(--line); }
  .tabs button { min-height: 44px; font-size: 14px; color: var(--muted); }
  .tabs button[aria-pressed="true"] { color: var(--ink); font-weight: 600; box-shadow: inset 0 -2px 0 var(--ink); }
  .more { align-self: center; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3px; }
  .tile { position: relative; aspect-ratio: 1; background: var(--sunk); overflow: hidden; display: flex; align-items: center; justify-content: center; }
  .tile img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .tile img.blur { filter: blur(16px); }
  .vid { font-size: 28px; color: var(--muted); }
  .several { position: absolute; top: 6px; right: 8px; color: #fff; text-shadow: 0 1px 3px rgb(0 0 0 / 0.6); }
  h1 .role { margin-left: 8px; font-size: 13px; font-weight: 600; font-family: var(--mono, monospace); vertical-align: middle; color: var(--accent); }
  h1 .role.admin { color: var(--danger, #b3261e); }
</style>
