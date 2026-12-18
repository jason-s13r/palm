<script lang="ts">
  import { acctOf, lemmy, type LCommunityView } from "../lib/api.ts";

  /**
   * Where a post goes, picked by typing: your profile, your channel, a
   * community you've joined, or any community by name (!name@server), found
   * here or on its own server. Lemmy lets anyone post to a community without
   * joining it.
   */
  let {
    value = $bindable(),
    communities = $bindable(),
  }: { value: string; communities: LCommunityView[] } = $props();

  let open = $state(false);
  let query = $state("");
  let found = $state<LCommunityView[]>([]);
  let looking = $state(false);
  let input = $state<HTMLInputElement>();
  let root = $state<HTMLDivElement>();

  // Closes on a tap outside, not on blur: scrolling the list by touch can blur the box.
  $effect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (root && !root.contains(e.target as Node)) {
        open = false;
        query = "";
      }
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  });

  const FIXED = [
    { value: "profile", label: "Your profile", hint: "Mastodon and Pixelfed" },
    { value: "channel", label: "Your video channel", hint: "PeerTube" },
  ];
  const labelOf = (v: string) => {
    const fixed = FIXED.find((f) => f.value === v);
    if (fixed) return fixed.label;
    const c = communities.find((x) => `community-${x.community.id}` === v);
    return c ? `!${acctOf(c.community)}` : "";
  };

  const q = $derived(query.trim().replace(/^!/, "").toLowerCase());
  const options = $derived.by(() => {
    const seen = new Set<number>();
    const mine = communities.filter((c) => !q || acctOf(c.community).toLowerCase().includes(q) || (c.community.title ?? "").toLowerCase().includes(q));
    const all = [...mine, ...found].filter((c) => !seen.has(c.community.id) && seen.add(c.community.id));
    return {
      fixed: FIXED.filter((f) => !q || f.label.toLowerCase().includes(q)),
      communities: all.slice(0, 30),
    };
  });

  // Typed names are looked up, here and (for name@server) on their server.
  let timer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    const term = q;
    clearTimeout(timer);
    found = [];
    if (term.length < 2) return;
    timer = setTimeout(() => {
      looking = true;
      lemmy
        .searchCommunities(term.includes("@") ? `!${term}` : term)
        .then((r) => {
          if (term === q) found = r.communities;
        }, () => undefined)
        .finally(() => (looking = false));
    }, 350);
  });

  function choose(v: string, c?: LCommunityView) {
    if (c && !communities.some((x) => x.community.id === c.community.id)) communities = [c, ...communities];
    value = v;
    query = "";
    open = false;
    input?.blur();
  }

  function keydown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      open = false;
      query = "";
    } else if (e.key === "Enter") {
      e.preventDefault();
      const first = options.fixed[0] ?? null;
      const c = options.communities[0];
      if (first) choose(first.value);
      else if (c) choose(`community-${c.community.id}`, c);
    }
  }
</script>

<div class="picker" bind:this={root}>
  <input
    bind:this={input}
    class="box"
    role="combobox"
    aria-label="Post to"
    aria-expanded={open}
    aria-controls="dest-list"
    autocomplete="off"
    placeholder={labelOf(value) || "Post to…"}
    value={open ? query : labelOf(value)}
    oninput={(e) => ((query = e.currentTarget.value), (open = true))}
    onfocus={() => ((open = true), (query = ""))}
    onkeydown={keydown}
  />
  {#if open}
    <ul id="dest-list" class="list" role="listbox" onmousedown={(e) => e.preventDefault()}>
      {#each options.fixed as f (f.value)}
        <li role="option" aria-selected={value === f.value}><button type="button" onmousedown={(e) => e.preventDefault()} onclick={() => choose(f.value)}><strong>{f.label}</strong><span class="meta">{f.hint}</span></button></li>
      {/each}
      {#each options.communities as c (c.community.id)}
        <li role="option" aria-selected={value === `community-${c.community.id}`}>
          <button type="button" onmousedown={(e) => e.preventDefault()} onclick={() => choose(`community-${c.community.id}`, c)}>
            {#if c.community.icon}<img src={c.community.icon} alt="" />{/if}
            <strong>{c.community.title || c.community.name}</strong><span class="meta">!{acctOf(c.community)}{c.subscribed === "Subscribed" ? "" : " · not joined"}</span>
          </button>
        </li>
      {/each}
      {#if looking}<li class="meta note">Looking…</li>{:else if q && !options.fixed.length && !options.communities.length}<li class="meta note">No community called that. Try !name@server.</li>{/if}
    </ul>
  {/if}
</div>

<style>
  .picker { position: relative; flex: 1; min-width: 0; }
  .box { width: 100%; min-height: 38px; border: 1px solid var(--line); border-radius: 999px; padding: 0 14px; font: inherit; font-weight: 600; background: transparent; }
  .box::placeholder { color: inherit; }
  .box:focus::placeholder { color: var(--muted); font-weight: 400; }
  .list { position: absolute; z-index: 20; top: calc(100% + 4px); left: 0; right: 0; max-height: min(50vh, 340px); overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; touch-action: pan-y; margin: 0; padding: 4px; list-style: none; background: var(--card, #fff); border: 1px solid var(--line); border-radius: var(--radius-sm); box-shadow: 0 8px 24px rgb(0 0 0 / 0.15); }
  .list button { display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px 10px; border: 0; background: none; text-align: left; font: inherit; border-radius: var(--radius-sm); cursor: pointer; flex-wrap: wrap; }
  .list button:hover, [aria-selected="true"] button { background: var(--soft, rgb(0 0 0 / 0.05)); }
  .list img { width: 22px; height: 22px; border-radius: 50%; object-fit: cover; }
  .list .meta { font-size: 13px; }
  .note { padding: 8px 10px; }
</style>
