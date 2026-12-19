# Changelog

## federation@0.19.0 (2026-12-19)

### Features

- custom emoji in chat messages from other servers show as images

### Fixes

- chat messages a Harmony host's own members send are kept as chat

- chat invites as /invite/CODE, as Harmony reads them; say why one's refused

### Dependencies

- db: 0.21.3 -> 0.21.4


## federation@0.18.0 (2026-12-19)

### Features

- threads answer from what palm holds; the web app keeps copies

### Dependencies

- core: 1.14.0 -> 1.15.0
- db: 0.20.0 -> 0.21.0


## federation@0.17.0 (2026-12-18)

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

### Dependencies

- core: 1.13.0 -> 1.14.0
- db: 0.19.0 -> 0.20.0


## federation@0.16.0 (2026-12-18)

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


## federation@0.15.0 (2026-12-18)

### Features

- chat threads, polls, custom emoji, private channels and group DMs

- chat webhooks in Discord's format, and voice messages (audio uploads, which Mastodon apps can attach too)

### Dependencies

- core: 1.11.0 -> 1.12.0
- db: 0.17.0 -> 0.18.0


## federation@0.14.0 (2026-12-18)

### Features

- chat messages in Markdown, with @mentions (autocomplete, badges, highlights), pinned messages, typing indicators and a public group directory

- chat messages, reactions, joins and leaves go out straight after the response, not through the queue, and are queued only to retry

### Dependencies

- core: 1.10.0 -> 1.11.0
- db: 0.16.0 -> 0.17.0


## federation@0.13.0 (2026-12-18)

### Features

- chat servers, hosted here and joined elsewhere, federated as Harmony's Groups

### Fixes

- the author replied to is notified of a reply, not a mention, now that replies mention them

### Dependencies

- core: 1.9.0 -> 1.10.0
- db: 0.15.0 -> 0.16.0


## federation@0.12.2 (2026-12-18)

### Fixes

- actors and keys keep https:// IDs when a proxy passes requests as http://, so other servers find the key a signature names
  Behind staging's Caddy a community was fetched as http://, and 1j.nz cached its key as missing: every Accept from it failed, leaving joins pending both ways. Accepts now go after the response, logged either way, so a failure no longer turns the Follow into a 500.

### Dependencies

- db: 0.14.0 -> 0.15.0


## federation@0.12.1 (2026-12-18)

### Fixes

- sign deliveries with draft-cavage HTTP Signatures first, so PeerTube accepts them; log each subscription request sent; another server under this domain isn't this server


## federation@0.12.0 (2026-12-18)

### Features

- profile fields (links, pronouns...), set from Mastodon apps or Settings, sent and read as Mastodon's PropertyValues

- moderators edit a community's or channel's title, sidebar, icon and banner from the web app or the PeerTube app, sent to subscribers' servers
  Community actors now carry their icon and banner. The Videos page's controls are two dropdowns.

- actors name their human.json, and palm reads another palm's human.json straight off

### Dependencies

- core: 1.8.2 -> 1.9.0
- db: 0.13.0 -> 0.14.0


## federation@0.11.0 (2026-12-15)

### Features

- tombstones for deleted posts, profile url and published on people, host-meta

- keep picture sizes for apps and attachments

### Fixes

- show a status's media rather than its link card

### Dependencies

- db: 0.11.3 -> 0.12.0


## federation@0.10.1 (2026-11-23)

### Fixes

- queue received new posts, the costly deliveries, and log what each delivery is

- import each signing key once per isolate

- retry deliveries on a spread-out schedule, drop refused ones, hold dead servers a day

- a redelivered Create of a post deleted here is handled, not a 500

### Dependencies

- core: 1.8.0 -> 1.8.1
- db: 0.11.1 -> 0.11.2


## federation@0.10.0 (2026-11-21)

### Features

- nodeinfo says palm, and Lemmy only to the Lemmy apps listed in PRESENTATIONS

- per-account pattern avatars in place of the green dot

### Fixes

- serve attachment as a list, so Lemmy 0.19 can read fetched posts

### Dependencies

- core: 1.7.0 -> 1.8.0
- db: 0.11.0 -> 0.11.1


## federation@0.9.0 (2026-11-20)

### Features

- mint new posts as /post/{id} and /comment/{id}
  Older posts keep /objects/{id}; all three paths resolve.

### Dependencies

- core: 1.6.0 -> 1.7.0
- db: 0.10.0 -> 0.11.0


## federation@0.8.2 (2026-11-20)

### Fixes

- address community posts so Lemmy accepts them


## federation@0.8.1 (2026-11-20)

### Fixes

- skip LD signature checks on deliveries signed by their actor


## federation@0.8.0 (2026-11-20)

### Features

- runners transcode any uploaded video
  Videos from Lemmy, Mastodon and Pixelfed apps get HLS too, and a file that
  doesn't play everywhere is replaced by the runner's H.264 MP4. With a
  transcoder, MOV, WebM, MKV, AVI and 3GP are taken, up to 75 MB.

### Dependencies

- core: 1.5.1 -> 1.6.0
- db: 0.9.1 -> 0.10.0


## federation@0.7.0 (2026-11-20)

### Features

- PeerTube apps, and video hosting
  Watching from PeerTube apps over videos federated here; uploads to R2, with
  thumbnails, renditions and HLS from Media Transformations, peertube-runner or
  Stream when bound.

### Dependencies

- core: 1.4.0 -> 1.5.0
- db: 0.7.0 -> 0.8.0


## federation@0.6.0 (2026-11-20)

### Features

- Pixelfed stories

### Dependencies

- core: 1.3.0 -> 1.4.0
- db: 0.6.0 -> 0.7.0


## federation@0.5.2 (2026-11-20)

### Fixes

- show pictures as image posts in Lemmy apps
  Statuses' uploads and Lemmy's untyped Image attachments become the post's
  link; statuses join the Lemmy profile; orphaned community comments are dropped.

### Dependencies

- core: 1.2.0 -> 1.3.0
- db: 0.5.1 -> 0.6.0


## federation@0.5.1 (2026-11-20)

### Fixes

- keep signing actors a day, so key checks skip the fetch

- skip Fedify for paths it doesn't serve, and look up media hosts by index

- fewer D1 rows read and written
  Remote votes on remote posts kept by actor ID without accounts; WITHOUT ROWID votes, post_tags and fedify_kv; an index for local accounts; site counts and known servers memoised; score sorts consider the newest 200 posts; remote documents cached in memory.

### Dependencies

- db: 0.5.0 -> 0.5.1


## federation@0.5.0 (2026-11-19)

### Features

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


## federation@0.4.4 (2026-11-18)

### Fixes

- communities nobody here subscribes to no longer fill the database

### Dependencies

- db: 0.4.2 -> 0.4.3


## federation@0.4.3 (2026-11-17)

### Fixes

- community backfill one post per queue job; cut-off thread fetches retried sooner

### Dependencies

- core: 1.1.0 -> 1.1.1
- db: 0.4.1 -> 0.4.2


## federation@0.4.2 (2026-11-17)

### Fixes

- quick follow/unfollow could end the newer follow; search results showed zero counts


## federation@0.4.1 (2026-11-17)

### Fixes

- lighter Mastodon timelines; link previews fetched apart from deliveries

- opening a slow server's profile or thread no longer stalls the app

### Dependencies

- db: 0.4.0 -> 0.4.1


## federation@0.4.0 (2026-11-17)

### Features

- Mastodon follows no longer show as Lemmy subscriptions

### Dependencies

- db: 0.3.0 -> 0.4.0


## federation@0.3.0 (2026-11-17)

### Features

- quote permissions and approvals

### Fixes

- keep values, not pending promises, between requests

### Dependencies

- db: 0.2.0 -> 0.3.0


## federation@0.2.0 (2026-11-17)

### Features

- account moves, deletion and export

- sign a retry when a server refuses an unsigned fetch

- polls, edit history, scheduled posts and quotes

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


## federation@0.1.1 (2026-11-16)

### Fixes

- send at once when the queue refuses, and to one recipient always
  Once the free plan's daily queue operations were used up (they're shared
  by every Worker on the account), nothing palm sent got out: accepting a
  follow threw inside the inbox handler, so the follower's server got a
  500, and new posts went nowhere.

  Activities now go through one helper. A single recipient (accepting a
  follow, notifying a reply's author) is sent straight away, since it's
  one cheap request. Several still go through the queue, and if it
  refuses, they're sent in the request instead of being lost.


## federation@0.1.0 (2026-11-16)

### Features

- fill in a remote thread's earlier comments from its own server
  Lemmy doesn't publish a post's replies over ActivityPub, so palm reads
  Lemmy's comment list or Mastodon's context from the post's server, and walks
  the replies collection for anything else. At most every 15 minutes a thread.

- carry hashtags on objects, and keep them from received posts

- take inbox deliveries at once and check them in a queue job
  Verifying a delivery (fetching the sender's key, parsing the activity) cost
  16-30 ms of CPU per request. With a queue, the request now only stores the
  delivery; a queue job runs it through Fedify's checks as it arrived.

- fetch a remote person's counts, and their recent posts when their profile is opened

- drop activities from blocked servers and banned people, and send them nothing

- federate communities and take in remote content
  Communities are Group actors at /c/{name} on a second Fedify federation.
  The shared inbox listeners store posts, comments, votes, boosts and follows
  from other servers when someone here would see them. Delivery tasks cover
  posts, edits, deletes, votes, boosts, follows, subscriptions and profiles,
  and local communities relay their activity to followers, as Lemmy does.

- deliver through a Cloudflare Queue, signing with RSA only
  Posting enqueues a task; a queue job builds and signs the activity, and
  Fedify fans out per inbox as further jobs. Received activities queue too.

- carry images as Note attachments

- give titled posts a name and keep community posts local for now

- serve posts as Notes, fill the outbox and deliver Create and Delete to followers

- answer nodeinfo as Lemmy, with palm's version as build metadata
  Voyager checks the handle's domain for Lemmy >=0.19 before it will use an
  account, so the bare domain has to say lemmy. The name can only be one
  lowercase word; palm shows in the version, repository and metadata.

- add WebFinger, Person actors, followers and nodeinfo on Fedify
  Follows of local accounts are recorded and accepted straight away; Undo
  removes them. Fedify's key-value store lives in D1, since free Workers KV
  allows only 1,000 writes a day.

### Fixes

- count relayed votes on remote posts without Fedify
  Most of a busy Lemmy community's deliveries are votes. A vote, or an
  undone vote, on a remote post palm keeps is now checked against its
  HTTP signature here (keys cached in the new remote_keys table) and
  written straight to D1, with a placeholder account for a voter palm
  hasn't seen. Fedify no longer parses it as JSON-LD or fetches the
  voter's profile and follower counts. Anything that can't be checked
  this way goes through Fedify as before.

- handle received activities in the request, not the queue
  Each queued delivery cost six of the free plan's 10,000 daily queue
  operations (palm's own deferral, then Fedify's inbox queue), and a few
  busy lemmy.world communities send over a thousand an hour, so the limit
  went within an hour. The queue now carries outgoing delivery only.

  Votes, undone votes and deletes about posts or people palm doesn't hold
  are answered 202 and dropped before Fedify parses them and checks their
  signature. A task the queue refuses runs in the request instead.

- leave boost rows out of outboxes and object lookups

- count a remote Lemmy post or comment as upvoted by its author, as Lemmy does

- give actors an outbox, which Lemmy requires
  Lemmy deserialises Person with a required outbox and silently drops actors
  without one, so lemmy.nz couldn't resolve @jason@palm-test.1j.nz while
  Mastodon could. The outbox is empty until palm stores posts.

### Dependencies

- core: 0.1.0 -> 1.0.0
- db: 0.0.0 -> 0.1.0
