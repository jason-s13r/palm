<script lang="ts">
  import BackBar from "./components/BackBar.svelte";
  import Avatar from "./components/Avatar.svelte";
  import Icon from "./components/Icon.svelte";
  import Menu from "./components/Menu.svelte";
  import Lightbox from "./components/Lightbox.svelte";
  import HumanCard from "./components/HumanCard.svelte";
  import PlayerHost from "./components/PlayerHost.svelte";
  import { acctOf, lemmy, mastodon, type LCommunityView, type MList } from "./lib/api.ts";
  import { prefs } from "./lib/prefs.svelte.ts";
  import { alerts, watchAlerts } from "./lib/alerts.svelte.ts";
  import { auth, beginSignIn } from "./lib/auth.svelte.ts";
  import { favourites } from "./lib/favourites.svelte.ts";
  import { router } from "./lib/router.svelte.ts";
  import { site } from "./lib/site.svelte.ts";
  import { chat } from "./lib/chat.svelte.ts";
  import Chat from "./routes/Chat.svelte";
  import ChatInvite from "./routes/ChatInvite.svelte";
  import About from "./routes/About.svelte";
  import Communities from "./routes/Communities.svelte";
  import Community from "./routes/Community.svelte";
  import People from "./routes/People.svelte";
  import Vouches from "./routes/Vouches.svelte";
  import Tag from "./routes/Tag.svelte";
  import Resolve from "./routes/Resolve.svelte";
  import ServerFeed from "./routes/ServerFeed.svelte";
  import ServerAbout from "./routes/ServerAbout.svelte";
  import Creator from "./routes/Creator.svelte";
  import Lists from "./routes/Lists.svelte";
  import Blocks from "./routes/Blocks.svelte";
  import Votes from "./routes/Votes.svelte";
  import Admin from "./routes/Admin.svelte";
  import PeerTubeServers from "./routes/PeerTubeServers.svelte";
  import Compose from "./routes/Compose.svelte";
  import Explore from "./routes/Explore.svelte";
  import Feed from "./routes/Feed.svelte";
  import Login from "./routes/Login.svelte";
  import Notifications from "./routes/Notifications.svelte";
  import Post from "./routes/Post.svelte";
  import Profile from "./routes/Profile.svelte";
  import Saved from "./routes/Saved.svelte";
  import Search from "./routes/Search.svelte";
  import Settings from "./routes/Settings.svelte";
  import Status from "./routes/Status.svelte";
  import Videos from "./routes/Videos.svelte";

  const r = $derived(router.route);
  let menuOpen = $state(false);
  /** The side nav, opened as a drawer on phones. */
  let drawer = $state(false);
  let lists = $state<MList[]>([]);
  let query = $state(router.route.name === "search" ? router.route.q : "");

  let communities = $state<LCommunityView[]>([]);
  $effect(() => {
    if (!auth.current) {
      communities = [];
      chat.stop();
      return;
    }
    watchAlerts();
    void alerts.check();
    // Chat's unread count shows in the navigation, so it listens everywhere.
    chat.start();
    lemmy.communities("Subscribed").then((x) => (communities = x.communities), () => (communities = []));
    mastodon.lists().then((x) => (lists = x), () => (lists = []));
  });

  $effect(() => {
    // Any navigation closes the menu.
    void router.path;
    menuOpen = false;
    drawer = false;
  });

  // /me shows as your own shareable address.
  $effect(() => {
    if (r.name === "me" && auth.current) router.go(`/@${auth.current.acct}`, true);
  });
  const isChat = $derived(r.name === "chat" || r.name === "chatInvite" || r.name === "chatServerUuid");
  const isMe = $derived(r.name === "me" || (r.name === "profile" && !!auth.current && r.acct === auth.current.acct));

  /** A list's feed: Home with that list picked. */
  function openList(id: string) {
    prefs.setList(id);
    drawer = false;
    router.go("/");
  }

  function search(event: SubmitEvent) {
    event.preventDefault();
    if (query.trim()) router.go(`/search?q=${encodeURIComponent(query.trim())}`);
  }
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && ((menuOpen = false), (drawer = false))} />

<header class="top">
  <div class="top-inner">
    {#if auth.current}<button class="icon-btn burger" aria-label="Communities, lists and more" aria-expanded={drawer} onclick={() => (drawer = !drawer)}><Icon name="menu" size={22} /></button>{/if}
    <a class="brand" href="/"><strong>palm</strong><span class="meta">{site.domain}</span></a>
    <form class="search" role="search" onsubmit={search}>
      <label class="sr" for="q">Search</label>
      <input id="q" type="search" placeholder="Search, or paste a fediverse link" bind:value={query} />
    </form>
    <span class="grow"></span>
    {#if auth.current}
      <a class="icon-btn" href="/compose" aria-label="New post" aria-current={r.name === "compose" ? "page" : undefined}><Icon name="plus" size={22} /></a>
      <a class="icon-btn" href="/notifications" aria-label={alerts.unread ? "Notifications, new" : "Notifications"} aria-current={r.name === "notifications" ? "page" : undefined}>
        <Icon name="bell" size={21} />{#if alerts.unread}<span class="dot"></span>{/if}
      </a>
      <button class="me" aria-label="Menu" aria-haspopup="menu" aria-expanded={menuOpen} onclick={() => (menuOpen = !menuOpen)}>
        <Avatar src={auth.current.avatar} name={auth.current.displayName} size={28} />
        <Icon name="chevron" size={14} />
      </button>
    {:else}
      <button class="btn primary" onclick={() => beginSignIn()}>Sign in</button>
      <button class="icon-btn" aria-label="Menu" aria-haspopup="menu" aria-expanded={menuOpen} onclick={() => (menuOpen = !menuOpen)}><Icon name="menu" size={22} /></button>
    {/if}
  </div>
  {#if menuOpen}<Menu onclose={() => (menuOpen = false)} />{/if}
</header>

<div class="layout">
  {#if drawer}<button class="scrim" aria-label="Close" onclick={() => (drawer = false)}></button>{/if}
  <nav class="side" class:open={drawer} aria-label="Main">
    <a href="/" aria-current={r.name === "home" && !prefs.list ? "page" : undefined} onclick={() => prefs.setList("")}><Icon name="home" size={18} />Home</a>
    <a href="/explore" aria-current={r.name === "explore" ? "page" : undefined}><Icon name="compass" size={18} />Explore</a>
    <a href="/videos" aria-current={r.name === "videos" ? "page" : undefined}><Icon name="video" size={18} />Videos</a>
    {#if auth.current}
      <a href="/chat" aria-current={isChat ? "page" : undefined}><Icon name="chat" size={18} />Chat{#if chat.unread}<span class="badge">{chat.unread > 99 ? "99+" : chat.unread}</span>{/if}</a>
      <a href={auth.current ? `/@${auth.current.acct}` : "/me"} aria-current={isMe ? "page" : undefined}><Icon name="user" size={18} />Profile</a>
      <a href="/saved" aria-current={r.name === "saved" ? "page" : undefined}><Icon name="bookmark" size={18} />Saved</a>
    {/if}
    {#if communities.length}
      <h2><a href="/communities">Communities</a></h2>
      <!-- Favourites first, then the rest. -->
      {#each [...communities].sort((a, b) => Number(favourites.has(acctOf(b.community))) - Number(favourites.has(acctOf(a.community)))) as c, i (c.community.id)}
        <a class="community" class:extra={i >= 12} href="/c/{acctOf(c.community)}" aria-current={r.name === "community" && r.name_ === acctOf(c.community) ? "page" : undefined}>
          <Avatar src={c.community.icon} name={c.community.title || c.community.name} size={22} />
          <span class="cname">{c.community.title || c.community.name}</span>
          {#if favourites.has(acctOf(c.community))}<span class="fav" aria-label="Favourite">★</span>{/if}
        </a>
      {/each}
      {#if communities.length > 12}<a class="community more-link" href="/communities">All communities…</a>{/if}
    {/if}
    {#if auth.current}
      <h2><a href="/lists">Lists</a></h2>
      {#each lists as l (l.id)}
        <button class="list" aria-current={r.name === "home" && prefs.list === l.id ? "page" : undefined} onclick={() => openList(l.id)}><Icon name="queue" size={18} /><span class="cname">{l.title}</span></button>
      {/each}
      {#if !lists.length}<a class="community muted" href="/lists">Make a list…</a>{/if}
      <h2>You</h2>
      <a href="/creator" aria-current={r.name === "creator" ? "page" : undefined}><Icon name="video" size={18} />Your videos</a>
      <a href="/votes" aria-current={r.name === "votes" ? "page" : undefined}><Icon name="up" size={18} />Your votes</a>
      <a href="/blocks" aria-current={r.name === "blocks" ? "page" : undefined}><Icon name="shield" size={18} />Blocked and muted</a>
      {#if auth.current.admin}<a href="/admin" aria-current={r.name === "admin" ? "page" : undefined}><Icon name="gear" size={18} />Admin</a>{/if}
    {/if}
  </nav>

  <div class="column" class:wide={isChat}>
    <PlayerHost />
    <Lightbox />
    <HumanCard />
    <main>
      {#if !isChat}<BackBar />{/if}
      {#if r.name === "home"}
        <Feed preset={r.preset} />
      {:else if r.name === "explore"}
        <Explore />
      {:else if r.name === "videos"}
        <Videos />
      {:else if r.name === "me"}
        {#if auth.current}<Profile acct={auth.current.acct} />{:else}<Login callback={false} />{/if}
      {:else if r.name === "status"}
        <Status id={r.id} />
      {:else if r.name === "post"}
        <Post id={r.id} />
      {:else if r.name === "comment"}
        <Post commentId={r.id} />
      {:else if r.name === "profile"}
        <Profile acct={r.acct} />
      {:else if r.name === "tag"}
        <Tag tag={r.tag} />
      {:else if r.name === "vouches"}
        <Vouches acct={r.acct} list={r.list} />
      {:else if r.name === "people"}
        <People acct={r.acct} list={r.list} />
      {:else if r.name === "resolve"}
        <Resolve url={r.url} />
      {:else if r.name === "server"}
        <ServerFeed domain={r.domain} />
      {:else if r.name === "serverAbout"}
        <ServerAbout domain={r.domain} />
      {:else if r.name === "lists"}
        <Lists />
      {:else if r.name === "blocks"}
        <Blocks />
      {:else if r.name === "admin"}
        <Admin />
      {:else if r.name === "votes"}
        <Votes />
      {:else if r.name === "creator"}
        <Creator />
      {:else if r.name === "peertubeServers"}
        <PeerTubeServers />
      {:else if r.name === "communities"}
        <Communities />
      {:else if r.name === "community"}
        <Community name={r.name_} />
      {:else if r.name === "chat"}
        <Chat server={r.server} channel={r.channel} dm={r.dm} group={r.group} />
      {:else if r.name === "chatInvite"}
        <ChatInvite code={r.code} />
      {:else if r.name === "chatServerUuid"}
        <ChatInvite uuid={r.uuid} />
      {:else if r.name === "compose"}
        <Compose />
      {:else if r.name === "notifications"}
        <Notifications />
      {:else if r.name === "saved"}
        <Saved />
      {:else if r.name === "search"}
        <Search q={r.q} />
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

{#if auth.current}
  <nav class="bottom" aria-label="Main">
    <a href="/" aria-current={r.name === "home" ? "page" : undefined}><Icon name="home" />Home</a>
    <a href="/explore" aria-current={r.name === "explore" ? "page" : undefined}><Icon name="compass" />Explore</a>
    <a href="/videos" aria-current={r.name === "videos" ? "page" : undefined}><Icon name="video" />Videos</a>
    <a href="/chat" class="chat-tab" aria-current={isChat ? "page" : undefined}><Icon name="chat" />Chat{#if chat.unread}<span class="tab-badge">{chat.unread > 99 ? "99+" : chat.unread}</span>{/if}</a>
    <a href={auth.current ? `/@${auth.current.acct}` : "/me"} aria-current={isMe ? "page" : undefined}><Icon name="user" />Profile</a>
  </nav>
{/if}

<style>
  .top { position: sticky; top: 0; z-index: 20; background: var(--surface); border-bottom: 1px solid var(--line); }
  .top-inner { max-width: 1180px; margin: 0 auto; height: 56px; display: flex; align-items: center; gap: 8px; padding: 0 12px 0 16px; }
  .brand { display: flex; align-items: baseline; gap: 6px; color: var(--ink); flex-shrink: 0; margin-right: 8px; }
  .brand:hover { text-decoration: none; }
  .brand strong { font-size: 21px; letter-spacing: -0.5px; }
  .search { flex: 1; max-width: 520px; margin-left: 68px; }
  .search input { width: 100%; height: 36px; border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 0 12px; background: var(--bg); font-size: 14px; }
  .grow { flex: 1; }
  .icon-btn { position: relative; width: 40px; height: 40px; border-radius: 8px; display: flex; align-items: center; justify-content: center; color: var(--ink); }
  .icon-btn:hover, .icon-btn[aria-current="page"] { background: var(--chip); text-decoration: none; }
  .dot { position: absolute; top: 8px; right: 9px; width: 8px; height: 8px; border-radius: 50%; background: var(--badge); box-shadow: 0 0 0 2px var(--surface); }
  .me { display: flex; align-items: center; gap: 2px; height: 40px; padding: 0 4px 0 6px; border-radius: 8px; color: var(--muted); }
  .me:hover, .me[aria-expanded="true"] { background: var(--chip); }

  .layout { max-width: 1180px; margin: 0 auto; padding: 20px 16px 120px; display: flex; gap: 24px; align-items: flex-start; }
  .burger { display: none; margin-left: -8px; }
  .scrim { display: none; }
  .side { position: sticky; top: 76px; max-height: calc(100vh - 96px); overflow-y: auto; flex: 0 0 200px; display: flex; flex-direction: column; gap: 1px; font-size: 14px; }
  .side a { min-height: 36px; padding: 0 10px; border-radius: var(--radius-sm); color: var(--ink-2); display: flex; align-items: center; gap: 10px; }
  .side a:hover { background: var(--chip); text-decoration: none; }
  .side a[aria-current="page"] { background: var(--chip); color: var(--ink); font-weight: 600; }
  .side h2 { margin: 14px 0 2px; padding: 0 10px; font-size: 11px; font-weight: 600; letter-spacing: 0.5px; text-transform: uppercase; color: var(--muted); }
  .side h2 a { color: inherit; padding: 0; min-height: 0; display: inline; }
  .side .list { min-height: 36px; display: flex; align-items: center; gap: 10px; padding: 0 10px; border-radius: var(--radius-sm); color: var(--ink-2); text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .side .list:hover, .side .list[aria-current="page"] { background: var(--chip); }
  .side .list[aria-current="page"] { color: var(--ink); font-weight: 600; }
  .side .muted { color: var(--muted) !important; }
  .side .extra { display: none !important; }
  .side .community { min-height: 36px; color: var(--ink-2); display: flex; align-items: center; gap: 10px; }
  .side .community > :global(:first-child) { flex-shrink: 0; }
  .side .cname { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .side .fav { color: var(--warn, #c9a227); font-size: 12px; }
  .side .more-link, .side .muted { display: block; line-height: 36px; }
  .column { flex: 1; min-width: 0; max-width: 720px; }
  .column.wide { max-width: none; }
  .layout:has(.column.wide) { padding-bottom: 0; }
  .side .badge, .tab-badge { min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px; background: var(--badge); color: #fff; font-size: 11px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; }
  .side .badge { margin-left: auto; }
  .chat-tab { position: relative; }
  .tab-badge { position: absolute; top: 4px; left: calc(50% + 6px); }
  main { display: flex; flex-direction: column; gap: var(--gap); }

  .bottom { display: none; }

  @media (max-width: 960px) { .search { margin-left: 0; } }
  @media (max-width: 760px) {
    .search { display: none; }
    .burger { display: flex; }
    .side { display: none; }
    /* On phones the side nav opens as a drawer from the left, with every community. */
    .side.open {
      display: flex; position: fixed; z-index: 30; top: 0; bottom: 0; left: 0; width: min(300px, 84vw); max-height: none;
      padding: calc(12px + env(safe-area-inset-top)) 10px calc(24px + env(safe-area-inset-bottom)); background: var(--surface);
      box-shadow: 0 0 40px rgb(0 0 0 / 0.25); font-size: 15px;
    }
    .side.open .extra { display: flex !important; }
    .side.open .more-link { display: none; }
    .scrim { display: block; position: fixed; inset: 0; z-index: 29; background: rgb(0 0 0 / 0.35); }
    .layout { padding: 8px 8px calc(140px + env(safe-area-inset-bottom)); }
    .layout:has(.column.wide) { padding-bottom: 0; }
    .column { max-width: none; }
    .bottom {
      position: fixed; z-index: 25; left: 0; right: 0; bottom: 0;
      display: grid; grid-template-columns: repeat(5, minmax(0, 1fr));
      height: calc(56px + env(safe-area-inset-bottom)); padding-bottom: env(safe-area-inset-bottom);
      background: var(--surface); border-top: 1px solid var(--line); font-size: 11px;
    }
    .bottom a { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; color: var(--muted); }
    .bottom a:hover { text-decoration: none; }
    .bottom a[aria-current="page"] { color: var(--ink); font-weight: 600; }
  }
</style>
