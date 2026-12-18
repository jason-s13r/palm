<script lang="ts">
  /** A profile's counts, each a link: posts, following, followers, and your own communities (only you see those). */
  import { count, lemmy, type MAccount } from "../lib/api.ts";
  import { auth } from "../lib/auth.svelte.ts";

  let { account, acct, current }: { account: MAccount; acct: string; current?: "followers" | "following" | undefined } = $props();
  const isMe = $derived(!!auth.current && account.id === auth.current.id);

  let joined = $state<number | null>(null);
  $effect(() => {
    joined = null;
    if (isMe) lemmy.site().then((s) => (joined = s.my_user?.follows.length ?? null), () => {});
  });
</script>

<div class="stats">
  <a href="/@{acct}"><strong>{count(account.statuses_count)}</strong><span>posts</span></a>
  <a href="/@{acct}/following" data-replace={current ? "" : undefined} aria-current={current === "following" ? "page" : undefined}><strong>{count(account.following_count)}</strong><span>following</span></a>
  <a href="/@{acct}/followers" data-replace={current ? "" : undefined} aria-current={current === "followers" ? "page" : undefined}><strong>{count(account.followers_count)}</strong><span>followers</span></a>
  {#if isMe && joined !== null}<a href="/communities" title="Only you see this"><strong>{count(joined)}</strong><span>communities</span></a>{/if}
</div>

<style>
  .stats { display: flex; gap: 6px; margin-top: 12px; }
  a { flex: 0 1 auto; min-width: 64px; display: flex; flex-direction: column; padding: 4px 10px 4px 0; color: var(--ink); line-height: 1.25; }
  a:hover { text-decoration: none; }
  a:hover span { color: var(--ink-2); }
  strong { font-family: var(--mono); font-size: 16px; }
  span { font-size: 12px; color: var(--muted); }
</style>
