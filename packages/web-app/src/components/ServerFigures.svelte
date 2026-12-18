<script lang="ts">
  import { bytes, count, lemmy, peertube, type LSite, type PTStats } from "../lib/api.ts";
  import { remoteGet, server as lookupServer } from "../lib/remote.ts";

  /**
   * A server's figures, as the apps' About pages show them: people, posts,
   * communities, videos, views, storage. Without a domain, this server's own.
   */
  let { domain }: { domain?: string | undefined } = $props();

  interface Figure {
    label: string;
    value: string;
  }
  let figures = $state<Figure[]>([]);
  let about = $state<{ name?: string; description?: string; banner?: string } | null>(null);
  let failed = $state(false);

  type MInstance = { title?: string; short_description?: string; description?: string; thumbnail?: string; stats?: { user_count: number; status_count: number; domain_count: number } };
  type PTAbout = { instance: { name: string; shortDescription?: string; banners?: { path: string; fileUrl?: string }[] } };

  $effect(() => {
    const d = domain;
    figures = [];
    about = null;
    failed = false;
    (async () => {
      const out: Figure[] = [];
      const add = (label: string, n: number | undefined, fmt: (n: number) => string = count) => n !== undefined && n !== null && out.push({ label, value: fmt(n) });
      let apis: string[];
      if (!d) apis = ["mastodon", "lemmy", "peertube"];
      else apis = (await lookupServer(d).catch(() => null))?.apis ?? [];
      const get = <T,>(path: string, local: () => Promise<T>) => (d ? remoteGet<T>(d, path, {}) : local()).catch(() => null);
      const [site, pt, ptAbout, inst] = await Promise.all([
        apis.includes("lemmy") ? get<LSite>("/api/v3/site", () => lemmy.site()) : null,
        apis.includes("peertube") ? get<PTStats>("/api/v1/server/stats", () => peertube.stats()) : null,
        apis.includes("peertube") && d ? get<PTAbout>("/api/v1/config/about", () => Promise.reject()) : null,
        apis.includes("mastodon") && d && !apis.includes("lemmy") ? get<MInstance>("/api/v1/instance", () => Promise.reject()) : null,
      ]);
      if (site) {
        add("people", site.site_view.counts.users);
        add("active this month", site.site_view.counts.users_active_month);
        add("posts", site.site_view.counts.posts);
        add("comments", site.site_view.counts.comments);
        add("communities", site.site_view.counts.communities);
        about = { name: site.site_view.site.name, description: site.site_view.site.description ?? "", ...(site.site_view.site.banner ? { banner: site.site_view.site.banner } : {}) };
      }
      if (inst?.stats) {
        add("people", inst.stats.user_count);
        add("posts", inst.stats.status_count);
        add("servers known", inst.stats.domain_count);
        about = { name: inst.title ?? d ?? "", description: inst.short_description || inst.description || "", ...(inst.thumbnail ? { banner: inst.thumbnail } : {}) };
      }
      if (pt) {
        if (!site && !inst) add("people", pt.totalUsers);
        add("moderators", pt.totalModerators);
        add("videos", pt.totalLocalVideos);
        add("video views", pt.totalLocalVideoViews);
        add("video comments", pt.totalLocalVideoComments);
        add("hosted video", pt.totalLocalVideoFilesSize, bytes);
      }
      if (ptAbout && !about) {
        const banner = ptAbout.instance.banners?.[0];
        about = { name: ptAbout.instance.name, description: ptAbout.instance.shortDescription ?? "", ...(banner ? { banner: banner.fileUrl ?? `https://${d}${banner.path}` } : {}) };
      }
      // Lemmy and PeerTube both count people: show it once.
      const seen = new Set<string>();
      figures = out.filter((f) => !seen.has(f.label) && seen.add(f.label));
      failed = !figures.length;
    })();
  });
</script>

{#if about && domain}
  {#if about.banner}<img class="banner" src={about.banner} alt="" />{/if}
  <h2 class="name">{about.name}</h2>
  {#if about.description}<p class="desc">{about.description}</p>{/if}
{/if}
{#if figures.length}
  <div class="figures">
    {#each figures as f (f.label)}<div class="figure"><strong>{f.value}</strong><span>{f.label}</span></div>{/each}
  </div>
{:else if failed}
  <p class="meta">{domain ?? "This server"} didn't share its figures.</p>
{:else}
  <p class="meta">Loading figures…</p>
{/if}

<style>
  .banner { width: 100%; max-height: 140px; object-fit: cover; border-radius: var(--radius-sm); }
  .name { margin: 8px 0 0; font-size: 18px; }
  .desc { margin: 4px 0 0; color: var(--ink-2); font-size: 14px; }
  .figures { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 8px; margin-top: 12px; }
  .figure { background: var(--sunk); border-radius: var(--radius-sm); padding: 10px 12px; display: flex; flex-direction: column; }
  .figure strong { font-size: 20px; }
  .figure span { color: var(--muted); font-size: 13px; }
</style>
