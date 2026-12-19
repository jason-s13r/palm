# Changelog

## worker@0.34.0 (2026-12-19)

### Features

- custom emoji in chat messages from other servers show as images

### Fixes

- chat messages a Harmony host's own members send are kept as chat

- chat invites as /invite/CODE, as Harmony reads them; say why one's refused

- /settings opens the settings list again

- directory reads at most the last 5,000 posts; index banned accounts

### Dependencies

- db: 0.21.3 -> 0.21.4
- federation: 0.18.0 -> 0.19.0
- web: 0.15.0 -> 0.15.1


## worker@0.33.1 (2026-12-19)

### Fixes

- vote totals kept on posts; streaming closes with valid codes

### Dependencies

- db: 0.21.2 -> 0.21.3
- adapter-mastodon: 0.20.0 -> 0.20.1


## worker@0.33.0 (2026-12-19)

### Features

- threads load four levels deep, with more replies loaded from their comment

### Fixes

- index crosspost links; bound directory, community and video queries' reads

- match comment paths and hosts by range, not LIKE past D1's 50-byte patterns

### Dependencies

- db: 0.21.1 -> 0.21.2


## worker@0.32.1 (2026-12-19)

### Fixes

- pass ID lists as one JSON value, not past D1's 100 bound variables

### Dependencies

- db: 0.21.0 -> 0.21.1
- adapter-lemmy: 0.14.0 -> 0.14.1


## worker@0.32.0 (2026-12-19)

### Features

- links in posts to other fediverse servers open in palm

- People lists Mastodon-style feeds, by reach: Local, Nearby, Wider, All

- Explore's communities filter by reach and topic, with PeerTube channels apart

- community directories to search, open and publish

- Explore finds and lists communities across Lemmy, ones palm hasn't met included

- settings and admin open as lists of screens, each with Back to its list

- threads answer from what palm holds; the web app keeps copies

### Dependencies

- core: 1.14.0 -> 1.15.0
- db: 0.20.0 -> 0.21.0
- adapter-lemmy: 0.13.0 -> 0.14.0
- federation: 0.17.0 -> 0.18.0
- web: 0.14.0 -> 0.15.0


## worker@0.31.0 (2026-12-18)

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

### Dependencies

- adapter-mastodon: 0.19.0 -> 0.20.0


## worker@0.30.0 (2026-12-18)

### Features

- builds between releases carry their distance from the last one, with preview notes
  - A build from main past the last release runs as palm X.Y.Z-N-hash (N commits
    since worker@X.Y.Z), from git describe, in nodeinfo, the instance APIs,
    /_palm/version and About. Releases and builds without git tags are unchanged.
  - About shows that build's notes as dispat would preview them: every package's
    feat, fix and perf commits since the last release, by scope.

- edited labels with the earlier versions
  - Edit history keeps a Lemmy post's title and link too (migration 49), and the
    Mastodon history endpoint gives them for titled posts.
  - An Update that changes nothing shown (a poll's counts, say) is no longer
    kept as an edit.
  - Posts, comments and statuses show an "edited" label by their time; it opens
    the versions palm kept, newest first, with their times.
  - The details sheet links the original's full address; the voter summary line
    is gone.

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

### Dependencies

- core: 1.13.0 -> 1.14.0
- db: 0.19.0 -> 0.20.0
- adapter-lemmy: 0.12.1 -> 0.13.0
- adapter-mastodon: 0.18.0 -> 0.19.0
- federation: 0.16.0 -> 0.17.0
- web: 0.13.0 -> 0.14.0


## worker@0.29.0 (2026-12-18)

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

### Dependencies

- core: 1.12.0 -> 1.13.0
- db: 0.18.0 -> 0.19.0
- adapter-mastodon: 0.17.0 -> 0.18.0
- federation: 0.15.0 -> 0.16.0
- web: 0.12.0 -> 0.13.0


## worker@0.28.0 (2026-12-18)

### Features

- chat threads, polls, custom emoji, private channels and group DMs

- push notifications in the web app: a service worker and manifest, a Notifications setting, chat messages pushed (every message in small groups, mentions and replies in big ones), and DM pushes that open Chat

- chat webhooks in Discord's format, and voice messages (audio uploads, which Mastodon apps can attach too)

### Dependencies

- core: 1.11.0 -> 1.12.0
- db: 0.17.0 -> 0.18.0
- adapter-mastodon: 0.16.0 -> 0.17.0
- federation: 0.14.0 -> 0.15.0
- web: 0.11.0 -> 0.12.0


## worker@0.27.0 (2026-12-18)

### Features

- chat messages in Markdown, with @mentions (autocomplete, badges, highlights), pinned messages, typing indicators and a public group directory

- chat calls them groups, not servers

- chat messages, reactions, joins and leaves go out straight after the response, not through the queue, and are queued only to retry

### Fixes

- chat bubbles keep their time under the text, a channel opens at its newest message, and DM previews leave out the mention that addresses them

### Dependencies

- core: 1.10.0 -> 1.11.0
- db: 0.16.0 -> 0.17.0
- adapter-mastodon: 0.15.0 -> 0.16.0
- federation: 0.13.0 -> 0.14.0
- web: 0.10.0 -> 0.11.0


## worker@0.26.0 (2026-12-18)

### Features

- posts show who can see them, and direct messages stay in Chat: out of feeds, profiles and threads, with their addresses and notifications opening the conversation

- Chat gets a server rail, with each server's channels listed beside it and direct messages as their own tab

- chat addresses carry the server's and channel's names after their IDs, for reading

- Chat in the web app: servers, channels and direct messages, with replies, reactions, pictures and invites

- chat servers, hosted here and joined elsewhere, federated as Harmony's Groups

### Fixes

- direct posts show in Lemmy apps without the mentions that address them

- the author replied to is notified of a reply, not a mention, now that replies mention them

- a reply is addressed to the author it answers even when the app leaves out the mention

- a reply sent with no visibility takes its parent's

- a reply to a direct message stays direct, to the same people, and direct messages stay out of the web app's feed

- chat server settings scroll as one page instead of clipping each section on phones

- the new-server dialog fits phone screens, with a plain placeholder

### Dependencies

- core: 1.9.0 -> 1.10.0
- db: 0.15.0 -> 0.16.0
- adapter-lemmy: 0.12.0 -> 0.12.1
- adapter-mastodon: 0.14.0 -> 0.15.0
- federation: 0.12.2 -> 0.13.0
- web: 0.9.0 -> 0.10.0


## worker@0.25.0 (2026-12-18)

### Features

- admins see what palm has cached about each other server, and clear one server's or all of it
  Fedify's cached documents, keys and signature style, server software and human.json files go, and the server's people and communities are fetched afresh; records of activities already handled stay.

- your profile links go to /@name, and /me becomes it; a profile's Lemmy comments are laid out as its replies are, with votes; Home's feed menus match the others

- the composer's destination is typed to pick, any community by name included; visibility and sensitive are icons by Post; photos are tiles with their own remove, edit, order and description controls

- one composer: write, add photos, a video or a link, and pick where it goes; communities get a New post button and a folding sidebar; reply boxes open when asked for

- a video upload goes into the channel the app names, which on palm is any community the uploader may post in

- a status from another server with a video and no picture gives Lemmy apps the video as its link, with url_content_type

### Fixes

- actors and keys keep https:// IDs when a proxy passes requests as http://, so other servers find the key a signature names
  Behind staging's Caddy a community was fetched as http://, and 1j.nz cached its key as missing: every Accept from it failed, leaving joins pending both ways. Accepts now go after the response, logged either way, so a failure no longer turns the Follow into a 500.

- the composer's card doesn't cut off its destination list

- the composer's destination list scrolls by touch, closing only on a tap outside it

- opening the floating video's post plays it in the post, not the floating player

### Dependencies

- db: 0.14.0 -> 0.15.0
- adapter-lemmy: 0.11.1 -> 0.12.0
- federation: 0.12.1 -> 0.12.2
- web: 0.8.0 -> 0.9.0


## worker@0.24.0 (2026-12-18)

### Features

- videos play in the card they're tapped in, moving to the floating player when scrolled away and back when scrolled to

### Fixes

- the About page asks for its notes by palm's version, so a copy cached from the last release isn't shown

- a release's About page carries its own notes, made from its commits since dispat writes the changelog after building


## worker@0.23.0 (2026-12-18)

### Features

- a post's own page shows its link's preview card, or plays its video, as the feed does

- anyone may read someone's vouches both ways, from what palm already knows; signed in, palm reads a site's human.json afresh

- cross-post a post into another community, written as lemmy-ui writes one

- cross-posts show where they came from, as a line above the post and a card for the original

- Mastodon replies in a thread have reply, boost, favourite and save, as posts do

- comments, a post's own page and the video page use the cards' icon action bar

### Fixes

- a post whose link is a picture shows as a picture post, with Lemmy's url_content_type for apps, body or not

- action rows line their icons and counts up

### Dependencies

- adapter-lemmy: 0.11.0 -> 0.11.1
- web: 0.7.1 -> 0.8.0


## worker@0.22.0 (2026-12-18)

### Features

- Explore shows search results first, every result opens, and browsing is one list with tabs

### Fixes

- sign deliveries with draft-cavage HTTP Signatures first, so PeerTube accepts them; log each subscription request sent; another server under this domain isn't this server

### Dependencies

- federation: 0.12.0 -> 0.12.1
- web: 0.7.0 -> 0.7.1


## worker@0.21.0 (2026-12-18)

### Features

- a pending subscription offers Ask again and Cancel request

- hashtag pages at /tags/name, with following and other servers' posts with the tag; #searches and hashtags in posts open them

- profile fields (links, pronouns...), set from Mastodon apps or Settings, sent and read as Mastodon's PropertyValues

- a PeerTube channel's page says it's a channel, with its owner, video count and a Videos tab

- moderators edit a community's or channel's title, sidebar, icon and banner from the web app or the PeerTube app, sent to subscribers' servers
  Community actors now carry their icon and banner. The Videos page's controls are two dropdowns.

- profiles list who someone vouches for as human and who vouches for them, from the badge card or the profile

- a human badge opens a card explaining its hops and levels; a profile's Replies take in Mastodon replies; Queue sits in the actions row and videos show their length

- actors name their human.json, and palm reads another palm's human.json straight off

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

### Dependencies

- core: 1.8.2 -> 1.9.0
- db: 0.13.0 -> 0.14.0
- adapter-lemmy: 0.10.1 -> 0.11.0
- adapter-mastodon: 0.13.0 -> 0.14.0
- federation: 0.11.0 -> 0.12.0
- web: 0.6.0 -> 0.7.0


## worker@0.20.0 (2026-12-17)

### Features

- follower and following lists show whose they are, under a short profile header

- videos over 95 MB upload in pieces, as the PeerTube app sends them

### Fixes

- people without a picture show the same pattern in every app

### Dependencies

- adapter-lemmy: 0.10.0 -> 0.10.1


## worker@0.19.0 (2026-12-17)

### Features

- PeerTube uploads show as videos everywhere: an attachment with its still for Mastodon and Pixelfed apps, a thumbnail and video file for Lemmy apps, the still on its share page

- an admin page for reports, bans and blocked servers

- lists, blocked and muted, your votes and hidden posts, comments on profiles, trending and random communities, and plainer names for how far a feed reaches

- your videos and storage, trimming videos with the studio, a PeerTube server directory, and any server's figures

- PeerTube's server figures from palm's own videos, and JoinPeerTube's index through palm's read-only fetch

- PeerTube's studio cuts, done by the remote runner, with renditions made again from the cut

- filters and cropping for photos before posting, baked into the picture

- feeds reaching the servers you follow and the servers palm has seen, browsing any server, and posts from them fetched in before acting

- palm's API lists the servers behind someone's follows or the busiest palm has seen, and reads their public timelines for browsers

- photo grid, sensitive pictures and ALT labels, reordering photos, a communities page, followers and following, video sorts

- one feed order across kinds with sort options; human badges by hops

- hops along human.json vouches, following other sites' files

- vouch as human from profiles and settings; taps open what was tapped

- each person's human.json, with vouches kept through palm's own API

### Fixes

- video posts look like videos, and an upload shows once in a feed

- a post and a boost of it in the same feed no longer stop the feed loading

- a feed that changes mid-load starts over, one card that can't show doesn't stop the rest, and the kind chips get a line of their own

- Mastodon's account search, for mention autocomplete and adding people to lists

- the comments you voted on, for Lemmy apps' Upvoted and Downvoted lists

- PeerTube's hot and trending sorts weigh a video's age

- your own post and comment counts in the site's my_user, for Voyager's profile

### Dependencies

- db: 0.12.0 -> 0.13.0
- adapter-lemmy: 0.9.0 -> 0.10.0
- adapter-mastodon: 0.12.0 -> 0.13.0
- web: 0.5.0 -> 0.6.0


## worker@0.18.0 (2026-12-17)

### Features

- feed filters, Explore, Videos, stories and one card style


## worker@0.17.0 (2026-12-17)

### Features

- palm's web app, on palm's own pages

- accept palm OAuth tokens on the Lemmy API

### Dependencies

- adapter-lemmy: 0.8.0 -> 0.9.0


## worker@0.16.0 (2026-12-15)

### Features

- tombstones for deleted posts, profile url and published on people, host-meta

- keep picture sizes for apps and attachments

### Fixes

- show a status's media rather than its link card

### Dependencies

- db: 0.11.3 -> 0.12.0
- adapter-mastodon: 0.11.0 -> 0.12.0
- federation: 0.10.1 -> 0.11.0


## worker@0.15.2 (2026-11-27)

### Fixes

- keep the runner socket open with pings, telling the runner about new jobs

- find old remote boosts through posts_reblog_of, work out known domains daily

- skip remote vote upserts that change nothing

- write a runner's last contact at most every five minutes

### Dependencies

- core: 1.8.1 -> 1.8.2
- db: 0.11.2 -> 0.11.3


## worker@0.15.1 (2026-11-23)

### Fixes

- queue received new posts, the costly deliveries, and log what each delivery is

- import each signing key once per isolate

- serve public posts' ActivityPub objects from cache for 5 minutes

- retry deliveries on a spread-out schedule, drop refused ones, hold dead servers a day

- comment/list with parent_id includes the parent, as Lemmy does

- a redelivered Create of a post deleted here is handled, not a 500

### Dependencies

- core: 1.8.0 -> 1.8.1
- db: 0.11.1 -> 0.11.2
- federation: 0.10.0 -> 0.10.1


## worker@0.15.0 (2026-11-21)

### Features

- Thunder, Interstellar and Blorp see Lemmy in nodeinfo, which web apps can read

- nodeinfo says palm, and Lemmy only to the Lemmy apps listed in PRESENTATIONS

- per-account pattern avatars in place of the green dot

- redirect remote communities and untouched remote posts to their origin

### Fixes

- serve attachment as a list, so Lemmy 0.19 can read fetched posts

- local timelines and video lists start from the smaller table

- prune in batches D1 can bind, through the 03:00 UTC hour

### Dependencies

- core: 1.7.0 -> 1.8.0
- db: 0.11.0 -> 0.11.1
- adapter-mastodon: 0.10.0 -> 0.11.0
- federation: 0.9.0 -> 0.10.0
- web: 0.4.0 -> 0.5.0


## worker@0.14.0 (2026-11-20)

### Features

- mint new posts as /post/{id} and /comment/{id}
  Older posts keep /objects/{id}; all three paths resolve.

### Dependencies

- core: 1.6.0 -> 1.7.0
- db: 0.10.0 -> 0.11.0
- adapter-lemmy: 0.7.0 -> 0.8.0
- adapter-mastodon: 0.9.0 -> 0.10.0
- federation: 0.8.2 -> 0.9.0
- web: 0.3.1 -> 0.4.0


## worker@0.13.2 (2026-11-20)

### Fixes

- address community posts so Lemmy accepts them

### Dependencies

- federation: 0.8.1 -> 0.8.2


## worker@0.13.1 (2026-11-20)

### Fixes

- skip LD signature checks on deliveries signed by their actor

- answer /.well-known/nodeinfo without the database

### Dependencies

- federation: 0.8.0 -> 0.8.1


## worker@0.13.0 (2026-11-20)

### Features

- runners transcode any uploaded video
  Videos from Lemmy, Mastodon and Pixelfed apps get HLS too, and a file that
  doesn't play everywhere is replaced by the runner's H.264 MP4. With a
  transcoder, MOV, WebM, MKV, AVI and 3GP are taken, up to 75 MB.

### Dependencies

- core: 1.5.1 -> 1.6.0
- db: 0.9.1 -> 0.10.0
- adapter-lemmy: 0.6.0 -> 0.7.0
- adapter-mastodon: 0.8.0 -> 0.9.0
- federation: 0.7.0 -> 0.8.0


## worker@0.12.2 (2026-11-20)

### Fixes

- PeerTube videos and comments say "on PeerTube", and the app is named as such

### Dependencies

- core: 1.5.0 -> 1.5.1
- web: 0.3.0 -> 0.3.1


## worker@0.12.1 (2026-11-20)

### Fixes

- uploads in pieces of any size, and video files shaped as PeerTube sends them

### Dependencies

- db: 0.9.0 -> 0.9.1


## worker@0.12.0 (2026-11-20)

### Features

- HLS renditions from PeerTube runners, with palm's master playlist

### Dependencies

- db: 0.8.2 -> 0.9.0


## worker@0.11.3 (2026-11-20)

### Fixes

- PeerTube routes with a trailing slash, and the app's server.json


## worker@0.11.2 (2026-11-20)

### Fixes

- keep a video's chapters, which the PeerTube app sets after an upload

### Dependencies

- db: 0.8.1 -> 0.8.2


## worker@0.11.1 (2026-11-20)

### Fixes

- resumable uploads in pieces under 5 MiB, as the PeerTube app sends

- PeerTube lists honour host, isLive and nsfw

### Dependencies

- db: 0.8.0 -> 0.8.1


## worker@0.11.0 (2026-11-20)

### Features

- PeerTube apps, and video hosting
  Watching from PeerTube apps over videos federated here; uploads to R2, with
  thumbnails, renditions and HLS from Media Transformations, peertube-runner or
  Stream when bound.

### Dependencies

- core: 1.4.0 -> 1.5.0
- db: 0.7.0 -> 0.8.0
- federation: 0.6.0 -> 0.7.0
- web: 0.2.1 -> 0.3.0


## worker@0.10.0 (2026-11-20)

### Features

- profile directory, and Pixelfed's login activity

- Pixelfed stories

### Dependencies

- core: 1.3.0 -> 1.4.0
- db: 0.6.0 -> 0.7.0
- adapter-mastodon: 0.7.0 -> 0.8.0
- federation: 0.5.2 -> 0.6.0


## worker@0.9.1 (2026-11-20)

### Fixes

- no "on" guess for statuses from before clients were kept, and no device twice for apps named for their platform

### Dependencies

- web: 0.2.0 -> 0.2.1


## worker@0.9.0 (2026-11-20)

### Features

- say what kind of post it is, and the app and device, per postClients
  Post pages read "on Pixelfed · via Ivory for iPhone"; the new postClients
  setting picks off, service, app (default) or device.

- show which app a local post came from
  Web pages say "via Ivory (Mastodon)", "via Pixelfed" or "via Lemmy"; Mastodon
  apps get the status's application.

### Fixes

- keep "Display Name @handle" on posts, drop the handle's repeat when there's no display name
  Lists and comments name people by handle (name@server for other servers),
  with the display name on hover.

- name people in bylines as Lemmy does, name@server for other servers

### Dependencies

- core: 1.2.0 -> 1.3.0
- db: 0.5.1 -> 0.6.0
- adapter-lemmy: 0.5.0 -> 0.6.0
- adapter-mastodon: 0.6.2 -> 0.7.0
- federation: 0.5.1 -> 0.5.2
- web: 0.1.3 -> 0.2.0


## worker@0.8.3 (2026-11-20)

### Fixes

- keep signing actors a day, so key checks skip the fetch

- skip Fedify for paths it doesn't serve, and look up media hosts by index

- fewer D1 rows read and written
  Remote votes on remote posts kept by actor ID without accounts; WITHOUT ROWID votes, post_tags and fedify_kv; an index for local accounts; site counts and known servers memoised; score sorts consider the newest 200 posts; remote documents cached in memory.

### Dependencies

- db: 0.5.0 -> 0.5.1
- federation: 0.5.0 -> 0.5.1
- web: 0.1.2 -> 0.1.3


## worker@0.8.2 (2026-11-20)

### Fixes

- Pixelfed's /api/v2.1/config, which the App Store app checks
  The App Store build of the Pixelfed app (1.8) reads the server's version from
  /api/v2.1/config, not /api/nodeinfo/2.0.json, and refused palm with "needs to
  be running Pixelfed 0.14.4" because that path was a 404. palm now answers it
  (version 0.15.2, as on pixelfed.social), and the account timeline settings
  beside it, and routes /api/v2.1/ to the Mastodon adapter.

### Dependencies

- adapter-mastodon: 0.6.1 -> 0.6.2


## worker@0.8.1 (2026-11-20)

### Fixes

- the App Store Pixelfed app signs in, and its legal links stay on palm
  The App Store build of the Pixelfed app needs Pixelfed 0.14.4 or later, so
  palm's Pixelfed nodeinfo now reports 0.15.2. /site/terms, /site/privacy,
  /site/help and /e/terms, /e/privacy, which the app links to, get a page of
  their own instead of falling through to browserRedirect.

### Dependencies

- adapter-mastodon: 0.6.0 -> 0.6.1
- web: 0.1.1 -> 0.1.2


## worker@0.8.0 (2026-11-19)

### Features

- the Pixelfed app
  Pixelfed's API is Mastodon's with extras, so the Mastodon adapter serves it:
  - /api/nodeinfo/2.0.json (Pixelfed's own path, which the app checks before
    signing in) answers as Pixelfed; standard nodeinfo stays Lemmy.
  - Pixelfed apps get Pixelfed's fields on accounts and statuses (pf_type,
    reply_count, liked_by, local, note_text...), added by a middleware only for
    them, so Mastodon apps' responses are unchanged.
  - Its endpoints under /api/v1.1, /api/v1.2 and /api/pixelfed: username lookup,
    mutuals, avatar removal, reports, compose settings and config, discover
    (trending photos, hashtags, popular people), and chats over direct posts.
    Stories and collections answer empty; Pixelfed's push answers unsupported,
    as Pixelfed servers without its gateway do.
  - update_credentials takes its fields from the query string, and POST.

- a moved account can't post
  New statuses (scheduled ones included), posts and comments are refused once
  an account has moved, as Mastodon does.

- import follows from another server
  `palm user import <username> <file>` reads Mastodon's following_accounts.csv,
  Lemmy's settings export or palm's own export into a new follow_imports table.
  The cron claims 5 every run and sends each as its own queue job, which looks
  the target up and follows it from the app the import names. Lemmy apps'
  settings import now leaves follows past its 40 lookups to the same queue
  instead of dropping them.

### Fixes

- retries no longer repeat notifications, posts or stale subscription changes

- another server's "interact from your server" link no longer goes to the configured site

### Dependencies

- core: 1.1.1 -> 1.2.0
- db: 0.4.3 -> 0.5.0
- adapter-lemmy: 0.4.1 -> 0.5.0
- adapter-mastodon: 0.5.0 -> 0.6.0
- federation: 0.4.4 -> 0.5.0
- web: 0.1.0 -> 0.1.1
- cli: 0.3.1 -> 0.4.0


## worker@0.7.1 (2026-11-18)

### Fixes

- communities nobody here subscribes to no longer fill the database

- a request could fail while two servers applied the same database update

### Dependencies

- db: 0.4.2 -> 0.4.3
- federation: 0.4.3 -> 0.4.4


## worker@0.7.0 (2026-11-17)

### Features

- moved accounts show where they went in Mastodon apps

### Fixes

- Mastodon timelines load in fewer database rounds

- uploaded images served from cache

- community backfill one post per queue job; cut-off thread fetches retried sooner

- other servers' fetches of profiles, WebFinger and nodeinfo served from cache

### Dependencies

- core: 1.1.0 -> 1.1.1
- db: 0.4.1 -> 0.4.2
- adapter-lemmy: 0.4.0 -> 0.4.1
- adapter-mastodon: 0.4.2 -> 0.5.0
- federation: 0.4.2 -> 0.4.3
- cli: 0.3.0 -> 0.3.1


## worker@0.6.2 (2026-11-17)

### Fixes

- quick follow/unfollow could end the newer follow; search results showed zero counts

### Dependencies

- adapter-mastodon: 0.4.1 -> 0.4.2
- federation: 0.4.1 -> 0.4.2


## worker@0.6.1 (2026-11-17)

### Fixes

- lighter Mastodon timelines; link previews fetched apart from deliveries

- opening a slow server's profile or thread no longer stalls the app

### Dependencies

- db: 0.4.0 -> 0.4.1
- adapter-mastodon: 0.4.0 -> 0.4.1
- federation: 0.4.0 -> 0.4.1


## worker@0.6.0 (2026-11-17)

### Features

- Mastodon follows no longer show as Lemmy subscriptions

### Dependencies

- db: 0.3.0 -> 0.4.0
- adapter-lemmy: 0.3.0 -> 0.4.0
- adapter-mastodon: 0.3.0 -> 0.4.0
- federation: 0.3.0 -> 0.4.0


## worker@0.5.0 (2026-11-17)

### Features

- quote permissions and approvals

- !following and !local feeds; statuses leave Home unless subscribed

### Fixes

- keep values, not pending promises, between requests

### Dependencies

- db: 0.2.0 -> 0.3.0
- adapter-lemmy: 0.2.0 -> 0.3.0
- adapter-mastodon: 0.2.0 -> 0.3.0
- federation: 0.2.0 -> 0.3.0


## worker@0.4.0 (2026-11-17)

### Features

- account moves, deletion and export

- sign a retry when a server refuses an unsigned fetch

- streaming over a Durable Object
  Deployments export PalmStreaming and bind it as STREAMING.

- push notifications over Web Push

- polls, edit history, scheduled posts and quotes

- lists, followed hashtags, filters, read and hidden posts, cross-posts

- reports, community moderation and the mod log

- locked accounts, pinned posts and featured hashtags

- private messages shared by Lemmy and Mastodon apps

- link previews and a cached media proxy

- blocks and mutes for people, communities and servers

### Fixes

- resolve local lookups from the database; add favicon, robots.txt and interaction_policy

### Dependencies

- core: 1.0.0 -> 1.1.0
- db: 0.1.0 -> 0.2.0
- adapter-lemmy: 0.1.0 -> 0.2.0
- adapter-mastodon: 0.1.0 -> 0.2.0
- federation: 0.1.1 -> 0.2.0
- cli: 0.2.0 -> 0.3.0


## worker@0.3.1 (2026-11-16)

### Fixes

- release with federation's delivery fallback
  federation 0.1.1 sends at once when the queue refuses, but dispat
  releases a consumer only when a commit reaches it, so the worker (the
  package deployments install) didn't take it. This releases the worker
  with it. dispat.yaml now lists web and cli among the worker's
  dependencies and says how to reach the worker from a package's commit.


## worker@0.3.0 (2026-11-16)

### Features

- ship the admin CLI as the package's palm bin
  An instance repo now runs `pnpm palm ...` against its own database,
  with no clone of palm. --domain and --db default to the instance's
  package.json "palm" field, or PALM_DOMAIN and PALM_DB; flags still win.


## worker@0.2.0 (2026-11-16)

### Features

- plain web pages for profiles, posts and communities
  Share links now open on something: a profile at /@name, a post with
  its threaded comments at /@name/id, /post/id or /comment/id, and a
  community's posts at /c/name. Plain HTML, a few lines of CSS and no
  JavaScript, with Open Graph and Twitter card tags for link previews and
  a link to each page's ActivityPub object.

  Browsers on an actor's or object's ID land on these pages; servers
  asking for a page with an ActivityPub Accept header are sent to the
  object. Only public and unlisted posts show; other servers' content is
  marked noindex with its original as canonical. The bare domain still
  redirects to browserRedirect when one is set.

- prune daily, and let staging sign up with invites

- consume palm's queue, and give staging one

- route image uploads and give staging its media bucket

- serve the Mastodon API on the bare domain too
  Apps show the handle with the host they signed in to, so signing in with the
  bare domain gives @name@domain. Mastodon's paths don't overlap Lemmy's.

- wire federation delivery into requests and test posting

- serve the Lemmy API on the bare domain as well as its own host
  Voyager talks to the handle's domain once signed in. The Mastodon API stays
  on its own host.

- serve federation on the bare domain, and the client APIs there too
  @fedify/fedify becomes the package's one dependency.

- wire D1 and the Lemmy and Mastodon adapters
  Deployments now bind a D1 database as DB. Staging gets its own database.

### Fixes

- stop serving the client APIs on the bare domain
  The bare domain is federation only again; the Lemmy and Mastodon APIs answer
  on their own hosts.

### Dependencies

- core: 0.1.0 -> 1.0.0
- auth: 0.0.0 -> 0.1.0
- db: 0.0.0 -> 0.1.0
- adapter-lemmy: 0.0.0 -> 0.1.0
- adapter-mastodon: 0.0.0 -> 0.1.0
- federation: 0.0.0 -> 0.1.0


## worker@0.1.0 (2026-11-16)

### Features

- add createPalm, the staging entry and the package build
  createPalm(config) returns the Worker for one deployment. It routes by
  host, answers /_palm/version on any host, sends browsers on the bare
  domain to the configured redirect, and explains itself at the root of an
  API host. The package bundles @palm/* into one module for GitHub Packages.

### Dependencies

- core: 0.0.0 -> 0.1.0
