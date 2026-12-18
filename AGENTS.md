# Working on palm

palm is a multi-user ActivityPub server on Cloudflare Workers, used through
existing Lemmy and Mastodon apps, with one identity per person. Federation is
built on [Fedify](https://fedify.dev). The build plan and its decisions live
outside this repo (the Palm project's `palm-decisions.md`).

## Layout

- `packages/core` (`@palm/core`): the config model (`defineConfig`), host
  routing (`resolveSurface`), the request context and the ActivityPub URL
  scheme (`urls`).
- `packages/auth`: password hashing (PBKDF2), Lemmy JWTs and tokens, on Web
  Crypto so the Worker and the CLI share them.
- `packages/db`: the D1 schema as self-applying migrations (`migrate`), and the
  queries. Append-only migrations; see `migrations.ts`.
- `packages/adapter-lemmy`, `packages/adapter-mastodon`: the client APIs as
  Hono apps over palm's data. Unknown endpoints are logged as
  `{"palm":"unknown_endpoint"}` so the next one to build shows in the logs.
  The Pixelfed app is served by the Mastodon adapter too (`pixelfed.ts`):
  Pixelfed's API is Mastodon's plus extra fields, added only for Pixelfed
  apps (`_pe=1`, `X-PIXELFED-APP` or an app named for Pixelfed), and its own
  endpoints under `/api/v1.1`, `/api/v1.2`, `/api/v2.1` and `/api/pixelfed`. The app checks
  `/api/nodeinfo/2.0.json` for "pixelfed" (the App Store build reads
  `/api/v2.1/config`'s version); standard nodeinfo says palm (see below).
- `packages/adapter-peertube`: the PeerTube client API (PeerTube's apps),
  on the bare domain beside Mastodon's: PeerTube's sections of `/api/v1`
  (videos, users, video-channels, config...) aren't Mastodon's, and its
  accounts are named where Mastodon's are numbered (`isPeerTubePath`).
  Channels are communities; a video is a post with a row in `videos`. Uploads
  (`upload.ts`) go to R2, and what happens next depends on the bindings
  (`capabilities`): the MP4 as uploaded (read by `mp4.ts`), a frame as the
  thumbnail (`MEDIA_TRANSFORMS`), Stream's renditions (`STREAM`, polled by
  the cron in `maintenance.ts`), or PeerTube's remote runners
  (`PEERTUBE_RUNNER_TOKEN`, `runner.ts`). Local videos federate as
  PeerTube's Video, built and sent as JSON (`federation/src/videos.ts`):
  Fedify would drop PeerTube's fields.
- `packages/federation`: ActivityPub on Fedify: WebFinger, Person actors,
  followers, the inboxes and nodeinfo, with Fedify's key-value store on D1
  (`D1KvStore`) and its message queue on a Cloudflare Queue
  (`CloudflareMessageQueue`). Outgoing delivery to several inboxes runs as queue
  jobs, which the same Worker consumes; a single recipient is sent at once, and
  anything the queue refuses (the daily quota is account-wide) is sent at once
  too (`send` in `shared.ts`). Received activities are mostly handled in the request:
  a busy Lemmy community sends over a thousand an hour, and each queue
  message costs three of the free plan's 10,000 daily operations. New posts
  (not replies) are the exception: storing one costs 40-150 ms of CPU, so
  they're queued as they arrived and checked in the job (`defer.ts`). Each
  delivery that reaches Fedify logs `{"palm":"inbox_received"}` with its type.
  Failed deliveries retry on a spread-out schedule and refused ones (4xx) are
  dropped (`delivery-policy.ts` in core). Votes and
  deletes about things palm doesn't hold are dropped before Fedify parses them
  (`prefilter.ts`). Deliveries are signed with the
  RSA key alone: the Ed25519 Object Integrity Proof costs several times the
  rest of signing. Two federations share the database: people at
  `/users/{name}` and communities (Lemmy Groups) at `/c/{name}`, because
  Fedify allows one actor path per federation.

Remote people, communities and posts live in the same tables as local ones
(`accounts`, `communities`, `posts`), marked by their `ap_id`; local rows have
none. palm keeps a remote post only if someone here would see it, and a daily
cron prunes old remote posts nobody here touched. Other servers' votes on
other servers' posts only move a score, so they're kept by the voter's
ActivityPub ID (`remote_votes`), with no account row. Fedify's cache of remote
documents stays in memory, except actors, kept a day in D1 too: Fedify fetches
the actor behind every signing key to check it owns the key.
- Chat (`packages/db/src/chat.ts`, `packages/federation/src/chat.ts`,
  `packages/web/src/chat.ts`): Discord-style chat servers, federated as
  Harmony (mony.lol) does. A server is a Group at `/servers/{uuid}` with
  `harmony:type: ChatServer` and its channels inline; the instance hosting it
  checks members and relays their messages as `Announce`s from the Group to
  the other member instances' copies (`/servers/{uuid}/inbox` on each), never
  back to the sender. palm hosts servers (signing as the Group with a copy of
  the owner's key) and keeps copies of servers its people joined elsewhere.
  Messages are `chat_messages` rows, not posts, at `/messages/{uuid}`. These
  activities aren't Fedify's: they're built, signed and checked in chat.ts,
  before Fedify sees a delivery. The web app reaches it through
  `/api/palm/v1/chat`, and hears about changes on the streaming object's
  `palm:chat` stream. The wire format follows Harmony's reference
  (docs/federation/reference.md in its repo): `harmony:serverId` is the
  group's UUID, `harmony:rawContent` is a list of message parts, a channel's
  URL is matched by its UUID (members write it with their own domain), polls
  are `harmony:poll` on a Note with final votes and the Group's `Update` of
  the `Question` for counts, a webhook's message is the Group's own with
  `harmony:author`, roles are `harmony:roles` plus `harmony:MemberRoles`, and
  private channels (`harmony:private`) are relayed only to instances whose
  members may all see them. End-to-end encrypted channels (`harmony:encryption`)
  are readable only in browsers on the hosting instance, as on Harmony: the
  web app's `lib/e2ee.ts` encrypts with per-device keys palm never sees
  (devices, wrapped session keys and key requests under `/api/palm/v1/chat`),
  and other instances get `harmony:encrypted` Notes they can't read or answer.
  Notices (someone joined, left, was removed) are rows with `system` set and
  no author, posted in the group's first open text channel and sent as the
  Group's own Note with `harmony:system`. A sticker is an attachment with
  `sticker` set, sent as Harmony's two message parts. Group DMs aren't chat:
  they're direct posts that mention everyone, read through Mastodon's
  conversations. Voice and video aren't carried. Copies of
  groups elsewhere keep 90 days of messages (the 03:00 UTC cron prunes).
- Emoji reactions on posts (`post_reactions`): an `EmojiReact` (FEP-c0e0) or a
  `Like` carrying an emoji (Misskey) is kept beside the favourite it also
  counts as, and shown as Pleroma's `pleroma.emoji_reactions` on statuses,
  with Pleroma's reaction endpoints. Sent per receiving software (nodeinfo,
  kept a week): `EmojiReact` to Pleroma, Akkoma, Harmony and the unknown,
  Misskey's `Like` to its family, nothing to Mastodon, Lemmy and others that
  would read a `Like` as a favourite or vote.
- `packages/web`: plain HTML pages for share links (profiles at `/@name`,
  posts at `/@name/id`, `/post/id` and `/comment/id`, communities at `/c/name`),
  with Open Graph tags, a few lines of CSS and no JavaScript. Browsers on an
  actor's or object's ID land on these; ActivityPub clients asking for these
  URLs are sent to the object. Only public and unlisted posts show. Other
  servers' people and communities redirect to their own pages, and so do their
  posts unless someone here posted or commented in the thread (or it's in a
  local community).
  Each person's human.json (codeberg.org/robida/human.json) is here too, at
  `/@name/human.json`, linked from their pages under `/@name`; bots have none.
  So is palm's own API, `/api/palm/v1` (`api.ts`), for what no app's API
  covers: vouches, and how many hops along vouches each person is from the
  one asking (`/humans`: palm's own people from D1, other sites' human.json
  read and kept a day in `human_docs`, a few per request), and other servers
  for feeds that reach past this one (`/servers`: the servers behind what
  someone follows, or the busiest palm has seen, with the client APIs their
  nodeinfo says they answer; `/remote`: a read-only fetch of a few public
  timeline paths, for servers whose CORS rules keep browsers out). Signed in
  with palm's Mastodon OAuth tokens.
- `packages/web-app`: palm's web app, in Svelte 5, built by Vite into
  `dist/` (`scripts/embed.mjs` turns the build into a module the worker
  imports, plus `about.json`: every package's changelog and the libraries
  palm ships). It talks to palm's own Mastodon, Lemmy and PeerTube APIs like
  any app; one Mastodon OAuth token (PKCE) works for all three. The worker
  serves its files from memory at `/_palm/app/`, and the app on palm's URLs:
  its own pages (`/local`, `/settings/...`, `/login/callback`) always, and the
  public pages (`/`, `/@name`, `/post/1`, `/c/name`) once a browser carries
  the `palm_web` cookie; signed-out browsers get the plain pages with the
  app's tags added (`apps/worker/src/app-shell.ts`). `pnpm install` builds it
  (its `prepare` script), so typecheck, tests and deploys find `dist/`.
- `packages/cli`: admin commands run locally (`pnpm palm user create ...`,
  `pnpm palm user keys|alias|move|delete|export|import ...`, `pnpm palm community create ...`,
  `pnpm palm invite create ...`). Signing keys are generated here, not in the
  Worker, because key generation is too slow for the free CPU limit; invites
  carry a key pair for whoever signs up with them. The worker package ships
  it bundled as its `palm` bin (`dist/cli.js`), so instance repos run
  `pnpm palm ...`; `--domain` and `--db` default to their package.json's
  `"palm"` field or `PALM_DOMAIN` / `PALM_DB`.

All of the above are internal and never published.

- `apps/worker` (`@jason-s13r/palm-worker`): the one published package.
  `createPalm(config)` returns the Worker for a deployment. Built with tsup into
  a single bundle with `@palm/*` inlined.
- `apps/worker/staging`: palm's own staging instance, deployed from `main` to
  Homeflare (self-hosted, on celld) rather than Cloudflare, so it also shows
  where celld differs. Real deployments live in their own repos (see
  `wrangler.template.jsonc`).

`@fedify/fedify` stays external to the bundle, along with `temporal-polyfill`
(Fedify's own Temporal, which palm uses for ActivityPub dates); they're the
published package's dependencies.

Nodeinfo answers as palm, except to the clients listed in `PRESENTATIONS`
(`packages/core/src/presentation.ts`), matched by User-Agent or Origin. Lemmy
apps are told Lemmy, with palm's version as semver build metadata
(`0.19.9+palm.X.Y.Z`): Voyager saves an account under the handle's domain and
then only talks to that domain, after checking its nodeinfo for Lemmy >=0.19.
Pixelfed servers are pointed at the Pixelfed nodeinfo, so they send stories.
A client that needs another software's name gets a row there.

Both client APIs answer on the bare domain as well as on their own hosts, so
people sign in with the domain in their handle. Apps build the handle from the
host they signed in to (the Mastodon iOS app uses the host of the account's
`url`, and matches it to that host to find the signed-in account). The paths
don't overlap: Lemmy's API is `/api/v3`, Mastodon's `/api/v1`, `/api/v2` and
`/oauth`.

## Commands

- `pnpm install`
- `pnpm typecheck`
- `pnpm test` (the worker's tests run inside workerd through
  `@cloudflare/vitest-plugin`)
- `pnpm --filter @jason-s13r/palm-worker build`
- `pnpm dev` (wrangler dev on the staging entry)

## Rules that matter

- **Work goes straight to `main`.** No PRs or feature branches for now.
- **No session references in commits or PR text.** A Co-Authored-By line is fine.
- **Commit messages are one line, 100 characters at most, with no body.** dispat
  copies a commit's body into the changelog, so a body makes the release notes
  balloon. A Co-Authored-By trailer is fine.
- **Commits are conventional and scoped to a package folder**: `feat(core):`,
  `fix(worker):`, `feat(core,worker)!:`. Repo-wide changes use `repo`
  (`chore(repo):`, `ci(repo):`, `docs(repo):`). dispat computes versions from
  these, so a wrong scope means a wrong release; see `dispat.yaml` for what
  counts as breaking. A change in an internal package only reaches deployments
  when the worker is released too, so scope it as well (`fix(federation,worker):`)
  or use `^` to reach consumers (`fix(federation)^:`).
- **Never hand-edit versions** in `package.json` or `apps/worker/src/version.ts`.
  dispat writes them.
- **Nothing deployment-specific in this repo.** No real domains, IDs or names
  beyond the staging instance. Deployments pass a config to `createPalm`.
- **ActivityPub IDs are permanent** once another server has seen them. Changes
  to how they're minted are breaking and need a deliberate decision.
- **Free-tier budget**: 10 ms CPU per request, Workers KV avoided (1,000 writes
  a day), D1 capped at 500 MB per database. Keep hot paths cheap and measure.
- **Expand-then-contract migrations** (from M1): add first, drop a release
  later, so a rollback still matches the schema.
