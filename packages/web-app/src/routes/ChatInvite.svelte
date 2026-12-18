<script lang="ts">
  import Avatar from "../components/Avatar.svelte";
  import { auth, beginSignIn } from "../lib/auth.svelte.ts";
  import { chat, chatApi, chatHref, type ChatServer } from "../lib/chat.svelte.ts";
  import { router } from "../lib/router.svelte.ts";

  /** An invite link (`code`), or a server's own address (`uuid`). */
  let { code, uuid }: { code?: string | undefined; uuid?: string | undefined } = $props();

  let server = $state<ChatServer | null>(null);
  let error = $state("");
  let busy = $state(false);

  $effect(() => {
    if (!auth.current) return;
    const work = code ? chatApi.invite(code).then((r) => r.server) : chatApi.serverByUuid(uuid!);
    work
      .then((s) => {
        // Already in it (or a public server): open it straight away.
        if (s.state === "active" || (uuid && s.public)) router.go(chatHref(s), true);
        else server = s;
      })
      .catch((e: Error) => (error = e.message));
  });

  async function join() {
    busy = true;
    error = "";
    try {
      const joined = await chatApi.join(code ? location.href : `${location.origin}/servers/${uuid}`);
      await chat.refresh();
      router.go(chatHref(joined), true);
    } catch (e) {
      error = (e as Error).message;
    } finally {
      busy = false;
    }
  }
</script>

<div class="card invite">
  {#if !auth.current}
    <h1>You've been invited to chat</h1>
    <p>Sign in to {location.host} to join. On another palm or a Harmony instance? Paste this link into Join a server there.</p>
    <button class="btn primary" onclick={() => beginSignIn()}>Sign in</button>
  {:else if server}
    <Avatar src={server.icon} name={server.name} size={72} />
    <h1>{server.name}</h1>
    {#if server.description}<p>{server.description}</p>{/if}
    <p class="muted">{server.member_count} {server.member_count === 1 ? "member" : "members"} · {server.handle}</p>
    <button class="btn primary" disabled={busy} onclick={join}>{busy ? "Joining…" : "Join server"}</button>
  {:else if error}
    <h1>That invite doesn't work</h1>
    <p class="muted">{error}</p>
    <a href="/chat">Go to Chat</a>
  {:else}
    <p class="muted">Loading…</p>
  {/if}
  {#if error && server}<p class="error">{error}</p>{/if}
</div>

<style>
  .invite { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 8px; padding: 32px 20px; }
  h1 { margin: 4px 0 0; font-size: 22px; }
  p { margin: 0; }
  .muted { color: var(--muted); }
  .error { color: var(--danger); }
</style>
