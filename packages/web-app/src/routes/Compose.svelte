<script lang="ts">
  import Editor from "../components/Editor.svelte";
  import { acctOf, lemmy, mastodon, type LCommunityView } from "../lib/api.ts";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { router } from "../lib/router.svelte.ts";
  import PhotoEditor from "../components/PhotoEditor.svelte";
  import Trim from "../components/Trim.svelte";
  import { peertube } from "../lib/api.ts";

  type Kind = "note" | "photo" | "community" | "video";
  // /compose?kind=video, as the Creator page's Publish opens it.
  const params = new URLSearchParams(location.search);
  const asked = params.get("kind");
  let kind = $state<Kind>(asked === "video" || asked === "photo" || asked === "community" ? asked : "note");
  /** Trimming a video needs the studio (the server's runner). */
  let studio = $state(false);
  let trim = $state(false);
  let cutStart = $state(0);
  let cutEnd = $state(0);
  let cutLength = $state(0);
  $effect(() => {
    if (kind === "video" && auth.current) peertube.config().then((c) => (studio = !!c.videoStudio?.enabled), () => (studio = false));
  });
  // A cross-post (or a share into palm) arrives with its title, link and body filled in.
  let text = $state(params.get("body") ?? "");
  let cw = $state("");
  let showCw = $state(false);
  let visibility = $state("public");
  let files = $state<File[]>([]);
  let alt = $state<string[]>([]);
  let sensitive = $state(false);
  /** The photo open in the editor; edits start from the picture as picked. */
  let editing = $state<number | null>(null);
  let originals = $state<File[]>([]);
  let title = $state(params.get("title") ?? "");
  let link = $state(params.get("url") ?? "");
  let communityId = $state<number | null>(null);
  let communities = $state<LCommunityView[]>([]);
  let busy = $state(false);
  let progress = $state(0);
  let error = $state("");

  const SINGLE_UPLOAD_MAX = 95 * 1024 * 1024;

  $effect(() => {
    if (!auth.current) return;
    lemmy.communities("Subscribed").then(async (x) => {
      // The person's own communities first, then everything they've joined.
      const local = (await lemmy.communities("Local").catch(() => ({ communities: [] }))).communities;
      const seen = new Set<number>();
      communities = [...local, ...x.communities].filter((c) => !seen.has(c.community.id) && seen.add(c.community.id));
      communityId ??= communities[0]?.community.id ?? null;
    }, () => undefined);
  });

  const videoUrl = $derived(kind === "video" && files[0] ? URL.createObjectURL(files[0]) : "");
  const previews = $derived(files.map((f) => URL.createObjectURL(f)));

  function pick(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const picked = Array.from(input.files ?? []);
    if (kind === "video") files = picked.slice(0, 1);
    else files = [...files, ...picked].slice(0, 4);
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
      if (kind === "community") {
        if (!communityId || !title.trim()) throw new Error("A community post needs a community and a title.");
        const { post_view } = await lemmy.createPost({ community_id: communityId, name: title.trim(), ...(link.trim() ? { url: link.trim() } : {}), ...(text.trim() ? { body: text.trim() } : {}) });
        router.go(`/post/${post_view.post.id}`);
      } else if (kind === "video") {
        const file = files[0];
        if (!file || !title.trim()) throw new Error("A video needs a file and a title.");
        const meta = { name: title.trim(), privacy: visibility === "unlisted" ? "2" : "1", ...(text.trim() ? { description: text.trim() } : {}) };
        let video: { id: number };
        // Over a request's limit, it goes in pieces, as the PeerTube app sends big videos.
        if (file.size > SINGLE_UPLOAD_MAX) video = (await uploadResumable(file, meta)).video;
        else {
          const form = new FormData();
          form.set("videofile", file);
          for (const [k, v] of Object.entries(meta)) form.set(k, v);
          video = (await uploadVideo(form)).video;
        }
        // The cut runs after upload: the whole file goes up, the runner trims it.
        const cutsEnd = cutEnd > 0 && cutEnd < cutLength;
        if (trim && studio && (cutStart > 0 || cutsEnd)) {
          await peertube.cut(video.id, cutStart > 0 ? cutStart : undefined, cutsEnd ? cutEnd : undefined).catch(() => undefined);
        }
        router.go(`/post/${video.id}`);
      } else {
        if (kind === "photo" && !files.length) throw new Error("Add a photo.");
        const media_ids: string[] = [];
        for (const [i, f] of files.entries()) media_ids.push((await mastodon.upload(f, alt[i] || undefined)).id);
        const posted = await mastodon.publish({ status: text, visibility, ...(showCw && cw.trim() ? { spoiler_text: cw.trim() } : {}), ...(media_ids.length ? { media_ids } : {}), ...(media_ids.length && sensitive ? { sensitive: true } : {}) });
        router.go(`/@${posted.account.acct}/${posted.id}`);
      }
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }

  const KINDS: [Kind, string][] = [
    ["note", "Note"],
    ["photo", "Photo"],
    ["community", "Community"],
    ["video", "Video"],
  ];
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
    <div class="seg" role="group" aria-label="Kind of post">
      {#each KINDS as [k, label] (k)}
        <button type="button" aria-pressed={kind === k} onclick={() => ((kind = k), (files = []), (originals = []), (alt = []))}>{label}</button>
      {/each}
    </div>

    {#if kind === "community"}
      <label class="field">Community
        <select bind:value={communityId}>
          {#each communities as c (c.community.id)}<option value={c.community.id}>!{acctOf(c.community)}</option>{/each}
        </select>
      </label>
    {/if}
    {#if kind === "community" || kind === "video"}
      <label class="field">Title<input bind:value={title} required maxlength="200" /></label>
    {/if}
    {#if kind === "community"}
      <label class="field">Link <span class="muted">Optional</span><input type="url" bind:value={link} placeholder="https://" /></label>
    {/if}
    {#if showCw && (kind === "note" || kind === "photo")}
      <label class="field">Content warning<input bind:value={cw} /></label>
    {/if}
    <div class="field">
      <span>{kind === "community" ? "Body" : kind === "video" ? "Description" : "What's on your mind?"}{#if kind === "community" || kind === "video"}{" "}<span class="muted">Markdown</span>{/if}</span>
      <!-- Lemmy and PeerTube bodies are Markdown; Mastodon and Pixelfed posts are plain text. -->
      <Editor markdown={kind === "community" || kind === "video"} rows={kind === "note" ? 5 : 4} autofocus={kind === "note"} bind:value={text} label="Text" />
    </div>

    {#if kind === "photo" || kind === "video"}
      <div class="files">
        {#each files as f, i (f.name + i)}
          <div class="file">
            {#if f.type.startsWith("image/")}<img src={previews[i]} alt="" />{:else}<span class="meta">{f.name} · {(f.size / 1048576).toFixed(1)} MB</span>{/if}
            {#if kind === "photo"}<input aria-label="Description of photo {i + 1}" placeholder="Describe it for people who can't see it" bind:value={alt[i]} />{/if}
            {#if kind === "photo" && f.type.startsWith("image/")}<button type="button" class="btn quiet" onclick={() => (editing = i)}>Edit</button>{/if}
            {#if kind === "photo" && files.length > 1}
              <span class="order">
                <button type="button" class="btn quiet" aria-label="Move photo {i + 1} earlier" disabled={i === 0} onclick={() => move(i, -1)}>‹</button>
                <button type="button" class="btn quiet" aria-label="Move photo {i + 1} later" disabled={i === files.length - 1} onclick={() => move(i, 1)}>›</button>
              </span>
            {/if}
            <button type="button" class="btn quiet" onclick={() => ((files = files.filter((_, j) => j !== i)), (alt = alt.filter((_, j) => j !== i)), (originals = originals.filter((_, j) => j !== i)))}>Remove</button>
          </div>
        {/each}
        {#if kind === "video" ? !files.length : files.length < 4}
          <div class="pickers">
            <label class="btn quiet">{kind === "video" ? "Choose a video" : "Choose photos"}<input class="sr" type="file" accept={kind === "video" ? "video/*" : "image/*"} multiple={kind === "photo"} onchange={pick} /></label>
            <!-- On phones these open the camera straight away. -->
            <label class="btn quiet">{kind === "video" ? "Record video" : "Take photo"}<input class="sr" type="file" accept={kind === "video" ? "video/*" : "image/*"} capture="environment" onchange={pick} /></label>
          </div>
        {/if}
        {#if kind === "video" && files[0] && studio}
          <label class="sensitive"><input type="checkbox" bind:checked={trim} /> Trim video <span class="meta">Set a new start and end</span></label>
          {#if trim}<Trim src={videoUrl} bind:start={cutStart} bind:end={cutEnd} bind:length={cutLength} />{/if}
        {/if}
        {#if kind === "photo" && files.length}
          <label class="sensitive"><input type="checkbox" bind:checked={sensitive} /> Mark as sensitive <span class="meta">Hidden until tapped</span></label>
        {/if}
      </div>
    {/if}

    <div class="foot">
      {#if kind === "note" || kind === "photo"}
        <button type="button" class="btn quiet" aria-pressed={showCw} onclick={() => (showCw = !showCw)}>CW</button>
      {/if}
      <span class="grow"></span>
      {#if kind !== "community"}
        <label class="vis meta">Visible to
          <select bind:value={visibility}>
            <option value="public">Public</option>
            <option value="unlisted">Unlisted</option>
            {#if kind !== "video"}<option value="private">Followers</option><option value="direct">Mentioned only</option>{/if}
          </select>
        </label>
      {/if}
      <button class="btn primary" disabled={busy}>{busy ? (progress ? `Uploading ${Math.round(progress * 100)}%` : "Posting…") : "Post"}</button>
    </div>
    {#if kind === "community"}<p class="meta">Mastodon followers see a community post as a status with the title as its first line.</p>{/if}
    {#if error}<div class="error">{error}</div>{/if}
  </form>
{/if}

<style>
  .pad { padding: var(--pad) calc(var(--pad) + 4px); }
  .compose { display: flex; flex-direction: column; gap: 14px; }
  .files { display: flex; flex-direction: column; gap: 8px; }
  .file { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .file img { width: 64px; height: 64px; object-fit: cover; border-radius: var(--radius-sm); }
  .file input { flex: 1; min-height: 36px; border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 0 8px; }
  .order { display: inline-flex; }
  .order button { padding: 0 10px; }
  .pickers { display: flex; gap: 8px; flex-wrap: wrap; }
  .sensitive { display: flex; align-items: center; gap: 8px; font-size: 14px; }
  .sensitive input { width: 18px; height: 18px; accent-color: var(--accent); }
  .foot { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .grow { flex: 1; }
  .vis { display: flex; align-items: center; gap: 6px; }
  .vis select { min-height: 34px; border: 1px solid var(--line); border-radius: var(--radius-sm); }
</style>
