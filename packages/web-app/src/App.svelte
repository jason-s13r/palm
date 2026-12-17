<script lang="ts">
  import Avatar from "./components/Avatar.svelte";
  import Icon from "./components/Icon.svelte";
  import PlayerHost from "./components/PlayerHost.svelte";
  import { lemmy, acctOf, type LCommunityView } from "./lib/api.ts";
  import { auth, beginSignIn } from "./lib/auth.svelte.ts";
  import { prefs } from "./lib/prefs.svelte.ts";
  import { router } from "./lib/router.svelte.ts";
  import { site } from "./lib/site.svelte.ts";
  import About from "./routes/About.svelte";
  import Community from "./routes/Community.svelte";
  import Compose from "./routes/Compose.svelte";
  import Feed from "./routes/Feed.svelte";
  import Login from "./routes/Login.svelte";
  import Notifications from "./routes/Notifications.svelte";
  import Post from "./routes/Post.svelte";
  import Profile from "./routes/Profile.svelte";
  import Saved from "./routes/Saved.svelte";
  import Search from "./routes/Search.svelte";
  import Settings from "./routes/Settings.svelte";
  import Status from "./routes/Status.svelte";
  import You from "./routes/You.svelte";

  const r = $derived(router.route);
  let menuOpen = $state(false);
  let query = $state(router.route.name === "search" ? router.route.q : "");

  let communities = $state<LCommunityView[]>([]);
  $effect(() => {
    if (!auth.current) {
      communities = [];
      return;
    }
    lemmy.communities("Subscribed").then((x) => (communities = x.communities), () => (communities = []));
  });

  $effect(() => {
    // Any navigation closes the account menu.
    void router.path;
    menuOpen = false;
  });

  const tabHref = (tab: string) => (tab === "following" ? "/" : `/${tab}`);
  const isTab = (tab: string) => r.name === "home" && r.tab === tab;

  function search(event: SubmitEvent) {
    event.preventDefault();
    if (query.trim()) router.go(`/search?q=${encodeURIComponent(query.trim())}`);
  }
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && (menuOpen = false)} />

<header class="top">
  <div class="top-inner">
    <a class="brand" href="/"><strong>palm</strong><span class="meta">{site.domain}</span></a>
    <form class="search" role="search" onsubmit={search}>
      <label class="sr" for="q">Search</label>
      <input id="q" type="search" placeholder="Search, or paste a fediverse URL" bind:value={query} />
    </form>
    <span class="grow"></span>
    {#if auth.current}
      <a class="btn primary post-btn" href="/compose"><Icon name="plus" size={16} /><span>Post</span></a>
      <a class="icon-btn alerts-top" href="/notifications" aria-label="Notifications"><Icon name="bell" /></a>
      <button class="me" aria-label="Account menu" aria-expanded={menuOpen} onclick={() => (menuOpen = !menuOpen)}>
        <Avatar src={auth.current.avatar} name={auth.current.displayName} size={30} />
        <span class="chev"><Icon name="chevron" size={14} /></span>
      </button>
      <a class="me-phone" href="/you" aria-label="You, settings and accounts"><Avatar src={auth.current.avatar} name={auth.current.displayName} size={30} /></a>
    {:else}
      <button class="btn primary" onclick={() => beginSignIn()}>Sign in</button>
    {/if}
  </div>
  {#if menuOpen && auth.current}
    <div class="menu card" role="menu">
      <a role="menuitem" class="menu-me" href="/@{auth.current.acct}">
        <Avatar src={auth.current.avatar} name={auth.current.displayName} size={40} />
        <span><strong>{auth.current.displayName}</strong><span class="meta">@{auth.current.acct}@{site.domain}</span></span>
      </a>
      {#each auth.accounts.filter((a) => a.id !== auth.current?.id) as other (other.id)}
        <button role="menuitem" onclick={() => auth.switchTo(other.id)}>Switch to @{other.acct}</button>
      {/each}
      <button role="menuitem" onclick={() => beginSignIn()}>Add an account</button>
      <div class="menu-prefs">
        <span class="label">Density</span>
        <div class="seg">
          {#each ["roomy", "default", "compact"] as const as d (d)}
            <button aria-pressed={prefs.density === d} onclick={() => prefs.set("density", d)}>{d[0]!.toUpperCase() + d.slice(1)}</button>
          {/each}
        </div>
        <span class="label">Theme</span>
        <div class="seg">
          {#each ["light", "dark", "auto"] as const as t (t)}
            <button aria-pressed={prefs.theme === t} onclick={() => prefs.set("theme", t)}>{t[0]!.toUpperCase() + t.slice(1)}</button>
          {/each}
        </div>
      </div>
      <a role="menuitem" href="/settings/profile">Settings</a>
      <a role="menuitem" href="/about">About palm</a>
      <button role="menuitem" class="danger" onclick={() => auth.current && auth.signOut(auth.current.id)}>Sign out</button>
    </div>
  {/if}
</header>

<div class="layout">
  <nav class="side" aria-label="Main">
    <a href="/" aria-current={isTab("following") ? "page" : undefined}><Icon name="home" size={18} />Home</a>
    <a href="/local" aria-current={isTab("local") ? "page" : undefined}><Icon name="globe" size={18} />Local</a>
    <a href="/forums" aria-current={isTab("forums") ? "page" : undefined}><Icon name="forum" size={18} />Forums</a>
    <a href="/videos" aria-current={isTab("videos") ? "page" : undefined}><Icon name="video" size={18} />Videos</a>
    {#if auth.current}
      <a href="/notifications" aria-current={r.name === "notifications" ? "page" : undefined}><Icon name="bell" size={18} />Notifications</a>
      <a href="/saved" aria-current={r.name === "saved" ? "page" : undefined}><Icon name="bookmark" size={18} />Saved</a>
    {/if}
    {#if communities.length}
      <h2>Communities</h2>
      {#each communities.slice(0, 12) as c (c.community.id)}
        <a class="community mono" href="/c/{acctOf(c.community)}">!{acctOf(c.community)}</a>
      {/each}
    {/if}
    <div class="side-foot">
      {#if auth.current}<a href="/settings/profile" aria-current={r.name === "settings" ? "page" : undefined}><Icon name="gear" size={18} />Settings</a>{/if}
      <a href="/about" aria-current={r.name === "about" ? "page" : undefined}><Icon name="info" size={18} />About</a>
    </div>
  </nav>

  <div class="column">
    <PlayerHost />
    <main>
      {#if r.name === "home"}
        <Feed tab={router.path === "/" ? prefs.startTab : r.tab} />
      {:else if r.name === "status"}
        <Status id={r.id} />
      {:else if r.name === "post"}
        <Post id={r.id} />
      {:else if r.name === "comment"}
        <Post commentId={r.id} />
      {:else if r.name === "profile"}
        <Profile acct={r.acct} />
      {:else if r.name === "community"}
        <Community name={r.name_} />
      {:else if r.name === "compose"}
        <Compose />
      {:else if r.name === "notifications"}
        <Notifications />
      {:else if r.name === "saved"}
        <Saved />
      {:else if r.name === "search"}
        <Search q={r.q} />
      {:else if r.name === "you"}
        <You />
      {:else if r.name === "settings"}
        <Settings section={r.section} />
      {:else if r.name === "about"}
        <About />
      {:else if r.name === "login" || r.name === "callback"}
        <Login callback={r.name === "callback"} />
      {:else}
        <div class="empty">There's nothing at this address.</div>
      {/if}
    </main>
  </div>
</div>

<nav class="bottom" aria-label="Main">
  <a href="/" aria-current={isTab("following") ? "page" : undefined}><Icon name="home" />Home</a>
  <a href="/forums" aria-current={isTab("forums") ? "page" : undefined}><Icon name="forum" />Forums</a>
  {#if auth.current}
    <a href="/compose" class="post" aria-label="New post"><span><Icon name="plus" /></span></a>
  {:else}
    <a href="/local" aria-current={isTab("local") ? "page" : undefined}><Icon name="globe" />Local</a>
  {/if}
  <a href="/videos" aria-current={isTab("videos") ? "page" : undefined}><Icon name="video" />Videos</a>
  {#if auth.current}
    <a href="/notifications" aria-current={r.name === "notifications" ? "page" : undefined}><Icon name="bell" />Alerts</a>
  {:else}
    <a href="/about" aria-current={r.name === "about" ? "page" : undefined}><Icon name="info" />About</a>
  {/if}
</nav>

<style>
  .top { position: sticky; top: 0; z-index: 20; background: var(--surface); border-bottom: 1px solid var(--line); }
  .top-inner { max-width: 1180px; margin: 0 auto; height: 56px; display: flex; align-items: center; gap: 16px; padding: 0 16px; }
  .brand { display: flex; align-items: baseline; gap: 6px; color: var(--ink); flex-shrink: 0; }
  .brand:hover { text-decoration: none; }
  .brand strong { font-size: 21px; letter-spacing: -0.5px; }
  .search { flex: 1; max-width: 520px; margin-left: 76px; }
  .search input { width: 100%; height: 36px; border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 0 12px; background: var(--bg); font-size: 14px; }
  .grow { flex: 1; }
  .icon-btn { width: 40px; height: 40px; display: flex; align-items: center; justify-content: center; color: var(--ink); }
  .me { display: flex; align-items: center; gap: 4px; height: 40px; padding: 0 6px; border-radius: 8px; background: var(--chip); }
  .me-phone { display: none; }
  .menu { position: absolute; right: max(16px, calc((100% - 1180px) / 2 + 16px)); top: 60px; width: 300px; padding: 4px 0; box-shadow: 0 10px 30px rgb(0 0 0 / 0.14); font-size: 14px; }
  .menu > a, .menu > button { display: flex; align-items: center; width: 100%; min-height: 38px; padding: 0 14px; color: var(--ink); text-align: left; }
  .menu > a:hover, .menu > button:hover { background: var(--sunk); text-decoration: none; }
  .menu-me { gap: 10px; padding: 10px 14px !important; border-bottom: 1px solid var(--line-soft); }
  .menu-me > span { display: flex; flex-direction: column; line-height: 1.3; }
  .menu-prefs { padding: 8px 14px 10px; border-top: 1px solid var(--line-soft); border-bottom: 1px solid var(--line-soft); display: flex; flex-direction: column; gap: 6px; }
  .label { font-size: 11px; font-weight: 600; letter-spacing: 0.5px; text-transform: uppercase; color: var(--muted); }
  .danger { color: var(--danger) !important; }

  .layout { max-width: 1180px; margin: 0 auto; padding: 20px 16px 120px; display: flex; gap: 24px; align-items: flex-start; }
  .side { position: sticky; top: 76px; flex: 0 0 200px; display: flex; flex-direction: column; gap: 1px; font-size: 14px; }
  .side a { min-height: 36px; padding: 0 10px; border-radius: var(--radius-sm); color: var(--ink-2); display: flex; align-items: center; gap: 10px; }
  .side a:hover { background: var(--chip); text-decoration: none; }
  .side a[aria-current="page"] { background: var(--chip); color: var(--ink); font-weight: 600; }
  .side h2 { margin: 14px 0 2px; padding: 0 10px; font-size: 11px; font-weight: 600; letter-spacing: 0.5px; text-transform: uppercase; color: var(--muted); }
  .side .community { min-height: 28px; font-size: 12px; color: var(--forum); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: block; line-height: 28px; }
  .side-foot { margin-top: 14px; padding-top: 10px; border-top: 1px solid var(--line); display: flex; flex-direction: column; gap: 1px; }
  .column { flex: 1; min-width: 0; max-width: 720px; }
  main { display: flex; flex-direction: column; gap: var(--gap); }

  .bottom { display: none; }

  @media (max-width: 960px) {
    .search { margin-left: 0; }
  }
  @media (max-width: 760px) {
    .search, .post-btn, .alerts-top, .me { display: none; }
    .me-phone { display: flex; }
    .menu { display: none; }
    .side { display: none; }
    .layout { padding: 8px 8px calc(140px + env(safe-area-inset-bottom)); }
    .column { max-width: none; }
    .bottom {
      position: fixed; z-index: 25; left: 0; right: 0; bottom: 0;
      display: grid; grid-template-columns: repeat(5, minmax(0, 1fr));
      height: calc(58px + env(safe-area-inset-bottom)); padding-bottom: env(safe-area-inset-bottom);
      background: var(--surface); border-top: 1px solid var(--line); font-size: 11px;
    }
    .bottom a { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; color: var(--muted); }
    .bottom a:hover { text-decoration: none; }
    .bottom a[aria-current="page"] { color: var(--ink); font-weight: 600; }
    .bottom .post span { width: 48px; height: 36px; border-radius: 8px; background: var(--accent); color: var(--accent-ink); display: flex; align-items: center; justify-content: center; }
  }
</style>
