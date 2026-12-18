<script lang="ts">
  import Editor from "../components/Editor.svelte";
  import Icon from "../components/Icon.svelte";
  import DestinationPicker from "../components/DestinationPicker.svelte";
  import { acctOf, lemmy, mastodon, type LCommunityView } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { router } from "../lib/router.svelte.ts";
  import PhotoEditor from "../components/PhotoEditor.svelte";
  import Trim from "../components/Trim.svelte";
  import { peertube } from "../lib/api.ts";

  /**
   * One composer: write, add photos or a video, and pick where it goes. Your
   * profile is a Mastodon or Pixelfed post; your channel is a PeerTube video;
   * a community is a Lemmy post, with a photo as its picture or a video
   * uploaded as PeerTube does, into that community.
   */
  type Dest = "profile" | "channel" | `community-${number}`;
  const params = new URLSearchParams(location.search);
  const asked = params.get("to") ?? params.get("kind");
  // Older links name a kind: a video meant your channel, a community post the first community.
  let dest = $state<Dest>(asked === "video" || asked === "channel" ? "channel" : asked?.startsWith("community-") ? (asked as Dest) : "profile");
  const wantsCommunity = asked === "community";
  const communityOf = (d: Dest) => (d.startsWith("community-") ? Number(d.slice(10)) : null);
  const communityId = $derived(communityOf(dest));
  /** Trimming a video needs the studio (the server's runner). */
  let studio = $state(false);
  let trim = $state(false);
  let cutStart = $state(0);
  let cutEnd = $state(0);
  let cutLength = $state(0);
  // A cross-post (or a share into palm) arrives with its title, link and body filled in.
  let text = $state(params.get("body") ?? "");
  let cw = $state("");
  let showCw = $state(false);
  // A poll (Mastodon's): 2 to 4 options, open for a while.
  let showPoll = $state(false);
  let pollOptions = $state(["", ""]);
  let pollFor = $state(86400);
  let pollMultiple = $state(false);
  const POLL_FOR = [
    [300, "5 minutes"],
    [3600, "1 hour"],
    [21600, "6 hours"],
    [86400, "1 day"],
    [259200, "3 days"],
    [604800, "7 days"],
  ] as const;
  let visibility = $state("public");
  let files = $state<File[]>([]);
  let alt = $state<string[]>([]);
  let sensitive = $state(false);
  /** The photo open in the editor; edits start from the picture as picked. */
  let editing = $state<number | null>(null);
  /** The photo whose description is being written. */
  let altFor = $state<number | null>(null);
  let originals = $state<File[]>([]);
  let title = $state(params.get("title") ?? "");
  let link = $state(params.get("url") ?? "");
  let showLink = $state(!!params.get("url"));
  let communities = $state<LCommunityView[]>([]);
  let busy = $state(false);
  let progress = $state(0);
  let error = $state("");

  const video = $derived(files[0]?.type.startsWith("video/") ? files[0] : null);
  const photos = $derived(video ? [] : files);
  /** Where a video goes through PeerTube's upload (with renditions, a still, trimming). */
  const asVideo = $derived(!!video && dest !== "profile");
  const titled = $derived(dest !== "profile");
  const markdownBody = $derived(dest !== "profile");

  $effect(() => {
    if (asVideo && auth.current) peertube.config().then((c) => (studio = !!c.videoStudio?.enabled), () => (studio = false));
  });
  const SINGLE_UPLOAD_MAX = 95 * 1024 * 1024;

  $effect(() => {
    if (!auth.current) return;
    lemmy.communities("Subscribed").then(async (x) => {
      // The person's own communities first, then everything they've joined.
      const local = (await lemmy.communities("Local").catch(() => ({ communities: [] }))).communities;
      const seen = new Set<number>();
      let all = [...local, ...x.communities].filter((c) => !seen.has(c.community.id) && seen.add(c.community.id));
      // A community asked for by its page's New post, joined or not.
      const named = communityOf(dest);
      if (named !== null && !seen.has(named)) {
        const one = await lemmy.communityById(named).catch(() => null);
        if (one) all = [one.community_view, ...all];
      }
      communities = all;
      if (wantsCommunity && all[0]) dest = `community-${all[0].community.id}`;
    }, () => undefined);
  });

  const videoUrl = $derived(video ? URL.createObjectURL(video) : "");
  const previews = $derived(files.map((f) => (f.type.startsWith("image/") ? URL.createObjectURL(f) : "")));

  function pick(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const picked = Array.from(input.files ?? []);
    // A video goes alone; photos, up to four.
    const clip = picked.find((f) => f.type.startsWith("video/"));
    if (clip) files = [clip];
    else files = [...(video ? [] : files), ...picked.filter((f) => f.type.startsWith("image/"))].slice(0, 4);
    originals = files.map((f, i) => originals[i] ?? f);
    alt = files.map((_, i) => alt[i] ?? "");
    input.value = "";
  }

  function uploadVideo(form: FormData): Promise<{ video: { id: number } }> {
    // XHR rather than fetch, for upload progress.
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", "/api/v1/videos/upload");
      xhr.setRequestHeader("authorization", `Bearer ${auth.current!.token}`);
      xhr.upload.onprogress = (e) => (progress = e.lengthComputable ? e.loaded / e.total : 0);
      xhr.onload = () => (xhr.status < 300 ? resolve(JSON.parse(xhr.responseText)) : reject(new Error(JSON.parse(xhr.responseText || "{}").error ?? `Upload failed (${xhr.status})`)));
      xhr.onerror = () => reject(new Error("The upload was interrupted."));
      xhr.send(form);
    });
  }

  /** Moves a photo one place earlier or later; the first is the one feeds show. */
  function move(i: number, by: -1 | 1) {
    const j = i + by;
    if (j < 0 || j >= files.length) return;
    const f = [...files];
    const a = [...alt];
    const o = [...originals];
    [f[i], f[j]] = [f[j]!, f[i]!];
    [a[i], a[j]] = [a[j] ?? "", a[i] ?? ""];
    [o[i], o[j]] = [o[j]!, o[i]!];
    files = f;
    alt = a;
    originals = o;
  }

  /**
   * PeerTube's resumable upload, as its app sends big videos: announce it,
   * then send 8 MiB pieces with a Content-Range until palm has them all. A
   * piece that fails is retried from where palm says it got to.
   */
  async function uploadResumable(file: File, meta: Record<string, string>): Promise<{ video: { id: number } }> {
    const token = auth.current!.token;
    const start = await fetch("/api/v1/videos/upload-resumable", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        "x-upload-content-length": String(file.size),
        "x-upload-content-type": file.type || "video/mp4",
      },
      body: JSON.stringify({ ...meta, filename: file.name }),
    });
    if (start.status !== 201) throw new Error(((await start.json().catch(() => ({}))) as { error?: string }).error ?? `Upload refused (${start.status})`);
    const url = new URL(start.headers.get("location") ?? "", location.href).toString();
    const PIECE = 8 * 1024 * 1024;
    let offset = 0;
    let failures = 0;
    while (true) {
      const end = Math.min(offset + PIECE, file.size);
      let res: Response;
      try {
        res = await fetch(url, {
          method: "PUT",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/octet-stream", "content-range": `bytes ${offset}-${end - 1}/${file.size}` },
          body: file.slice(offset, end),
        });
      } catch (err) {
        // A dropped connection: ask palm how far it got, and go on from there.
        if (++failures > 5) throw err instanceof Error ? err : new Error(String(err));
        await new Promise((r) => setTimeout(r, 1000 * failures));
        res = await fetch(url, { method: "PUT", headers: { authorization: `Bearer ${token}`, "content-range": `bytes */${file.size}` } }).catch(() => new Response(null, { status: 599 }));
        if (res.status !== 308) continue;
      }
      if (res.ok) return (await res.json()) as { video: { id: number } };
      if (res.status !== 308) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `Upload failed (${res.status})`);
      // 308: palm's Range says what it has.
      const have = /bytes=0-(\d+)/.exec(res.headers.get("range") ?? "");
      offset = have ? Number(have[1]) + 1 : 0;
      progress = offset / file.size;
      failures = 0;
    }
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (!auth.current) return beginSignIn();
    busy = true;
    error = "";
    progress = 0;
    try {
      if (asVideo) {
        if (!title.trim()) throw new Error("A video needs a title.");
        const meta: Record<string, string> = { name: title.trim(), privacy: visibility === "unlisted" ? "2" : "1", ...(text.trim() ? { description: text.trim() } : {}), ...(sensitive ? { nsfw: "true" } : {}) };
        // Into a community: PeerTube's channel, which on palm is any community.
        if (communityId !== null) meta.channelId = String(communityId);
        let made: { id: number };
        // Over a request's limit, it goes in pieces, as the PeerTube app sends big videos.
        if (video!.size > SINGLE_UPLOAD_MAX) made = (await uploadResumable(video!, meta)).video;
        else {
          const form = new FormData();
          form.set("videofile", video!);
          for (const [k, v] of Object.entries(meta)) form.set(k, v);
          made = (await uploadVideo(form)).video;
        }
        // The cut runs after upload: the whole file goes up, the runner trims it.
        const cutsEnd = cutEnd > 0 && cutEnd < cutLength;
        if (trim && studio && (cutStart > 0 || cutsEnd)) {
          await peertube.cut(made.id, cutStart > 0 ? cutStart : undefined, cutsEnd ? cutEnd : undefined).catch(() => undefined);
        }
        router.go(`/post/${made.id}`);
      } else if (dest === "channel") {
        throw new Error("Your channel holds videos: add one, or post this to your profile or a community.");
      } else if (communityId !== null) {
        if (!title.trim()) throw new Error("A community post needs a title.");
        // Photos go up as Lemmy's do: the first is the post's picture, the rest follow in its body.
        const urls: string[] = [];
        for (const [i, f] of photos.entries()) {
          progress = (i + 0.5) / photos.length;
          urls.push(await lemmy.uploadImage(f));
        }
        const more = urls.slice(1).map((u, i) => `![${(alt[i + 1] ?? "").replace(/[[\]]/g, "")}](${u})`);
        const body = [text.trim(), ...more].filter(Boolean).join("\n\n");
        const url = urls[0] ?? (showLink && link.trim() ? link.trim() : undefined);
        const { post_view } = await lemmy.createPost({ community_id: communityId, name: title.trim(), ...(url ? { url } : {}), ...(body ? { body } : {}), ...(sensitive ? { nsfw: true } : {}) });
        router.go(`/post/${post_view.post.id}`);
      } else {
        if (!text.trim() && !files.length && !(showLink && link.trim())) throw new Error("Write something, or add a photo, video or link.");
        const options = pollOptions.map((o) => o.trim()).filter(Boolean);
        if (showPoll && options.length < 2) throw new Error("A poll needs at least two options.");
        if (video && video.size > SINGLE_UPLOAD_MAX) throw new Error("That video's too big for a post: send it to your channel instead.");
        const media_ids: string[] = [];
        for (const [i, f] of files.entries()) media_ids.push((await mastodon.upload(f, alt[i] || undefined)).id);
        // A link goes on the end, where Mastodon makes its preview card.
        const status = showLink && link.trim() && !files.length ? [text.trim(), link.trim()].filter(Boolean).join("\n\n") : text;
        const posted = await mastodon.publish({ status, visibility, ...(showCw && cw.trim() ? { spoiler_text: cw.trim() } : {}), ...(media_ids.length ? { media_ids } : {}), ...(media_ids.length && sensitive ? { sensitive: true } : {}), ...(showPoll && !media_ids.length ? { poll: { options, expires_in: pollFor, multiple: pollMultiple } } : {}) });
        router.go(`/@${posted.account.acct}/${posted.id}`);
      }
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }

  const VIS: Record<string, { icon: string; label: string }> = {
    public: { icon: "globe", label: "Public" },
    unlisted: { icon: "unlisted", label: "Unlisted" },
    private: { icon: "lock", label: "Followers" },
    direct: { icon: "at", label: "Mentioned" },
  };
  // Mentioned-only and followers-only aren't a channel's.
  $effect(() => {
    if (dest !== "profile" && (visibility === "private" || visibility === "direct")) visibility = "public";
  });

  const where = $derived.by(() => {
    if (dest === "profile") return "Your followers on Mastodon and Pixelfed see it, as a status, or a photo post when it has photos.";
    if (dest === "channel") return "A PeerTube video in your channel: add a video.";
    const c = communities.find((x) => x.community.id === communityId);
    const name = c ? `!${acctOf(c.community)}` : "the community";
    return video ? `Uploaded as a PeerTube video, posted in ${name}.` : photos.length ? `A picture post in ${name}${photos.length > 1 ? ", the other photos in its body" : ""}.` : `A post in ${name}.`;
  });
</script>

<svelte:head><title>New post</title></svelte:head>

{#if editing !== null && originals[editing]}
  <PhotoEditor
    file={originals[editing]!}
    onapply={(edited) => {
      files = files.map((f, j) => (j === editing ? edited : f));
      editing = null;
    }}
    oncancel={() => (editing = null)}
  />
{/if}

{#if !auth.current}
  <div class="card pad"><p>Sign in to post.</p><button class="btn primary" onclick={() => beginSignIn()}>Sign in</button></div>
{:else}
  <form class="card pad compose" onsubmit={submit}>
    <!-- Who's posting, and where to. -->
    <div class="who">
      <img class="me" src={auth.current.avatar} alt="" />
      <DestinationPicker bind:value={dest} bind:communities />

    </div>
    <p class="meta where">{where}</p>

    {#if titled}
      <input class="title" bind:value={title} required maxlength="200" placeholder="Title" aria-label="Title" />
    {/if}
    {#if showCw && dest === "profile"}
      <input class="title cw" bind:value={cw} placeholder="Content warning" aria-label="Content warning" />
    {/if}
    <!-- Lemmy and PeerTube bodies are Markdown; Mastodon and Pixelfed posts are plain text. -->
    <Editor markdown={markdownBody} rows={5} autofocus bind:value={text} label="Text" placeholder={dest === "profile" ? "What's on your mind?" : "Body (optional)"} />

    {#if files.length}
      <!-- Tiles: each photo with its own small controls; the first is the one feeds show. -->
      <div class="tiles">
        {#each files as f, i (f.name + f.size + i)}
          <div class="tile" class:wide={!f.type.startsWith("image/")}>
            {#if f.type.startsWith("image/")}
              <img src={previews[i]} alt={alt[i] ?? ""} />
            {:else}
              <!-- svelte-ignore a11y_media_has_caption -->
              <video src={videoUrl} muted playsinline preload="metadata"></video>
              <span class="size">{(f.size / 1048576).toFixed(1)} MB</span>
            {/if}
            <button type="button" class="chip x" aria-label="Remove" onclick={() => ((files = files.filter((_, j) => j !== i)), (alt = alt.filter((_, j) => j !== i)), (originals = originals.filter((_, j) => j !== i)), (altFor = null))}><Icon name="close" size={14} /></button>
            {#if f.type.startsWith("image/")}
              <span class="row-bottom">
                <button type="button" class="chip" class:done={!!alt[i]?.trim()} aria-pressed={altFor === i} onclick={() => (altFor = altFor === i ? null : i)}>ALT</button>
                <button type="button" class="chip" onclick={() => (editing = i)}>Edit</button>
              </span>
              {#if files.length > 1}
                <span class="row-top">
                  {#if i > 0}<button type="button" class="chip" aria-label="Move earlier" onclick={() => move(i, -1)}>‹</button>{/if}
                  {#if i < files.length - 1}<button type="button" class="chip" aria-label="Move later" onclick={() => move(i, 1)}>›</button>{/if}
                </span>
              {/if}
            {/if}
          </div>
        {/each}
      </div>
      {#if altFor !== null && files[altFor]}
        <label class="alt">
          <span class="meta">Description of photo {altFor + 1}, for people who can't see it</span>
          <textarea rows="2" bind:value={alt[altFor]} placeholder="What's in the picture?"></textarea>
        </label>
      {/if}
      {#if asVideo && studio}
        <label class="check"><input type="checkbox" bind:checked={trim} /> Trim video <span class="meta">Set a new start and end</span></label>
        {#if trim}<Trim src={videoUrl} bind:start={cutStart} bind:end={cutEnd} bind:length={cutLength} />{/if}
      {/if}
    {/if}
    {#if showPoll && dest === "profile" && !files.length}
      <fieldset class="pollset">
        <legend class="sr">Poll</legend>
        {#each pollOptions as _, i (i)}
          <div class="linkrow">
            <input bind:value={pollOptions[i]} maxlength="50" placeholder="Option {i + 1}" aria-label="Option {i + 1}" />
            {#if pollOptions.length > 2}<button type="button" class="btn quiet" aria-label="Remove option {i + 1}" onclick={() => (pollOptions = pollOptions.filter((_, j) => j !== i))}><Icon name="close" size={14} /></button>{/if}
          </div>
        {/each}
        <div class="pollrow">
          {#if pollOptions.length < 4}<button type="button" class="btn quiet" onclick={() => (pollOptions = [...pollOptions, ""])}>Add option</button>{/if}
          <select bind:value={pollFor} aria-label="Open for">
            {#each POLL_FOR as [secs, label] (secs)}<option value={secs}>{label}</option>{/each}
          </select>
          <label class="check"><input type="checkbox" bind:checked={pollMultiple} /> Pick any</label>
        </div>
      </fieldset>
    {/if}
    {#if showLink && !files.length && dest !== "channel"}
      <div class="linkrow">
        <input type="url" bind:value={link} placeholder="https://" aria-label="Link" />
        <button type="button" class="btn quiet" onclick={() => ((showLink = false), (link = ""))}>Remove</button>
      </div>
    {/if}

    <!-- What can go with the text: photos or a video, a link, a content warning. -->
    <div class="tools">
      {#if !video && files.length < 4}
        <label class="tool" title="Photos or a video"><Icon name="image" size={20} /><span class="sr">Add photos or a video</span><input class="sr" type="file" accept="image/*,video/*" multiple onchange={pick} /></label>
        <!-- On phones this opens the camera straight away. -->
        <label class="tool" title="Camera"><Icon name="camera" size={20} /><span class="sr">Take a photo or video</span><input class="sr" type="file" accept="image/*,video/*" capture="environment" onchange={pick} /></label>
      {/if}
      {#if !files.length && dest !== "channel"}
        <button type="button" class="tool" aria-pressed={showLink} title="Link" onclick={() => (showLink = !showLink)}><Icon name="link" size={20} /><span class="sr">Add a link</span></button>
      {/if}
      {#if files.length}
        <button type="button" class="tool" aria-pressed={sensitive} title="Sensitive: hidden until tapped" onclick={() => (sensitive = !sensitive)}><Icon name="eye" size={20} /><span class="sr">Mark as sensitive</span></button>
      {/if}
      {#if dest === "profile" && !files.length}
        <button type="button" class="tool" aria-pressed={showPoll} title="Poll" onclick={() => (showPoll = !showPoll)}><Icon name="poll" size={20} /><span class="sr">Add a poll</span></button>
      {/if}
      {#if dest === "profile"}
        <button type="button" class="tool" aria-pressed={showCw} title="Content warning" onclick={() => (showCw = !showCw)}><Icon name="warn" size={20} /><span class="sr">Content warning</span></button>
      {/if}
      <span class="grow"></span>
      {#if dest === "profile" || dest === "channel"}
        <!-- Who sees it: an icon, with the native picker over it. -->
        <label class="tool vis" title="Visible to: {VIS[visibility]?.label}">
          <Icon name={VIS[visibility]?.icon ?? "globe"} size={20} /><span class="vis-label">{VIS[visibility]?.label}</span>
          <select bind:value={visibility} aria-label="Visible to">
            <option value="public">Public</option>
            <option value="unlisted">Unlisted</option>
            {#if dest === "profile"}<option value="private">Followers</option><option value="direct">Mentioned only</option>{/if}
          </select>
        </label>
      {/if}
      <button class="btn primary" disabled={busy}>{busy ? (progress ? `Uploading ${Math.round(progress * 100)}%` : "Posting…") : "Post"}</button>
    </div>
    {#if error}<div class="error">{error}</div>{/if}
  </form>
{/if}

<style>
  .pollset { display: flex; flex-direction: column; gap: 6px; margin: 8px 0 0; padding: 0; border: 0; }
  .pollrow { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .pollrow select { min-height: 36px; border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--surface); color: var(--ink); font: inherit; font-size: 14px; padding: 0 8px; }
  .pad { padding: var(--pad) calc(var(--pad) + 4px); }
  /* Visible: the destination list hangs below the box, past the card's edge if it must. */
  .compose { display: flex; flex-direction: column; gap: 12px; overflow: visible; }
  .who { display: flex; align-items: center; gap: 10px; }
  .me { width: 34px; height: 34px; border-radius: 50%; object-fit: cover; flex: none; }
  .tool.vis { position: relative; width: auto; padding: 0 10px; gap: 6px; font-size: 14px; }
  @media (max-width: 440px) { .vis-label { display: none; } }
  .tool.vis select { position: absolute; inset: 0; opacity: 0; width: 100%; cursor: pointer; }
  .where { margin: -4px 0 0; }
  .title { min-height: 42px; border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 0 12px; font: inherit; font-size: 17px; font-weight: 600; }
  .cw { font-size: 15px; font-weight: 400; }
  .tiles { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 2px; }
  .tile { position: relative; flex: none; width: 112px; height: 112px; border-radius: var(--radius-sm); overflow: hidden; background: #26272a; }
  .tile.wide { width: 100%; height: auto; aspect-ratio: 16 / 9; }
  .tile img, .tile video { width: 100%; height: 100%; object-fit: cover; display: block; }
  .tile.wide video { object-fit: contain; }
  .chip { display: inline-flex; align-items: center; justify-content: center; min-width: 26px; height: 24px; padding: 0 7px; border: 0; border-radius: 999px; background: rgb(0 0 0 / 0.6); color: #fff; font: 600 11px/1 inherit; cursor: pointer; }
  .chip.done { background: var(--accent); }
  .chip[aria-pressed="true"] { outline: 2px solid #fff; }
  .x { position: absolute; top: 5px; right: 5px; padding: 0; width: 24px; }
  .row-bottom { position: absolute; left: 5px; bottom: 5px; display: flex; gap: 4px; }
  .row-top { position: absolute; left: 5px; top: 5px; display: flex; gap: 4px; }
  .size { position: absolute; left: 6px; bottom: 6px; color: #fff; font-size: 12px; background: rgb(0 0 0 / 0.6); padding: 2px 6px; border-radius: 999px; }
  .alt { display: flex; flex-direction: column; gap: 4px; }
  .alt textarea { border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 8px; font: inherit; resize: vertical; }
  .linkrow input { flex: 1; min-width: 0; min-height: 36px; border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 0 8px; }
  .linkrow { display: flex; gap: 8px; }
  .check { display: flex; align-items: center; gap: 8px; font-size: 14px; }
  .check input { width: 18px; height: 18px; accent-color: var(--accent); }
  .tools { display: flex; align-items: center; gap: 4px; border-top: 1px solid var(--line); padding-top: 10px; }
  .tool { display: inline-flex; align-items: center; justify-content: center; width: 40px; height: 40px; border-radius: var(--radius-sm); background: none; border: 0; color: inherit; cursor: pointer; }
  .tool[aria-pressed="true"] { background: var(--soft, rgb(0 0 0 / 0.06)); color: var(--accent); }
  .grow { flex: 1; }
</style>
