# Changelog

## adapter-peertube@0.8.0 (2026-12-18)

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


## adapter-peertube@0.7.0 (2026-12-18)

### Features

- a video upload goes into the channel the app names, which on palm is any community the uploader may post in


## adapter-peertube@0.6.0 (2026-12-18)

### Features

- moderators edit a community's or channel's title, sidebar, icon and banner from the web app or the PeerTube app, sent to subscribers' servers
  Community actors now carry their icon and banner. The Videos page's controls are two dropdowns.


## adapter-peertube@0.5.1 (2026-12-17)

### Fixes

- people without a picture show the same pattern in every app


## adapter-peertube@0.5.0 (2026-12-17)

### Features

- PeerTube's server figures from palm's own videos, and JoinPeerTube's index through palm's read-only fetch

- PeerTube's studio cuts, done by the remote runner, with renditions made again from the cut


## adapter-peertube@0.4.1 (2026-11-27)

### Fixes

- keep the runner socket open with pings, telling the runner about new jobs


## adapter-peertube@0.4.0 (2026-11-20)

### Features

- mint new posts as /post/{id} and /comment/{id}
  Older posts keep /objects/{id}; all three paths resolve.


## adapter-peertube@0.3.0 (2026-11-20)

### Features

- runners transcode any uploaded video
  Videos from Lemmy, Mastodon and Pixelfed apps get HLS too, and a file that
  doesn't play everywhere is replaced by the runner's H.264 MP4. With a
  transcoder, MOV, WebM, MKV, AVI and 3GP are taken, up to 75 MB.


## adapter-peertube@0.2.1 (2026-11-20)

### Fixes

- uploads in pieces of any size, and video files shaped as PeerTube sends them


## adapter-peertube@0.2.0 (2026-11-20)

### Features

- HLS renditions from PeerTube runners, with palm's master playlist


## adapter-peertube@0.1.3 (2026-11-20)

### Fixes

- PeerTube routes with a trailing slash, and the app's server.json


## adapter-peertube@0.1.2 (2026-11-20)

### Fixes

- keep a video's chapters, which the PeerTube app sets after an upload


## adapter-peertube@0.1.1 (2026-11-20)

### Fixes

- resumable uploads in pieces under 5 MiB, as the PeerTube app sends

- PeerTube lists honour host, isLive and nsfw


## adapter-peertube@0.1.0 (2026-11-20)

### Features

- PeerTube apps, and video hosting
  Watching from PeerTube apps over videos federated here; uploads to R2, with
  thumbnails, renditions and HLS from Media Transformations, peertube-runner or
  Stream when bound.
