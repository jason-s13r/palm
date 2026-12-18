<script lang="ts">
  import HumanBadge from "./HumanBadge.svelte";
  import { onMount, tick, untrack } from "svelte";
  import { mastodon } from "../lib/api.ts";
  import { decryptAll, encrypt, type Opened } from "../lib/e2ee.ts";
  import { markdown } from "../lib/sanitize.ts";
  import { noticeText, type ChatSticker } from "../lib/chat.svelte.ts";
  import { chat, chatApi, withEmoji, type ChatAccount, type ChatChannel, type ChatEmoji, type ChatMessage, type ChatServer, type ChatThread, type NewMessage } from "../lib/chat.svelte.ts";
  import { auth } from "../lib/auth.svelte.ts";
  import { sanitize } from "../lib/sanitize.ts";
  import Avatar from "./Avatar.svelte";
  import Icon from "./Icon.svelte";

  let {
    server,
    channel,
    canWrite,
    canModerate,
    emojis = [],
    thread = null,
    onthread,
  }: {
    server: ChatServer;
    channel: ChatChannel;
    canWrite: boolean;
    canModerate: boolean;
    emojis?: ChatEmoji[];
    /** Shows a thread's messages, not the channel's. */
    thread?: ChatThread | null;
    onthread?: (t: ChatThread) => void;
  } = $props();

  // The channel's messages or the thread's, by the same calls.
  const list = (q: { before?: string; after?: string; limit?: number }) => (thread ? chatApi.threadMessages(thread.id, q) : chatApi.messages(channel.id, q));
  const post = (m: NewMessage) => (thread ? chatApi.sendThread(thread.id, m) : chatApi.send(channel.id, m));
  let parent = $state<ChatMessage | null>(null);

  // A poll being written.
  let polling = $state(false);
  let pollOptions = $state(["", ""]);
  let pollMultiple = $state(false);
  let pollFor = $state(86400);
  let voting = $state<Record<string, number[]>>({});
  // End-to-end encryption: a channel here is encrypted in this browser; one elsewhere can't be read or written from here.
  const encrypted = $derived(!!channel.encrypted);
  const sealedElsewhere = $derived(encrypted && !server.local);
  let opened = $state<Record<string, Opened>>({});
  /** Opens the envelopes not opened yet (keys fetched, or asked for, as needed). */
  async function openEnvelopes(list: ChatMessage[]) {
    const me = auth.current?.id;
    if (!me || !encrypted || sealedElsewhere) return;
    const todo = list.filter((m) => m.envelope && !(opened[m.id]?.ok));
    if (!todo.length) return;
    const got = await decryptAll(me, channel.id, todo.map((m) => ({ id: m.id, authorId: m.account?.id ?? null, envelope: m.envelope! }))).catch(() => new Map<string, Opened>());
    if (got.size) opened = { ...opened, ...Object.fromEntries(got) };
  }
  $effect(() => {
    const list = messages;
    untrack(() => void openEnvelopes(list));
  });
  // Keys asked for arrive when another device answers: look again now and then while some are missing.
  $effect(() => {
    if (!encrypted) return;
    const t = setInterval(() => {
      if (Object.values(opened).some((o) => !o.ok && o.reason === "no-key")) {
        const waiting = messages.filter((m) => opened[m.id] && !opened[m.id]!.ok);
        for (const m of waiting) delete opened[m.id];
        void openEnvelopes(waiting);
      }
    }, 15_000);
    return () => clearInterval(t);
  });
  /** A message's text as this browser can read it. */
  const textOf = (m: Pick<ChatMessage, "id" | "text" | "encrypted">) => {
    if (!m.encrypted) return m.text;
    const o = opened[m.id];
    return o?.ok ? o.plain.t : "🔒 Encrypted message";
  };
  const sealedNote = (m: ChatMessage) => {
    if (!m.envelope) return "🔒 Encrypted on its home instance; it can't be read here.";
    const o = opened[m.id];
    if (!o) return "🔒 Decrypting…";
    if (!o.ok && o.reason === "no-key") return "🔒 Waiting for this device to get the key from another of the channel's devices.";
    return "⚠️ This message couldn't be verified, so it isn't shown.";
  };
  /** The people a message mentions, by their handles in it. */
  const mentionIds = (body: string) => members.filter((a) => body.includes(`@${a.acct}`)).map((a) => a.id);
  const emojiUrl = (code: string) => /^:([A-Za-z0-9_]+):$/.test(code) ? emojis.find((e) => `:${e.shortcode}:` === code)?.url : undefined;

  const QUICK = ["👍", "❤️", "😂", "🎉", "😮", "😢", "🙏", "🔥"];

  let messages = $state<ChatMessage[]>([]);
  let loading = $state(true);
  let older = $state(true);
  let loadingOlder = $state(false);
  let error = $state("");
  let text = $state("");
  let replyTo = $state<ChatMessage | null>(null);
  let editing = $state<ChatMessage | null>(null);
  let selected = $state<string | null>(null);
  let picking = $state<string | null>(null);
  let files = $state<{ id: string; url: string; name: string }[]>([]);
  let uploading = $state(false);
  let sending = $state(false);
  let scroller = $state<HTMLDivElement>();
  let input = $state<HTMLTextAreaElement>();
  let fileInput = $state<HTMLInputElement>();
  let atBottom = true;

  // People in the group, for @-autocomplete and naming who's typing.
  let members = $state<ChatAccount[]>([]);
  let nameColors = $state<Record<string, string>>({});
  // The group's stickers, for its members on its own instance (Harmony doesn't federate the sets).
  let stickers = $state<ChatSticker[]>([]);
  let stickering = $state(false);
  async function sendSticker(st: ChatSticker) {
    stickering = false;
    try {
      const sent = await post({ content: "", sticker_id: st.id, ...(replyTo ? { reply_to: replyTo.id } : {}) });
      if (!messages.some((m) => m.id === sent.id)) messages = [...messages, sent];
      replyTo = null;
      await toBottom();
    } catch (e) {
      error = (e as Error).message;
    }
  }
  let pins = $state<ChatMessage[]>([]);
  let showPins = $state(false);
  /** Who's typing, by account ID, until when. */
  let typers = $state<Record<string, number>>({});
  let now = $state(Date.now());
  let lastTyped = 0;
  let suggest = $state<ChatAccount[]>([]);
  // A voice message being recorded.
  let recorder: MediaRecorder | null = null;
  let recording = $state(false);
  let recordedFor = $state(0);
  let recordTimer: ReturnType<typeof setInterval> | undefined;
  let suggestAt = -1;

  const nameOf = (id: string) => {
    const m = members.find((a) => a.id === id) ?? messages.find((x) => x.account?.id === id)?.account;
    return m?.display_name ?? "Someone";
  };
  const typing = $derived(Object.entries(typers).filter(([, until]) => until > now).map(([id]) => nameOf(id)));

  async function loadPins() {
    pins = (await chatApi.pins(channel.id).catch(() => ({ messages: [] }))).messages;
  }

  /** Tells the others, at most every few seconds, that this person is typing. */
  function typed() {
    if (Date.now() - lastTyped < 3000 || !text.trim()) return;
    lastTyped = Date.now();
    void chatApi.typing(channel.id).catch(() => undefined);
  }

  /** @-autocomplete: the people whose name starts with what's after the @ before the caret. */
  function findMention() {
    const caret = input?.selectionStart ?? text.length;
    const m = /(^|\s)@([\w.-]*)$/.exec(text.slice(0, caret));
    if (!m) {
      suggest = [];
      return;
    }
    suggestAt = caret - m[2]!.length - 1;
    const q = m[2]!.toLowerCase();
    const me = auth.current?.id;
    suggest = members.filter((a) => a.id !== me && (a.username.toLowerCase().startsWith(q) || a.display_name.toLowerCase().startsWith(q))).slice(0, 6);
  }

  function pickMention(a: ChatAccount) {
    const caret = input?.selectionStart ?? text.length;
    text = `${text.slice(0, suggestAt)}@${a.acct} ${text.slice(caret)}`;
    suggest = [];
    void tick().then(() => {
      const at = suggestAt + a.acct.length + 2;
      input?.focus();
      input?.setSelectionRange(at, at);
    });
  }

  const newest = () => messages.at(-1)?.id;

  async function load() {
    loading = true;
    error = "";
    try {
      if (thread) parent = (await chatApi.threadInfo(thread.id).catch(() => null))?.parent ?? null;
      const res = await list({ limit: 50 });
      messages = res.messages;
      older = res.messages.length === 50;
      // Drawn first, then scrolled: the list only shows once loading is done.
      loading = false;
      await toBottom();
      markRead();
    } catch (e) {
      error = (e as Error).message;
    } finally {
      loading = false;
    }
  }

  async function loadOlder() {
    if (loadingOlder || !older || !messages.length) return;
    loadingOlder = true;
    const before = scroller ? scroller.scrollHeight - scroller.scrollTop : 0;
    try {
      const res = await list({ before: messages[0]!.id, limit: 50 });
      older = res.messages.length === 50;
      messages = [...res.messages, ...messages];
      await tick();
      if (scroller) scroller.scrollTop = scroller.scrollHeight - before;
    } finally {
      loadingOlder = false;
    }
  }

  /** New messages since the newest shown, and any shown that changed. */
  async function catchUp(changedId?: string) {
    const after = newest();
    const res = await list(after ? { after, limit: 100 } : { limit: 50 }).catch(() => null);
    if (res?.messages.length) {
      const known = new Set(messages.map((m) => m.id));
      messages = [...messages, ...res.messages.filter((m) => !known.has(m.id))];
      if (atBottom) await toBottom();
      markRead();
    }
    if (changedId && messages.some((m) => m.id === changedId)) {
      // An edit, deletion or reaction: read that stretch again.
      const around = await list({ before: String(Number(changedId) + 1), limit: 1 }).catch(() => null);
      const fresh = around?.messages[0];
      if (fresh) messages = messages.map((m) => (m.id === fresh.id ? fresh : m));
    }
  }

  /** A thread changed somewhere in the channel: the newest stretch again, for its counts. */
  async function refreshThreads() {
    if (thread || !messages.some((m) => m.thread) ) return;
    const res = await list({ limit: 50 }).catch(() => null);
    if (!res) return;
    const fresh = new Map(res.messages.map((m) => [m.id, m]));
    messages = messages.map((m) => fresh.get(m.id) ?? m);
  }

  function markRead() {
    if (thread) return;
    const last = newest();
    if (last && document.visibilityState === "visible") chat.markRead(channel.id, last);
  }

  async function toBottom() {
    await tick();
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
    atBottom = true;
  }

  function onScroll() {
    if (!scroller) return;
    atBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 80;
    if (scroller.scrollTop < 200) void loadOlder();
  }

  onMount(() => {
    void load();
    void loadPins();
    if (server.local) chatApi.stickers(server.id).then((s) => (stickers = s)).catch(() => undefined);
    chatApi
      .server(server.id)
      .then((s) => {
        members = s.members.flatMap((m) => (m.account ? [m.account] : []));
        // Each member's colour: their highest role that has one, as Harmony and Discord show names.
        const roles = [...s.roles].sort((a, b) => b.position - a.position);
        nameColors = Object.fromEntries(
          s.members.flatMap((m) => {
            const color = roles.find((r) => r.color && (m.role_ids ?? []).includes(r.id))?.color;
            return m.account && color ? [[m.account.id, color]] : [];
          }),
        );
      })
      .catch(() => undefined);
    const tickTyping = setInterval(() => (now = Date.now()), 1000);
    const off = chat.on((e) => {
      if (e.channel_id !== channel.id) return;
      if (e.type === "thread_message" || e.type === "thread") {
        if (thread) void catchUp();
        else void refreshThreads();
        return;
      }
      if (e.type === "typing") {
        if (e.by && e.by !== auth.current?.id) typers = { ...typers, [e.by]: Date.now() + 6000 };
        return;
      }
      if (e.type === "pins") void loadPins();
      // A new message from someone ends their typing.
      if (e.type === "message") typers = {};
      void catchUp(e.type === "message" ? undefined : e.message_id);
    });
    // Without the streaming socket, look for new messages every few seconds.
    const poll = setInterval(() => {
      if (!chat.live && document.visibilityState === "visible") void catchUp();
    }, 5000);
    const visible = () => document.visibilityState === "visible" && markRead();
    document.addEventListener("visibilitychange", visible);
    return () => {
      off();
      clearInterval(poll);
      clearInterval(tickTyping);
      document.removeEventListener("visibilitychange", visible);
    };
  });

  async function send(event?: Event) {
    event?.preventDefault();
    const content = text.trim();
    if (sending || (!content && !files.length)) return;
    sending = true;
    error = "";
    try {
      if (encrypted && auth.current) {
        if (sealedElsewhere) throw new Error("This channel is end-to-end encrypted on its home instance, so you can't write in it from here");
        const plain = { t: content, ...(mentionIds(content).length ? { m: mentionIds(content) } : {}) };
        const envelope = await encrypt(auth.current.id, channel.id, plain);
        if (editing) {
          const updated = await chatApi.editEnvelope(editing.id, envelope);
          opened = { ...opened, [updated.id]: { ok: true, plain } };
          messages = messages.map((m) => (m.id === updated.id ? updated : m));
          editing = null;
        } else {
          const sent = await chatApi.sendEnvelope(thread ? { thread: thread.id } : { channel: channel.id }, {
            envelope,
            ...(replyTo ? { reply_to: replyTo.id } : {}),
            ...(plain.m ? { mentions: plain.m } : {}),
          });
          opened = { ...opened, [sent.id]: { ok: true, plain } };
          if (!messages.some((m) => m.id === sent.id)) messages = [...messages, sent];
          replyTo = null;
          await toBottom();
        }
      } else if (editing) {
        const updated = await chatApi.edit(editing.id, content);
        messages = messages.map((m) => (m.id === updated.id ? updated : m));
        editing = null;
      } else {
        const options = pollOptions.map((o) => o.trim()).filter(Boolean);
        if (polling && options.length < 2) throw new Error("A poll needs at least two options");
        const sent = await post({
          content,
          ...(replyTo ? { reply_to: replyTo.id } : {}),
          ...(files.length ? { media_ids: files.map((f) => f.id) } : {}),
          ...(polling ? { poll: { options, multiple: pollMultiple, expires_in: pollFor || null } } : {}),
        });
        polling = false;
        pollOptions = ["", ""];
        pollMultiple = false;
        if (!messages.some((m) => m.id === sent.id)) messages = [...messages, sent];
        replyTo = null;
        files = [];
        await toBottom();
      }
      text = "";
      resize();
    } catch (e) {
      error = (e as Error).message;
    } finally {
      sending = false;
      input?.focus();
    }
  }

  function keydown(e: KeyboardEvent) {
    if (suggest.length && (e.key === "Enter" || e.key === "Tab")) {
      e.preventDefault();
      pickMention(suggest[0]!);
      return;
    }
    // Enter sends; Shift+Enter is a new line (on phones the keyboard's return is a new line).
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing && matchMedia("(pointer: fine)").matches) void send(e);
    if (e.key === "Escape") {
      replyTo = null;
      if (editing) {
        editing = null;
        text = "";
      }
    }
    if (e.key === "ArrowUp" && !text) {
      const mine = [...messages].reverse().find((m) => m.mine && !m.deleted);
      if (mine) startEdit(mine);
    }
  }

  function resize() {
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 180)}px`;
  }

  async function attach(e: Event) {
    const chosen = Array.from((e.target as HTMLInputElement).files ?? []).slice(0, 4 - files.length);
    uploading = true;
    error = "";
    try {
      for (const file of chosen) {
        const media = await mastodon.upload(file);
        files = [...files, { id: media.id, url: media.preview_url ?? media.url, name: file.name }];
      }
    } catch (err) {
      error = (err as Error).message;
    } finally {
      uploading = false;
      if (fileInput) fileInput.value = "";
    }
  }

  /** Tapping a message shows its actions, scrolled into view. */
  async function select(m: ChatMessage) {
    if (m.deleted) return;
    selected = selected === m.id ? null : m.id;
    picking = null;
    await tick();
    document.querySelector(`#m-${m.id} .actions`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  /** The audio types this browser records in, as palm takes them (without codecs). */
  const recordType = () => ["audio/mp4", "audio/webm", "audio/ogg"].find((t) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(t)) ?? "";

  async function record() {
    if (recording) return stopRecording(true);
    error = "";
    const type = recordType();
    if (!type) return void (error = "This browser can't record audio");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return void (error = "palm needs your microphone to record");
    }
    const chunks: Blob[] = [];
    recorder = new MediaRecorder(stream, { mimeType: type });
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      clearInterval(recordTimer);
      const keep = recorder?.state === "inactive" && sendRecording;
      recording = false;
      recorder = null;
      if (!keep || !chunks.length) return;
      const ext = type === "audio/mp4" ? "m4a" : type === "audio/webm" ? "weba" : "ogg";
      const file = new File(chunks, `voice-message.${ext}`, { type });
      uploading = true;
      try {
        const media = await mastodon.upload(file, "Voice message");
        const sent = await post({ content: "", media_ids: [media.id], ...(replyTo ? { reply_to: replyTo.id } : {}) });
        if (!messages.some((m) => m.id === sent.id)) messages = [...messages, sent];
        replyTo = null;
        await toBottom();
      } catch (e) {
        error = (e as Error).message;
      } finally {
        uploading = false;
      }
    };
    recorder.start();
    recording = true;
    recordedFor = 0;
    recordTimer = setInterval(() => {
      recordedFor++;
      // Five minutes at most: a voice message, not a podcast.
      if (recordedFor >= 300) stopRecording(true);
    }, 1000);
  }

  let sendRecording = true;
  function stopRecording(send: boolean) {
    sendRecording = send;
    recorder?.stop();
  }

  function startReply(m: ChatMessage) {
    editing = null;
    replyTo = m;
    selected = null;
    input?.focus();
  }

  function startEdit(m: ChatMessage) {
    replyTo = null;
    editing = m;
    text = textOf(m);
    selected = null;
    void tick().then(() => {
      resize();
      input?.focus();
    });
  }

  async function remove(m: ChatMessage) {
    selected = null;
    if (!confirm("Delete this message?")) return;
    await chatApi.del(m.id).catch((e: Error) => (error = e.message));
    messages = messages.map((x) => (x.id === m.id ? { ...x, deleted: true, content: "", text: "", attachments: [], reactions: [] } : x));
  }

  async function pin(m: ChatMessage) {
    selected = null;
    try {
      const updated = await chatApi.pin(m.id, !m.pinned_at);
      messages = messages.map((x) => (x.id === updated.id ? updated : x));
      await loadPins();
    } catch (e) {
      error = (e as Error).message;
    }
  }

  async function toggle(m: ChatMessage, emoji: string) {
    picking = null;
    selected = null;
    const mine = m.reactions.find((r) => r.emoji === emoji)?.me;
    try {
      const updated = mine ? await chatApi.unreact(m.id, emoji) : await chatApi.react(m.id, emoji);
      messages = messages.map((x) => (x.id === updated.id ? updated : x));
    } catch (e) {
      error = (e as Error).message;
    }
  }

  async function openThread(m: ChatMessage) {
    selected = null;
    if (m.thread) return onthread?.(m.thread);
    const name = prompt("Name the thread", m.text.split("\n")[0]?.slice(0, 80) || "Thread");
    if (name === null) return;
    try {
      const t = await chatApi.startThread(m.id, name.trim() || undefined);
      messages = messages.map((x) => (x.id === m.id ? { ...x, thread: t } : x));
      onthread?.(t);
    } catch (e) {
      error = (e as Error).message;
    }
  }

  async function vote(m: ChatMessage, choice: number) {
    const poll = m.poll!;
    if (poll.multiple) {
      const now = voting[m.id] ?? poll.voted;
      voting = { ...voting, [m.id]: now.includes(choice) ? now.filter((c) => c !== choice) : [...now, choice] };
      return;
    }
    await castVote(m, [choice]);
  }

  async function castVote(m: ChatMessage, choices: number[]) {
    if (!choices.length) return;
    try {
      const updated = await chatApi.vote(m.id, choices);
      messages = messages.map((x) => (x.id === updated.id ? updated : x));
      const { [m.id]: _, ...rest } = voting;
      voting = rest;
    } catch (e) {
      error = (e as Error).message;
    }
  }

  const pollEnds = (iso: string) => {
    const left = new Date(iso).getTime() - Date.now();
    if (left <= 0) return "Closed";
    const h = Math.round(left / 3_600_000);
    return h < 1 ? "Closes within the hour" : h < 48 ? `${h} hours left` : `${Math.round(h / 24)} days left`;
  };

  function jumpTo(id: string) {
    const el = document.getElementById(`m-${id}`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    el?.classList.add("flash");
    setTimeout(() => el?.classList.remove("flash"), 1200);
  }

  const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const dayOf = (iso: string) => new Date(iso).toDateString();
  function dayLabel(iso: string) {
    const d = new Date(iso);
    const today = new Date();
    const yesterday = new Date(Date.now() - 86_400_000);
    if (d.toDateString() === today.toDateString()) return "Today";
    if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
    return d.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", ...(d.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }) });
  }
  /** Whether a message starts a new run: another author, a new day, or more than five minutes after the last. */
  function startsRun(i: number) {
    const m = messages[i]!;
    const prev = messages[i - 1];
    if (!prev || prev.account?.id !== m.account?.id || dayOf(prev.created_at) !== dayOf(m.created_at)) return true;
    return new Date(m.created_at).getTime() - new Date(prev.created_at).getTime() > 5 * 60_000;
  }
  function endsRun(i: number) {
    return i === messages.length - 1 || startsRun(i + 1);
  }
  const unreadFrom = $derived(channel.last_read_id && Number(channel.last_read_id) > 0 ? channel.last_read_id : null);
  const firstUnread = $derived(unreadFrom ? messages.find((m) => Number(m.id) > Number(unreadFrom) && !m.mine)?.id : undefined);
</script>

{#if pins.length}
  <div class="pinbar">
    <button onclick={() => (showPins = !showPins)} aria-expanded={showPins}>📌 {pins.length} pinned {pins.length === 1 ? "message" : "messages"}</button>
    {#if showPins}
      <ul>
        {#each pins as p (p.id)}
          <li><button onclick={() => ((showPins = false), jumpTo(p.id))}><strong>{p.account?.display_name ?? ""}</strong> {p.text || "Picture"}</button></li>
        {/each}
      </ul>
    {/if}
  </div>
{/if}
<div class="messages" bind:this={scroller} onscroll={onScroll}>
  {#if loading}
    <p class="note">Loading…</p>
  {:else}
    {#if older}
      <button class="older" onclick={loadOlder} disabled={loadingOlder}>{loadingOlder ? "Loading…" : "Earlier messages"}</button>
    {:else if thread}
      <div class="start thread-start">
        {#if parent}
          <div class="parent">
            <strong>{parent.account?.display_name ?? "Someone"}</strong>
            {#if parent.content}<div class="text">{@html withEmoji(sanitize(parent.content), emojis)}</div>{:else}<em>{parent.deleted ? "Message deleted" : "Picture"}</em>{/if}
          </div>
        {/if}
        <p>The start of the thread “{thread.name}”.</p>
      </div>
    {:else}
      <div class="start">
        <span class="hash"><Icon name="hash" size={28} /></span>
        <h3>Welcome to #{channel.name}</h3>
        <p>{channel.topic ?? `This is the start of #${channel.name} in ${server.name}.`}</p>
      </div>
    {/if}
    {#each messages as m, i (m.id)}
      {#if i === 0 || dayOf(messages[i - 1]!.created_at) !== dayOf(m.created_at)}
        <div class="day"><span>{dayLabel(m.created_at)}</span></div>
      {/if}
      {#if m.id === firstUnread}<div class="new-line"><span>New</span></div>{/if}
      {#if m.system}
        <div id="m-{m.id}" class="notice" role="note"><span>{noticeText(m)}</span><time datetime={m.created_at}>{new Date(m.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</time></div>
      {:else}
      <div id="m-{m.id}" class="row" class:mine={m.mine} class:run-start={startsRun(i)} class:run-end={endsRun(i)}>
        {#if !m.mine}
          <div class="gutter">
            {#if endsRun(i) && m.account}<a href="/@{m.account.acct}"><Avatar src={m.account.avatar} name={m.account.display_name} size={32} /></a>{/if}
          </div>
        {/if}
        <div class="stack">
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
          <div class="bubble" class:deleted={m.deleted} class:selected={selected === m.id} class:mentioned={m.mentions_me} onclick={() => select(m)}>
            {#if !m.mine && startsRun(i) && m.account}
              <a class="who" href="/@{m.account.acct}" style:color={nameColors[m.account.id]} onclick={(e) => e.stopPropagation()}>{m.account.display_name}{#if m.webhook}<span class="bot">bot</span>{:else}<HumanBadge url={m.account.url} size={13} /><span class="acct">@{m.account.acct}</span>{/if}</a>
            {/if}
            {#if m.reply_to}
              <button class="quote" onclick={(e) => (e.stopPropagation(), jumpTo(m.reply_to!.id))}>
                <strong>{m.reply_to.account?.display_name ?? "Someone"}</strong>
                <span>{m.reply_to.deleted ? "Deleted message" : (m.reply_to as { encrypted?: boolean }).encrypted ? "🔒 Encrypted message" : m.reply_to.text || "Picture"}</span>
              </button>
            {/if}
            {#if m.deleted}
              <em class="gone">Message deleted</em>
            {:else}
              {#each m.attachments as a (a.url)}
                {#if a.sticker}
                  <img class="sticker" src={a.url} alt={a.sticker.description} title={a.sticker.name} loading="lazy" />
                {:else if a.type.startsWith("image/")}
                  <a class="pic" href={a.url} target="_blank" rel="noopener" onclick={(e) => e.stopPropagation()}><img src={a.url} alt={a.description ?? ""} onload={() => atBottom && scroller && (scroller.scrollTop = scroller.scrollHeight)} style:aspect-ratio={a.width && a.height ? `${a.width} / ${a.height}` : undefined} /></a>
                {:else if a.type.startsWith("audio/")}
                  <!-- svelte-ignore a11y_media_has_caption -->
                  <audio class="voice" src={a.url} controls preload="metadata"></audio>
                {:else if a.type.startsWith("video/")}
                  <!-- svelte-ignore a11y_media_has_caption -->
                  <video class="pic" src={a.url} controls preload="metadata"></video>
                {:else}
                  <a class="file" href={a.url} target="_blank" rel="noopener"><Icon name="clip" size={16} />{a.description || "Attachment"}</a>
                {/if}
              {/each}
              {#if m.encrypted}
                {@const o = opened[m.id]}
                {#if o?.ok}<div class="text">{@html withEmoji(markdown(o.plain.t), emojis)}</div>{:else}<em class="sealed">{sealedNote(m)}</em>{/if}
              {:else if m.content}<div class="text">{@html withEmoji(sanitize(m.content), emojis)}</div>{/if}
              {#if m.poll}
                {@const p = m.poll}
                {@const picked = voting[m.id] ?? p.voted}
                {@const total = p.options.reduce((n, o) => n + o.votes, 0)}
                {@const showResults = p.expired || p.voted.length > 0}
                <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                <div class="poll" onclick={(e) => e.stopPropagation()}>
                  {#each p.options as o, n (n)}
                    {#if showResults}
                      <div class="option result" class:chosen={p.voted.includes(n)}>
                        <span class="fill" style:width="{total ? Math.round((o.votes / total) * 100) : 0}%"></span>
                        <span class="label">{#if p.voted.includes(n)}✓ {/if}{o.title}</span>
                        <span class="pct">{total ? Math.round((o.votes / total) * 100) : 0}%</span>
                      </div>
                    {:else}
                      <button class="option" class:chosen={picked.includes(n)} disabled={!canWrite} onclick={() => vote(m, n)}>
                        <span class="box" class:round={!p.multiple}>{picked.includes(n) ? "✓" : ""}</span>{o.title}
                      </button>
                    {/if}
                  {/each}
                  <div class="poll-meta">
                    {p.voters} {p.voters === 1 ? "person" : "people"}{#if p.ends_at}{` · ${pollEnds(p.ends_at)}`}{/if}
                    {#if p.multiple && !showResults && canWrite}<button class="vote" disabled={!picked.length} onclick={() => castVote(m, picked)}>Vote</button>{/if}
                  </div>
                </div>
              {/if}
            {/if}
            <span class="meta">{#if m.pinned_at}📌 {/if}{#if m.edited_at}edited · {/if}{time(m.created_at)}</span>
          </div>
          {#if m.reactions.length}
            <div class="reactions">
              {#each m.reactions as r (r.emoji)}
                <button class="reaction" class:me={r.me} onclick={() => toggle(m, r.emoji)} aria-pressed={r.me} title={r.emoji}>{#if emojiUrl(r.emoji)}<img class="emoji" src={emojiUrl(r.emoji)} alt={r.emoji} />{:else}{r.emoji}{/if} <span>{r.count}</span></button>
              {/each}
            </div>
          {/if}
          {#if m.thread && !thread}
            <button class="thread-chip" onclick={() => onthread?.(m.thread!)}>
              <Icon name="chat" size={14} /><strong>{m.thread.name}</strong>
              <span>{m.thread.count ? `${m.thread.count} ${m.thread.count === 1 ? "reply" : "replies"}` : "No replies yet"}</span>
            </button>
          {/if}
          {#if selected === m.id}
            <div class="actions" role="toolbar" aria-label="Message actions">
              {#each QUICK.slice(0, 5) as e (e)}<button class="emoji" onclick={() => toggle(m, e)} aria-label="React {e}">{e}</button>{/each}
              <button onclick={() => (picking = picking === m.id ? null : m.id)} aria-label="More reactions"><Icon name="smile" size={18} /></button>
              {#if canWrite}<button onclick={() => startReply(m)} aria-label="Reply"><Icon name="reply" size={18} /></button>{/if}
              {#if !thread && (canWrite || m.thread)}<button onclick={() => openThread(m)} aria-label={m.thread ? "Open thread" : "Start a thread"} title={m.thread ? "Open thread" : "Start a thread"}><Icon name="chat" size={18} /></button>{/if}
              {#if m.mine}<button onclick={() => startEdit(m)} aria-label="Edit"><Icon name="edit" size={18} /></button>{/if}
              {#if canModerate && server.local}<button onclick={() => pin(m)} aria-label={m.pinned_at ? "Unpin" : "Pin"} title={m.pinned_at ? "Unpin" : "Pin"}>{m.pinned_at ? "📍" : "📌"}</button>{/if}
              {#if m.mine || canModerate}<button class="danger" onclick={() => remove(m)} aria-label="Delete"><Icon name="trash" size={18} /></button>{/if}
            </div>
            {#if picking === m.id}
              <div class="picker">
                {#each QUICK as e (e)}<button onclick={() => toggle(m, e)}>{e}</button>{/each}
                {#each emojis as e (e.shortcode)}<button onclick={() => toggle(m, `:${e.shortcode}:`)} title=":{e.shortcode}:"><img class="emoji" src={e.url} alt=":{e.shortcode}:" /></button>{/each}
                <button onclick={() => { const e = prompt("React with"); if (e?.trim()) void toggle(m, e.trim()); }}>…</button>
              </div>
            {/if}
          {/if}
        </div>
      </div>
      {/if}
    {/each}
  {/if}
</div>

{#if canWrite && sealedElsewhere}
  <div class="readonly">🔒 This channel is end-to-end encrypted on {server.domain}, so it can only be read and written there.</div>
{:else if canWrite}
  <form class="composer" onsubmit={send}>
    {#if encrypted}<p class="e2ee-note"><Icon name="lock" size={12} /> End-to-end encrypted. Pictures, polls and voice messages aren't, so they're off here.</p>{/if}
    {#if typing.length}<p class="typing">{typing.length === 1 ? `${typing[0]} is typing…` : `${typing.slice(0, 2).join(" and ")}${typing.length > 2 ? " and others" : ""} are typing…`}</p>{/if}
    {#if suggest.length}
      <ul class="suggest" role="listbox">
        {#each suggest as a (a.id)}
          <li><button type="button" onclick={() => pickMention(a)}><img src={a.avatar} alt="" /><strong>{a.display_name}</strong><span>@{a.acct}</span></button></li>
        {/each}
      </ul>
    {/if}
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    {#if replyTo || editing}
      <div class="context">
        <Icon name={editing ? "edit" : "reply"} size={16} />
        <div>
          <strong>{editing ? "Editing" : `Replying to ${replyTo?.account?.display_name ?? "message"}`}</strong>
          <span>{(editing ?? replyTo) ? textOf((editing ?? replyTo)!) || "Picture" : ""}</span>
        </div>
        <button type="button" aria-label="Cancel" onclick={() => { if (editing) text = ""; replyTo = null; editing = null; }}><Icon name="close" size={16} /></button>
      </div>
    {/if}
    {#if stickering}
      <div class="sticker-grid" role="menu">
        {#each stickers as st (st.id)}
          <button type="button" role="menuitem" title={st.name} onclick={() => sendSticker(st)}><img src={st.url} alt={st.description} /></button>
        {/each}
      </div>
    {/if}
    {#if polling}
      <div class="poll-form">
        <strong>Poll</strong>
        {#each pollOptions as _, n (n)}
          <div class="poll-row">
            <input bind:value={pollOptions[n]} placeholder="Option {n + 1}" maxlength="100" />
            {#if pollOptions.length > 2}<button type="button" aria-label="Remove option {n + 1}" onclick={() => (pollOptions = pollOptions.filter((_, i) => i !== n))}><Icon name="close" size={14} /></button>{/if}
          </div>
        {/each}
        <div class="poll-row opts">
          {#if pollOptions.length < 10}<button type="button" class="link" onclick={() => (pollOptions = [...pollOptions, ""])}>Add option</button>{/if}
          <label><input type="checkbox" bind:checked={pollMultiple} /> Several answers</label>
          <select bind:value={pollFor} aria-label="Poll length">
            <option value={3600}>1 hour</option>
            <option value={86400}>1 day</option>
            <option value={604800}>1 week</option>
            <option value={0}>No end</option>
          </select>
          <button type="button" class="link" onclick={() => ((polling = false), (pollOptions = ["", ""]))}>Cancel</button>
        </div>
      </div>
    {/if}
    {#if files.length}
      <div class="files">
        {#each files as f (f.id)}
          <span class="thumb"><img src={f.url} alt={f.name} /><button type="button" aria-label="Remove {f.name}" onclick={() => (files = files.filter((x) => x.id !== f.id))}><Icon name="close" size={12} /></button></span>
        {/each}
      </div>
    {/if}
    <div class="bar">
      {#if !editing && !encrypted}
        <button type="button" class="tool" aria-label="Attach a picture" disabled={uploading || files.length >= 4} onclick={() => fileInput?.click()}><Icon name="clip" size={20} /></button>
        <input bind:this={fileInput} type="file" accept="image/*,video/*" multiple hidden onchange={attach} />
        {#if !polling && !files.length}<button type="button" class="tool" aria-label="Make a poll" title="Poll" onclick={() => (polling = true)}><Icon name="poll" size={20} /></button>{/if}
        {#if stickers.length && !polling && !files.length}<button type="button" class="tool" aria-label="Stickers" aria-expanded={stickering} title="Stickers" onclick={() => (stickering = !stickering)}><Icon name="smile" size={20} /></button>{/if}
      {/if}
      {#if recording}
        <div class="recording" role="status"><span class="dot-rec"></span>Recording {Math.floor(recordedFor / 60)}:{String(recordedFor % 60).padStart(2, "0")}<button type="button" class="cancel" onclick={() => stopRecording(false)}>Cancel</button></div>
      {:else}
      <textarea bind:this={input} bind:value={text} rows="1" placeholder={uploading ? "Uploading…" : polling ? "Ask a question" : thread ? `Reply in ${thread.name}` : `Message #${channel.name}`} oninput={() => (resize(), typed(), findMention())} onclick={findMention} onkeydown={keydown} maxlength="4000"></textarea>
      {/if}
      {#if !editing && !text.trim() && !files.length && !polling && !encrypted}
        <button type="button" class="send" class:rec={recording} aria-label={recording ? "Send voice message" : "Record a voice message"} disabled={uploading} onclick={record}>{#if recording}<Icon name="send" size={20} />{:else}<Icon name="mic" size={20} />{/if}</button>
      {:else}
      <button class="send" type="submit" aria-label={editing ? "Save" : "Send"} disabled={sending || uploading || (!text.trim() && !files.length)}><Icon name={editing ? "edit" : "send"} size={20} /></button>
      {/if}
    </div>
  </form>
{:else}
  <div class="readonly">{server.state === "pending" ? `Waiting for ${server.domain} to let you in…` : "Join this group to write here."}</div>
{/if}

<style>
  .messages { flex: 1; min-height: 0; overflow-y: auto; padding: 8px 12px 12px; display: flex; flex-direction: column; gap: 2px; overscroll-behavior: contain; }
  .note { color: var(--muted); text-align: center; margin: auto; }
  .older { align-self: center; margin: 8px 0; padding: 6px 12px; border-radius: 999px; background: var(--chip); color: var(--ink-2); font-size: 13px; }
  .start { padding: 24px 8px 12px; color: var(--muted); }
  .start .hash { display: inline-flex; width: 52px; height: 52px; border-radius: 50%; background: var(--chip); align-items: center; justify-content: center; color: var(--ink); }
  .start h3 { margin: 10px 0 4px; color: var(--ink); font-size: 20px; }
  .start p { margin: 0; }
  .day, .new-line { display: flex; justify-content: center; margin: 12px 0 6px; }
  .day span { font-size: 12px; font-weight: 600; color: var(--muted); background: var(--sunk); padding: 3px 10px; border-radius: 999px; }
  .new-line { align-items: center; gap: 8px; color: var(--badge); font-size: 11px; font-weight: 700; text-transform: uppercase; }
  .new-line::before, .new-line::after { content: ""; flex: 1; border-top: 1px solid var(--badge); opacity: 0.5; }

  .row { display: flex; align-items: flex-end; gap: 6px; max-width: 100%; }
  .row.run-start { margin-top: 6px; }
  .row.mine { justify-content: flex-end; }
  .gutter { width: 32px; flex-shrink: 0; }
  .stack { display: flex; flex-direction: column; align-items: flex-start; max-width: min(78%, 560px); min-width: 0; }
  .mine .stack { align-items: flex-end; }
  .bubble {
    position: relative; padding: 6px 10px 4px; background: var(--surface); border: 1px solid var(--line-soft);
    border-radius: 16px; font-size: var(--text); line-height: 1.4; overflow-wrap: anywhere; min-width: 64px; cursor: default;
  }
  .row:not(.mine).run-end .bubble { border-bottom-left-radius: 4px; }
  .mine .bubble { background: var(--accent-soft); border-color: transparent; }
  .mine.run-end .bubble { border-bottom-right-radius: 4px; }
  .bubble.selected { box-shadow: 0 0 0 2px var(--accent); }
  .bubble.mentioned { border-left: 3px solid var(--warn, #c9a227); background: color-mix(in srgb, var(--warn, #c9a227) 10%, var(--surface)); }
  .text :global(pre) { background: var(--sunk); padding: 6px 8px; border-radius: 6px; overflow-x: auto; margin: 4px 0; font-size: 13px; }
  .text :global(code) { font-family: var(--mono); font-size: 0.9em; }
  .text :global(:not(pre) > code) { background: var(--sunk); padding: 1px 4px; border-radius: 4px; }
  .text :global(blockquote) { margin: 4px 0; padding-left: 8px; border-left: 3px solid var(--line); color: var(--ink-2); }
  .text :global(ul), .text :global(ol) { margin: 2px 0; padding-left: 20px; }
  .text :global(h1), .text :global(h2), .text :global(h3) { font-size: 1.05em; margin: 4px 0; }
  .text :global(.mention) { font-weight: 600; }
  .pinbar { border-bottom: 1px solid var(--line); background: var(--surface); position: relative; z-index: 2; }
  .pinbar > button { width: 100%; text-align: left; padding: 8px 14px; font-size: 13px; color: var(--ink-2); }
  .pinbar ul { list-style: none; margin: 0; padding: 0 0 6px; max-height: 40vh; overflow-y: auto; }
  .pinbar li button { width: 100%; text-align: left; padding: 6px 14px; font-size: 14px; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pinbar li button:hover { background: var(--sunk); }
  .typing { margin: 0 0 4px 6px; font-size: 12px; color: var(--muted); font-style: italic; }
  .suggest { list-style: none; margin: 0 0 6px; padding: 4px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface); box-shadow: 0 4px 16px rgb(0 0 0 / 0.08); }
  .suggest button { display: flex; align-items: center; gap: 8px; width: 100%; padding: 6px 8px; border-radius: 6px; text-align: left; color: var(--ink); }
  .suggest button:hover { background: var(--chip); }
  .suggest img { width: 24px; height: 24px; border-radius: 6px; object-fit: cover; }
  .suggest span { color: var(--muted); font-size: 13px; }
  .bubble.deleted { background: transparent; border-style: dashed; }
  :global(.flash) .bubble { animation: flash 1.2s ease; }
  @keyframes flash { 0%, 60% { box-shadow: 0 0 0 3px var(--accent); } 100% { box-shadow: none; } }
  .who { display: block; font-weight: 600; font-size: 13px; color: var(--community); margin-bottom: 2px; }
  .who .bot { margin-left: 6px; padding: 0 5px; border-radius: 4px; background: var(--community); color: #fff; font-size: 10px; font-weight: 700; text-transform: uppercase; vertical-align: 1px; }
  .who .acct { font-weight: 400; color: var(--muted); margin-left: 6px; }
  .quote { display: flex; flex-direction: column; text-align: left; width: 100%; border-left: 3px solid var(--accent); background: rgb(127 127 127 / 0.1); border-radius: 6px; padding: 4px 8px; margin: 2px 0 4px; font-size: 13px; }
  .quote span { color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
  .text :global(p) { margin: 0; }
  .text :global(p + p) { margin-top: 6px; }
  .gone { color: var(--muted); font-size: 14px; }
  /* The time sits under the text, at the right, so a short message can't run into it. */
  .meta { display: block; text-align: right; margin-top: 1px; font-size: 11px; color: var(--muted); white-space: nowrap; }
  .pic { display: block; margin: 2px -4px 4px; max-width: 320px; border-radius: 12px; overflow: hidden; }
  .pic img, video.pic { display: block; width: 100%; max-height: 360px; object-fit: cover; }
  .file { display: inline-flex; align-items: center; gap: 6px; }
  .reactions { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 3px; }
  .reaction { display: inline-flex; align-items: center; gap: 4px; height: 26px; padding: 0 8px; border-radius: 999px; border: 1px solid var(--line); background: var(--surface); font-size: 14px; }
  .reaction span { font-size: 12px; color: var(--muted); }
  .reaction.me { border-color: var(--accent); background: var(--accent-soft); }
  .actions, .picker { display: flex; flex-wrap: wrap; gap: 2px; margin-top: 4px; padding: 3px; background: var(--surface); border: 1px solid var(--line); border-radius: 12px; box-shadow: 0 4px 16px rgb(0 0 0 / 0.08); }
  .actions button, .picker button { min-width: 34px; height: 34px; border-radius: 8px; display: inline-flex; align-items: center; justify-content: center; color: var(--ink-2); font-size: 18px; }
  .actions button:hover, .picker button:hover { background: var(--chip); }
  .actions .danger { color: var(--danger); }

  .composer { border-top: 1px solid var(--line); background: var(--surface); padding: 8px 10px calc(8px + env(safe-area-inset-bottom, 0px)); }
  .error { color: var(--danger); margin: 0 0 6px; font-size: 13px; }
  .context { display: flex; align-items: center; gap: 8px; padding: 4px 4px 8px; color: var(--accent); }
  .context div { flex: 1; min-width: 0; display: flex; flex-direction: column; font-size: 13px; }
  .context strong { color: var(--ink); }
  .context span { color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .context button { color: var(--muted); padding: 4px; }
  .files { display: flex; gap: 6px; padding-bottom: 8px; }
  .thumb { position: relative; width: 56px; height: 56px; border-radius: 8px; overflow: hidden; background: var(--chip); }
  .thumb img { width: 100%; height: 100%; object-fit: cover; }
  .thumb button { position: absolute; top: 2px; right: 2px; width: 20px; height: 20px; border-radius: 50%; background: rgb(0 0 0 / 0.6); color: #fff; display: flex; align-items: center; justify-content: center; }
  .bar { display: flex; align-items: flex-end; gap: 6px; }
  textarea { flex: 1; resize: none; border: 1px solid var(--line); border-radius: 20px; padding: 9px 14px; background: var(--bg); color: var(--ink); font: inherit; font-size: 15px; line-height: 1.35; max-height: 180px; }
  .tool, .send { width: 40px; height: 40px; border-radius: 50%; flex-shrink: 0; display: flex; align-items: center; justify-content: center; color: var(--muted); }
  .tool:hover { background: var(--chip); }
  .send { background: var(--accent); color: var(--accent-ink); }
  .send:disabled { opacity: 0.4; }
  .voice { display: block; width: min(260px, 70vw); height: 40px; margin: 2px 0; }
  .recording { flex: 1; display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 14px; border-radius: 20px; background: var(--bg); border: 1px solid var(--line); color: var(--ink); font-size: 14px; }
  .dot-rec { width: 10px; height: 10px; border-radius: 50%; background: var(--badge); animation: blink 1s infinite; }
  @keyframes blink { 50% { opacity: 0.3; } }
  .recording .cancel { margin-left: auto; color: var(--danger); font-size: 13px; }
  .send.rec { background: var(--badge); }
  .text :global(img.emoji), img.emoji { width: 1.4em; height: 1.4em; vertical-align: -0.3em; object-fit: contain; display: inline; margin: 0 1px; }
  .reaction img.emoji { width: 18px; height: 18px; vertical-align: middle; }
  .picker img.emoji { width: 22px; height: 22px; }
  .thread-chip { display: inline-flex; align-items: center; gap: 6px; margin-top: 3px; padding: 4px 10px; border-radius: 10px; border: 1px solid var(--line); background: var(--surface); font-size: 13px; color: var(--accent); max-width: 100%; }
  .thread-chip strong { color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 160px; }
  .thread-chip span { color: var(--muted); white-space: nowrap; }
  .thread-start .parent { border-left: 3px solid var(--accent); padding: 4px 10px; margin-bottom: 8px; color: var(--ink); background: var(--surface); border-radius: 6px; }
  .poll { display: flex; flex-direction: column; gap: 4px; margin: 6px 0 2px; min-width: min(240px, 60vw); }
  .option { position: relative; display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 8px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); text-align: left; font-size: 14px; overflow: hidden; }
  .option.chosen { border-color: var(--accent); }
  .option .box { width: 16px; height: 16px; border: 1.5px solid var(--muted); border-radius: 4px; display: inline-flex; align-items: center; justify-content: center; font-size: 11px; flex-shrink: 0; }
  .option .box.round { border-radius: 50%; }
  .option.result { border-color: transparent; background: var(--sunk); }
  .option .fill { position: absolute; inset: 0 auto 0 0; background: var(--accent-soft); z-index: 0; }
  .option.result.chosen .fill { background: color-mix(in srgb, var(--accent) 30%, transparent); }
  .option .label, .option .pct { position: relative; z-index: 1; }
  .option .label { flex: 1; }
  .option .pct { font-size: 12px; color: var(--ink-2); font-weight: 600; }
  .poll-meta { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--muted); }
  .poll-meta .vote { margin-left: auto; padding: 3px 12px; border-radius: 999px; background: var(--accent); color: var(--accent-ink); font-size: 13px; }
  .poll-meta .vote:disabled { opacity: 0.4; }
  .poll-form { display: flex; flex-direction: column; gap: 6px; padding: 4px 2px 8px; }
  .poll-form strong { font-size: 13px; color: var(--ink-2); }
  .poll-row { display: flex; align-items: center; gap: 6px; }
  .poll-row input:not([type]) { flex: 1; min-width: 0; padding: 7px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg); color: var(--ink); font: inherit; font-size: 14px; }
  .poll-row.opts { flex-wrap: wrap; font-size: 13px; color: var(--ink-2); gap: 10px; }
  .poll-row select { padding: 4px 6px; border-radius: 6px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font: inherit; font-size: 13px; }
  .poll-row label { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
  .link { color: var(--accent); font-size: 13px; white-space: nowrap; }
  .sealed { color: var(--muted); font-size: 13px; }
  .notice { display: flex; justify-content: center; align-items: baseline; gap: 6px; margin: 6px 0; font-size: 13px; color: var(--muted); text-align: center; }
  .notice span { background: var(--sunk); padding: 3px 10px; border-radius: 999px; }
  .notice time { font-size: 11px; }
  .sticker { display: block; max-width: 160px; max-height: 160px; object-fit: contain; margin: 2px 0; }
  .sticker-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(72px, 1fr)); gap: 6px; max-height: 220px; overflow-y: auto; padding: 4px 2px 8px; }
  .sticker-grid button { padding: 4px; border-radius: 8px; background: var(--sunk); aspect-ratio: 1; }
  .sticker-grid img { width: 100%; height: 100%; object-fit: contain; }
  .e2ee-note { display: flex; align-items: center; gap: 4px; margin: 0 0 4px; font-size: 11px; color: var(--muted); }
  .readonly { border-top: 1px solid var(--line); padding: 14px; text-align: center; color: var(--muted); background: var(--surface); }
</style>
