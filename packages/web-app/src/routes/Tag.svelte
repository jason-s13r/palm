<script lang="ts">
  /**
   * A hashtag: the posts palm holds with it, and optionally the same tag on
   * other servers, read from their public tag timelines as the feed's wider
   * scopes are. Following a tag puts its posts in your Home feed.
   */
  import { untrack } from "svelte";
  import StatusCard from "../components/StatusCard.svelte";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { mastodon, type MStatus } from "../lib/api.ts";
  import { fromMastodon, remoteGet, servers } from "../lib/remote.ts";
  import { site } from "../lib/site.svelte.ts";
  import { appendUnique } from "../lib/unique.ts";

  let { tag: raw }: { tag: string } = $props();
  const tag = $derived(decodeURIComponent(raw).replace(/^#/, ""));

  type Reach = "here" | "servers" | "seen";
  let reach = $state<Reach>("here");
  let following = $state(false);
  let items = $state<{ status: MStatus; origin?: string }[]>([]);
  let loading = $state(false);
  let done = $state(false);
  let note = $state("");

  $effect(() => {
    const t = tag;
    following = false;
    if (auth.current) mastodon.tag(t).then((x) => t === tag && (following = !!x.following), () => {});
  });

  async function load(reset = false) {
    if (loading) return;
    loading = true;
    note = "";
    const t = tag;
    const r = reach;
    try {
      const max = reset ? undefined : items.filter((i) => !i.origin).at(-1)?.status.id;
      const own = await mastodon.tagTimeline(t, max).catch(() => [] as MStatus[]);
      let found = own.map((status) => ({ status }));
      if (reset && r !== "here") {
        // Other servers' own posts with the tag, from those whose Mastodon API answers.
        const list = (await servers(r === "servers" ? "following" : "seen").catch(() => [])).filter((s) => s.apis.includes("mastodon") && s.domain !== site.domain).slice(0, 12);
        const pages = await Promise.all(
          list.map((s) =>
            Promise.race([
              remoteGet<MStatus[]>(s.domain, `/api/v1/timelines/tag/${encodeURIComponent(t)}`, { limit: 20, local: "true" }).then((xs) => xs.map((x) => ({ status: fromMastodon(x, s.domain), origin: s.domain }))),
              new Promise<never>((_, no) => setTimeout(() => no(new Error("slow")), 8000)),
            ]).catch(() => []),
          ),
        );
        const seen = new Set(found.map((f) => f.status.uri));
        for (const page of pages) for (const x of page) if (!seen.has(x.status.uri)) (seen.add(x.status.uri), found.push(x));
        found.sort((a, b) => Date.parse(b.status.created_at) - Date.parse(a.status.created_at));
        if (!list.length) note = "palm doesn't know of other servers to ask yet.";
      }
      if (t !== tag || r !== reach) return;
      items = appendUnique(reset ? [] : items, found, (i) => i.status.uri ?? i.status.id);
      done = own.length < 20;
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    void tag;
    void reach;
    untrack(() => {
      items = [];
      done = false;
      void load(true);
    });
  });

  async function toggleFollow() {
    if (!auth.current) return beginSignIn();
    const next = !following;
    following = next;
    try {
      following = !!(await mastodon.followTag(tag, next)).following;
    } catch {
      following = !next;
    }
  }
</script>

<svelte:head><title>#{tag}</title></svelte:head>

<section class="card pad head">
  <div class="top">
    <h1>#{tag}</h1>
    <button class="btn {following ? 'quiet' : 'primary'}" onclick={toggleFollow}>{following ? "Following" : "Follow"}</button>
  </div>
  <p class="meta">{following ? "Posts with this tag show in your Home feed." : "Follow it to see posts with this tag in your Home feed."}</p>
  <label class="pick">
    <span class="sr">Where to look</span>
    <select bind:value={reach}>
      <option value="here">On {site.domain}</option>
      <option value="servers">Nearby servers too</option>
      <option value="seen">Wider fediverse too</option>
    </select>
  </label>
</section>

{#each items as i (i.status.uri ?? i.status.id)}<StatusCard status={i.status} origin={i.origin} />{/each}
{#if loading}<div class="empty">Looking…</div>{/if}
{#if !loading && !items.length}
  <div class="empty">No posts with #{tag} {reach === "here" ? `on ${site.domain} yet. Try nearby servers or the wider fediverse.` : "found."}</div>
{/if}
{#if note}<p class="meta center">{note}</p>{/if}
{#if items.length && !done && !loading}<button class="btn quiet more" onclick={() => load()}>Load more</button>{/if}

<style>
  .pad { padding: var(--pad) calc(var(--pad) + 4px); }
  .top { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  h1 { margin: 0; font-size: 22px; overflow-wrap: anywhere; min-width: 0; }
  .top .btn { flex-shrink: 0; }
  p { margin: 6px 0 0; }
  .pick { display: block; margin-top: 10px; }
  .pick select { width: 100%; max-width: 280px; min-height: 38px; padding: 0 10px; border-radius: var(--radius-sm); border: 0; background: var(--chip); color: var(--ink); font-size: 14px; font-weight: 600; }
  .more { align-self: center; }
  .center { text-align: center; }
</style>
