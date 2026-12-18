<script lang="ts">
  import HumanBadge from "../components/HumanBadge.svelte";
  import { appendUnique } from "../lib/unique.ts";
  import { untrack } from "svelte";
  import Avatar from "../components/Avatar.svelte";
  import StatusCard from "../components/StatusCard.svelte";
  import { ago, directHref, mastodon, statusHref, type MNotification } from "../lib/api.ts";
  import { alerts } from "../lib/alerts.svelte.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { textOf } from "../lib/sanitize.ts";

  let list = $state<MNotification[]>([]);
  let loading = $state(false);
  let done = $state(false);
  let error = $state("");

  const WORDS: Record<string, string> = {
    favourite: "favourited your post",
    reblog: "boosted your post",
    follow: "followed you",
    follow_request: "asked to follow you",
    poll: "A poll you took part in has ended",
    update: "edited a post",
    status: "posted",
    "admin.sign_up": "signed up",
    "admin.report": "filed a report",
  };

  async function load(reset = false) {
    if (loading || !auth.current) return;
    loading = true;
    try {
      const page = await mastodon.notifications(reset ? undefined : list.at(-1)?.id);
      list = appendUnique(reset ? [] : list, page, (n) => n.id);
      if (reset && page[0]) alerts.markSeen(page[0].id);
      done = !page.length;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    void auth.current?.id;
    untrack(() => load(true));
  });
</script>

<svelte:head><title>Notifications</title></svelte:head>

{#if !auth.current}
  <div class="card pad"><p>Sign in to see your notifications.</p><button class="btn primary" onclick={() => beginSignIn()}>Sign in</button></div>
{:else}
  <h1 class="title">Notifications</h1>
  {#each list as n (n.id)}
    {#if n.status?.visibility === "direct"}
      <!-- A direct message: a line that opens the conversation in Chat. -->
      <a class="card note dm" href={directHref(n.status, auth.current?.id)}>
        <Avatar src={n.account.avatar} name={n.account.display_name || n.account.username} size={32} />
        <div class="text">
          <strong>{n.account.display_name || n.account.username}</strong><HumanBadge url={n.account.url} />
          sent you a message
          <span class="meta">· {ago(n.created_at)}</span>
          <span class="excerpt muted">{textOf(n.status.content).replace(/^(@[\w.-]+(@[\w.-]+)?\s*)+/, "").slice(0, 140) || "a picture"}</span>
        </div>
      </a>
    {:else if n.type === "mention" && n.status}
      <StatusCard status={n.status} />
    {:else}
      <div class="card note">
        <Avatar src={n.account.avatar} name={n.account.display_name || n.account.username} size={32} />
        <div class="text">
          <a href="/@{n.account.acct}"><strong>{n.account.display_name || n.account.username}</strong><HumanBadge url={n.account.url} /></a>
          {WORDS[n.type] ?? n.type}
          <span class="meta">· {ago(n.created_at)}</span>
          {#if n.status}<a class="excerpt muted" href={statusHref(n.status)}>{textOf(n.status.content).slice(0, 140) || "a post"}</a>{/if}
        </div>
      </div>
    {/if}
  {/each}
  {#if error}<div class="error">{error}</div>{/if}
  {#if !loading && !list.length}<div class="empty">No notifications yet.</div>{/if}
  {#if list.length && !done}<button class="btn quiet more" disabled={loading} onclick={() => load()}>{loading ? "Loading…" : "Load more"}</button>{/if}
{/if}

<style>
  .pad { padding: var(--pad); }
  .title { margin: 0 0 4px; font-size: 20px; }
  .note { display: flex; gap: 10px; padding: var(--pad); align-items: flex-start; }
  a.dm { color: var(--ink); }
  a.dm:hover { text-decoration: none; background: var(--sunk); }
  a.dm .excerpt { display: block; }
  .text { min-width: 0; font-size: 14px; }
  .excerpt { display: block; margin-top: 4px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .more { align-self: center; }
</style>
