<script lang="ts">
  import { untrack } from "svelte";
  import { ago, count, hostOf, lemmy, mastodon, statusHref, VISIBILITY, type LPostView, type MStatus } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { lightbox } from "../lib/lightbox.svelte.ts";
  import { router } from "../lib/router.svelte.ts";
  import { localStatus, resolveHref } from "../lib/remote.ts";
  import { tapToOpen } from "../lib/tap.ts";
  import { sanitize, textOf } from "../lib/sanitize.ts";
  import Avatar from "./Avatar.svelte";
  import CommunityPostCard from "./CommunityPostCard.svelte";
  import HumanBadge from "./HumanBadge.svelte";
  import Icon from "./Icon.svelte";
  import ReplyComposer from "./ReplyComposer.svelte";
  import Share from "./Share.svelte";
  import Poll from "./Poll.svelte";
  import Edited from "./Edited.svelte";
  import ItemMenu from "./ItemMenu.svelte";
  import { fromAttachment, lengthOf, player, videoSpot } from "../lib/player.svelte.ts";
  import { duration as clock } from "../lib/api.ts";

  /** origin: the other server this came from, read from its own public timeline. */
  let {
    status: given,
    detail = false,
    origin,
    onreplied,
  }: { status: MStatus; detail?: boolean; origin?: string | undefined; onreplied?: ((reply: MStatus) => void) | undefined } = $props();
  /** The reply box, open under this card. */
  let replying = $state(false);
  let repliedCount = $state(0);

  const boostedBy = $derived(given.reblog ? given.account : null);
  let local = $state<MStatus | null>(null);
  $effect(() => {
    void given;
    local = null;
  });
  const s = $derived(local ?? given.reblog ?? given);
  /** Direct messages show in Chat only. */
  const isDirect = $derived((given.reblog ?? given).visibility === "direct");
  const vis = $derived(VISIBILITY[s.visibility] ?? VISIBILITY.public!);

  // palm gives a community post to Mastodon apps as a status led by its bold
  // title; here it shows as the community post it is, community, votes and all.
  const href = $derived(origin && !local ? resolveHref(s.uri ?? s.url ?? "") : statusHref(s));
  const titled = $derived(!origin && !s.in_reply_to_id && /^<p><strong>[^<]+<\/strong><\/p>/.test(s.content));
  let communityPost = $state<LPostView | null>(null);
  // Until the community post arrives, a placeholder rather than the status, which would show and then change.
  let lookingUp = $state(false);
  $effect(() => {
    const id = s.id;
    communityPost = null;
    lookingUp = titled;
    if (!titled) return;
    untrack(() =>
      lemmy.post(id).then(
        (x) => ((communityPost = x.post_view), (lookingUp = false)),
        () => (lookingUp = false),
      ),
    );
  });

  // Sensitive pictures stay covered until tapped, as Mastodon's apps do.
  let revealed = $state(false);
  const hidden = $derived(s.sensitive && !revealed);
  const images = $derived(s.media_attachments.filter((m) => m.type === "image" || m.type === "gifv"));
  const videos = $derived(s.media_attachments.filter((m) => m.type === "video" || m.type === "audio"));
  // The first video goes in the queue from the actions row; each has its length on its still.
  let lengths = $state<Record<string, number>>({});
  $effect(() => {
    for (const m of videos) {
      if (m.type !== "video" || m.meta?.original?.duration) continue;
      void lengthOf(m.url).then((n) => n && (lengths = { ...lengths, [m.url]: n }));
    }
  });
  const lengthFor = (m: (typeof s.media_attachments)[number]) => m.meta?.original?.duration ?? lengths[m.url] ?? 0;
  const firstVideo = $derived(videos.find((m) => m.type === "video"));
  const queueItem = $derived(firstVideo ? { ...fromAttachment(firstVideo, s, href), duration: Math.round(lengthFor(firstVideo)) } : null);
  const inQueue = $derived(!!queueItem && player.queue.some((x) => x.id === queueItem.id));

  const view = (i: number) =>
    lightbox.open(images.map((m) => ({ src: m.url, alt: m.description, original: m.remote_url ?? m.url })), i);

  // Mentions and hashtags in the text open here, not on the other server.
  function contentClick(e: MouseEvent) {
    if (e.button !== 0 || e.metaKey || e.ctrlKey) return;
    const a = (e.target as Element | null)?.closest("a");
    if (!a) return;
    const href = a.getAttribute("href") ?? "";
    const mention = s.mentions?.find((m) => m.url === href);
    const tag = a.classList.contains("hashtag") ? (s.tags?.find((t) => t.url === href)?.name ?? a.textContent?.replace(/^#/, "")) : null;
    if (mention) router.go(`/@${mention.acct}`);
    else if (tag) router.go(`/tags/${encodeURIComponent(tag)}`);
    else return;
    e.preventDefault();
  }

  // Emoji reactions: shown when anyone reacted, and added from a small picker.
  const REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🎉", "🔥", "🙏"];
  let picking = $state(false);
  const reactions = $derived(s.pleroma?.emoji_reactions ?? []);
  async function react(emoji: string) {
    picking = false;
    if (!auth.current) return beginSignIn();
    if (origin && !local) {
      const here = await localStatus(s).catch(() => null);
      if (!here) return;
      local = here;
    }
    const was = { ...s };
    const mine = reactions.find((r) => r.name === emoji)?.me ?? false;
    const next = mine
      ? reactions.map((r) => (r.name === emoji ? { ...r, count: r.count - 1, me: false } : r)).filter((r) => r.count > 0)
      : reactions.some((r) => r.name === emoji)
        ? reactions.map((r) => (r.name === emoji ? { ...r, count: r.count + 1, me: true } : r))
        : [...reactions, { name: emoji, count: 1, me: true }];
    local = { ...s, pleroma: { ...s.pleroma, emoji_reactions: next } };
    try {
      local = await mastodon.react(s.id, emoji, !mine);
    } catch {
      local = was;
    }
  }

  async function toggle(kind: "favourite" | "reblog" | "bookmark") {
    if (!auth.current) return beginSignIn();
    // Another server's post palm doesn't hold yet: fetched in first.
    if (origin && !local) {
      const here = await localStatus(s).catch(() => null);
      if (!here) return;
      local = here;
    }
    const was = { ...s };
    const on = !(kind === "favourite" ? s.favourited : kind === "reblog" ? s.reblogged : s.bookmarked);
    if (kind === "favourite") local = { ...s, favourited: on, favourites_count: s.favourites_count + (on ? 1 : -1) };
    if (kind === "reblog") local = { ...s, reblogged: on, reblogs_count: s.reblogs_count + (on ? 1 : -1) };
    if (kind === "bookmark") local = { ...s, bookmarked: on };
    try {
      const updated = await mastodon[kind](s.id, on);
      local = updated.reblog && kind === "reblog" ? updated.reblog : updated;
    } catch {
      local = was;
    }
  }
</script>

{#if isDirect}
<!-- A direct message: shown in Chat, not here. -->
{:else if communityPost}
<CommunityPostCard view={communityPost} />
{:else if lookingUp}
<div class="card status pending" aria-busy="true" aria-label="Loading post">
  <div class="line wide"></div>
  <div class="line"></div>
  <div class="line short"></div>
</div>
{:else}
<article class="card status" class:gone={local?.content === "<p>[deleted]</p>"} use:tapToOpen={detail ? null : href}>
  {#if boostedBy}
    <div class="boosted meta"><Icon name="boost" size={14} /> <a href="/@{boostedBy.acct}">{boostedBy.display_name || boostedBy.username}</a> boosted</div>
  {/if}
  <header>
    <a href="/@{s.account.acct}" class="who">
      <Avatar src={s.account.avatar} name={s.account.display_name || s.account.username} size={36} />
      <span class="names">
        <strong>{s.account.display_name || s.account.username}<HumanBadge url={s.account.url} />{#each s.account.roles ?? [] as role (role.id)}<span class="role" class:admin={/admin|owner/i.test(role.name)}>{role.name.toLowerCase()}</span>{/each}</strong>
        <span class="meta">@{s.account.acct}</span>
      </span>
    </a>
    <span class="meta when"><span class="vis" title={vis.label} role="img" aria-label={vis.label}><Icon name={vis.icon} size={13} /></span><a href={href}>{ago(s.created_at)}</a>{#if s.edited_at}<Edited id={s.id} at={s.edited_at} />{/if}</span>
  </header>

  {#if s.in_reply_to_id && !detail}
    <a class="meta replying" href={href}><Icon name="reply" size={12} /> a reply</a>
  {/if}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="body" class:detail onclick={contentClick}>
    {#if s.spoiler_text}
      <details>
        <summary>{s.spoiler_text}</summary>
        <div class="content">{@html sanitize(s.content)}</div>
      </details>
    {:else}
      <div class="content">{@html sanitize(s.content)}</div>
    {/if}
  </div>
  {#if s.poll}<Poll poll={s.poll} mine={!!auth.current && s.account.id === auth.current.id} />{/if}

  {#if images.length}
    <div class="media" class:grid={images.length > 1} class:hidden>
      {#if hidden}
        <button class="cover" onclick={() => (revealed = true)}><strong>Sensitive</strong><span>Tap to show</span></button>
      {:else if s.sensitive}
        <button class="hide" onclick={() => (revealed = false)}>Hide</button>
      {/if}
      {#each images.slice(0, 4) as m, i (m.id)}
        <button class="pic" aria-label={m.description ? `View picture: ${m.description}` : "View picture"} onclick={() => view(i)}>
          <img src={m.preview_url ?? m.url} alt={m.description ?? ""} loading="lazy" />
          {#if i === 3 && images.length > 4}<span class="more">+{images.length - 4}</span>{/if}
          {#if m.description}<span class="alt" title={m.description}>ALT</span>{/if}
        </button>
      {/each}
    </div>
  {/if}
  {#each videos as m (m.id)}
    {#if m.type === "audio"}
      <div class="media"><audio src={m.url} controls preload="none"></audio></div>
    {:else}
      <!-- Videos play in palm's player, so they keep going while you browse and can be queued. -->
      {@const item = { ...fromAttachment(m, s, href), duration: Math.round(lengthFor(m)) }}
      <div class="media video" use:videoSpot>
        <button class="still" aria-label="Play video{m.description ? `: ${m.description}` : ""}" onclick={(e) => player.playHere(item, (e.currentTarget as HTMLElement).parentElement!)}>
          {#if m.preview_url}<img src={m.preview_url} alt={m.description ?? ""} loading="lazy" />{/if}
          <span class="play" aria-hidden="true"><Icon name="play" size={28} /></span>
          {#if lengthFor(m)}<span class="dur mono">{clock(lengthFor(m))}</span>{/if}
        </button>
      </div>
    {/if}
  {/each}
  {#if s.card && !images.length && !videos.length}
    <a class="link-card" href={s.card.url} target="_blank" rel="noopener">
      {#if s.card.image}<img src={s.card.image} alt="" loading="lazy" />{/if}
      <span><strong>{s.card.title}</strong><span class="meta">{s.card.provider_name || hostOf(s.card.url)}</span></span>
    </a>
  {/if}

  {#if reactions.length}
    <div class="reactions">
      {#each reactions as r (r.name)}
        <button class:me={r.me} aria-pressed={r.me} title={r.name} onclick={() => react(r.name)}>
          {#if r.url}<img src={r.url} alt=":{r.name}:" />{:else}{r.name}{/if}<span>{r.count}</span>
        </button>
      {/each}
    </div>
  {/if}
  <footer class="actions">
    {#if origin}
      <a href={href} aria-label="Replies, {s.replies_count}"><Icon name="reply" size={16} />{count(s.replies_count)}</a>
    {:else}
      <button aria-label="Reply ({s.replies_count} so far)" aria-expanded={replying} onclick={(e) => (e.stopPropagation(), auth.current ? (replying = !replying) : beginSignIn())}><Icon name="reply" size={16} />{count(s.replies_count + repliedCount)}</button>
    {/if}
    <button class:on={s.reblogged} aria-pressed={!!s.reblogged} aria-label="Boost" onclick={() => toggle("reblog")}><Icon name="boost" size={16} />{count(s.reblogs_count)}</button>
    <button class:on={s.favourited} aria-pressed={!!s.favourited} aria-label="Favourite" onclick={() => toggle("favourite")}><Icon name="heart" size={16} />{count(s.favourites_count)}</button>
    <span class="react-wrap">
      <button aria-label="React" aria-expanded={picking} onclick={() => (picking = !picking)}><Icon name="smile" size={16} /></button>
      {#if picking}
        <span class="picker" role="menu">
          {#each REACTIONS as e (e)}<button role="menuitem" onclick={() => react(e)}>{e}</button>{/each}
        </span>
      {/if}
    </span>
    <button class:on={s.bookmarked} aria-pressed={!!s.bookmarked} aria-label="Save" onclick={() => toggle("bookmark")}><Icon name="bookmark" size={16} /></button>
    {#if queueItem}<button class:on={inQueue} aria-pressed={inQueue} aria-label={inQueue ? "Remove from the queue" : "Add to the queue"} onclick={() => (inQueue ? player.remove(queueItem.id) : player.enqueue(queueItem))}><Icon name="queue" size={16} />{inQueue ? "queued" : "queue"}</button>{/if}
    <Share url={href} title={textOf(s.content).slice(0, 80)} />
    {#if !origin && auth.current}<ItemMenu target={{ kind: "status", status: s }} onchange={(t) => t.kind === "status" && (local = t.status)} />{/if}
  </footer>
  {#if replying}
    <ReplyComposer parent={s} oncancel={() => (replying = false)} onposted={(r) => ((replying = false), repliedCount++, onreplied?.(r))} />
  {/if}
</article>
{/if}

<style>
  .gone { display: none; }
  .reactions { display: flex; flex-wrap: wrap; gap: 4px; margin: 6px 0 0; }
  .reactions button { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--line); background: var(--surface); font-size: 14px; color: var(--ink); }
  .reactions button.me { border-color: var(--accent); background: var(--accent-soft); }
  .reactions span { font-size: 12px; color: var(--ink-2); }
  .reactions img { width: 18px; height: 18px; object-fit: contain; }
  .react-wrap { position: relative; display: inline-flex; }
  .picker { position: absolute; bottom: calc(100% + 4px); left: 50%; transform: translateX(-50%); display: flex; gap: 2px; padding: 4px; border-radius: 999px; background: var(--surface); border: 1px solid var(--line); box-shadow: 0 4px 16px rgb(0 0 0 / 0.15); z-index: 5; }
  .picker button { font-size: 20px; padding: 4px; line-height: 1; }
  .status { padding: var(--pad) var(--pad) 2px; }
  .boosted { display: flex; align-items: center; gap: 6px; margin-bottom: 8px; }
  header { display: flex; align-items: center; gap: 10px; }
  .who { display: flex; align-items: center; gap: 10px; color: var(--ink); min-width: 0; flex: 1; }
  .who:hover { text-decoration: none; }
  .names { display: flex; flex-direction: column; line-height: 1.25; min-width: 0; }
  .names strong { font-size: 14px; font-weight: 600; }
  .names .meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .when { align-self: flex-start; display: inline-flex; align-items: center; gap: 5px; }
  .when a { color: inherit; }
  .vis { display: inline-flex; opacity: 0.8; }
  .body { margin-top: 8px; }
  .replying { display: inline-flex; align-items: center; gap: 4px; margin-top: 6px; }
  .body.detail { font-size: calc(var(--text) + 2px); }
  details summary { cursor: pointer; font-weight: 600; }
  .media { margin: 10px calc(var(--pad) * -1) 0; display: block; }
  .media.video { position: relative; aspect-ratio: 16 / 9; background: #26272a; overflow: hidden; }
  .dur { position: absolute; right: 8px; bottom: 8px; background: rgb(0 0 0 / 0.8); color: #fff; font-size: 12px; padding: 1px 5px; border-radius: 4px; }
  .media.video .still { display: block; width: 100%; height: 100%; padding: 0; }
  .media.video img { width: 100%; height: 100%; max-height: none; }
  .media.video .play { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: #fff; filter: drop-shadow(0 1px 4px rgb(0 0 0 / 0.5)); }
  .media audio { width: 100%; }
  .media img { display: block; width: 100%; max-height: 640px; object-fit: cover; background: var(--sunk); }
  .media.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 2px; }
  .media.grid img { aspect-ratio: 1; height: 100%; }
  .pic { display: block; width: 100%; padding: 0; position: relative; cursor: zoom-in; }
  .media { position: relative; }
  .media.hidden img { filter: blur(28px) brightness(0.8); }
  .cover { position: absolute; inset: 0; z-index: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; color: #fff; font-size: 14px; text-shadow: 0 1px 3px rgb(0 0 0 / 0.6); }
  .hide { position: absolute; top: 8px; right: 8px; z-index: 1; padding: 2px 10px; border-radius: 12px; background: rgb(0 0 0 / 0.6); color: #fff; font-size: 13px; }
  .alt { position: absolute; left: 8px; bottom: 8px; padding: 1px 5px; border-radius: 4px; background: rgb(0 0 0 / 0.7); color: #fff; font-size: 11px; font-weight: 700; letter-spacing: 0.03em; }
  .more { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: rgb(0 0 0 / 0.45); color: #fff; font-size: 22px; font-weight: 600; }
  :global(:root[data-density="compact"]) .media { margin: 8px 0 0; max-width: var(--media-max); }
  .link-card { display: flex; gap: 10px; margin-top: 10px; border: 1px solid var(--line); border-radius: var(--radius-sm); overflow: hidden; color: var(--ink); }
  .link-card img { width: 88px; height: 88px; object-fit: cover; flex-shrink: 0; }
  .link-card > span { display: flex; flex-direction: column; justify-content: center; gap: 4px; padding: 8px 10px 8px 0; min-width: 0; font-size: 14px; }
  .link-card > span:only-child { padding-left: 10px; }
  footer { margin: 2px -8px 0; }
  .pending { display: flex; flex-direction: column; gap: 10px; min-height: 120px; }
  .pending .line { height: 14px; border-radius: 7px; background: var(--sunk); width: 70%; }
  .pending .line.wide { width: 90%; height: 18px; }
  .pending .line.short { width: 40%; }
  .role { margin-left: 5px; font-size: 11px; font-weight: 600; font-family: var(--mono, monospace); color: var(--accent); }
  .role.admin { color: var(--danger, #b3261e); }
</style>
