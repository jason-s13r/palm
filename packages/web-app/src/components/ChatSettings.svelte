<script lang="ts">
  import { onMount } from "svelte";
  import { router } from "../lib/router.svelte.ts";
  import { chat, chatApi, type ChatServerFull } from "../lib/chat.svelte.ts";
  import Avatar from "./Avatar.svelte";
  import Icon from "./Icon.svelte";

  let { serverId, onclose }: { serverId: string; onclose: () => void } = $props();

  let server = $state<ChatServerFull | null>(null);
  let error = $state("");
  let saved = $state("");
  let name = $state("");
  let description = $state("");
  let open = $state(false);
  let newChannel = $state("");
  let copied = $state("");
  let hooks = $state<{ id: string; channel_id: string; name: string; url: string }[]>([]);
  let hookName = $state("");
  let hookChannel = $state("");

  async function load() {
    try {
      server = await chatApi.server(serverId);
      name = server.name;
      description = server.description ?? "";
      open = server.public;
      if (server.can_manage) hooks = await chatApi.webhooks(serverId).catch(() => []);
      hookChannel ||= server.channels.find((c) => c.kind === "text")?.id ?? "";
    } catch (e) {
      error = (e as Error).message;
    }
  }
  onMount(load);

  async function run<T>(work: () => Promise<T>, note = ""): Promise<T | null> {
    error = "";
    saved = "";
    try {
      const out = await work();
      saved = note;
      void chat.refresh();
      return out;
    } catch (e) {
      error = (e as Error).message;
      return null;
    }
  }

  const save = (e: Event) => {
    e.preventDefault();
    void run(async () => (server = await chatApi.update(serverId, { name, description: description || null, public: open })), "Saved");
  };
  const addChannel = async (e: Event) => {
    e.preventDefault();
    if (!newChannel.trim()) return;
    if (await run(() => chatApi.addChannel(serverId, { name: newChannel }))) {
      newChannel = "";
      await load();
    }
  };
  const renameChannel = async (id: string, current: string) => {
    const next = prompt("Channel name", current);
    if (next?.trim() && next !== current && (await run(() => chatApi.editChannel(id, { name: next })))) await load();
  };
  const topicFor = async (id: string, current: string | null) => {
    const next = prompt("What this channel is for", current ?? "");
    if (next !== null && (await run(() => chatApi.editChannel(id, { topic: next || null })))) await load();
  };
  const dropChannel = async (id: string, label: string) => {
    if (confirm(`Delete #${label} and its messages?`) && (await run(() => chatApi.removeChannel(id)))) await load();
  };
  const invite = async () => {
    const made = await run(() => chatApi.makeInvite(serverId, { expires_in: 7 * 86400 }));
    if (made) {
      await load();
      await copy(made.url);
    }
  };
  const copy = async (url: string) => {
    await navigator.clipboard?.writeText(url).catch(() => undefined);
    copied = url;
    setTimeout(() => (copied = ""), 2000);
  };
  const revoke = async (code: string) => {
    if (await run(() => chatApi.revokeInvite(code))) await load();
  };
  const act = async (accountId: string, action: "kick" | "ban" | "admin" | "member", label: string) => {
    if ((action === "kick" || action === "ban") && !confirm(`${action === "ban" ? "Ban" : "Remove"} ${label}?`)) return;
    const next = await run(() => chatApi.member(serverId, accountId, action));
    if (next) server = next;
  };
  const addHook = async (e: Event) => {
    e.preventDefault();
    const made = await run(() => chatApi.addWebhook(hookChannel, hookName || "Webhook"));
    if (made) {
      hookName = "";
      await load();
      await copy(made.url);
    }
  };
  const dropHook = async (id: string) => {
    if (confirm("Delete this webhook? Anything still posting to it will stop.") && (await run(() => chatApi.removeWebhook(id)))) await load();
  };
  const leave = async () => {
    if (!server || !confirm(`Leave ${server.name}?`)) return;
    if (await run(() => chatApi.leave(serverId))) {
      onclose();
      router.go("/chat");
    }
  };
  const destroy = async () => {
    if (!server || prompt(`Type the group's name to delete it and all its messages: ${server.name}`) !== server.name) return;
    if (await run(() => chatApi.remove(serverId))) {
      onclose();
      router.go("/chat");
    }
  };
</script>

<div class="sheet" role="dialog" aria-modal="true" aria-label="Group settings">
  <header>
    <h2>{server?.name ?? "Group"}</h2>
    <button class="x" aria-label="Close" onclick={onclose}><Icon name="close" size={20} /></button>
  </header>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if saved}<p class="ok">{saved}</p>{/if}
  {#if server}
    <section>
      <p class="handle">{server.handle}{#if !server.local} · hosted on {server.domain}{/if}</p>
      {#if server.description && !server.can_manage}<p>{server.description}</p>{/if}
    </section>

    {#if server.can_manage}
      <form class="card" onsubmit={save}>
        <label>Name <input bind:value={name} maxlength="100" required /></label>
        <label>Description <textarea bind:value={description} rows="2" maxlength="1000"></textarea></label>
        <label class="check"><input type="checkbox" bind:checked={open} /> Public: anyone can find and join it by its handle</label>
        <button class="btn primary" type="submit">Save</button>
      </form>

      <section class="card">
        <h3>Channels</h3>
        <ul class="list">
          {#each server.channels as ch (ch.id)}
            <li>
              <Icon name={ch.kind === "category" ? "menu" : "hash"} size={16} />
              <span class="grow">{ch.name}{#if ch.topic}<small>{ch.topic}</small>{/if}</span>
              {#if ch.kind === "text"}<button onclick={() => topicFor(ch.id, ch.topic)}>Topic</button>{/if}
              <button onclick={() => renameChannel(ch.id, ch.name)}>Rename</button>
              <button class="danger" onclick={() => dropChannel(ch.id, ch.name)}>Delete</button>
            </li>
          {/each}
        </ul>
        <form class="inline" onsubmit={addChannel}>
          <input bind:value={newChannel} placeholder="new-channel" maxlength="50" />
          <button class="btn" type="submit">Add channel</button>
        </form>
      </section>
    {/if}

    {#if server.local && server.state === "active"}
      <section class="card">
        <h3>Invites</h3>
        <p class="muted">Anyone with a link can join, from palm or any Harmony instance. Links last a week.</p>
        <ul class="list">
          {#each server.invites as i (i.code)}
            <li>
              <code class="grow">{i.url}</code>
              <span class="muted">{i.uses} used</span>
              <button onclick={() => copy(i.url)}>{copied === i.url ? "Copied" : "Copy"}</button>
              {#if server.can_manage}<button class="danger" onclick={() => revoke(i.code)}>Revoke</button>{/if}
            </li>
          {/each}
        </ul>
        <button class="btn" onclick={invite}>New invite link</button>
      </section>
    {/if}

    {#if server.can_manage}
      <section class="card">
        <h3>Webhooks</h3>
        <p class="muted">A secret address that posts into a channel, in Discord's webhook format, so tools like GitHub or a feed reader can post here. Anyone with the address can post.</p>
        <ul class="list">
          {#each hooks as w (w.id)}
            <li>
              <span class="grow">{w.name}<small>#{server.channels.find((c) => c.id === w.channel_id)?.name ?? ""}</small></span>
              <button onclick={() => copy(w.url)}>{copied === w.url ? "Copied" : "Copy address"}</button>
              <button class="danger" onclick={() => dropHook(w.id)}>Delete</button>
            </li>
          {/each}
        </ul>
        <form class="inline" onsubmit={addHook}>
          <select bind:value={hookChannel} aria-label="Channel">
            {#each server.channels.filter((c) => c.kind === "text") as c (c.id)}<option value={c.id}>#{c.name}</option>{/each}
          </select>
          <input bind:value={hookName} placeholder="Name" maxlength="80" />
          <button class="btn" type="submit">Add</button>
        </form>
      </section>
    {/if}

    <section class="card">
      <h3>Members <span class="muted">{server.member_count}</span></h3>
      <ul class="list">
        {#each server.members as m (m.account?.id)}
          {#if m.account}
            <li>
              <Avatar src={m.account.avatar} name={m.account.display_name} size={28} />
              <a class="grow" href="/@{m.account.acct}">{m.account.display_name}<small>@{m.account.acct}</small></a>
              {#if m.role !== "member"}<span class="role">{m.role}</span>{/if}
              {#if server.can_manage && m.role !== "owner"}
                {#if server.role === "owner"}
                  <button onclick={() => act(m.account!.id, m.role === "admin" ? "member" : "admin", m.account!.display_name)}>{m.role === "admin" ? "Unmake admin" : "Make admin"}</button>
                {/if}
                <button onclick={() => act(m.account!.id, "kick", m.account!.display_name)}>Remove</button>
                <button class="danger" onclick={() => act(m.account!.id, "ban", m.account!.display_name)}>Ban</button>
              {/if}
            </li>
          {/if}
        {/each}
      </ul>
      {#if !server.local}<p class="muted">The members palm knows of; {server.domain} has the full list.</p>{/if}
    </section>

    <section class="card danger-zone">
      {#if server.role === "owner" && server.local}
        <button class="btn danger" onclick={destroy}>Delete group</button>
      {:else if server.role}
        <button class="btn danger" onclick={leave}>Leave group</button>
      {/if}
    </section>
  {/if}
</div>
<button class="scrim" aria-label="Close" onclick={onclose}></button>

<style>
  .scrim { position: fixed; inset: 0; z-index: 40; background: rgb(0 0 0 / 0.35); }
  .sheet {
    position: fixed; z-index: 41; top: 0; right: 0; bottom: 0; width: min(460px, 100vw); overflow-y: auto;
    background: var(--bg); padding: calc(12px + env(safe-area-inset-top, 0px)) 14px calc(24px + env(safe-area-inset-bottom, 0px));
    box-shadow: 0 0 40px rgb(0 0 0 / 0.25); display: flex; flex-direction: column; gap: 10px;
    overscroll-behavior: contain;
  }
  /* The sheet scrolls; its sections keep their full height rather than shrinking to fit. */
  .sheet > * { flex-shrink: 0; }
  .card { overflow: visible; }
  header { display: flex; align-items: center; gap: 8px; }
  h2 { flex: 1; margin: 0; font-size: 20px; }
  h3 { margin: 0 0 8px; font-size: 15px; }
  .x { padding: 6px; color: var(--ink); }
  .card { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); padding: 12px; display: flex; flex-direction: column; gap: 8px; }
  label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; font-weight: 600; color: var(--ink-2); }
  label.check { flex-direction: row; align-items: center; gap: 8px; font-weight: 400; }
  input:not([type="checkbox"]), textarea { border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 8px 10px; background: var(--bg); color: var(--ink); font: inherit; font-size: 15px; }
  .list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
  .list li { display: flex; align-items: center; gap: 8px; padding: 6px 0; border-top: 1px solid var(--line-soft); font-size: 14px; }
  .list li:first-child { border-top: 0; }
  .list li button { font-size: 13px; color: var(--accent); padding: 4px 6px; border-radius: 6px; }
  .list li button:hover { background: var(--chip); }
  .grow { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; display: flex; flex-direction: column; color: var(--ink); }
  .grow small, small { color: var(--muted); font-size: 12px; font-weight: 400; }
  code.grow { display: block; white-space: nowrap; font-size: 12px; }
  .role { font-size: 11px; text-transform: uppercase; color: var(--muted); font-weight: 700; }
  .inline { display: flex; gap: 8px; }
  .inline input { flex: 1; min-width: 0; }
  .inline select { max-width: 40%; border: 1px solid var(--line); border-radius: var(--radius-sm); background: var(--bg); color: var(--ink); padding: 0 6px; }
  .inline .btn { flex-shrink: 0; white-space: nowrap; }
  .handle, .muted { color: var(--muted); font-size: 13px; margin: 0; }
  .danger, .list li .danger { color: var(--danger); }
  .btn.danger { border-color: var(--danger); }
  .error { color: var(--danger); margin: 0; }
  .ok { color: var(--accent); margin: 0; }
  section { margin: 0; }
</style>
