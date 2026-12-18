# Changelog

## web-app@0.13.0 (2026-12-18)

### Features

- chat notices and stickers, emoji reactions on posts
  Join, leave and removal notices as Harmony's harmony:system; group
  stickers as its message parts; emoji reactions kept beside favourites,
  shown as Pleroma's emoji_reactions and sent per receiving software.

- Harmony's wire format, roles and end-to-end encrypted chat channels
  Fixes palm's chat federation to match Harmony's reference: serverId as
  the group's UUID, message parts, channels matched by UUID, polls as
  harmony:poll with final votes, webhook messages from the Group. Adds
  roles, encrypted channels, EmojiReact as a favourite, and pruning of
  copies' old messages.

### Fixes

- read another server's comments again while palm fetches them

- space before the dot in a poll's footer


## web-app@0.12.0 (2026-12-18)

### Features

- chat threads, polls, custom emoji, private channels and group DMs

- push notifications in the web app: a service worker and manifest, a Notifications setting, chat messages pushed (every message in small groups, mentions and replies in big ones), and DM pushes that open Chat

- chat webhooks in Discord's format, and voice messages (audio uploads, which Mastodon apps can attach too)


## web-app@0.11.0 (2026-12-18)

### Features

- chat messages in Markdown, with @mentions (autocomplete, badges, highlights), pinned messages, typing indicators and a public group directory

- chat calls them groups, not servers

### Fixes

- chat bubbles keep their time under the text, a channel opens at its newest message, and DM previews leave out the mention that addresses them


## web-app@0.10.0 (2026-12-18)

### Features

- posts show who can see them, and direct messages stay in Chat: out of feeds, profiles and threads, with their addresses and notifications opening the conversation

- Chat gets a server rail, with each server's channels listed beside it and direct messages as their own tab

- chat addresses carry the server's and channel's names after their IDs, for reading

- Chat in the web app: servers, channels and direct messages, with replies, reactions, pictures and invites

### Fixes

- a reply to a direct message stays direct, to the same people, and direct messages stay out of the web app's feed

- chat server settings scroll as one page instead of clipping each section on phones

- the new-server dialog fits phone screens, with a plain placeholder


## web-app@0.9.0 (2026-12-18)

### Features

- admins see what palm has cached about each other server, and clear one server's or all of it
  Fedify's cached documents, keys and signature style, server software and human.json files go, and the server's people and communities are fetched afresh; records of activities already handled stay.

- your profile links go to /@name, and /me becomes it; a profile's Lemmy comments are laid out as its replies are, with votes; Home's feed menus match the others

- the composer's destination is typed to pick, any community by name included; visibility and sensitive are icons by Post; photos are tiles with their own remove, edit, order and description controls

- one composer: write, add photos, a video or a link, and pick where it goes; communities get a New post button and a folding sidebar; reply boxes open when asked for

### Fixes

- the composer's card doesn't cut off its destination list

- the composer's destination list scrolls by touch, closing only on a tap outside it

- opening the floating video's post plays it in the post, not the floating player


## web-app@0.8.0 (2026-12-18)

### Features

- videos play in the card they're tapped in, moving to the floating player when scrolled away and back when scrolled to

### Fixes

- the About page asks for its notes by palm's version, so a copy cached from the last release isn't shown

- a release's About page carries its own notes, made from its commits since dispat writes the changelog after building


## web-app@0.7.0 (2026-12-18)

### Features

- a post's own page shows its link's preview card, or plays its video, as the feed does

- cross-post a post into another community, written as lemmy-ui writes one

- cross-posts show where they came from, as a line above the post and a card for the original

- Mastodon replies in a thread have reply, boost, favourite and save, as posts do

- comments, a post's own page and the video page use the cards' icon action bar

### Fixes

- a post whose link is a picture shows as a picture post, with Lemmy's url_content_type for apps, body or not

- action rows line their icons and counts up


## web-app@0.6.0 (2026-12-18)

### Features

- Explore shows search results first, every result opens, and browsing is one list with tabs


## web-app@0.5.0 (2026-12-18)

### Features

- a pending subscription offers Ask again and Cancel request

- hashtag pages at /tags/name, with following and other servers' posts with the tag; #searches and hashtags in posts open them

- profile fields (links, pronouns...), set from Mastodon apps or Settings, sent and read as Mastodon's PropertyValues

- a PeerTube channel's page says it's a channel, with its owner, video count and a Videos tab

- moderators edit a community's or channel's title, sidebar, icon and banner from the web app or the PeerTube app, sent to subscribers' servers
  Community actors now carry their icon and banner. The Videos page's controls are two dropdowns.

- profiles list who someone vouches for as human and who vouches for them, from the badge card or the profile

- a human badge opens a card explaining its hops and levels; a profile's Replies take in Mastodon replies; Queue sits in the actions row and videos show their length

- a server's page lists its Lemmy communities and PeerTube channels beside its posts

- a floating picture-in-picture player with its own queue button and sheet; videos from any app play and queue in it
  Also: long titles and handles wrap rather than widen pages, and settings sections are tabs.

- profile counts sit in even columns, your communities count in the follower lists too, and the drawer shows communities with their icons

- a compose box that grows, with formatting and a preview for Markdown; Markdown as Lemmy writes it

- the account menu holds account things; a drawer holds communities, lists and your pages; your profile counts your communities

- a Back button above pages that sit under another, going to the page above when opened from a link

### Fixes

- pages stop zooming in on phones after typing, and nothing pushes a page sideways

- someone on another server shows the counts and followers their own server gives

- server figures say they're loading


## web-app@0.4.0 (2026-12-17)

### Features

- follower and following lists show whose they are, under a short profile header

- videos over 95 MB upload in pieces, as the PeerTube app sends them


## web-app@0.3.0 (2026-12-17)

### Features

- an admin page for reports, bans and blocked servers

- lists, blocked and muted, your votes and hidden posts, comments on profiles, trending and random communities, and plainer names for how far a feed reaches

- your videos and storage, trimming videos with the studio, a PeerTube server directory, and any server's figures

- filters and cropping for photos before posting, baked into the picture

- feeds reaching the servers you follow and the servers palm has seen, browsing any server, and posts from them fetched in before acting

- photo grid, sensitive pictures and ALT labels, reordering photos, a communities page, followers and following, video sorts

- one feed order across kinds with sort options; human badges by hops

- vouch as human from profiles and settings; taps open what was tapped

### Fixes

- video posts look like videos, and an upload shows once in a feed

- a post and a boost of it in the same feed no longer stop the feed loading

- a feed that changes mid-load starts over, one card that can't show doesn't stop the rest, and the kind chips get a line of their own


## web-app@0.2.0 (2026-12-17)

### Features

- feed filters, Explore, Videos, stories and one card style


## web-app@0.1.0 (2026-12-17)

### Features

- palm's web app, on palm's own pages
