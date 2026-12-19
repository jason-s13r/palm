<script lang="ts">
  /**
   * Another server's directory: its Lemmy communities or its PeerTube
   * channels, read from it as its own apps would. Opening one goes through
   * palm, which fetches it in so it can be joined.
   */
  import { count, type LCommunityView } from "../lib/api.ts";
  import { remoteGet } from "../lib/remote.ts";
  import Avatar from "./Avatar.svelte";

  let { domain, kind }: { domain: string; kind: "communities" | "channels" } = $props();

  interface Entry {
    name: string;
    title: string;
    icon?: string | undefined;
    about: string;
    figure: string;
  }
  type Channel = { name: string; displayName: string; host?: string; description?: string | null; followersCount: number; avatars?: { path: string; fileUrl?: string }[] };

  let entries = $state<Entry[]>([]);
  let page = $state(1);
  let loading = $state(false);
  let done = $state(false);
  let error = $state("");
  let sort = $state<"Active" | "TopMonth" | "New">("Active");
  /** Words to look for in the server's communities, with its own search. */
  let q = $state("");
  let query = $state("");

  const plain = (s: string | null | undefined) => (s ?? "").replace(/[#*_>`[\]]|\(https?:[^)]*\)/g, "").replace(/\s+/g, " ").trim().slice(0, 140);

  async function load(reset = false) {
    if (loading) return;
    loading = true;
    error = "";
    const at = reset ? 1 : page + 1;
    try {
      let got: Entry[];
      if (kind === "communities") {
        const r = query
          ? await remoteGet<{ communities: LCommunityView[] }>(domain, "/api/v3/search", { q: query, type_: "Communities", listing_type: "Local", sort: "TopAll", limit: 30, page: at })
          : await remoteGet<{ communities: LCommunityView[] }>(domain, "/api/v3/community/list", { type_: "Local", sort, limit: 30, page: at });
        got = r.communities.map((c) => ({
          name: c.community.name,
          title: c.community.title || c.community.name,
          icon: c.community.icon,
          about: plain(c.community.description),
          figure: `${count(c.counts.subscribers)} subscribers · ${count(c.counts.posts)} posts`,
        }));
      } else {
        const r = await remoteGet<{ data: Channel[] }>(domain, "/api/v1/video-channels", { start: (at - 1) * 30, count: 30, sort: "-createdAt" });
        got = r.data
          .filter((c) => !c.host || c.host === domain)
          .map((c) => {
            const a = c.avatars?.[0];
            return { name: c.name, title: c.displayName || c.name, icon: a ? (a.fileUrl ?? `https://${domain}${a.path}`) : undefined, about: plain(c.description), figure: `${count(c.followersCount)} followers` };
          });
      }
      entries = reset ? got : [...entries, ...got.filter((g) => !entries.some((e) => e.name === g.name))];
      page = at;
      done = got.length < 30;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    void domain;
    void kind;
    void sort;
    void query;
    entries = [];
    done = false;
    void load(true);
  });
</script>

<section class="card">
  {#if kind === "communities"}
    <form class="find" onsubmit={(e) => (e.preventDefault(), (query = q.trim()))}>
      <input type="search" bind:value={q} placeholder="Find a community on {domain}" aria-label="Find a community on {domain}" />
      {#if query}<button type="button" class="btn quiet" onclick={() => ((q = ""), (query = ""))}>Clear</button>{/if}
    </form>
    <div class="chips sorts" hidden={!!query}>
      {#each [["Active", "Active"], ["TopMonth", "Top month"], ["New", "New"]] as const as [value, label] (value)}
        <button class="chip" aria-pressed={sort === value} onclick={() => (sort = value)}>{label}</button>
      {/each}
    </div>
  {/if}
  <ul>
    {#each entries as e (e.name)}
      <li>
        <a href="/c/{e.name}@{domain}">
          <Avatar src={e.icon} name={e.title} size={40} />
          <span class="info">
            <strong>{e.title}</strong>
            <span class="meta handle">!{e.name}@{domain}</span>
            {#if e.about}<span class="about">{e.about}</span>{/if}
            <span class="meta">{e.figure}</span>
          </span>
        </a>
      </li>
    {/each}
  </ul>
  {#if loading}<p class="empty">Loading…</p>{/if}
  {#if !loading && !entries.length && !error}<p class="empty">{query ? `Nothing on ${domain} matches “${query}”.` : `${domain} lists no ${kind}.`}</p>{/if}
  {#if error}<p class="empty">{domain} didn't share its {kind}.</p>{/if}
  {#if entries.length && !done && !loading}<button class="btn quiet more" onclick={() => load()}>Load more</button>{/if}
</section>

<style>
  .find { display: flex; gap: 8px; padding: 12px calc(var(--pad) + 4px) 0; }
  .find input { flex: 1; min-width: 0; min-height: 38px; border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 0 10px; background: var(--surface); color: var(--ink); font: inherit; font-size: 14px; }
  .sorts { padding: 10px calc(var(--pad) + 4px) 4px; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { border-top: 1px solid var(--line-soft); }
  li:first-child { border-top: 0; }
  a { display: flex; gap: 12px; align-items: flex-start; padding: 10px calc(var(--pad) + 4px); color: var(--ink); }
  a:hover { background: var(--sunk); text-decoration: none; }
  .info { min-width: 0; display: flex; flex-direction: column; gap: 1px; line-height: 1.3; font-size: 14px; }
  .handle { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .about { color: var(--ink-2); font-size: 13px; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .more { display: block; margin: 8px auto 12px; }
</style>
