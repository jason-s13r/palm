# Changelog

## db@0.21.4 (2026-12-19)

### Fixes

- directory reads at most the last 5,000 posts; index banned accounts


## db@0.21.3 (2026-12-19)

### Fixes

- vote totals kept on posts; streaming closes with valid codes


## db@0.21.2 (2026-12-19)

### Fixes

- index crosspost links; bound directory, community and video queries' reads

- match comment paths and hosts by range, not LIKE past D1's 50-byte patterns


## db@0.21.1 (2026-12-19)

### Fixes

- pass ID lists as one JSON value, not past D1's 100 bound variables


## db@0.21.0 (2026-12-19)

### Features

- People lists Mastodon-style feeds, by reach: Local, Nearby, Wider, All


## db@0.20.0 (2026-12-18)

### Features

- edited labels with the earlier versions
  - Edit history keeps a Lemmy post's title and link too (migration 49), and the
    Mastodon history endpoint gives them for titled posts.
  - An Update that changes nothing shown (a poll's counts, say) is no longer
    kept as an edit.
  - Posts, comments and statuses show an "edited" label by their time; it opens
    the versions palm kept, newest first, with their times.
  - The details sheet links the original's full address; the voter summary line
    is gone.

- admin pages, video quotas and runner status, invite sign-up page
  - The admin area is split into pages under /admin (people, communities,
    invites, reports, bans, servers, video).
  - Admins can set a person's own video quota (accounts.video_quota_mb, migration
    48); PeerTube's API and uploads use it over PALM_VIDEO_QUOTA_MB.
  - The video page shows storage by person, PeerTube runners and their jobs
    (with retry), what's configured and work still waiting.
  - /join/{code} signs someone up from an invite link and signs them in
    (POST /api/palm/v1/join); admins copy links rather than bare codes.

- admin pages for people, communities, signing keys and invites
  The CLI's commands in the web app's Admin page, with signing keys made
  in the browser.


## db@0.19.0 (2026-12-18)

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


## db@0.18.0 (2026-12-18)

### Features

- chat threads, polls, custom emoji, private channels and group DMs

- chat webhooks in Discord's format, and voice messages (audio uploads, which Mastodon apps can attach too)


## db@0.17.0 (2026-12-18)

### Features

- chat messages in Markdown, with @mentions (autocomplete, badges, highlights), pinned messages, typing indicators and a public group directory


## db@0.16.0 (2026-12-18)

### Features

- chat servers, hosted here and joined elsewhere, federated as Harmony's Groups


## db@0.15.0 (2026-12-18)

### Features

- admins see what palm has cached about each other server, and clear one server's or all of it
  Fedify's cached documents, keys and signature style, server software and human.json files go, and the server's people and communities are fetched afresh; records of activities already handled stay.


## db@0.14.0 (2026-12-18)

### Features

- profile fields (links, pronouns...), set from Mastodon apps or Settings, sent and read as Mastodon's PropertyValues

- profiles list who someone vouches for as human and who vouches for them, from the badge card or the profile


## db@0.13.0 (2026-12-17)

### Features

- PeerTube uploads show as videos everywhere: an attachment with its still for Mastodon and Pixelfed apps, a thumbnail and video file for Lemmy apps, the still on its share page

- PeerTube's server figures from palm's own videos, and JoinPeerTube's index through palm's read-only fetch

- PeerTube's studio cuts, done by the remote runner, with renditions made again from the cut

- palm's API lists the servers behind someone's follows or the busiest palm has seen, and reads their public timelines for browsers

- hops along human.json vouches, following other sites' files

- each person's human.json, with vouches kept through palm's own API

### Fixes

- the comments you voted on, for Lemmy apps' Upvoted and Downvoted lists

- PeerTube's hot and trending sorts weigh a video's age


## db@0.12.0 (2026-12-15)

### Features

- keep picture sizes for apps and attachments


## db@0.11.3 (2026-11-27)

### Fixes

- find old remote boosts through posts_reblog_of, work out known domains daily

- skip remote vote upserts that change nothing

- write a runner's last contact at most every five minutes


## db@0.11.2 (2026-11-23)

### Fixes

- comment/list with parent_id includes the parent, as Lemmy does


## db@0.11.1 (2026-11-21)

### Fixes

- local timelines and video lists start from the smaller table

- prune in batches D1 can bind, through the 03:00 UTC hour


## db@0.11.0 (2026-11-20)

### Features

- mint new posts as /post/{id} and /comment/{id}
  Older posts keep /objects/{id}; all three paths resolve.


## db@0.10.0 (2026-11-20)

### Features

- runners transcode any uploaded video
  Videos from Lemmy, Mastodon and Pixelfed apps get HLS too, and a file that
  doesn't play everywhere is replaced by the runner's H.264 MP4. With a
  transcoder, MOV, WebM, MKV, AVI and 3GP are taken, up to 75 MB.


## db@0.9.1 (2026-11-20)

### Fixes

- uploads in pieces of any size, and video files shaped as PeerTube sends them


## db@0.9.0 (2026-11-20)

### Features

- HLS renditions from PeerTube runners, with palm's master playlist


## db@0.8.2 (2026-11-20)

### Fixes

- keep a video's chapters, which the PeerTube app sets after an upload


## db@0.8.1 (2026-11-20)

### Fixes

- resumable uploads in pieces under 5 MiB, as the PeerTube app sends

- PeerTube lists honour host, isLive and nsfw


## db@0.8.0 (2026-11-20)

### Features

- PeerTube apps, and video hosting
  Watching from PeerTube apps over videos federated here; uploads to R2, with
  thumbnails, renditions and HLS from Media Transformations, peertube-runner or
  Stream when bound.


## db@0.7.0 (2026-11-20)

### Features

- profile directory, and Pixelfed's login activity

- Pixelfed stories


## db@0.6.0 (2026-11-20)

### Features

- say what kind of post it is, and the app and device, per postClients
  Post pages read "on Pixelfed · via Ivory for iPhone"; the new postClients
  setting picks off, service, app (default) or device.

- show which app a local post came from
  Web pages say "via Ivory (Mastodon)", "via Pixelfed" or "via Lemmy"; Mastodon
  apps get the status's application.


## db@0.5.1 (2026-11-20)

### Fixes

- fewer D1 rows read and written
  Remote votes on remote posts kept by actor ID without accounts; WITHOUT ROWID votes, post_tags and fedify_kv; an index for local accounts; site counts and known servers memoised; score sorts consider the newest 200 posts; remote documents cached in memory.


## db@0.5.0 (2026-11-19)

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

- import follows from another server
  `palm user import <username> <file>` reads Mastodon's following_accounts.csv,
  Lemmy's settings export or palm's own export into a new follow_imports table.
  The cron claims 5 every run and sends each as its own queue job, which looks
  the target up and follows it from the app the import names. Lemmy apps'
  settings import now leaves follows past its 40 lookups to the same queue
  instead of dropping them.

### Fixes

- retries no longer repeat notifications, posts or stale subscription changes


## db@0.4.3 (2026-11-18)

### Fixes

- a request could fail while two servers applied the same database update


## db@0.4.2 (2026-11-17)

### Fixes

- community backfill one post per queue job; cut-off thread fetches retried sooner

- other servers' fetches of profiles, WebFinger and nodeinfo served from cache


## db@0.4.1 (2026-11-17)

### Fixes

- lighter Mastodon timelines; link previews fetched apart from deliveries


## db@0.4.0 (2026-11-17)

### Features

- Mastodon follows no longer show as Lemmy subscriptions


## db@0.3.0 (2026-11-17)

### Features

- quote permissions and approvals

- !following and !local feeds; statuses leave Home unless subscribed

### Fixes

- keep values, not pending promises, between requests


## db@0.2.0 (2026-11-17)

### Features

- account moves, deletion and export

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


## db@0.1.0 (2026-11-16)

### Features

- show people's statuses to Lemmy apps as person communities
  Lemmy apps only show posts in communities, so each person gets one in
  palm's Lemmy API: !name@host, with their public statuses as its posts
  (titled from the first line) and the replies under them as comments,
  threaded by what they reply to. Subscribing follows the person and
  their statuses join the Subscribed feed. A comment is sent as a reply
  that mentions the person it answers, so Mastodon notifies them.

  These communities exist only in the API, with IDs above 1,000,000,000.
  Replies to statuses keep their shape, so Mastodon apps see nothing new.

- mark when a remote thread was last refreshed

- hashtags

- accept video uploads and serve media in ranges

- keep boosts as rows in posts, so they sort and page with timelines

- keep remote profiles' outboxes and counts

- bans, blocked servers, invites and pruning

- keep remote people, communities and posts alongside local ones
  Migration 6 marks remote rows by their ActivityPub ID, and adds follows,
  community followers, boosts, bookmarks, mentions and notifications.

- store uploaded images in R2, with attachments to posts

- add communities, subscriptions, votes and Lemmy threads on posts

- store local posts

- add actor keys, followers and a key-value table for Fedify

- add the schema, self-applying migrations and account queries
  The Worker migrates D1 itself on the first request in each isolate, so a
  deployment has no migration step. Accounts, revocable Lemmy sessions, and
  Mastodon OAuth apps, codes and tokens stored by hash.

### Fixes

- count relayed votes on remote posts without Fedify
  Most of a busy Lemmy community's deliveries are votes. A vote, or an
  undone vote, on a remote post palm keeps is now checked against its
  HTTP signature here (keys cached in the new remote_keys table) and
  written straight to D1, with a placeholder account for a voter palm
  hasn't seen. Fedify no longer parses it as JSON-LD or fetches the
  voter's profile and follower counts. Anything that can't be checked
  this way goes through Fedify as before.

### Dependencies

- auth: 0.0.0 -> 0.1.0
