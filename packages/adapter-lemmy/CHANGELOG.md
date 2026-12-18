# Changelog

## adapter-lemmy@0.12.1 (2026-12-18)

### Fixes

- direct posts show in Lemmy apps without the mentions that address them

### Dependencies

- core: 1.9.0 -> 1.10.0
- db: 0.15.0 -> 0.16.0


## adapter-lemmy@0.12.0 (2026-12-18)

### Features

- a status from another server with a video and no picture gives Lemmy apps the video as its link, with url_content_type

### Dependencies

- db: 0.14.0 -> 0.15.0


## adapter-lemmy@0.11.1 (2026-12-18)

### Fixes

- a post whose link is a picture shows as a picture post, with Lemmy's url_content_type for apps, body or not


## adapter-lemmy@0.11.0 (2026-12-18)

### Features

- moderators edit a community's or channel's title, sidebar, icon and banner from the web app or the PeerTube app, sent to subscribers' servers
  Community actors now carry their icon and banner. The Videos page's controls are two dropdowns.

### Dependencies

- core: 1.8.2 -> 1.9.0
- db: 0.13.0 -> 0.14.0


## adapter-lemmy@0.10.1 (2026-12-17)

### Fixes

- people without a picture show the same pattern in every app


## adapter-lemmy@0.10.0 (2026-12-17)

### Features

- PeerTube uploads show as videos everywhere: an attachment with its still for Mastodon and Pixelfed apps, a thumbnail and video file for Lemmy apps, the still on its share page

### Fixes

- the comments you voted on, for Lemmy apps' Upvoted and Downvoted lists

- your own post and comment counts in the site's my_user, for Voyager's profile

### Dependencies

- db: 0.12.0 -> 0.13.0


## adapter-lemmy@0.9.0 (2026-12-17)

### Features

- accept palm OAuth tokens on the Lemmy API


## adapter-lemmy@0.8.0 (2026-11-20)

### Features

- mint new posts as /post/{id} and /comment/{id}
  Older posts keep /objects/{id}; all three paths resolve.

### Dependencies

- core: 1.6.0 -> 1.7.0
- db: 0.10.0 -> 0.11.0


## adapter-lemmy@0.7.0 (2026-11-20)

### Features

- runners transcode any uploaded video
  Videos from Lemmy, Mastodon and Pixelfed apps get HLS too, and a file that
  doesn't play everywhere is replaced by the runner's H.264 MP4. With a
  transcoder, MOV, WebM, MKV, AVI and 3GP are taken, up to 75 MB.

### Dependencies

- core: 1.5.1 -> 1.6.0
- db: 0.9.1 -> 0.10.0


## adapter-lemmy@0.6.0 (2026-11-20)

### Features

- say what kind of post it is, and the app and device, per postClients
  Post pages read "on Pixelfed · via Ivory for iPhone"; the new postClients
  setting picks off, service, app (default) or device.

- show which app a local post came from
  Web pages say "via Ivory (Mastodon)", "via Pixelfed" or "via Lemmy"; Mastodon
  apps get the status's application.

### Fixes

- show pictures as image posts in Lemmy apps
  Statuses' uploads and Lemmy's untyped Image attachments become the post's
  link; statuses join the Lemmy profile; orphaned community comments are dropped.

### Dependencies

- core: 1.2.0 -> 1.3.0
- db: 0.5.1 -> 0.6.0


## adapter-lemmy@0.5.0 (2026-11-19)

### Features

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

### Dependencies

- core: 1.1.1 -> 1.2.0
- db: 0.4.3 -> 0.5.0


## adapter-lemmy@0.4.1 (2026-11-17)

### Fixes

- uploaded images served from cache

### Dependencies

- core: 1.1.0 -> 1.1.1
- db: 0.4.1 -> 0.4.2


## adapter-lemmy@0.4.0 (2026-11-17)

### Features

- Mastodon follows no longer show as Lemmy subscriptions

### Dependencies

- db: 0.3.0 -> 0.4.0


## adapter-lemmy@0.3.0 (2026-11-17)

### Features

- !following and !local feeds; statuses leave Home unless subscribed

### Dependencies

- db: 0.2.0 -> 0.3.0


## adapter-lemmy@0.2.0 (2026-11-17)

### Features

- account moves, deletion and export

- lists, followed hashtags, filters, read and hidden posts, cross-posts

- reports, community moderation and the mod log

- private messages shared by Lemmy and Mastodon apps

- link previews and a cached media proxy

- blocks and mutes for people, communities and servers

### Dependencies

- core: 1.0.0 -> 1.1.0
- db: 0.1.0 -> 0.2.0


## adapter-lemmy@0.1.0 (2026-11-16)

### Features

- answer the endpoints apps keep asking for
  From the unknown_endpoint logs: Mastodon's extended description, peers
  and weekly activity, and Lemmy's modlog and registration applications.
  Streaming answers 404 without being logged, since apps fall back to
  polling.

- show people's statuses to Lemmy apps as person communities
  Lemmy apps only show posts in communities, so each person gets one in
  palm's Lemmy API: !name@host, with their public statuses as its posts
  (titled from the first line) and the replies under them as comments,
  threaded by what they reply to. Subscribing follows the person and
  their statuses join the Subscribed feed. A comment is sent as a reply
  that mentions the person it answers, so Mastodon notifies them.

  These communities exist only in the API, with IDs above 1,000,000,000.
  Replies to statuses keep their shape, so Mastodon apps see nothing new.

- refresh a remote thread's comments when it's opened

- serve uploads with range requests

- invite sign-up, bans, removals, blocked servers, profile settings and Markdown

- subscribe to remote communities, resolve objects, saves and the inbox

- take image uploads at pict-rs's paths, serve them, and answer the report queues

- serve communities, posts, comments and votes

- report palm's version as build metadata in nodeinfo

- serve site, login and empty feeds for Lemmy apps
  Typed against lemmy-js-client 0.19. Unknown endpoints are logged so the next
  ones to build show up in the Worker's logs.

### Fixes

- put the API host in the JWT's iss
  Voyager reads iss to know which server an account is on. palm put the
  federation domain there, so after a restart Voyager connected to the bare
  domain, saw nodeinfo report palm rather than Lemmy, and refused it.

- rehash passwords made with an old setting after login

### Dependencies

- core: 0.1.0 -> 1.0.0
- auth: 0.0.0 -> 0.1.0
- db: 0.0.0 -> 0.1.0
