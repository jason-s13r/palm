<script lang="ts">
  import { ago, count, mastodon, statusHref, type MStatus } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { sanitize } from "../lib/sanitize.ts";
  import Avatar from "./Avatar.svelte";
  import Icon from "./Icon.svelte";

  let { status: given, detail = false }: { status: MStatus; detail?: boolean } = $props();

  const boostedBy = $derived(given.reblog ? given.account : null);
  let local = $state<MStatus | null>(null);
  $effect(() => {
    void given;
    local = null;
  });
  const s = $derived(local ?? given.reblog ?? given);

  const images = $derived(s.media_attachments.filter((m) => m.type === "image" || m.type === "gifv"));
  const videos = $derived(s.media_attachments.filter((m) => m.type === "video" || m.type === "audio"));

  async function toggle(kind: "favourite" | "reblog" | "bookmark") {
    if (!auth.current) return beginSignIn();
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

<article class="card status">
  {#if boostedBy}
    <div class="boosted meta"><Icon name="boost" size={14} /> <a href="/@{boostedBy.acct}">{boostedBy.display_name || boostedBy.username}</a> boosted</div>
  {/if}
  <header>
    <a href="/@{s.account.acct}" class="who">
      <Avatar src={s.account.avatar} name={s.account.display_name || s.account.username} size={36} />
      <span class="names">
        <strong>{s.account.display_name || s.account.username}</strong>
        <span class="meta">@{s.account.acct}</span>
      </span>
    </a>
    <a class="meta when" href={statusHref(s)}>{ago(s.created_at)}</a>
  </header>

  <div class="body" class:detail>
    {#if s.spoiler_text}
      <details>
        <summary>{s.spoiler_text}</summary>
        <div class="content">{@html sanitize(s.content)}</div>
      </details>
    {:else}
      <div class="content">{@html sanitize(s.content)}</div>
    {/if}
  </div>

  {#if images.length}
    <div class="media" class:grid={images.length > 1}>
      {#each images.slice(0, 4) as m (m.id)}
        <a href={m.url} target="_blank" rel="noopener"><img src={m.preview_url ?? m.url} alt={m.description ?? ""} loading="lazy" /></a>
      {/each}
    </div>
  {/if}
  {#each videos as m (m.id)}
    <div class="media">
      <!-- svelte-ignore a11y_media_has_caption -->
      <video src={m.url} poster={m.preview_url ?? undefined} controls preload="none"></video>
    </div>
  {/each}
  {#if s.card && !images.length && !videos.length}
    <a class="link-card" href={s.card.url} target="_blank" rel="noopener">
      {#if s.card.image}<img src={s.card.image} alt="" loading="lazy" />{/if}
      <span><strong>{s.card.title}</strong><span class="meta">{s.card.provider_name || new URL(s.card.url).host}</span></span>
    </a>
  {/if}

  <footer class="actions">
    <a href={statusHref(s)} aria-label="Replies, {s.replies_count}"><Icon name="reply" size={16} />{count(s.replies_count)}</a>
    <button class:on={s.reblogged} aria-pressed={!!s.reblogged} aria-label="Boost" onclick={() => toggle("reblog")}><Icon name="boost" size={16} />{count(s.reblogs_count)}</button>
    <button class:on={s.favourited} aria-pressed={!!s.favourited} aria-label="Favourite" onclick={() => toggle("favourite")}><Icon name="heart" size={16} />{count(s.favourites_count)}</button>
    <button class:on={s.bookmarked} aria-pressed={!!s.bookmarked} aria-label="Save" onclick={() => toggle("bookmark")}><Icon name="bookmark" size={16} /></button>
  </footer>
</article>

<style>
  .status { padding: var(--pad) var(--pad) 2px; }
  .boosted { display: flex; align-items: center; gap: 6px; margin-bottom: 8px; }
  header { display: flex; align-items: center; gap: 10px; }
  .who { display: flex; align-items: center; gap: 10px; color: var(--ink); min-width: 0; flex: 1; }
  .who:hover { text-decoration: none; }
  .names { display: flex; flex-direction: column; line-height: 1.25; min-width: 0; }
  .names strong { font-size: 14px; font-weight: 600; }
  .names .meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .when { align-self: flex-start; }
  .body { margin-top: 8px; }
  .body.detail { font-size: calc(var(--text) + 2px); }
  details summary { cursor: pointer; font-weight: 600; }
  .media { margin: 10px calc(var(--pad) * -1) 0; display: block; }
  .media img, .media video { display: block; width: 100%; max-height: 640px; object-fit: cover; background: var(--sunk); }
  .media.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 2px; }
  .media.grid img { aspect-ratio: 1; height: 100%; }
  :global(:root[data-density="compact"]) .media { margin: 8px 0 0; max-width: var(--media-max); }
  .link-card { display: flex; gap: 10px; margin-top: 10px; border: 1px solid var(--line); border-radius: var(--radius-sm); overflow: hidden; color: var(--ink); }
  .link-card img { width: 88px; height: 88px; object-fit: cover; flex-shrink: 0; }
  .link-card > span { display: flex; flex-direction: column; justify-content: center; gap: 4px; padding: 8px 10px 8px 0; min-width: 0; font-size: 14px; }
  .link-card > span:only-child { padding-left: 10px; }
  footer { margin: 2px -8px 0; }
</style>
