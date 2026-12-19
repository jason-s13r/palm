# Changelog

## web-app@0.18.0 (2026-12-19)

### Features

- custom emoji in chat messages from other servers show as images

### Fixes

- chat invites as /invite/CODE, as Harmony reads them; say why one's refused

- /settings opens the settings list again


## web-app@0.17.0 (2026-12-19)

### Features

- threads load four levels deep, with more replies loaded from their comment


## web-app@0.16.0 (2026-12-19)

### Features

- links in posts to other fediverse servers open in palm

- People lists Mastodon-style feeds, by reach: Local, Nearby, Wider, All

- Explore's communities filter by reach and topic, with PeerTube channels apart

- community directories to search, open and publish

- Explore finds and lists communities across Lemmy, ones palm hasn't met included

- settings and admin open as lists of screens, each with Back to its list

- threads answer from what palm holds; the web app keeps copies


## web-app@0.15.0 (2026-12-18)

### Features

- DMs answer a chosen message, quoted or threaded; nav bar hides while typing

- replies written in place with photos, polls and CWs; share on every item; pictures in Markdown

- threaded replies get the ⋯ menu and edited label; admins moderate statuses

- a reply's page joins its thread's path by a line, other replies behind a button

### Fixes

- DMs drop the threaded view; every reply quotes its message but plain back-and-forth

- a DM sub-thread is a panel joined to the message it answers

- a DM sub-thread's line is unbroken and joins the message it answers

- DM sub-threads start narrow and widen with their own depth

- a threaded DM reply thread is a narrower sub-chat against its parent's side

- threaded DMs keep each side's messages on its side, stepping in from that edge

- threaded DMs read from the left, a late reply stepping in under what it answers

- admin labels on status cards and threaded replies

- off-path replies are muted by colour, so their menus and sheets sit on top

- each reply in a thread's path steps in under its parent's unbroken line

- off-path replies name whom they reply to; those after the status aren't indented

- replies off a thread's path sit muted on the background, beside its line

- replies off a thread's path show threaded, first level open, deeper collapsed

- an opened group of replies keeps the thread's line around it

- the path line continues from a status into its replies

- a status page's reply box opens from the status's reply button

- a reply's thread keeps other replies in place, behind earlier and later buttons

- statuses in a community thread open as that thread, at the comment


## web-app@0.14.0 (2026-12-18)

### Features

- builds between releases carry their distance from the last one, with preview notes
  - A build from main past the last release runs as palm X.Y.Z-N-hash (N commits
    since worker@X.Y.Z), from git describe, in nodeinfo, the instance APIs,
    /_palm/version and About. Releases and builds without git tags are unchanged.
  - About shows that build's notes as dispat would preview them: every package's
    feat, fix and perf commits since the last release, by scope.

- polls on statuses and in the composer
  - Statuses show their poll: options to pick (one, or any for multiple-choice),
    then results with bars, your votes ticked, and how long it's open. Results
    show at once for your own polls, closed polls and when asked.
  - Posting to your profile can add a poll: 2 to 4 options, open from 5 minutes
    to 7 days, one choice or any. A poll can't go with photos, as in Mastodon.

- edited labels with the earlier versions
  - Edit history keeps a Lemmy post's title and link too (migration 49), and the
    Mastodon history endpoint gives them for titled posts.
  - An Update that changes nothing shown (a poll's counts, say) is no longer
    kept as an edit.
  - Posts, comments and statuses show an "edited" label by their time; it opens
    the versions palm kept, newest first, with their times.
  - The details sheet links the original's full address; the voter summary line
    is gone.

- ⋯ as a dropdown of actions, moderation on its own button, details in a sheet
  - ⋯ opens a dropdown: details, open the original, edit and delete your own,
    report others'. Nothing the action row already has (links, share).
  - Moderators and admins get a shield button beside it: remove, lock, pin, ban.
  - Details open as a sheet: dates, counts, and who voted (for moderators), or
    who favourited and boosted a status.
  - The sheet and menus use the body font, not the action row's.

- ⋯ menus on posts, comments and statuses, with who voted
  - Lemmy's post/like/list and comment/like/list: each voter and which way, for
    the community's moderators and admins (Lemmy's rule). Other servers' voters
    palm keeps only by ActivityPub ID are named from it.
  - GetSite's my_user.moderates lists the communities the person moderates.
  - The web app's ⋯ menu shows when something was posted and edited, votes,
    visibility and app, a copy link and the original; edit and delete your own;
    report others'; for moderators: remove, lock, pin, ban from the community,
    and for admins a ban from the server. Statuses list who favourited and boosted.

- admin pages, video quotas and runner status, invite sign-up page
  - The admin area is split into pages under /admin (people, communities,
    invites, reports, bans, servers, video).
  - Admins can set a person's own video quota (accounts.video_quota_mb, migration
    48); PeerTube's API and uploads use it over PALM_VIDEO_QUOTA_MB.
  - The video page shows storage by person, PeerTube runners and their jobs
    (with retry), what's configured and work still waiting.
  - /join/{code} signs someone up from an invite link and signs them in
    (POST /api/palm/v1/join); admins copy links rather than bare codes.

- admin and mod labels, human badges by every name, filled toggles
  - Lemmy views set creator_is_admin and creator_is_moderator; the web app labels
    them beside names, as with op.
  - Human badges on comments, replies, notifications and chat messages.
  - Pressed action buttons fill their icon.
  - A thread's page opens with the list card's header: avatar, author in community.
  - A profile's titled statuses wait for their Lemmy post rather than showing the
    Mastodon card first.
  - Your videos, votes, blocks and Admin move to the account menu.

- admin pages for people, communities, signing keys and invites
  The CLI's commands in the web app's Admin page, with signing keys made
  in the browser.

### Fixes

- About's pending palm entry shows dispat's planned version

- About's pending notes come from dispat preview
  - dispat is a dev dependency (@dispat/bin), so builds run it as pnpm dispat.
  - Builds between releases and a release's own build take About's notes from
    dispat preview: each package's pending entry as dispat will write it. The
    hand-made notes from commit subjects are gone; without dispat, About shows
    the last written changelog entry.

- human badges for actor IDs, admin labels on profiles and DMs
  - /api/palm/v1/humans takes actor IDs: this server's people map to their
    profile pages by name, others to the profile URL palm stored. Comments
    (named by Lemmy's actor_id) now get the badge a profile gets.
  - Mastodon accounts carry a highlighted Admin role for this server's admins
    (Mastodon 4's roles), shown on profiles; Mastodon apps show it too.
  - The DM header shows the human badge and that role.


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
