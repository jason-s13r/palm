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
      merge([await chatApi.sendDirect(accountId, message)]);
      text = "";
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
      <span><strong>{thread.name}<HumanBadge url={thread.url} size={14} />{#each thread.roles ?? [] as role (role.id)}<span class="role">{role.name.toLowerCase()}</span>{/each}</strong><small>@{thread.username}</small></span>
    </a>
  </header>
{/if}

<div class="messages" bind:this={scroller} onscroll={() => scroller && scroller.scrollTop < 120 && void loadOlder()}>
  {#if error}<p class="error">{error}</p>{/if}
  {#if thread && !older}<p class="start">Direct messages with {thread.name}. Only the two of you see them, as with any direct post.</p>{/if}
  {#each messages as m, i (m.id)}
    {#if i === 0 || dayOf(messages[i - 1]!.created_at) !== dayOf(m.created_at)}
      <div class="day"><span>{new Date(m.created_at).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })}</span></div>
    {/if}
    <div class="row" class:mine={m.isAuthor}>
      <div class="bubble">
        {#if m.media}<a class="pic" href={m.media} target="_blank" rel="noopener"><img src={m.media} alt="" loading="lazy" /></a>{/if}
        {#if m.text}<span class="text">{m.text}</span>{/if}
        <span class="meta">{time(m.created_at)}</span>
        {#if m.isAuthor}<button class="del" aria-label="Delete" onclick={() => remove(m)}><Icon name="trash" size={14} /></button>{/if}
      </div>
    </div>
  {/each}
</div>

<form class="composer" onsubmit={send}>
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
  .del { position: absolute; left: 6px; bottom: 2px; color: var(--muted); opacity: 0; }
  .bubble:hover .del, .del:focus { opacity: 1; }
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
