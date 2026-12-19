# Changelog

## web@0.15.1 (2026-12-19)

### Fixes

- chat invites as /invite/CODE, as Harmony reads them; say why one's refused

### Dependencies

- db: 0.21.3 -> 0.21.4


## web@0.15.0 (2026-12-19)

### Features

- People lists Mastodon-style feeds, by reach: Local, Nearby, Wider, All

- Explore finds and lists communities across Lemmy, ones palm hasn't met included

### Dependencies

- core: 1.14.0 -> 1.15.0
- db: 0.20.0 -> 0.21.0


## web@0.14.0 (2026-12-18)

### Features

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

### Fixes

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


## web@0.13.0 (2026-12-18)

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

### Dependencies

- core: 1.12.0 -> 1.13.0
- db: 0.18.0 -> 0.19.0


## web@0.12.0 (2026-12-18)

### Features

- chat threads, polls, custom emoji, private channels and group DMs

- chat webhooks in Discord's format, and voice messages (audio uploads, which Mastodon apps can attach too)

### Dependencies

- core: 1.11.0 -> 1.12.0
- db: 0.17.0 -> 0.18.0


## web@0.11.0 (2026-12-18)

### Features

- chat messages in Markdown, with @mentions (autocomplete, badges, highlights), pinned messages, typing indicators and a public group directory

- chat calls them groups, not servers

- chat messages, reactions, joins and leaves go out straight after the response, not through the queue, and are queued only to retry

### Dependencies

- core: 1.10.0 -> 1.11.0
- db: 0.16.0 -> 0.17.0


## web@0.10.0 (2026-12-18)

### Features

- Chat in the web app: servers, channels and direct messages, with replies, reactions, pictures and invites

- chat servers, hosted here and joined elsewhere, federated as Harmony's Groups

### Dependencies

- core: 1.9.0 -> 1.10.0
- db: 0.15.0 -> 0.16.0


## web@0.9.0 (2026-12-18)

### Features

- admins see what palm has cached about each other server, and clear one server's or all of it
  Fedify's cached documents, keys and signature style, server software and human.json files go, and the server's people and communities are fetched afresh; records of activities already handled stay.

### Dependencies

- db: 0.14.0 -> 0.15.0


## web@0.8.0 (2026-12-18)

### Features

- anyone may read someone's vouches both ways, from what palm already knows; signed in, palm reads a site's human.json afresh


## web@0.7.1 (2026-12-18)

### Fixes

- sign deliveries with draft-cavage HTTP Signatures first, so PeerTube accepts them; log each subscription request sent; another server under this domain isn't this server


## web@0.7.0 (2026-12-18)

### Features

- hashtag pages at /tags/name, with following and other servers' posts with the tag; #searches and hashtags in posts open them

- profiles list who someone vouches for as human and who vouches for them, from the badge card or the profile

- actors name their human.json, and palm reads another palm's human.json straight off

- a server's page lists its Lemmy communities and PeerTube channels beside its posts

### Fixes

- someone on another server shows the counts and followers their own server gives

### Dependencies

- core: 1.8.2 -> 1.9.0
- db: 0.13.0 -> 0.14.0


## web@0.6.0 (2026-12-17)

### Features

- PeerTube uploads show as videos everywhere: an attachment with its still for Mastodon and Pixelfed apps, a thumbnail and video file for Lemmy apps, the still on its share page

- PeerTube's server figures from palm's own videos, and JoinPeerTube's index through palm's read-only fetch

- palm's API lists the servers behind someone's follows or the busiest palm has seen, and reads their public timelines for browsers

- hops along human.json vouches, following other sites' files

- each person's human.json, with vouches kept through palm's own API

### Dependencies

- db: 0.12.0 -> 0.13.0


## web@0.5.0 (2026-11-21)

### Features

- per-account pattern avatars in place of the green dot

- redirect remote communities and untouched remote posts to their origin

### Dependencies

- core: 1.7.0 -> 1.8.0
- db: 0.11.0 -> 0.11.1


## web@0.4.0 (2026-11-20)

### Features

- mint new posts as /post/{id} and /comment/{id}
  Older posts keep /objects/{id}; all three paths resolve.

### Dependencies

- core: 1.6.0 -> 1.7.0
- db: 0.10.0 -> 0.11.0


## web@0.3.1 (2026-11-20)

### Fixes

- PeerTube videos and comments say "on PeerTube", and the app is named as such

### Dependencies

- core: 1.5.0 -> 1.5.1


## web@0.3.0 (2026-11-20)

### Features

- PeerTube apps, and video hosting
  Watching from PeerTube apps over videos federated here; uploads to R2, with
  thumbnails, renditions and HLS from Media Transformations, peertube-runner or
  Stream when bound.

### Dependencies

- core: 1.4.0 -> 1.5.0
- db: 0.7.0 -> 0.8.0


## web@0.2.1 (2026-11-20)

### Fixes

- no "on" guess for statuses from before clients were kept, and no device twice for apps named for their platform


## web@0.2.0 (2026-11-20)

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


## web@0.1.3 (2026-11-20)

### Fixes

- fewer D1 rows read and written
  Remote votes on remote posts kept by actor ID without accounts; WITHOUT ROWID votes, post_tags and fedify_kv; an index for local accounts; site counts and known servers memoised; score sorts consider the newest 200 posts; remote documents cached in memory.

### Dependencies

- db: 0.5.0 -> 0.5.1


## web@0.1.2 (2026-11-20)

### Fixes

- the App Store Pixelfed app signs in, and its legal links stay on palm
  The App Store build of the Pixelfed app needs Pixelfed 0.14.4 or later, so
  palm's Pixelfed nodeinfo now reports 0.15.2. /site/terms, /site/privacy,
  /site/help and /e/terms, /e/privacy, which the app links to, get a page of
  their own instead of falling through to browserRedirect.


## web@0.1.1 (2026-11-19)

### Fixes

- another server's "interact from your server" link no longer goes to the configured site

### Dependencies

- core: 1.1.1 -> 1.2.0
- db: 0.4.3 -> 0.5.0


## web@0.1.0 (2026-11-16)

### Features

- show palm's version in the page footer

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
