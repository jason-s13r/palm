<script lang="ts">
  import { onMount, tick } from "svelte";
  import { chat, chatApi, type DirectMessage, type DirectThread } from "../lib/chat.svelte.ts";
  import Avatar from "./Avatar.svelte";
  import HumanBadge from "./HumanBadge.svelte";
  import Icon from "./Icon.svelte";

  let { accountId, conversationId }: { accountId: string; conversationId: string | null } = $props();

  let thread = $state<DirectThread | null>(null);
  let messages = $state<DirectMessage[]>([]);
  let older = $state(true);
  let error = $state("");
  let text = $state("");
  let sending = $state(false);
  let scroller = $state<HTMLDivElement>();
  let input = $state<HTMLTextAreaElement>();
  /** The message being answered, shown above the box. */
  let replyTo = $state<DirectMessage | null>(null);
  /** A message jumped to from a quote, lit up for a moment. */
  let lit = $state<string | null>(null);
  /** Flat (in time order, quoting what's answered) or threaded (replies under what they answer), kept per browser. */
  let threaded = $state(readView());

  function readView(): boolean {
    try {
      return localStorage.getItem("palm.dm.view") === "threaded";
    } catch {
      return false;
    }
  }
  function setView(on: boolean) {
    threaded = on;
    try {
      localStorage.setItem("palm.dm.view", on ? "threaded" : "flat");
    } catch {
      // Not kept: the choice lasts this visit.
    }
  }

  const byIdMap = $derived(new Map(messages.map((m) => [m.id, m])));
  /**
   * The rows to show. Threaded: replies under what they answer. A reply that
   * came straight after what it answers carries on at the same level, so a
   * back-and-forth stays flat; one that came later steps in under it.
   */
  const rows = $derived.by(() => {
    if (!threaded) return messages.map((m, i) => ({ m, depth: 0, pull: null as "left" | "right" | null, far: 0, first: false, last: false, prev: messages[i - 1] }));
    const kids = new Map<string, DirectMessage[]>();
    const roots: DirectMessage[] = [];
    for (const m of messages) {
      const parent = m.in_reply_to_id && byIdMap.has(m.in_reply_to_id) ? m.in_reply_to_id : null;
      if (parent) kids.set(parent, [...(kids.get(parent) ?? []), m]);
      else roots.push(m);
    }
    // pull: the side of the message a sub-thread answers, which the sub-thread sits against.
    const out: { m: DirectMessage; depth: number; pull: "left" | "right" | null; far: number; first: boolean; last: boolean; prev: DirectMessage | undefined }[] = [];
    const walk = (m: DirectMessage, depth: number, pull: "left" | "right" | null) => {
      out.push({ m, depth, pull, far: 0, first: false, last: false, prev: out.at(-1)?.m });
      const answers = kids.get(m.id) ?? [];
      const next = messages[messages.indexOf(m) + 1];
      for (const a of answers) {
        if (answers.length === 1 && a === next) walk(a, depth, pull);
        // A sub-thread keeps the side its first step took; deeper levels step in further on it.
        else walk(a, Math.min(depth + 1, 4), pull ?? (m.isAuthor ? "right" : "left"));
      }
    };
    for (const m of roots) walk(m, 0, null);
    // Each sub-thread starts narrow and widens with how deep it goes: a 60% box, 12% more a level.
    for (let i = 0; i < out.length; ) {
      if (out[i]!.depth === 0) {
        i++;
        continue;
      }
      let j = i;
      while (j < out.length && out[j]!.depth > 0) j++;
      const deepest = Math.max(...out.slice(i, j).map((x) => x.depth));
      for (let k = i; k < j; k++) {
        out[k]!.far = Math.max(0, 40 - (deepest - 1) * 12);
        out[k]!.first = out[k - 1]!.depth < out[k]!.depth;
        out[k]!.last = k === j - 1 || out[k + 1]!.depth < out[k]!.depth;
      }
      i = j;
    }
    return out;
  });

  /** A quote of what a message answers, when that isn't the message just above it. */
  const quoted = (m: DirectMessage, prev: DirectMessage | undefined) =>
    m.in_reply_to_id && m.in_reply_to_id !== prev?.id && !threaded ? (byIdMap.get(m.in_reply_to_id) ?? { id: m.in_reply_to_id, text: "", media: null }) : null;

  async function jumpTo(id: string) {
    for (let tries = 0; !byIdMap.has(id) && older && tries < 6; tries++) await loadOlder();
    await tick();
    document.getElementById(`dm-${id}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
    lit = id;
    setTimeout(() => lit === id && (lit = null), 1600);
  }

  function answer(m: DirectMessage) {
    replyTo = m;
    input?.focus();
  }

  const byId = (a: DirectMessage, b: DirectMessage) => Number(a.id) - Number(b.id);
  const merge = (more: DirectMessage[]) => {
    const known = new Map(messages.map((m) => [m.id, m]));
    for (const m of more) known.set(m.id, m);
    messages = [...known.values()].sort(byId);
  };

  async function toBottom() {
    await tick();
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }

  async function load() {
    try {
      thread = await chatApi.thread(accountId);
      merge(thread.messages);
      older = thread.messages.length >= 8;
      await toBottom();
      if (conversationId) void chatApi.conversationRead(conversationId).then(() => chat.refresh()).catch(() => undefined);
    } catch (e) {
      error = (e as Error).message;
    }
  }

  async function loadOlder() {
    if (!older || !messages.length) return;
    const res = await chatApi.thread(accountId, { max_id: messages[0]!.id }).catch(() => null);
    if (!res) return;
    older = res.messages.length >= 8;
    const height = scroller?.scrollHeight ?? 0;
    merge(res.messages);
    await tick();
    if (scroller) scroller.scrollTop += scroller.scrollHeight - height;
  }

  async function newer() {
    const last = messages.at(-1)?.id;
    const res = await chatApi.thread(accountId, last ? { min_id: last } : {}).catch(() => null);
    if (res?.messages.length) {
      const before = messages.length;
      merge(res.messages);
      if (messages.length !== before) await toBottom();
    }
  }

  onMount(() => {
    void load();
    const poll = setInterval(() => document.visibilityState === "visible" && void newer(), 8000);
    return () => clearInterval(poll);
  });

  async function send(e?: Event) {
    e?.preventDefault();
    const message = text.trim();
    if (!message || sending) return;
    sending = true;
    error = "";
    try {
      // Without a message picked, it answers the newest, as a conversation runs.
      const answering = replyTo?.id ?? messages.at(-1)?.id;
      merge([await chatApi.sendDirect(accountId, message, answering)]);
      text = "";
      replyTo = null;
      await toBottom();
    } catch (err) {
      error = (err as Error).message;
    } finally {
      sending = false;
      input?.focus();
    }
  }

  async function remove(m: DirectMessage) {
    if (!confirm("Delete this message?")) return;
    await chatApi.deleteDirect(m.id).catch((err: Error) => (error = err.message));
    messages = messages.filter((x) => x.id !== m.id);
  }

  const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const dayOf = (iso: string) => new Date(iso).toDateString();
</script>

{#if thread}
  <header class="head">
    <a href="/chat" class="back" aria-label="Back to chats"><Icon name="back" size={22} /></a>
    <a class="who" href="/@{thread.username}">
      <Avatar src={thread.avatar} name={thread.name} size={36} />
      <span class="grow-name"><strong>{thread.name}<HumanBadge url={thread.url} size={14} />{#each thread.roles ?? [] as role (role.id)}<span class="role">{role.name.toLowerCase()}</span>{/each}</strong><small>@{thread.username}</small></span>
    </a>
    <button class="view" aria-pressed={threaded} title={threaded ? "Showing replies under what they answer" : "Showing messages in time order"} onclick={() => setView(!threaded)}>{threaded ? "Threaded" : "Flat"}</button>
  </header>
{/if}

<div class="messages" bind:this={scroller} onscroll={() => scroller && scroller.scrollTop < 120 && void loadOlder()}>
  {#if error}<p class="error">{error}</p>{/if}
  {#if thread && !older}<p class="start">Direct messages with {thread.name}. Only the two of you see them, as with any direct post.</p>{/if}
  {#each rows as { m, depth, pull, far, first, last, prev } (m.id)}
    {#if !threaded && (!prev || dayOf(prev.created_at) !== dayOf(m.created_at))}
      <div class="day"><span>{new Date(m.created_at).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })}</span></div>
    {/if}
    {@const q = quoted(m, prev)}
    <div class="row" class:mine={m.isAuthor} class:lit={lit === m.id} class:threaded class:nested={threaded && depth > 0} class:pull-right={pull === "right"} class:first class:last style={threaded && depth > 0 ? `--in: ${12 + (depth - 1) * 16}px; --narrow: ${far}%` : undefined} id="dm-{m.id}">
      <div class="bubble" tabindex="-1">
        {#if q}
          <button class="quote" onclick={() => jumpTo(q.id)} title="Go to the message it answers">
            <Icon name="reply" size={12} /><span>{q.text || (q.media ? "a picture" : "an earlier message")}</span>
          </button>
        {/if}
        {#if m.media}<a class="pic" href={m.media} target="_blank" rel="noopener"><img src={m.media} alt="" loading="lazy" /></a>{/if}
        {#if m.text}<span class="text">{m.text}</span>{/if}
        <span class="meta">{time(m.created_at)}</span>
        <span class="acts">
          <button aria-label="Reply to this message" onclick={() => answer(m)}><Icon name="reply" size={14} /></button>
          {#if m.isAuthor}<button aria-label="Delete" onclick={() => remove(m)}><Icon name="trash" size={14} /></button>{/if}
        </span>
      </div>
    </div>
  {/each}
</div>

<form class="composer" onsubmit={send}>
  {#if replyTo}
    <div class="answering">
      <Icon name="reply" size={14} />
      <button type="button" class="to" onclick={() => replyTo && jumpTo(replyTo.id)}>{replyTo.text || (replyTo.media ? "a picture" : "a message")}</button>
      <button type="button" class="x" aria-label="Don't reply to it" onclick={() => (replyTo = null)}><Icon name="close" size={14} /></button>
    </div>
  {/if}
  <div class="bar">
    <textarea
      bind:this={input}
      bind:value={text}
      rows="1"
      placeholder="Message"
      maxlength="2000"
      onkeydown={(e) => e.key === "Enter" && !e.shiftKey && !e.isComposing && matchMedia("(pointer: fine)").matches && void send(e)}
    ></textarea>
    <button class="send" type="submit" aria-label="Send" disabled={sending || !text.trim()}><Icon name="send" size={20} /></button>
  </div>
</form>

<style>
  .head { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid var(--line); background: var(--surface); }
  .back { display: none; color: var(--ink); padding: 6px; margin-left: -6px; }
  .who { display: flex; align-items: center; gap: 10px; color: var(--ink); min-width: 0; }
  .who:hover { text-decoration: none; }
  .who span { display: flex; flex-direction: column; min-width: 0; }
  .who small { color: var(--muted); }
  .messages { flex: 1; min-height: 0; overflow-y: auto; padding: 8px 12px; display: flex; flex-direction: column; gap: 3px; }
  .start { color: var(--muted); text-align: center; font-size: 13px; padding: 12px 24px; }
  .error { color: var(--danger); }
  .day { display: flex; justify-content: center; margin: 10px 0 4px; }
  .day span { font-size: 12px; font-weight: 600; color: var(--muted); background: var(--sunk); padding: 3px 10px; border-radius: 999px; }
  .row { display: flex; }
  .row.mine { justify-content: flex-end; }
  .bubble { position: relative; max-width: min(78%, 520px); padding: 6px 10px 4px; border-radius: 16px; background: var(--surface); border: 1px solid var(--line-soft); overflow-wrap: anywhere; min-width: 60px; }
  .text { white-space: pre-wrap; }
  .mine .bubble { background: var(--accent-soft); border-color: transparent; }
  .meta { display: block; text-align: right; margin-top: 1px; font-size: 11px; color: var(--muted); white-space: nowrap; }
  .acts { position: absolute; left: 6px; bottom: 2px; display: flex; gap: 6px; visibility: hidden; }
  .acts button { color: var(--muted); display: flex; }
  .bubble:hover .acts, .bubble:focus-within .acts, .bubble:focus .acts { visibility: visible; }
  .quote { display: flex; align-items: center; gap: 4px; width: 100%; margin: 0 0 4px; padding: 3px 8px; border: 0; border-left: 3px solid var(--accent); border-radius: 6px; background: var(--sunk); color: var(--ink-2); font: inherit; font-size: 12px; text-align: left; cursor: pointer; }
  .quote span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* Threaded: a sub-thread is a narrower chat under what it answers, against that message's side,
     with a line down that side; inside it, each side's messages keep to their side. */
  .row { position: relative; }
  .row .bubble { z-index: 1; }
  /* A sub-thread is a panel under what it answers: a soft block edged by the thread's line on
     that message's side, joined up to it, its rows run together without gaps. */
  .row.nested {
    margin: -3px var(--narrow) 0 var(--in); padding: 3px 8px 0 12px;
    background: color-mix(in srgb, var(--sunk) 80%, var(--bg));
    border-left: 2px solid var(--line);
  }
  .row.nested.pull-right { margin: -3px var(--in) 0 var(--narrow); padding: 3px 12px 0 8px; border-left: 0; border-right: 2px solid var(--line); }
  .row.nested.first { margin-top: 0; padding-top: 6px; border-top-right-radius: 12px; }
  .row.nested.pull-right.first { border-top-right-radius: 0; border-top-left-radius: 12px; }
  .row.nested.last { padding-bottom: 6px; margin-bottom: 4px; border-bottom-right-radius: 12px; }
  .row.nested.pull-right.last { border-bottom-right-radius: 0; border-bottom-left-radius: 12px; }
  /* The line reaches up behind the message answered. */
  .row.nested.first::before { content: ""; position: absolute; left: -2px; top: -18px; height: 18px; width: 2px; background: var(--line); }
  .row.nested.pull-right.first::before { left: auto; right: -2px; }
  .row.threaded .bubble { max-width: min(86%, 520px); }
  .row.lit .bubble { box-shadow: 0 0 0 2px var(--accent); transition: box-shadow 0.3s; }
  .view { margin-left: auto; padding: 4px 10px; border: 1px solid var(--line); border-radius: 999px; font-size: 12px; color: var(--ink-2); background: none; }
  .view[aria-pressed="true"] { background: var(--accent-soft); color: var(--accent); border-color: transparent; }
  .answering { display: flex; align-items: center; gap: 6px; margin: 0 0 6px; padding: 4px 8px; border-left: 3px solid var(--accent); border-radius: 6px; background: var(--sunk); font-size: 13px; color: var(--ink-2); }
  .answering .to { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; background: none; border: 0; font: inherit; color: inherit; padding: 0; }
  .answering .x { display: flex; background: none; border: 0; color: var(--muted); }
  .pic { display: block; max-width: 280px; border-radius: 12px; overflow: hidden; margin-bottom: 4px; }
  .pic img { display: block; width: 100%; }
  .composer { border-top: 1px solid var(--line); background: var(--surface); padding: 8px 10px calc(8px + env(safe-area-inset-bottom, 0px)); }
  .bar { display: flex; align-items: flex-end; gap: 6px; }
  textarea { flex: 1; resize: none; border: 1px solid var(--line); border-radius: 20px; padding: 9px 14px; background: var(--bg); color: var(--ink); font: inherit; font-size: 15px; max-height: 160px; field-sizing: content; }
  .send { width: 40px; height: 40px; border-radius: 50%; background: var(--accent); color: var(--accent-ink); display: flex; align-items: center; justify-content: center; }
  .send:disabled { opacity: 0.4; }
  @media (max-width: 760px) { .back { display: flex; } }
  .role { margin-left: 6px; font-size: 11px; font-weight: 600; font-family: var(--mono, monospace); color: var(--danger, #b3261e); }
</style>
