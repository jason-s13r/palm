<script lang="ts">
  import { onMount, tick } from "svelte";
  import { mastodon, type MAccount, type MStatus } from "../lib/api.ts";
  import { auth } from "../lib/auth.svelte.ts";
  import { chat, chatApi } from "../lib/chat.svelte.ts";
  import { router } from "../lib/router.svelte.ts";
  import { sanitize } from "../lib/sanitize.ts";
  import Avatar from "./Avatar.svelte";
  import Icon from "./Icon.svelte";

  /**
   * A direct conversation with several people: direct posts that mention
   * everyone in it, read as Mastodon keeps them (a conversation and its
   * thread of replies). New ones start from the people picked, with no
   * conversation yet.
   */
  let { conversationId, to = [] }: { conversationId: string | null; to?: MAccount[] } = $props();

  let people = $state<MAccount[]>([]);
  let messages = $state<MStatus[]>([]);
  let error = $state("");
  let text = $state("");
  let sending = $state(false);
  let loaded = $state(false);
  let scroller = $state<HTMLDivElement>();
  let input = $state<HTMLTextAreaElement>();

  const me = $derived(auth.current?.id);
  const title = $derived(people.map((p) => (p.display_name || p.username).split(" ")[0]).join(", "));

  async function toBottom() {
    await tick();
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }

  /** The conversation's posts: its newest, and the thread around it. */
  async function load() {
    error = "";
    try {
      if (!conversationId) {
        people = to;
        loaded = true;
        return;
      }
      const convo = chat.conversations.find((c) => c.id === conversationId) ?? (await chatApi.conversations()).find((c) => c.id === conversationId);
      if (!convo?.last_status) throw new Error("That conversation isn't here");
      people = convo.accounts;
      const last = convo.last_status;
      const context = await mastodon.context(last.id);
      const all = [...context.ancestors, last, ...context.descendants].filter((s) => s.visibility === "direct");
      messages = [...new Map(all.map((s) => [s.id, s])).values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
      loaded = true;
      await toBottom();
      if (convo.unread) void chatApi.conversationRead(conversationId).then(() => chat.refresh()).catch(() => undefined);
    } catch (e) {
      error = (e as Error).message;
    }
  }

  onMount(() => {
    void load();
    // Replies come in as conversation updates; look again every few seconds while open.
    const poll = setInterval(async () => {
      if (!conversationId || document.visibilityState !== "visible") return;
      await chat.refresh();
      const latest = chat.conversations.find((c) => c.id === conversationId)?.last_status;
      if (latest && !messages.some((m) => m.id === latest.id)) await load();
    }, 8000);
    return () => clearInterval(poll);
  });

  /** A post's text without the mentions of the people in the conversation at its start. */
  const body = (s: MStatus) =>
    sanitize(s.content)
      .replace(/^(<p>)?((<span class="h-card">)?<a [^>]*class="[^"]*mention[^"]*"[^>]*>.*?<\/a>(<\/span>)?\s*)+/, "$1")
      .replace(/^<p>\s*<\/p>/, "");

  async function send(e?: Event) {
    e?.preventDefault();
    const message = text.trim();
    if (!message || sending) return;
    sending = true;
    error = "";
    try {
      // Everyone is mentioned, so the post reaches them all, as Mastodon's apps do.
      const mentions = people.map((p) => `@${p.acct}`).join(" ");
      const last = messages.at(-1);
      const posted = await mastodon.publish({ status: `${mentions} ${message}`, visibility: "direct", ...(last ? { in_reply_to_id: last.id } : {}) });
      messages = [...messages, posted];
      text = "";
      await toBottom();
      if (!conversationId) {
        await chat.refresh();
        const made = chat.conversations.find((c) => c.last_status?.id === posted.id);
        if (made) router.go(`/chat/dm/c/${made.id}`, true);
      }
    } catch (err) {
      error = (err as Error).message;
    } finally {
      sending = false;
      input?.focus();
    }
  }

  const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const dayOf = (iso: string) => new Date(iso).toDateString();
</script>

<header class="head">
  <a href="/chat" class="back" aria-label="Back to chats"><Icon name="back" size={22} /></a>
  <span class="faces">
    {#each people.slice(0, 3) as p (p.id)}<Avatar src={p.avatar} name={p.display_name || p.username} size={28} />{/each}
  </span>
  <span class="title"><strong>{title || "Group message"}</strong><small>{people.length + 1} people</small></span>
</header>

<div class="messages" bind:this={scroller}>
  {#if error}<p class="error">{error}</p>{/if}
  {#if loaded}
    <p class="start">
      A direct conversation with {people.map((p) => p.display_name || p.username).join(", ")}. Each message is a direct post that mentions everyone here.
    </p>
  {/if}
  {#each messages as m, i (m.id)}
    {#if i === 0 || dayOf(messages[i - 1]!.created_at) !== dayOf(m.created_at)}
      <div class="day"><span>{new Date(m.created_at).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })}</span></div>
    {/if}
    {@const mine = m.account.id === me}
    {@const first = i === 0 || messages[i - 1]!.account.id !== m.account.id}
    <div class="row" class:mine>
      {#if !mine}<span class="gutter">{#if first}<Avatar src={m.account.avatar} name={m.account.display_name} size={28} />{/if}</span>{/if}
      <div class="bubble">
        {#if !mine && first}<a class="who" href="/@{m.account.acct}">{m.account.display_name || m.account.username}</a>{/if}
        {#each m.media_attachments as a (a.id)}
          {#if a.type === "image"}<a class="pic" href={a.url} target="_blank" rel="noopener"><img src={a.preview_url ?? a.url} alt={a.description ?? ""} loading="lazy" /></a>{/if}
        {/each}
        <div class="text">{@html body(m)}</div>
        <span class="meta">{time(m.created_at)}</span>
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
    <button class="send" type="submit" aria-label="Send" disabled={sending || !text.trim() || !people.length}><Icon name="send" size={20} /></button>
  </div>
</form>

<style>
  .head { display: flex; align-items: center; gap: 8px; min-height: 56px; padding: 6px 12px; border-bottom: 1px solid var(--line); background: var(--surface); box-sizing: border-box; }
  .back { display: none; color: var(--ink); padding: 6px; margin-left: -6px; }
  .faces { display: flex; }
  .faces > :global(*:not(:first-child)) { margin-left: -10px; box-shadow: 0 0 0 2px var(--surface); border-radius: 8px; }
  .title { display: flex; flex-direction: column; min-width: 0; }
  .title strong { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .title small { color: var(--muted); font-size: 12px; }
  .messages { flex: 1; min-height: 0; overflow-y: auto; padding: 8px 12px; display: flex; flex-direction: column; gap: 3px; }
  .start { color: var(--muted); text-align: center; font-size: 13px; padding: 12px 24px; }
  .error { color: var(--danger); }
  .day { display: flex; justify-content: center; margin: 10px 0 4px; }
  .day span { font-size: 12px; font-weight: 600; color: var(--muted); background: var(--sunk); padding: 3px 10px; border-radius: 999px; }
  .row { display: flex; align-items: flex-end; gap: 6px; }
  .row.mine { justify-content: flex-end; }
  .gutter { width: 28px; flex-shrink: 0; }
  .bubble { max-width: min(78%, 520px); padding: 6px 10px 4px; border-radius: 16px; background: var(--surface); border: 1px solid var(--line-soft); overflow-wrap: anywhere; min-width: 60px; }
  .mine .bubble { background: var(--accent-soft); border-color: transparent; }
  .who { display: block; font-weight: 600; font-size: 13px; color: var(--community); }
  .text :global(p) { margin: 0; }
  .text :global(p + p) { margin-top: 6px; }
  .meta { display: block; text-align: right; margin-top: 1px; font-size: 11px; color: var(--muted); white-space: nowrap; }
  .pic { display: block; max-width: 280px; border-radius: 12px; overflow: hidden; margin-bottom: 4px; }
  .pic img { display: block; width: 100%; }
  .composer { border-top: 1px solid var(--line); background: var(--surface); padding: 8px 10px calc(8px + env(safe-area-inset-bottom, 0px)); }
  .bar { display: flex; align-items: flex-end; gap: 6px; }
  textarea { flex: 1; resize: none; border: 1px solid var(--line); border-radius: 20px; padding: 9px 14px; background: var(--bg); color: var(--ink); font: inherit; font-size: 15px; max-height: 160px; field-sizing: content; }
  .send { width: 40px; height: 40px; border-radius: 50%; background: var(--accent); color: var(--accent-ink); display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .send:disabled { opacity: 0.4; }
  @media (max-width: 760px) { .back { display: flex; } }
</style>
