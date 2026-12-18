<script lang="ts">
  import { onMount } from "svelte";
  import { router } from "../lib/router.svelte.ts";
  import { mastodon } from "../lib/api.ts";
  import { auth } from "../lib/auth.svelte.ts";
  import { chat, chatApi, type ChatAccount, type ChatDevice, type ChatServerFull, type ChatSticker } from "../lib/chat.svelte.ts";
  import { fingerprint, forgetThisDevice, thisDevice } from "../lib/e2ee.ts";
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
  // Custom emoji being added.
  let emojiCode = $state("");
  let emojiFile = $state<HTMLInputElement>();
  let emojiBusy = $state(false);
  // A private channel's people, while its list is open.
  let peopleOf = $state<string | null>(null);
  let channelPeople = $state<ChatAccount[]>([]);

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
  const setEncrypted = async (id: string, on: boolean) => {
    const sure = on
      ? confirm("Encrypt this channel end to end? Messages from now on can only be read in members' browsers on this instance. Members on other instances won't be able to read or write here, and pictures, polls and voice messages are turned off. Earlier messages stay as they are.")
      : confirm("Stop encrypting this channel? Messages from now on are readable by this instance again. Encrypted messages stay encrypted.");
    if (sure && (await run(() => chatApi.editChannel(id, { encrypted: on }), on ? "Encrypted from now on" : "No longer encrypted"))) await load();
  };
  // Roles.
  let newRole = $state("");
  let newRoleColor = $state("#5865f2");
  let rolesOf = $state<string | null>(null);
  const addRole = async (e: Event) => {
    e.preventDefault();
    if (!newRole.trim()) return;
    if (await run(() => chatApi.addRole(serverId, { name: newRole.trim(), color: newRoleColor }))) {
      newRole = "";
      await load();
    }
  };
  const renameRole = async (id: string, current: string) => {
    const next = prompt("Role name", current);
    if (next?.trim() && next !== current && (await run(() => chatApi.editRole(id, { name: next.trim() })))) await load();
  };
  const recolorRole = async (id: string, color: string) => {
    if (await run(() => chatApi.editRole(id, { color }))) await load();
  };
  const dropRole = async (id: string, roleName: string) => {
    if (confirm(`Delete the role ${roleName}?`) && (await run(() => chatApi.removeRole(id)))) await load();
  };
  const toggleMemberRole = async (accountId: string, roleId: string, held: string[]) => {
    const next = held.includes(roleId) ? held.filter((r) => r !== roleId) : [...held, roleId];
    const updated = await run(() => chatApi.memberRoles(serverId, accountId, next));
    if (updated) server = updated;
  };
  const toggleChannelRole = async (channelId: string, roleId: string, on: boolean) => {
    if (await run(() => chatApi.channelRole(channelId, roleId, on))) await load();
  };
  // This browser and the account's other devices, for encrypted channels.
  let myDevices = $state<(ChatDevice & { print: string })[]>([]);
  let thisDeviceId = $state<string | null>(null);
  const loadDevices = async () => {
    const me = auth.current?.id;
    if (!me) return;
    thisDeviceId = (await thisDevice(me).catch(() => null))?.id ?? null;
    const list = await chatApi.myDevices().catch(() => []);
    myDevices = await Promise.all(list.map(async (d) => ({ ...d, print: await fingerprint(d) })));
  };
  const dropDevice = async (d: ChatDevice) => {
    const self = d.id === thisDeviceId;
    if (!confirm(self ? "Remove this browser's keys? It won't read encrypted messages it hasn't kept until it gets keys again." : `Remove ${d.name}? It won't get keys for new encrypted messages.`)) return;
    if (await run(() => chatApi.removeDevice(d.id), "Removed")) {
      if (self && auth.current) await forgetThisDevice(auth.current.id);
      await loadDevices();
    }
  };
  $effect(() => {
    if (server?.local && server.channels.some((c) => c.encrypted)) void loadDevices();
  });
  const roleColor = (id: string) => server?.roles.find((r) => r.id === id)?.color ?? "var(--muted)";
  const setPrivate = async (id: string, on: boolean) => {
    if (await run(() => chatApi.editChannel(id, { private: on }), on ? "Only admins and the people you add can see it now" : "Everyone in the group can see it now")) await load();
  };
  const showPeople = async (id: string) => {
    if (peopleOf === id) return void (peopleOf = null);
    peopleOf = id;
    channelPeople = (await run(() => chatApi.channelMembers(id))) ?? [];
  };
  const togglePerson = async (channelId: string, accountId: string, on: boolean) => {
    if (await run(() => chatApi.channelMember(channelId, accountId, on))) channelPeople = (await chatApi.channelMembers(channelId).catch(() => channelPeople)) ?? [];
  };
  const addEmoji = async (e: Event) => {
    e.preventDefault();
    const file = emojiFile?.files?.[0];
    const code = emojiCode.trim().replace(/^:|:$/g, "");
    if (!file || !code) return void (error = "Pick a picture and a shortcode");
    emojiBusy = true;
    const done = await run(async () => {
      const media = await mastodon.upload(file, `:${code}:`);
      return chatApi.addEmoji(serverId, code, media.id);
    }, `Added :${code}:`);
    emojiBusy = false;
    if (done) {
      emojiCode = "";
      if (emojiFile) emojiFile.value = "";
      await load();
    }
  };
  // Stickers.
  let stickers = $state<ChatSticker[]>([]);
  let stickerName = $state("");
  let stickerDescription = $state("");
  let stickerFile = $state<HTMLInputElement>();
  let stickerBusy = $state(false);
  const loadStickers = async () => (stickers = await chatApi.stickers(serverId).catch(() => []));
  $effect(() => {
    if (server?.local) void loadStickers();
  });
  const addSticker = async (e: Event) => {
    e.preventDefault();
    const file = stickerFile?.files?.[0];
    if (!file || !stickerName.trim() || !stickerDescription.trim()) return void (error = "Pick a picture, a name and a description");
    stickerBusy = true;
    const done = await run(async () => {
      const media = await mastodon.upload(file, stickerDescription.trim());
      return chatApi.addSticker(serverId, { name: stickerName.trim(), description: stickerDescription.trim(), media_id: media.id });
    }, `Added ${stickerName.trim()}`);
    stickerBusy = false;
    if (done) {
      stickerName = "";
      stickerDescription = "";
      if (stickerFile) stickerFile.value = "";
      await loadStickers();
    }
  };
  const dropSticker = async (st: ChatSticker) => {
    if (confirm(`Remove the sticker ${st.name}?`) && (await run(() => chatApi.removeSticker(serverId, st.id)))) await loadStickers();
  };
  const dropEmoji = async (code: string) => {
    if (confirm(`Remove :${code}:?`) && (await run(() => chatApi.removeEmoji(serverId, code)))) await load();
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
              <Icon name={ch.kind === "category" ? "menu" : ch.encrypted ? "lock" : ch.private ? "eyeoff" : "hash"} size={16} />
              <span class="grow">{ch.name}{#if ch.topic}<small>{ch.topic}</small>{/if}</span>
              {#if ch.kind === "text"}<button onclick={() => topicFor(ch.id, ch.topic)}>Topic</button>{/if}
              {#if ch.kind === "text" && server.local}
                <button onclick={() => setEncrypted(ch.id, !ch.encrypted)}>{ch.encrypted ? "Stop encrypting" : "Encrypt"}</button>
                <button onclick={() => setPrivate(ch.id, !ch.private)}>{ch.private ? "Make open" : "Make private"}</button>
                {#if ch.private}<button onclick={() => showPeople(ch.id)}>People</button>{/if}
              {/if}
              <button onclick={() => renameChannel(ch.id, ch.name)}>Rename</button>
              <button class="danger" onclick={() => dropChannel(ch.id, ch.name)}>Delete</button>
            </li>
            {#if peopleOf === ch.id && ch.private}
              <li class="people">
                <p class="muted">Admins always see #{ch.name}. Tick the roles and people who also can:</p>
                {#each server.roles as role (role.id)}
                  {@const on = (ch.role_ids ?? []).includes(role.id)}
                  <label class="check"><input type="checkbox" checked={on} onchange={() => toggleChannelRole(ch.id, role.id, !on)} /> <span class="dot" style:background={role.color ?? "var(--muted)"}></span>{role.name}</label>
                {/each}
                {#each server.members.filter((m) => m.account && m.role === "member") as m (m.account!.id)}
                  {@const on = channelPeople.some((p) => p.id === m.account!.id)}
                  <label class="check"><input type="checkbox" checked={on} onchange={() => togglePerson(ch.id, m.account!.id, !on)} /> {m.account!.display_name} <small>@{m.account!.acct}</small></label>
                {:else}
                  <p class="muted">Everyone here is an admin.</p>
                {/each}
              </li>
            {/if}
          {/each}
        </ul>
        <form class="inline" onsubmit={addChannel}>
          <input bind:value={newChannel} placeholder="new-channel" maxlength="50" />
          <button class="btn" type="submit">Add channel</button>
        </form>
      </section>
    {/if}

    {#if server.can_manage && server.local}
      <section class="card">
        <h3>Emoji</h3>
        <p class="muted">Pictures people can use in messages and reactions as <code>:shortcode:</code>. Up to 256 KB each.</p>
        {#if server.emojis.length}
          <ul class="emojis">
            {#each server.emojis as e (e.shortcode)}
              <li><img src={e.url} alt=":{e.shortcode}:" /><span>:{e.shortcode}:</span><button class="danger" aria-label="Remove :{e.shortcode}:" onclick={() => dropEmoji(e.shortcode)}><Icon name="close" size={12} /></button></li>
            {/each}
          </ul>
        {/if}
        <form class="inline" onsubmit={addEmoji}>
          <input bind:this={emojiFile} type="file" accept="image/png,image/gif,image/webp,image/jpeg" aria-label="Emoji picture" />
          <input bind:value={emojiCode} placeholder="shortcode" maxlength="32" pattern="[A-Za-z0-9_:]+" />
          <button class="btn" type="submit" disabled={emojiBusy}>{emojiBusy ? "Adding…" : "Add"}</button>
        </form>
      </section>
    {/if}

    {#if server.can_manage && server.local}
      <section class="card">
        <h3>Stickers</h3>
        <p class="muted">Pictures members here can send as a message on their own. Members on other instances see them; they pick from their own instance's.</p>
        {#if stickers.length}
          <ul class="stickers">
            {#each stickers as st (st.id)}
              <li><img src={st.url} alt={st.description} /><span>{st.name}</span><button class="danger" aria-label="Remove {st.name}" onclick={() => dropSticker(st)}><Icon name="close" size={12} /></button></li>
            {/each}
          </ul>
        {/if}
        <form class="inline" onsubmit={addSticker}>
          <input bind:this={stickerFile} type="file" accept="image/png,image/gif,image/webp,image/jpeg" aria-label="Sticker picture" />
          <input bind:value={stickerName} placeholder="Name" maxlength="30" />
          <input bind:value={stickerDescription} placeholder="What it shows" maxlength="300" />
          <button class="btn" type="submit" disabled={stickerBusy}>{stickerBusy ? "Adding…" : "Add"}</button>
        </form>
      </section>
    {/if}

    {#if server.can_manage}
      <section class="card">
        <h3>Roles</h3>
        <p class="muted">Names and colours members hold, as on Harmony. A private channel can be opened to a role.</p>
        {#if server.roles.length}
          <ul class="list">
            {#each server.roles as role (role.id)}
              <li>
                <input type="color" value={role.color ?? "#99aab5"} aria-label="Colour of {role.name}" onchange={(e) => recolorRole(role.id, (e.currentTarget as HTMLInputElement).value)} />
                <span class="grow">{role.name}<small>{server.members.filter((m) => (m.role_ids ?? []).includes(role.id)).length} members</small></span>
                <button onclick={() => renameRole(role.id, role.name)}>Rename</button>
                <button class="danger" onclick={() => dropRole(role.id, role.name)}>Delete</button>
              </li>
            {/each}
          </ul>
        {/if}
        <form class="inline" onsubmit={addRole}>
          <input type="color" bind:value={newRoleColor} aria-label="New role's colour" />
          <input bind:value={newRole} placeholder="Role name" maxlength="100" />
          <button class="btn" type="submit">Add role</button>
        </form>
      </section>
    {/if}

    {#if server.local && server.channels.some((c) => c.encrypted) && myDevices.length}
      <section class="card">
        <h3>Your devices</h3>
        <p class="muted">Browsers that hold your keys for encrypted channels. Compare a fingerprint with the one shown on that device; remove any you don't recognise.</p>
        <ul class="list">
          {#each myDevices as d (d.id)}
            <li>
              <Icon name="lock" size={16} />
              <span class="grow">{d.name}{#if d.id === thisDeviceId} (this browser){/if}<small><code>{d.print}</code> · added {new Date(d.created_at).toLocaleDateString()}</small></span>
              <button class="danger" onclick={() => dropDevice(d)}>Remove</button>
            </li>
          {/each}
        </ul>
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
              <a class="grow" href="/@{m.account.acct}">{m.account.display_name}<small>@{m.account.acct}</small>
                {#if m.role_ids?.length}<span class="held">{#each m.role_ids as rid (rid)}<span class="tag" style:border-color={roleColor(rid)}><span class="dot" style:background={roleColor(rid)}></span>{server.roles.find((r) => r.id === rid)?.name}</span>{/each}</span>{/if}
              </a>
              {#if m.role !== "member"}<span class="role">{m.role}</span>{/if}
              {#if server.can_manage && server.roles.length}<button onclick={() => (rolesOf = rolesOf === m.account!.id ? null : m.account!.id)}>Roles</button>{/if}
              {#if server.can_manage && m.role !== "owner"}
                {#if server.role === "owner"}
                  <button onclick={() => act(m.account!.id, m.role === "admin" ? "member" : "admin", m.account!.display_name)}>{m.role === "admin" ? "Unmake admin" : "Make admin"}</button>
                {/if}
                <button onclick={() => act(m.account!.id, "kick", m.account!.display_name)}>Remove</button>
                <button class="danger" onclick={() => act(m.account!.id, "ban", m.account!.display_name)}>Ban</button>
              {/if}
            </li>
          {/if}
          {#if m.account && rolesOf === m.account.id}
            <li class="people">
              {#each server.roles as role (role.id)}
                {@const held = m.role_ids ?? []}
                <label class="check"><input type="checkbox" checked={held.includes(role.id)} onchange={() => toggleMemberRole(m.account!.id, role.id, held)} /> <span class="dot" style:background={role.color ?? "var(--muted)"}></span>{role.name}</label>
              {/each}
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
  .stickers { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 6px; }
  .stickers li { position: relative; display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 4px; border: 1px solid var(--line); border-radius: 8px; font-size: 11px; color: var(--ink-2); }
  .stickers img { width: 64px; height: 64px; object-fit: contain; }
  .stickers button { position: absolute; top: 2px; right: 2px; padding: 2px; display: flex; }
  .dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 4px; vertical-align: -1px; }
  .held { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 3px; }
  .tag { display: inline-flex; align-items: center; font-size: 11px; padding: 1px 6px; border: 1px solid; border-radius: 999px; color: var(--ink-2); }
  input[type="color"] { width: 28px; height: 28px; padding: 0; border: 0; background: none; flex-shrink: 0; }
  code { font-size: 11px; }
  .list li.people { flex-direction: column; align-items: stretch; gap: 4px; padding-left: 24px; border-top: 0; }
  .emojis { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
  .emojis li { display: inline-flex; align-items: center; gap: 4px; padding: 3px 4px 3px 6px; border: 1px solid var(--line); border-radius: 8px; font-size: 12px; color: var(--ink-2); }
  .emojis img { width: 22px; height: 22px; object-fit: contain; }
  .emojis button { padding: 2px; display: flex; }
  .inline input[type="file"] { flex: 1 1 100%; font-size: 13px; border: 0; padding: 0; }
  .inline:has(input[type="file"]) { flex-wrap: wrap; }
</style>
