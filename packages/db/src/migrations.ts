/**
 * palm's schema, as an ordered list of migrations the Worker applies itself
 * (see migrate.ts). A deployment needs no migration step in its deploy command.
 *
 * Rules, so a rollback to the previous release still works:
 *   * append only: never edit or reorder a migration that has shipped;
 *   * expand then contract: add tables and columns first, drop them a release
 *     after nothing reads them;
 *   * statements are separated by a line that is just ";".
 */
export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: "accounts, sessions and oauth",
    sql: `
CREATE TABLE IF NOT EXISTS palm_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
)
;
CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  domain TEXT NOT NULL,
  username TEXT NOT NULL COLLATE NOCASE,
  display_name TEXT,
  bio TEXT,
  password_hash TEXT,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  created_at INTEGER NOT NULL,
  UNIQUE (domain, username)
)
;
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  client TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  revoked_at INTEGER
)
;
CREATE INDEX IF NOT EXISTS sessions_account ON sessions (account_id)
;
CREATE TABLE IF NOT EXISTS oauth_apps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id TEXT NOT NULL UNIQUE,
  client_secret TEXT NOT NULL,
  name TEXT NOT NULL,
  website TEXT,
  redirect_uris TEXT NOT NULL,
  scopes TEXT NOT NULL,
  created_at INTEGER NOT NULL
)
;
CREATE TABLE IF NOT EXISTS oauth_codes (
  code_hash TEXT PRIMARY KEY,
  app_id INTEGER NOT NULL REFERENCES oauth_apps (id),
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  redirect_uri TEXT NOT NULL,
  scopes TEXT NOT NULL,
  code_challenge TEXT,
  expires_at INTEGER NOT NULL
)
;
CREATE TABLE IF NOT EXISTS oauth_tokens (
  token_hash TEXT PRIMARY KEY,
  app_id INTEGER NOT NULL REFERENCES oauth_apps (id),
  account_id INTEGER REFERENCES accounts (id),
  scopes TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  revoked_at INTEGER
)
;
CREATE INDEX IF NOT EXISTS oauth_tokens_account ON oauth_tokens (account_id)
`,
  },
  {
    version: 2,
    name: "actor keys, followers and fedify's key-value store",
    sql: `
CREATE TABLE IF NOT EXISTS actor_keys (
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  algorithm TEXT NOT NULL CHECK (algorithm IN ('RSASSA-PKCS1-v1_5', 'Ed25519')),
  public_jwk TEXT NOT NULL,
  private_jwk TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, algorithm)
)
;
CREATE TABLE IF NOT EXISTS followers (
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  actor_id TEXT NOT NULL,
  inbox TEXT NOT NULL,
  shared_inbox TEXT,
  follow_id TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, actor_id)
)
;
CREATE TABLE IF NOT EXISTS fedify_kv (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  expires_at INTEGER
)
;
CREATE INDEX IF NOT EXISTS fedify_kv_expires ON fedify_kv (expires_at) WHERE expires_at IS NOT NULL
`,
  },
  {
    version: 3,
    name: "local posts",
    sql: `
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  content_source TEXT NOT NULL,
  content_html TEXT NOT NULL,
  spoiler_text TEXT NOT NULL DEFAULT '',
  sensitive INTEGER NOT NULL DEFAULT 0,
  visibility TEXT NOT NULL CHECK (visibility IN ('public', 'unlisted', 'private', 'direct')),
  language TEXT,
  in_reply_to TEXT,
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
)
;
CREATE INDEX IF NOT EXISTS posts_account ON posts (account_id, id)
;
CREATE INDEX IF NOT EXISTS posts_public ON posts (visibility, id) WHERE deleted_at IS NULL
;
CREATE INDEX IF NOT EXISTS posts_in_reply_to ON posts (in_reply_to) WHERE in_reply_to IS NOT NULL
`,
  },
  {
    version: 4,
    name: "communities, threads and votes",
    sql: `
CREATE TABLE IF NOT EXISTS communities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  domain TEXT NOT NULL,
  name TEXT NOT NULL COLLATE NOCASE,
  title TEXT NOT NULL,
  description TEXT,
  nsfw INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  UNIQUE (domain, name)
)
;
CREATE TABLE IF NOT EXISTS community_keys (
  community_id INTEGER NOT NULL REFERENCES communities (id),
  algorithm TEXT NOT NULL CHECK (algorithm IN ('RSASSA-PKCS1-v1_5', 'Ed25519')),
  public_jwk TEXT NOT NULL,
  private_jwk TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (community_id, algorithm)
)
;
CREATE TABLE IF NOT EXISTS community_subscriptions (
  community_id INTEGER NOT NULL REFERENCES communities (id),
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (community_id, account_id)
)
;
CREATE INDEX IF NOT EXISTS community_subscriptions_account ON community_subscriptions (account_id)
;
ALTER TABLE posts ADD COLUMN community_id INTEGER REFERENCES communities (id)
;
ALTER TABLE posts ADD COLUMN title TEXT
;
ALTER TABLE posts ADD COLUMN link_url TEXT
;
ALTER TABLE posts ADD COLUMN root_id INTEGER REFERENCES posts (id)
;
ALTER TABLE posts ADD COLUMN parent_id INTEGER REFERENCES posts (id)
;
ALTER TABLE posts ADD COLUMN path TEXT
;
ALTER TABLE posts ADD COLUMN updated_at INTEGER
;
CREATE INDEX IF NOT EXISTS posts_community ON posts (community_id, id) WHERE root_id IS NULL
;
CREATE INDEX IF NOT EXISTS posts_root ON posts (root_id, path) WHERE root_id IS NOT NULL
;
CREATE TABLE IF NOT EXISTS votes (
  post_id INTEGER NOT NULL REFERENCES posts (id),
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  score INTEGER NOT NULL CHECK (score IN (-1, 1)),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, account_id)
)
`,
  },
  {
    version: 5,
    name: "media",
    sql: `
CREATE TABLE IF NOT EXISTS media (
  id TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  description TEXT,
  delete_token TEXT NOT NULL,
  post_id INTEGER REFERENCES posts (id),
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
)
;
CREATE INDEX IF NOT EXISTS media_post ON media (post_id, position) WHERE post_id IS NOT NULL
`,
  },
  {
    version: 6,
    name: "remote actors, follows and notifications",
    sql: `
ALTER TABLE accounts ADD COLUMN ap_id TEXT
;
ALTER TABLE accounts ADD COLUMN inbox TEXT
;
ALTER TABLE accounts ADD COLUMN shared_inbox TEXT
;
ALTER TABLE accounts ADD COLUMN profile_url TEXT
;
ALTER TABLE accounts ADD COLUMN avatar_url TEXT
;
ALTER TABLE accounts ADD COLUMN header_url TEXT
;
ALTER TABLE accounts ADD COLUMN actor_type TEXT
;
ALTER TABLE accounts ADD COLUMN fetched_at INTEGER
;
CREATE UNIQUE INDEX IF NOT EXISTS accounts_ap_id ON accounts (ap_id) WHERE ap_id IS NOT NULL
;
ALTER TABLE communities ADD COLUMN ap_id TEXT
;
ALTER TABLE communities ADD COLUMN inbox TEXT
;
ALTER TABLE communities ADD COLUMN shared_inbox TEXT
;
ALTER TABLE communities ADD COLUMN profile_url TEXT
;
ALTER TABLE communities ADD COLUMN icon_url TEXT
;
ALTER TABLE communities ADD COLUMN banner_url TEXT
;
ALTER TABLE communities ADD COLUMN outbox_url TEXT
;
ALTER TABLE communities ADD COLUMN fetched_at INTEGER
;
CREATE UNIQUE INDEX IF NOT EXISTS communities_ap_id ON communities (ap_id) WHERE ap_id IS NOT NULL
;
ALTER TABLE posts ADD COLUMN ap_id TEXT
;
ALTER TABLE posts ADD COLUMN url TEXT
;
ALTER TABLE posts ADD COLUMN attachments TEXT
;
CREATE UNIQUE INDEX IF NOT EXISTS posts_ap_id ON posts (ap_id) WHERE ap_id IS NOT NULL
;
CREATE INDEX IF NOT EXISTS posts_in_reply_to_all ON posts (in_reply_to) WHERE in_reply_to IS NOT NULL
;
ALTER TABLE community_subscriptions ADD COLUMN state TEXT NOT NULL DEFAULT 'accepted'
;
ALTER TABLE community_subscriptions ADD COLUMN follow_ap_id TEXT
;
CREATE TABLE IF NOT EXISTS account_follows (
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  target_id INTEGER NOT NULL REFERENCES accounts (id),
  state TEXT NOT NULL DEFAULT 'accepted' CHECK (state IN ('pending', 'accepted')),
  follow_ap_id TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, target_id)
)
;
CREATE INDEX IF NOT EXISTS account_follows_target ON account_follows (target_id)
;
CREATE TABLE IF NOT EXISTS community_followers (
  community_id INTEGER NOT NULL REFERENCES communities (id),
  actor_id TEXT NOT NULL,
  inbox TEXT NOT NULL,
  shared_inbox TEXT,
  follow_id TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (community_id, actor_id)
)
;
CREATE TABLE IF NOT EXISTS boosts (
  post_id INTEGER NOT NULL REFERENCES posts (id),
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  ap_id TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, account_id)
)
;
CREATE INDEX IF NOT EXISTS boosts_account ON boosts (account_id, created_at)
;
CREATE TABLE IF NOT EXISTS bookmarks (
  post_id INTEGER NOT NULL REFERENCES posts (id),
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, account_id)
)
;
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  kind TEXT NOT NULL CHECK (kind IN ('mention', 'reply', 'follow', 'follow_request', 'favourite', 'reblog')),
  from_account_id INTEGER NOT NULL REFERENCES accounts (id),
  post_id INTEGER REFERENCES posts (id),
  read INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
)
;
CREATE INDEX IF NOT EXISTS notifications_account ON notifications (account_id, id)
;
CREATE TABLE IF NOT EXISTS mentions (
  post_id INTEGER NOT NULL REFERENCES posts (id),
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  PRIMARY KEY (post_id, account_id)
)
`,
  },
  {
    version: 7,
    name: "moderation and invites",
    sql: `
ALTER TABLE accounts ADD COLUMN banned_at INTEGER
;
CREATE TABLE IF NOT EXISTS blocked_domains (
  domain TEXT PRIMARY KEY,
  reason TEXT,
  created_at INTEGER NOT NULL
)
;
CREATE TABLE IF NOT EXISTS invites (
  code TEXT PRIMARY KEY,
  domain TEXT NOT NULL,
  key_pairs TEXT NOT NULL,
  used_by INTEGER REFERENCES accounts (id),
  used_at INTEGER,
  created_at INTEGER NOT NULL
)
`,
  },
  {
    version: 8,
    name: "remote profile counts and outboxes",
    sql: `
ALTER TABLE accounts ADD COLUMN outbox_url TEXT
;
ALTER TABLE accounts ADD COLUMN followers_count INTEGER
;
ALTER TABLE accounts ADD COLUMN following_count INTEGER
;
ALTER TABLE accounts ADD COLUMN statuses_count INTEGER
;
ALTER TABLE accounts ADD COLUMN outbox_fetched_at INTEGER
`,
  },
  {
    version: 9,
    name: "boosts in timelines",
    sql: `
ALTER TABLE posts ADD COLUMN reblog_of INTEGER REFERENCES posts (id)
;
CREATE INDEX IF NOT EXISTS posts_reblog_of ON posts (reblog_of) WHERE reblog_of IS NOT NULL
`,
  },
  {
    version: 10,
    name: "hashtags",
    sql: `
CREATE TABLE IF NOT EXISTS post_tags (
  post_id INTEGER NOT NULL REFERENCES posts (id),
  tag TEXT NOT NULL,
  PRIMARY KEY (post_id, tag)
)
;
CREATE INDEX IF NOT EXISTS post_tags_tag ON post_tags (tag, post_id)
`,
  },
  {
    version: 11,
    name: "thread backfill marker",
    sql: `
ALTER TABLE posts ADD COLUMN thread_fetched_at INTEGER
`,
  },
  {
    version: 12,
    name: "remote signing keys",
    sql: `
CREATE TABLE IF NOT EXISTS remote_keys (
  key_id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  pem TEXT NOT NULL,
  fetched_at INTEGER NOT NULL
)
`,
  },
  {
    version: 13,
    name: "replies by parent",
    sql: `
CREATE INDEX IF NOT EXISTS posts_parent ON posts (parent_id) WHERE parent_id IS NOT NULL
`,
  },
  {
    version: 14,
    name: "blocks and mutes",
    sql: `
CREATE TABLE IF NOT EXISTS account_blocks (
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  target_id INTEGER NOT NULL REFERENCES accounts (id),
  kind TEXT NOT NULL CHECK (kind IN ('block', 'mute')),
  hide_notifications INTEGER NOT NULL DEFAULT 1,
  expires_at INTEGER,
  block_ap_id TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, target_id, kind)
)
;
CREATE TABLE IF NOT EXISTS community_blocks (
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  community_id INTEGER NOT NULL REFERENCES communities (id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, community_id)
)
;
CREATE TABLE IF NOT EXISTS user_domain_blocks (
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  domain TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, domain)
)
`,
  },
  {
    version: 15,
    name: "link previews",
    sql: `
CREATE TABLE IF NOT EXISTS link_cards (
  url TEXT PRIMARY KEY,
  title TEXT,
  description TEXT,
  image TEXT,
  provider TEXT,
  fetched_at INTEGER NOT NULL
)
`,
  },
  {
    version: 16,
    name: "locked accounts, pins and featured tags",
    sql: `
ALTER TABLE accounts ADD COLUMN locked INTEGER NOT NULL DEFAULT 0
;
ALTER TABLE followers ADD COLUMN pending INTEGER NOT NULL DEFAULT 0
;
CREATE TABLE IF NOT EXISTS pinned_posts (
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  post_id INTEGER NOT NULL REFERENCES posts (id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, post_id)
)
;
CREATE TABLE IF NOT EXISTS featured_tags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  tag TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (account_id, tag)
)
`,
  },
  {
    version: 17,
    name: "reports and community moderation",
    sql: `
ALTER TABLE posts ADD COLUMN locked INTEGER NOT NULL DEFAULT 0
;
ALTER TABLE posts ADD COLUMN featured_community INTEGER NOT NULL DEFAULT 0
;
ALTER TABLE posts ADD COLUMN featured_local INTEGER NOT NULL DEFAULT 0
;
CREATE TABLE IF NOT EXISTS community_mods (
  community_id INTEGER NOT NULL REFERENCES communities (id),
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (community_id, account_id)
)
;
CREATE TABLE IF NOT EXISTS community_bans (
  community_id INTEGER NOT NULL REFERENCES communities (id),
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  reason TEXT,
  expires_at INTEGER,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (community_id, account_id)
)
;
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id INTEGER NOT NULL REFERENCES accounts (id),
  post_id INTEGER REFERENCES posts (id),
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  reason TEXT NOT NULL,
  resolved INTEGER NOT NULL DEFAULT 0,
  resolver_id INTEGER REFERENCES accounts (id),
  ap_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER
)
;
CREATE INDEX IF NOT EXISTS reports_open ON reports (resolved, id)
;
CREATE TABLE IF NOT EXISTS mod_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  mod_id INTEGER NOT NULL REFERENCES accounts (id),
  post_id INTEGER,
  account_id INTEGER,
  community_id INTEGER,
  reason TEXT,
  value INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
)
;
CREATE TABLE IF NOT EXISTS spare_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key_pairs TEXT NOT NULL,
  created_at INTEGER NOT NULL
)
`,
  },
  {
    version: 18,
    name: "lists, followed tags, filters, read and hidden posts",
    sql: `
CREATE TABLE IF NOT EXISTS lists (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  title TEXT NOT NULL,
  replies_policy TEXT NOT NULL DEFAULT 'list',
  exclusive INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
)
;
CREATE TABLE IF NOT EXISTS list_members (
  list_id INTEGER NOT NULL REFERENCES lists (id),
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  PRIMARY KEY (list_id, account_id)
)
;
CREATE TABLE IF NOT EXISTS followed_tags (
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  tag TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, tag)
)
;
CREATE TABLE IF NOT EXISTS filters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  title TEXT NOT NULL,
  context TEXT NOT NULL,
  action TEXT NOT NULL DEFAULT 'warn',
  expires_at INTEGER,
  created_at INTEGER NOT NULL
)
;
CREATE TABLE IF NOT EXISTS filter_keywords (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  filter_id INTEGER NOT NULL REFERENCES filters (id),
  keyword TEXT NOT NULL,
  whole_word INTEGER NOT NULL DEFAULT 1
)
;
CREATE TABLE IF NOT EXISTS post_reads (
  account_id INTEGER NOT NULL,
  post_id INTEGER NOT NULL,
  PRIMARY KEY (account_id, post_id)
)
;
CREATE TABLE IF NOT EXISTS post_hides (
  account_id INTEGER NOT NULL,
  post_id INTEGER NOT NULL,
  PRIMARY KEY (account_id, post_id)
)
`,
  },
  {
    version: 19,
    name: "edit history, scheduled posts, polls and quotes",
    sql: `
CREATE TABLE IF NOT EXISTS post_edits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL REFERENCES posts (id),
  content_html TEXT NOT NULL,
  content_source TEXT NOT NULL,
  spoiler_text TEXT NOT NULL DEFAULT '',
  sensitive INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
)
;
CREATE INDEX IF NOT EXISTS post_edits_post ON post_edits (post_id, id)
;
CREATE TABLE IF NOT EXISTS scheduled_statuses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  app_id INTEGER NOT NULL,
  scheduled_at INTEGER NOT NULL,
  params TEXT NOT NULL,
  created_at INTEGER NOT NULL
)
;
CREATE INDEX IF NOT EXISTS scheduled_statuses_due ON scheduled_statuses (scheduled_at)
;
CREATE TABLE IF NOT EXISTS polls (
  post_id INTEGER PRIMARY KEY REFERENCES posts (id),
  options TEXT NOT NULL,
  multiple INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER,
  voters_count INTEGER
)
;
CREATE TABLE IF NOT EXISTS poll_votes (
  post_id INTEGER NOT NULL REFERENCES posts (id),
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  choice INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, account_id, choice)
)
;
ALTER TABLE posts ADD COLUMN quote_of TEXT
`,
  },
  {
    version: 20,
    name: "push subscriptions",
    sql: `
CREATE TABLE IF NOT EXISTS push_subscriptions (
  token_hash TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  alerts TEXT NOT NULL,
  policy TEXT NOT NULL DEFAULT 'all',
  standard INTEGER NOT NULL DEFAULT 0,
  access_token TEXT NOT NULL,
  created_at INTEGER NOT NULL
)
;
CREATE INDEX IF NOT EXISTS push_subscriptions_account ON push_subscriptions (account_id)
`,
  },
  {
    version: 21,
    name: "account moves and deletion",
    sql: `
ALTER TABLE accounts ADD COLUMN moved_to TEXT
;
ALTER TABLE accounts ADD COLUMN also_known_as TEXT
;
ALTER TABLE accounts ADD COLUMN move_sent_at INTEGER
;
ALTER TABLE accounts ADD COLUMN deleted_at INTEGER
`,
  },
  {
    version: 22,
    name: "virtual feeds in home",
    sql: `
CREATE TABLE IF NOT EXISTS home_feeds (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  feed TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, feed)
)
`,
  },
  {
    version: 23,
    name: "quote permissions",
    sql: `
ALTER TABLE posts ADD COLUMN quote_policy TEXT
;
ALTER TABLE posts ADD COLUMN quote_state TEXT
;
ALTER TABLE posts ADD COLUMN quote_authorization TEXT
;
ALTER TABLE accounts ADD COLUMN quote_policy TEXT
;
CREATE TABLE IF NOT EXISTS quote_authorizations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  quoting_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  revoked_at INTEGER,
  UNIQUE (post_id, quoting_id)
)
`,
  },
  {
    version: 24,
    name: "follows per app",
    sql: `
ALTER TABLE account_follows ADD COLUMN mastodon INTEGER NOT NULL DEFAULT 1
;
ALTER TABLE account_follows ADD COLUMN lemmy INTEGER NOT NULL DEFAULT 0
`,
  },
  {
    version: 25,
    name: "profile versions",
    sql: `
ALTER TABLE accounts ADD COLUMN profile_version INTEGER NOT NULL DEFAULT 0
`,
  },
  {
    version: 26,
    name: "idempotency keys",
    sql: `
CREATE TABLE IF NOT EXISTS idempotency_keys (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  post_id INTEGER,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, key)
)
`,
  },
  {
    version: 27,
    name: "follow imports",
    // Follows brought from another server, sent a few at a time by the cron.
    // target is a handle (name@host) or an ActivityPub ID; via is the app the
    // follow shows in, as in account_follows.
    sql: `
CREATE TABLE IF NOT EXISTS follow_imports (
  id INTEGER PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  target TEXT NOT NULL,
  via TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  queued_at INTEGER,
  UNIQUE (account_id, target, via)
)
`,
  },
  {
    version: 28,
    name: "cheaper reads and writes",
    // D1 counts every row an index touches, so: the cron's lookups of local
    // accounts get an index of their own (there are few, among thousands of
    // remote ones); a duplicate index on posts goes; and tables keyed by their
    // primary key are rebuilt WITHOUT ROWID, so a write is one row, not two.
    //
    // Remote votes on remote posts move to remote_votes, keyed by the voter's
    // ActivityPub ID: they only move a score, so the voter needs no account.
    // Fedify's cached remote documents aren't carried over: palm keeps them in
    // memory now (see D1KvStore).
    sql: `
CREATE INDEX IF NOT EXISTS accounts_local ON accounts (id) WHERE ap_id IS NULL
;
DROP INDEX IF EXISTS posts_in_reply_to_all
;
CREATE TABLE IF NOT EXISTS remote_votes (
  post_id INTEGER NOT NULL REFERENCES posts (id),
  actor TEXT NOT NULL,
  score INTEGER NOT NULL CHECK (score IN (-1, 1)),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, actor)
) WITHOUT ROWID
;
INSERT OR IGNORE INTO remote_votes (post_id, actor, score, created_at)
SELECT v.post_id, a.ap_id, v.score, v.created_at
FROM votes v JOIN accounts a ON a.id = v.account_id JOIN posts p ON p.id = v.post_id
WHERE a.ap_id IS NOT NULL AND p.ap_id IS NOT NULL
;
CREATE TABLE votes_new (
  post_id INTEGER NOT NULL REFERENCES posts (id),
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  score INTEGER NOT NULL CHECK (score IN (-1, 1)),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, account_id)
) WITHOUT ROWID
;
INSERT INTO votes_new (post_id, account_id, score, created_at)
SELECT v.post_id, v.account_id, v.score, v.created_at
FROM votes v JOIN accounts a ON a.id = v.account_id JOIN posts p ON p.id = v.post_id
WHERE a.ap_id IS NULL OR p.ap_id IS NULL
;
DROP TABLE votes
;
ALTER TABLE votes_new RENAME TO votes
;
CREATE TABLE post_tags_new (
  post_id INTEGER NOT NULL REFERENCES posts (id),
  tag TEXT NOT NULL,
  PRIMARY KEY (post_id, tag)
) WITHOUT ROWID
;
INSERT INTO post_tags_new (post_id, tag) SELECT t.post_id, t.tag FROM post_tags t JOIN posts p ON p.id = t.post_id
;
DROP TABLE post_tags
;
ALTER TABLE post_tags_new RENAME TO post_tags
;
CREATE INDEX IF NOT EXISTS post_tags_tag ON post_tags (tag, post_id)
;
CREATE TABLE fedify_kv_new (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  expires_at INTEGER
) WITHOUT ROWID
;
INSERT INTO fedify_kv_new (key, value, expires_at)
SELECT key, value, expires_at FROM fedify_kv
WHERE key NOT LIKE '_fedify' || char(31) || 'remoteDocument' || char(31) || '%'
  AND (expires_at IS NULL OR expires_at > unixepoch())
;
DROP TABLE fedify_kv
;
ALTER TABLE fedify_kv_new RENAME TO fedify_kv
;
CREATE INDEX IF NOT EXISTS fedify_kv_expires ON fedify_kv (expires_at) WHERE expires_at IS NOT NULL
`,
  },
  {
    version: 29,
    name: "post clients",
    // Which client API (lemmy, mastodon, pixelfed) and app made a local post.
    sql: `
ALTER TABLE posts ADD COLUMN client TEXT
;
ALTER TABLE posts ADD COLUMN client_app TEXT
`,
  },
  {
    version: 30,
    name: "post client devices",
    // The kind of device a local post came from, read from the app's User-Agent.
    sql: `
ALTER TABLE posts ADD COLUMN client_device TEXT
`,
  },
  {
    version: 31,
    name: "stories",
    // Pixelfed's stories: a picture or clip shown to followers for a day.
    // Local stories hold an upload (media_id) and the token other servers
    // fetch them with; other servers' hold their media's URL.
    sql: `
CREATE TABLE IF NOT EXISTS stories (
  id INTEGER PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  ap_id TEXT UNIQUE,
  media_id TEXT,
  media_url TEXT,
  content_type TEXT NOT NULL,
  duration INTEGER NOT NULL DEFAULT 7,
  overlays TEXT,
  can_reply INTEGER NOT NULL DEFAULT 0,
  can_react INTEGER NOT NULL DEFAULT 0,
  token TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  view_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
)
;
CREATE INDEX IF NOT EXISTS stories_account ON stories (account_id, expires_at)
;
CREATE INDEX IF NOT EXISTS stories_expires ON stories (expires_at)
;
CREATE TABLE IF NOT EXISTS story_views (
  story_id INTEGER NOT NULL REFERENCES stories (id),
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  viewed_at INTEGER NOT NULL,
  PRIMARY KEY (story_id, account_id)
) WITHOUT ROWID
;
CREATE TABLE IF NOT EXISTS server_software (
  domain TEXT PRIMARY KEY,
  software TEXT,
  version TEXT,
  checked_at INTEGER NOT NULL
) WITHOUT ROWID
`,
  },
  {
    version: 32,
    name: "videos",
    // PeerTube's side of a post that is a video: one row per Video, local or
    // remote, beside its row in posts. Files, thumbnails and the HLS playlist
    // are kept as their server sent them (JSON). channel_id is the PeerTube
    // channel (a Group, kept in communities). video_history is PeerTube's
    // watch history, per person.
    sql: `
CREATE TABLE IF NOT EXISTS videos (
  post_id INTEGER PRIMARY KEY REFERENCES posts (id),
  uuid TEXT NOT NULL UNIQUE,
  channel_id INTEGER REFERENCES communities (id),
  duration INTEGER NOT NULL DEFAULT 0,
  views INTEGER NOT NULL DEFAULT 0,
  likes INTEGER NOT NULL DEFAULT 0,
  dislikes INTEGER NOT NULL DEFAULT 0,
  state INTEGER NOT NULL DEFAULT 1,
  is_live INTEGER NOT NULL DEFAULT 0,
  category INTEGER,
  licence INTEGER,
  video_language TEXT,
  aspect_ratio REAL,
  thumbnails TEXT,
  files TEXT,
  hls TEXT,
  embed_url TEXT,
  comments_enabled INTEGER NOT NULL DEFAULT 1,
  download_enabled INTEGER NOT NULL DEFAULT 1,
  support TEXT,
  originally_published_at INTEGER,
  fetched_at INTEGER
)
;
CREATE INDEX IF NOT EXISTS videos_channel ON videos (channel_id, post_id)
;
CREATE TABLE IF NOT EXISTS video_history (
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  post_id INTEGER NOT NULL REFERENCES posts (id),
  watched_to INTEGER NOT NULL DEFAULT 0,
  viewed_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, post_id)
) WITHOUT ROWID
;
CREATE INDEX IF NOT EXISTS video_history_recent ON video_history (account_id, viewed_at)
;
ALTER TABLE videos ADD COLUMN media_id TEXT
;
ALTER TABLE videos ADD COLUMN thumbnail_media_id TEXT
;
ALTER TABLE videos ADD COLUMN transcode TEXT
;
CREATE INDEX IF NOT EXISTS videos_transcoding ON videos (post_id) WHERE transcode IS NOT NULL
;
ALTER TABLE communities ADD COLUMN channel_owner_id INTEGER
;
CREATE UNIQUE INDEX IF NOT EXISTS communities_channel_owner ON communities (channel_owner_id) WHERE channel_owner_id IS NOT NULL
;
CREATE TABLE IF NOT EXISTS video_uploads (
  id TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts (id),
  media_id TEXT NOT NULL,
  content_type TEXT NOT NULL,
  r2_upload_id TEXT NOT NULL,
  size INTEGER NOT NULL,
  received INTEGER NOT NULL DEFAULT 0,
  part_size INTEGER,
  parts TEXT NOT NULL DEFAULT '[]',
  meta TEXT NOT NULL,
  created_at INTEGER NOT NULL
)
;
CREATE TABLE IF NOT EXISTS runners (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  last_contact INTEGER,
  created_at INTEGER NOT NULL
)
;
CREATE TABLE IF NOT EXISTS runner_jobs (
  uuid TEXT PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES posts (id),
  type TEXT NOT NULL,
  resolution INTEGER NOT NULL,
  fps INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending',
  runner_id INTEGER,
  job_token_hash TEXT,
  progress INTEGER,
  failures INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
)
;
CREATE INDEX IF NOT EXISTS runner_jobs_state ON runner_jobs (state, created_at)
`,
  },
  {
    version: 33,
    name: "video upload buffering",
    // Apps that send small pieces (the PeerTube app sends 1 MiB): pieces wait
    // in R2 until there's a part's worth (R2 wants 5 MiB parts). chunk_size is
    // the app's piece size, buffered the bytes waiting, chunks how many.
    sql: `
ALTER TABLE video_uploads ADD COLUMN chunk_size INTEGER
;
ALTER TABLE video_uploads ADD COLUMN buffered INTEGER NOT NULL DEFAULT 0
;
ALTER TABLE video_uploads ADD COLUMN chunks INTEGER NOT NULL DEFAULT 0
`,
  },
  {
    version: 34,
    name: "video chapters",
    // A local video's chapters, as PeerTube keeps them: [{ timecode, title }].
    sql: `
ALTER TABLE videos ADD COLUMN chapters TEXT
`,
  },
  {
    version: 35,
    name: "video upload pieces",
    // The pieces of an upload waiting in R2, any size: [{ key, start, length }].
    // The PeerTube app grows its pieces as it goes (1 MiB, then 2 MiB...).
    sql: `
ALTER TABLE video_uploads ADD COLUMN pieces TEXT NOT NULL DEFAULT '[]'
`,
  },
  {
    version: 36,
    name: "lemmy post paths",
    // Local posts from here on are minted as /post/{id} or /comment/{id}, as
    // Lemmy's are; older ones keep /objects/{id}, which other servers hold.
    sql: `
ALTER TABLE posts ADD COLUMN lemmy_path INTEGER NOT NULL DEFAULT 0
`,
  },
  {
    version: 37,
    name: "media dimensions",
    // An image's size, read from its header on upload, for apps' layouts
    // (Mastodon's meta, Pixelfed's grid) and the ActivityPub attachment.
    sql: `
ALTER TABLE media ADD COLUMN width INTEGER
;
ALTER TABLE media ADD COLUMN height INTEGER
`,
  },
  {
    version: 38,
    name: "human vouches",
    // The sites a person vouches for as written by a human, published in
    // their human.json (codeberg.org/robida/human.json). url is normalised as
    // the protocol compares it; vouched_at is a YYYY-MM-DD date.
    sql: `
CREATE TABLE IF NOT EXISTS human_vouches (
  account_id INTEGER NOT NULL,
  url TEXT NOT NULL,
  vouched_at TEXT NOT NULL,
  PRIMARY KEY (account_id, url)
)
`,
  },
  {
    version: 39,
    name: "human.json documents",
    // Other sites' human.json, as palm last read them, for following vouch
    // chains: their vouched URLs as a JSON array, or null when the site has
    // none (or it couldn't be read), so it isn't asked again too soon.
    sql: `
CREATE TABLE IF NOT EXISTS human_docs (
  url TEXT PRIMARY KEY,
  vouches TEXT,
  fetched_at INTEGER NOT NULL
)
`,
  },
  {
    version: 40,
    name: "runner job payloads",
    // What a job does beyond a resolution: a studio edit's tasks, as JSON.
    sql: `
ALTER TABLE runner_jobs ADD COLUMN payload TEXT
`,
  },
  {
    version: 41,
    name: "profile fields",
    // Mastodon's profile metadata, as JSON [{ name, value }].
    sql: `
ALTER TABLE accounts ADD COLUMN fields TEXT
`,
  },
  {
    version: 42,
    name: "chat servers",
    // Discord-style chat, federated as Harmony does (mony.lol): a chat server
    // is a Group at /servers/{uuid} on the instance that hosts it, which
    // checks members and relays their messages to the other member
    // instances. Servers hosted here are local = 1; servers palm members
    // joined elsewhere are copies, local = 0. ap_id is always set (minted for
    // local rows), so incoming activities look everything up one way.
    sql: `
CREATE TABLE IF NOT EXISTS chat_servers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uuid TEXT NOT NULL,
  ap_id TEXT NOT NULL UNIQUE,
  local INTEGER NOT NULL,
  domain TEXT NOT NULL,
  slug TEXT NOT NULL COLLATE NOCASE,
  name TEXT NOT NULL,
  description TEXT,
  icon_url TEXT,
  owner_id INTEGER,
  public INTEGER NOT NULL DEFAULT 0,
  inbox TEXT,
  members_url TEXT,
  member_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  fetched_at INTEGER
)
;
CREATE INDEX IF NOT EXISTS chat_servers_uuid ON chat_servers (uuid)
;
CREATE UNIQUE INDEX IF NOT EXISTS chat_servers_local_slug ON chat_servers (domain, slug) WHERE local = 1
;
CREATE TABLE IF NOT EXISTS chat_channels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  server_id INTEGER NOT NULL,
  uuid TEXT NOT NULL,
  ap_id TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'category', 'voice')),
  name TEXT NOT NULL,
  topic TEXT,
  category_id INTEGER,
  position INTEGER NOT NULL DEFAULT 0,
  removed INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
)
;
CREATE INDEX IF NOT EXISTS chat_channels_server ON chat_channels (server_id, position)
;
CREATE TABLE IF NOT EXISTS chat_members (
  server_id INTEGER NOT NULL,
  account_id INTEGER NOT NULL,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
  state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('pending', 'active')),
  join_ap_id TEXT,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (server_id, account_id)
)
;
CREATE INDEX IF NOT EXISTS chat_members_account ON chat_members (account_id)
;
CREATE INDEX IF NOT EXISTS chat_members_join ON chat_members (join_ap_id) WHERE join_ap_id IS NOT NULL
;
CREATE TABLE IF NOT EXISTS chat_bans (
  server_id INTEGER NOT NULL,
  account_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (server_id, account_id)
)
;
CREATE TABLE IF NOT EXISTS chat_invites (
  code TEXT PRIMARY KEY,
  server_id INTEGER NOT NULL,
  created_by INTEGER NOT NULL,
  max_uses INTEGER,
  uses INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER,
  revoked INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
)
;
CREATE INDEX IF NOT EXISTS chat_invites_server ON chat_invites (server_id)
;
CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ap_id TEXT NOT NULL UNIQUE,
  server_id INTEGER NOT NULL,
  channel_id INTEGER NOT NULL,
  account_id INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT '',
  content_html TEXT NOT NULL,
  reply_to INTEGER,
  attachments TEXT,
  created_at INTEGER NOT NULL,
  edited_at INTEGER,
  deleted INTEGER NOT NULL DEFAULT 0
)
;
CREATE INDEX IF NOT EXISTS chat_messages_channel ON chat_messages (channel_id, id)
;
CREATE TABLE IF NOT EXISTS chat_reactions (
  message_id INTEGER NOT NULL,
  account_id INTEGER NOT NULL,
  emoji TEXT NOT NULL,
  ap_id TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (message_id, account_id, emoji)
)
;
CREATE TABLE IF NOT EXISTS chat_reads (
  account_id INTEGER NOT NULL,
  channel_id INTEGER NOT NULL,
  last_read_id INTEGER NOT NULL,
  PRIMARY KEY (account_id, channel_id)
)
`,
  },
  {
    version: 43,
    name: "chat mentions and pins",
    // Who a chat message mentions (for their unread-mention counts and the
    // Mention tags it federates with), and when a message was pinned to its
    // channel.
    sql: `
ALTER TABLE chat_messages ADD COLUMN pinned_at INTEGER
;
CREATE INDEX IF NOT EXISTS chat_messages_pinned ON chat_messages (channel_id, pinned_at) WHERE pinned_at IS NOT NULL
;
CREATE TABLE IF NOT EXISTS chat_mentions (
  message_id INTEGER NOT NULL,
  account_id INTEGER NOT NULL,
  PRIMARY KEY (message_id, account_id)
)
;
CREATE INDEX IF NOT EXISTS chat_mentions_account ON chat_mentions (account_id, message_id)
`,
  },
  {
    version: 44,
    name: "chat webhooks",
    // Incoming webhooks for a channel, in Discord's format, as Harmony takes
    // them: a secret URL that posts as the name (and picture) its sender
    // gives. Their messages belong to whoever made the webhook, shown under
    // the sender's name.
    sql: `
CREATE TABLE IF NOT EXISTS chat_webhooks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  server_id INTEGER NOT NULL,
  channel_id INTEGER NOT NULL,
  token TEXT NOT NULL,
  name TEXT NOT NULL,
  avatar_url TEXT,
  created_by INTEGER NOT NULL,
  created_at INTEGER NOT NULL
)
;
CREATE INDEX IF NOT EXISTS chat_webhooks_channel ON chat_webhooks (channel_id)
;
ALTER TABLE chat_messages ADD COLUMN author_name TEXT
;
ALTER TABLE chat_messages ADD COLUMN author_avatar TEXT
;
ALTER TABLE chat_messages ADD COLUMN webhook_id INTEGER
`,
  },
  {
    version: 45,
    name: "chat threads, polls, emoji and private channels",
    // Threads (Harmony's ChatThread): a conversation of its own under one
    // message; its messages carry thread_id and stay out of the channel.
    // Polls: a message's options, counts and end, as JSON, and who voted for
    // what. Custom emoji per group. Private channels, seen by the group's
    // admins and the people added to them.
    sql: `
ALTER TABLE chat_messages ADD COLUMN thread_id INTEGER
;
CREATE INDEX IF NOT EXISTS chat_messages_thread ON chat_messages (thread_id, id) WHERE thread_id IS NOT NULL
;
CREATE TABLE IF NOT EXISTS chat_threads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  server_id INTEGER NOT NULL,
  channel_id INTEGER NOT NULL,
  uuid TEXT NOT NULL,
  ap_id TEXT NOT NULL UNIQUE,
  parent_id INTEGER,
  name TEXT NOT NULL,
  created_by INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  archived INTEGER NOT NULL DEFAULT 0
)
;
CREATE INDEX IF NOT EXISTS chat_threads_channel ON chat_threads (channel_id)
;
CREATE UNIQUE INDEX IF NOT EXISTS chat_threads_parent ON chat_threads (parent_id) WHERE parent_id IS NOT NULL
;
ALTER TABLE chat_messages ADD COLUMN poll TEXT
;
CREATE TABLE IF NOT EXISTS chat_poll_votes (
  message_id INTEGER NOT NULL,
  account_id INTEGER NOT NULL,
  choice INTEGER NOT NULL,
  ap_id TEXT,
  PRIMARY KEY (message_id, account_id, choice)
)
;
CREATE TABLE IF NOT EXISTS chat_emojis (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  server_id INTEGER NOT NULL,
  shortcode TEXT NOT NULL,
  url TEXT NOT NULL,
  ap_id TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (server_id, shortcode)
)
;
ALTER TABLE chat_channels ADD COLUMN private INTEGER NOT NULL DEFAULT 0
;
CREATE TABLE IF NOT EXISTS chat_channel_members (
  channel_id INTEGER NOT NULL,
  account_id INTEGER NOT NULL,
  PRIMARY KEY (channel_id, account_id)
)
`,
  },
  {
    version: 46,
    name: "chat roles and end-to-end encryption",
    // Roles, as Harmony's: named and coloured, held by members, and here also
    // a way into private channels. A copy keeps its host's roles for show.
    // End-to-end encryption: a channel's flag (set here, or read from its
    // host), each message's, the browsers' public keys (devices), and the
    // session keys their senders wrapped for each device, plus requests for
    // keys a device lacks. palm never sees a key it could use.
    sql: `
ALTER TABLE chat_channels ADD COLUMN encrypted INTEGER NOT NULL DEFAULT 0
;
ALTER TABLE chat_channels ADD COLUMN voice_encrypted INTEGER NOT NULL DEFAULT 0
;
ALTER TABLE chat_messages ADD COLUMN encrypted INTEGER NOT NULL DEFAULT 0
;
CREATE TABLE IF NOT EXISTS chat_roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  server_id INTEGER NOT NULL,
  uuid TEXT NOT NULL,
  ap_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  color TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  hoist INTEGER NOT NULL DEFAULT 0,
  mentionable INTEGER NOT NULL DEFAULT 0,
  emoji TEXT,
  created_at INTEGER NOT NULL
)
;
CREATE INDEX IF NOT EXISTS chat_roles_server ON chat_roles (server_id, position)
;
CREATE TABLE IF NOT EXISTS chat_member_roles (
  server_id INTEGER NOT NULL,
  account_id INTEGER NOT NULL,
  role_id INTEGER NOT NULL,
  PRIMARY KEY (account_id, role_id)
)
;
CREATE INDEX IF NOT EXISTS chat_member_roles_server ON chat_member_roles (server_id)
;
CREATE TABLE IF NOT EXISTS chat_channel_roles (
  channel_id INTEGER NOT NULL,
  role_id INTEGER NOT NULL,
  PRIMARY KEY (channel_id, role_id)
)
;
CREATE TABLE IF NOT EXISTS chat_devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL,
  uuid TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  ecdh_key TEXT NOT NULL,
  signing_key TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  seen_at INTEGER NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0
)
;
CREATE INDEX IF NOT EXISTS chat_devices_account ON chat_devices (account_id)
;
CREATE TABLE IF NOT EXISTS chat_key_shares (
  session TEXT NOT NULL,
  channel_id INTEGER NOT NULL,
  device_id INTEGER NOT NULL,
  from_device INTEGER NOT NULL,
  wrapped TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (session, device_id)
)
;
CREATE INDEX IF NOT EXISTS chat_key_shares_device ON chat_key_shares (device_id, channel_id)
;
CREATE TABLE IF NOT EXISTS chat_key_requests (
  session TEXT NOT NULL,
  channel_id INTEGER NOT NULL,
  device_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (session, device_id)
)
;
CREATE INDEX IF NOT EXISTS chat_key_requests_channel ON chat_key_requests (channel_id)
`,
  },
  {
    version: 47,
    name: "chat notices, stickers and emoji reactions on posts",
    // Notices in a channel with no author (someone joined, left, was removed,
    // started a thread), as Harmony's harmony:system. Stickers per group. Emoji
    // reactions on posts (FEP-c0e0 EmojiReact, Misskey's Like with content), by
    // whoever's actor ID; a reaction here also counts as a favourite, as Harmony
    // and Pleroma count it.
    sql: `
ALTER TABLE chat_messages ADD COLUMN system TEXT
;
CREATE TABLE IF NOT EXISTS chat_stickers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  server_id INTEGER NOT NULL,
  uuid TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  url TEXT NOT NULL,
  media_type TEXT NOT NULL,
  width INTEGER,
  height INTEGER,
  created_at INTEGER NOT NULL
)
;
CREATE INDEX IF NOT EXISTS chat_stickers_server ON chat_stickers (server_id)
;
CREATE TABLE IF NOT EXISTS post_reactions (
  post_id INTEGER NOT NULL,
  actor TEXT NOT NULL,
  account_id INTEGER,
  emoji TEXT NOT NULL,
  emoji_url TEXT,
  ap_id TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, actor, emoji)
) WITHOUT ROWID
;
CREATE INDEX IF NOT EXISTS post_reactions_ap_id ON post_reactions (ap_id) WHERE ap_id IS NOT NULL
`,
  },
  {
    version: 48,
    name: "per-person video quota",
    // An admin's override of PALM_VIDEO_QUOTA_MB for one person (null: the default).
    sql: `
ALTER TABLE accounts ADD COLUMN video_quota_mb INTEGER
`,
  },
  {
    version: 49,
    name: "titles and links in edit history",
    // A Lemmy post's title and link as they were before an edit (null in older rows).
    sql: `
ALTER TABLE post_edits ADD COLUMN title TEXT
;
ALTER TABLE post_edits ADD COLUMN link_url TEXT
`,
  },
  {
    version: 50,
    name: "posts by link",
    // Crossposts are found by their link; without this each look read every post.
    sql: `
CREATE INDEX IF NOT EXISTS posts_link_url ON posts (link_url, id) WHERE link_url IS NOT NULL AND root_id IS NULL
`,
  },
  {
    version: 51,
    name: "vote totals on posts",
    // Up and down votes (votes and remote_votes together) kept on each post by
    // triggers, so lists read one row per post instead of every vote.
    sql: `
ALTER TABLE posts ADD COLUMN vote_up INTEGER NOT NULL DEFAULT 0
;
ALTER TABLE posts ADD COLUMN vote_down INTEGER NOT NULL DEFAULT 0
;
UPDATE posts SET
  vote_up = (SELECT COUNT(*) FROM votes v WHERE v.post_id = posts.id AND v.score = 1) + (SELECT COUNT(*) FROM remote_votes r WHERE r.post_id = posts.id AND r.score = 1),
  vote_down = (SELECT COUNT(*) FROM votes v WHERE v.post_id = posts.id AND v.score = -1) + (SELECT COUNT(*) FROM remote_votes r WHERE r.post_id = posts.id AND r.score = -1)
WHERE id IN (SELECT post_id FROM votes UNION SELECT post_id FROM remote_votes)
;
CREATE TRIGGER IF NOT EXISTS votes_tally_insert AFTER INSERT ON votes BEGIN
  UPDATE posts SET vote_up = vote_up + (NEW.score = 1), vote_down = vote_down + (NEW.score = -1) WHERE id = NEW.post_id;
END
;
CREATE TRIGGER IF NOT EXISTS votes_tally_delete AFTER DELETE ON votes BEGIN
  UPDATE posts SET vote_up = vote_up - (OLD.score = 1), vote_down = vote_down - (OLD.score = -1) WHERE id = OLD.post_id;
END
;
CREATE TRIGGER IF NOT EXISTS votes_tally_update AFTER UPDATE OF score ON votes BEGIN
  UPDATE posts SET vote_up = vote_up - (OLD.score = 1) + (NEW.score = 1), vote_down = vote_down - (OLD.score = -1) + (NEW.score = -1) WHERE id = NEW.post_id;
END
;
CREATE TRIGGER IF NOT EXISTS remote_votes_tally_insert AFTER INSERT ON remote_votes BEGIN
  UPDATE posts SET vote_up = vote_up + (NEW.score = 1), vote_down = vote_down + (NEW.score = -1) WHERE id = NEW.post_id;
END
;
CREATE TRIGGER IF NOT EXISTS remote_votes_tally_delete AFTER DELETE ON remote_votes BEGIN
  UPDATE posts SET vote_up = vote_up - (OLD.score = 1), vote_down = vote_down - (OLD.score = -1) WHERE id = OLD.post_id;
END
;
CREATE TRIGGER IF NOT EXISTS remote_votes_tally_update AFTER UPDATE OF score ON remote_votes BEGIN
  UPDATE posts SET vote_up = vote_up - (OLD.score = 1) + (NEW.score = 1), vote_down = vote_down - (OLD.score = -1) + (NEW.score = -1) WHERE id = NEW.post_id;
END
`,
  },
  {
    version: 52,
    name: "banned accounts by date",
    // Admin's banned list read every account to find the few banned ones.
    sql: `
CREATE INDEX IF NOT EXISTS accounts_banned ON accounts (banned_at) WHERE banned_at IS NOT NULL
`,
  },
];

export const SCHEMA_VERSION = MIGRATIONS.at(-1)?.version ?? 0;

export function statementsOf(migration: Migration): string[] {
  return migration.sql
    .split(/^\s*;\s*$/m)
    .map((s) => s.trim())
    .filter(Boolean);
}
