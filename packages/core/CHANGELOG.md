# Changelog

## core@1.15.0 (2026-12-19)

### Features

- community directories to search, open and publish

- threads answer from what palm holds; the web app keeps copies


## core@1.14.0 (2026-12-18)

### Features

- admin pages for people, communities, signing keys and invites
  The CLI's commands in the web app's Admin page, with signing keys made
  in the browser.


## core@1.13.0 (2026-12-18)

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


## core@1.12.0 (2026-12-18)

### Features

- chat threads, polls, custom emoji, private channels and group DMs


## core@1.11.0 (2026-12-18)

### Features

- chat messages in Markdown, with @mentions (autocomplete, badges, highlights), pinned messages, typing indicators and a public group directory

- chat messages, reactions, joins and leaves go out straight after the response, not through the queue, and are queued only to retry


## core@1.10.0 (2026-12-18)

### Features

- chat servers, hosted here and joined elsewhere, federated as Harmony's Groups


## core@1.9.0 (2026-12-18)

### Features

- moderators edit a community's or channel's title, sidebar, icon and banner from the web app or the PeerTube app, sent to subscribers' servers
  Community actors now carry their icon and banner. The Videos page's controls are two dropdowns.


## core@1.8.2 (2026-11-27)

### Fixes

- keep the runner socket open with pings, telling the runner about new jobs


## core@1.8.1 (2026-11-23)

### Fixes

- retry deliveries on a spread-out schedule, drop refused ones, hold dead servers a day


## core@1.8.0 (2026-11-21)

### Features

- Thunder, Interstellar and Blorp see Lemmy in nodeinfo, which web apps can read

- nodeinfo says palm, and Lemmy only to the Lemmy apps listed in PRESENTATIONS

- per-account pattern avatars in place of the green dot


## core@1.7.0 (2026-11-20)

### Features

- mint new posts as /post/{id} and /comment/{id}
  Older posts keep /objects/{id}; all three paths resolve.


## core@1.6.0 (2026-11-20)

### Features

- runners transcode any uploaded video
  Videos from Lemmy, Mastodon and Pixelfed apps get HLS too, and a file that
  doesn't play everywhere is replaced by the runner's H.264 MP4. With a
  transcoder, MOV, WebM, MKV, AVI and 3GP are taken, up to 75 MB.


## core@1.5.1 (2026-11-20)

### Fixes

- PeerTube videos and comments say "on PeerTube", and the app is named as such


## core@1.5.0 (2026-11-20)

### Features

- PeerTube apps, and video hosting
  Watching from PeerTube apps over videos federated here; uploads to R2, with
  thumbnails, renditions and HLS from Media Transformations, peertube-runner or
  Stream when bound.


## core@1.4.0 (2026-11-20)

### Features

- Pixelfed stories


## core@1.3.0 (2026-11-20)

### Features

- say what kind of post it is, and the app and device, per postClients
  Post pages read "on Pixelfed · via Ivory for iPhone"; the new postClients
  setting picks off, service, app (default) or device.


## core@1.2.0 (2026-11-19)

### Features

- import follows from another server
  `palm user import <username> <file>` reads Mastodon's following_accounts.csv,
  Lemmy's settings export or palm's own export into a new follow_imports table.
  The cron claims 5 every run and sends each as its own queue job, which looks
  the target up and follows it from the app the import names. Lemmy apps'
  settings import now leaves follows past its 40 lookups to the same queue
  instead of dropping them.


## core@1.1.1 (2026-11-17)

### Fixes

- uploaded images served from cache

- community backfill one post per queue job; cut-off thread fetches retried sooner


## core@1.1.0 (2026-11-17)

### Features

- streaming over a Durable Object
  Deployments export PalmStreaming and bind it as STREAMING.

- polls, edit history, scheduled posts and quotes

- reports, community moderation and the mod log

- locked accounts, pinned posts and featured hashtags

- link previews and a cached media proxy

- blocks and mutes for people, communities and servers


## core@1.0.0 (2026-11-16)

### Breaking Changes

- replace the activity sink's post hooks with federation tasks and resolve
  Adds remote-HTML sanitising, HTML-to-text for Lemmy apps, and mention
  linking in the plain-text renderer.

### Features

- add backfillThread to the activity sink

- find and link hashtags in plain text, and name tag URLs

- add backfillProfile to the activity sink

- render Lemmy's Markdown as HTML

- add the optional QUEUE binding

- add the optional MEDIA bucket binding and media URLs

- add community URLs and the shared plain-text renderer

- make the API hosts optional
  Both client APIs answer on the domain itself, where people sign in, so a
  deployment needs only its domain.

- add the activity sink adapters use to federate local changes

- add the Lemmy compatibility version and the nodeinfo version string
  nodeinfoVersion gives 0.19.9+palm.X.Y.Z: a Lemmy version apps accept, with
  palm's own as semver build metadata, which version comparisons ignore.

- add the request context and the ActivityPub URL scheme
  urls.user, urls.object and urls.inbox mint IDs at the root of the domain.


## core@0.1.0 (2026-11-16)

### Features

- add the config model and host routing
  defineConfig checks a deployment's config (domains, API hosts, browser
  redirect) when the Worker is created. resolveSurface maps a request's host
  to federation or one of the client APIs.
