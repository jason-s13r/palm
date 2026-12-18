<script lang="ts">
  /** A profile's header, shortened: for the pages under a profile (followers, vouches), so it's clear whose they are. */
  import type { MAccount } from "../lib/api.ts";
  import { site } from "../lib/site.svelte.ts";
  import Avatar from "./Avatar.svelte";
  import HumanBadge from "./HumanBadge.svelte";
  import ProfileStats from "./ProfileStats.svelte";

  let { owner, acct, current }: { owner: MAccount; acct: string; current?: "followers" | "following" | undefined } = $props();
</script>

<a class="banner" href="/@{acct}" aria-hidden="true" tabindex="-1" style:background-image={owner.header && !owner.header.endsWith("/header.png") ? `url(${owner.header})` : undefined}></a>
<div class="head">
  <a class="pic" href="/@{acct}"><Avatar src={owner.avatar} name={owner.display_name || owner.username} size={56} /></a>
  <a class="owner" href="/@{acct}">
    <strong>{owner.display_name || owner.username}<HumanBadge url={owner.url} size={18} /></strong>
    <span class="meta">@{owner.acct.includes("@") ? owner.acct : `${owner.acct}@${site.domain}`}</span>
  </a>
  <ProfileStats account={owner} {acct} {current} />
</div>

<style>
  .banner { display: block; height: 72px; background: var(--chip) center / cover; }
  .head { padding: 0 calc(var(--pad) + 4px) var(--pad); }
  .pic { display: block; margin-top: -30px; width: 64px; padding: 4px; background: var(--surface); border-radius: 24%; position: relative; }
  .owner { display: flex; flex-direction: column; margin-top: 6px; color: var(--ink); line-height: 1.3; }
  .owner strong { font-size: 18px; }
</style>
