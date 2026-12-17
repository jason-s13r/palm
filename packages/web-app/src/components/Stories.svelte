<script lang="ts">
  import { mastodon, type Story } from "../lib/api.ts";
  import { auth } from "../lib/auth.svelte.ts";
  import Avatar from "./Avatar.svelte";
  import Icon from "./Icon.svelte";

  // Pixelfed stories from people you follow, as Pixelfed's apps show them.
  type Person = Awaited<ReturnType<typeof mastodon.stories>>["nodes"][number];

  let people = $state<Person[]>([]);
  let open = $state<number | null>(null);
  let at = $state(0);
  let timer: ReturnType<typeof setTimeout> | undefined;

  $effect(() => {
    if (!auth.current) {
      people = [];
      return;
    }
    mastodon.stories().then(
      (x) => (people = x.nodes.filter((n) => n.nodes.length).sort((a, b) => Number(a.seen) - Number(b.seen))),
      () => (people = []),
    );
  });

  const person = $derived(open === null ? null : (people[open] ?? null));
  const story = $derived<Story | null>(person?.nodes[at] ?? null);

  function show(index: number) {
    open = index;
    // Start at the first story not yet seen.
    const first = people[index]!.nodes.findIndex((s) => !s.seen);
    at = first < 0 ? 0 : first;
  }

  function next() {
    if (!person) return;
    if (at < person.nodes.length - 1) at++;
    else if (open !== null && open < people.length - 1) show(open + 1);
    else close();
  }

  function previous() {
    if (at > 0) at--;
    else if (open !== null && open > 0) show(open - 1);
  }

  function close() {
    clearTimeout(timer);
    open = null;
  }

  $effect(() => {
    const s = story;
    clearTimeout(timer);
    if (!s) return;
    if (!s.seen) {
      void mastodon.storySeen(s.id).catch(() => undefined);
      s.seen = true;
      if (person && person.nodes.every((n) => n.seen)) person.seen = true;
    }
    // Photos show for their duration; videos move on when they end.
    if (s.type !== "video") timer = setTimeout(next, Math.max(3, s.duration || 5) * 1000);
  });
</script>

<svelte:window onkeydown={(e) => {
  if (open === null) return;
  if (e.key === "Escape") close();
  else if (e.key === "ArrowRight") next();
  else if (e.key === "ArrowLeft") previous();
}} />

{#if people.length}
  <section class="strip" aria-label="Stories">
    {#each people as p, i (p.id)}
      <button class="person" class:seen={p.seen} onclick={() => show(i)}>
        <span class="ring"><Avatar src={p.user.avatar} name={p.user.username} size={52} /></span>
        <span class="who">{p.user.username}</span>
      </button>
    {/each}
  </section>
{/if}

{#if person && story}
  <div class="viewer" role="dialog" aria-modal="true" aria-label="Story by {person.user.username}">
    <div class="bars">
      {#each person.nodes as s, i (s.id)}<span class:done={i < at} class:now={i === at}><span style:animation-duration="{Math.max(3, s.duration || 5)}s"></span></span>{/each}
    </div>
    <div class="top">
      <a href="/@{person.user.username_acct}" onclick={close}><Avatar src={person.user.avatar} name={person.user.username} size={32} /> <strong>{person.user.username_acct}</strong></a>
      <button aria-label="Close" onclick={close}><Icon name="close" size={22} /></button>
    </div>
    {#key story.id}
      {#if story.type === "video"}
        <!-- svelte-ignore a11y_media_has_caption -->
        <video src={story.src} autoplay playsinline onended={next}></video>
      {:else}
        <img src={story.src} alt="" />
      {/if}
    {/key}
    <button class="tap left" aria-label="Previous" onclick={previous}></button>
    <button class="tap right" aria-label="Next" onclick={next}></button>
  </div>
{/if}

<style>
  .strip { display: flex; gap: 12px; overflow-x: auto; padding: 4px 2px 6px; scrollbar-width: none; }
  .person { display: flex; flex-direction: column; align-items: center; gap: 4px; width: 64px; flex-shrink: 0; font-size: 11px; color: var(--ink-2); }
  .ring { padding: 2px; border-radius: 26%; background: linear-gradient(135deg, var(--accent), var(--community)); display: flex; }
  .ring :global(.avatar) { border: 2px solid var(--bg); }
  .seen .ring { background: var(--line); }
  .who { max-width: 64px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .viewer { position: fixed; inset: 0; z-index: 50; background: #000; color: #fff; display: flex; align-items: center; justify-content: center; }
  .viewer img, .viewer video { max-width: 100%; max-height: 100%; object-fit: contain; }
  .bars { position: absolute; top: 10px; left: 10px; right: 10px; display: flex; gap: 4px; z-index: 2; }
  .bars > span { flex: 1; height: 3px; background: rgb(255 255 255 / 0.3); border-radius: 2px; overflow: hidden; }
  .bars > span > span { display: block; height: 100%; width: 0; background: #fff; }
  .bars .done > span { width: 100%; }
  .bars .now > span { animation: fill linear forwards; }
  @keyframes fill { to { width: 100%; } }
  @media (prefers-reduced-motion: reduce) { .bars .now > span { animation: none; width: 100%; } }
  .top { position: absolute; top: 20px; left: 10px; right: 10px; display: flex; align-items: center; justify-content: space-between; z-index: 2; }
  .top a { color: #fff; display: flex; align-items: center; gap: 8px; }
  .top button { width: 44px; height: 44px; display: flex; align-items: center; justify-content: center; color: #fff; }
  .tap { position: absolute; top: 70px; bottom: 0; width: 40%; }
  .left { left: 0; }
  .right { right: 0; width: 60%; }
</style>
