<script lang="ts">
  import { auth, ensureClient, signInWithToken } from "../lib/auth.svelte.ts";
  import { router } from "../lib/router.svelte.ts";
  import { site } from "../lib/site.svelte.ts";

  /** Sign-up from an invite link: /join/{code}. The account comes with the keys the invite carries. */
  let { code }: { code: string } = $props();

  let status = $state<"checking" | "open" | "used" | "closed" | "error">("checking");
  let domain = $state(location.host);
  let username = $state("");
  let password = $state("");
  let confirm = $state("");
  let busy = $state(false);
  let error = $state("");

  $effect(() => {
    status = "checking";
    fetch(`/api/palm/v1/join/${encodeURIComponent(code)}`)
      .then((r) => r.json() as Promise<{ open: boolean; domain?: string; reason?: "used" | "closed" }>)
      .then((r) => {
        if (r.domain) domain = r.domain;
        status = r.open ? "open" : (r.reason ?? "used");
      })
      .catch(() => (status = "error"));
  });

  const name = $derived(username.trim().toLowerCase());
  const nameOk = $derived(/^[a-z0-9_]{1,20}$/.test(name));
  const problem = $derived(
    !name ? "" : !nameOk ? "Up to 20 letters, numbers and underscores." : password && password.length < 10 ? "The password needs at least 10 characters." : confirm && confirm !== password ? "The passwords don't match." : "",
  );

  async function join(e: SubmitEvent) {
    e.preventDefault();
    if (!nameOk || password.length < 10 || password !== confirm) return;
    busy = true;
    error = "";
    try {
      const client = await ensureClient();
      const res = await fetch("/api/palm/v1/join", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code, username: name, password, client_id: client.clientId }),
      });
      const body = (await res.json().catch(() => ({}))) as { access_token?: string; error?: string };
      if (!res.ok || !body.access_token) throw new Error(body.error ?? "palm couldn't make the account. Try again.");
      await signInWithToken(body.access_token);
      router.go("/settings/profile", true);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
      if (/used|withdrawn/i.test(error)) status = "used";
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head><title>Join {site.name}</title></svelte:head>

<section class="card pad">
  {#if status === "checking"}
    <p class="muted">Checking the invite…</p>
  {:else if status === "open"}
    <h1>Join {site.name}</h1>
    <p class="muted">You've been invited. Pick a name: it's your handle everywhere on the fediverse, and can't be changed later.</p>
    {#if auth.current}<p class="muted">You're signed in as @{auth.current.acct}. The new account is added beside it.</p>{/if}
    <form onsubmit={join}>
      <label>
        Username
        <span class="handle"><span>@</span><input bind:value={username} autocapitalize="off" autocomplete="username" spellcheck="false" maxlength="20" required /><span class="muted">@{domain}</span></span>
      </label>
      <label>Password <input type="password" bind:value={password} autocomplete="new-password" minlength="10" required /></label>
      <label>Password again <input type="password" bind:value={confirm} autocomplete="new-password" required /></label>
      {#if problem}<p class="hint">{problem}</p>{/if}
      {#if error}<div class="error">{error}</div>{/if}
      <button class="btn primary" disabled={busy || !nameOk || password.length < 10 || password !== confirm}>{busy ? "Making your account…" : "Join"}</button>
    </form>
    <p class="muted small">The same name and password sign you in to Mastodon, Lemmy and PeerTube apps, with {domain} as the server.</p>
  {:else}
    <h1>Join {site.name}</h1>
    <p>
      {status === "closed" ? "Sign-ups are closed here." : status === "error" ? "palm couldn't check this invite. Try again in a moment." : "This invite has already been used, or was withdrawn. Ask whoever sent it for a new one."}
    </p>
    <a class="btn" href="/login">Sign in instead</a>
  {/if}
</section>

<style>
  .pad { padding: calc(var(--pad) + 8px); display: flex; flex-direction: column; gap: 10px; }
  h1 { margin: 0; font-size: 21px; }
  form { display: flex; flex-direction: column; gap: 12px; }
  label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; color: var(--ink-2); }
  input { min-height: 40px; border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 0 10px; background: var(--surface); color: var(--ink); font: inherit; font-size: 15px; }
  .handle { display: flex; align-items: center; gap: 4px; border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 0 10px; background: var(--surface); }
  .handle input { flex: 1; min-width: 0; border: 0; padding: 0; background: none; }
  .handle span { font-size: 15px; }
  .hint { margin: 0; font-size: 13px; color: var(--danger, #b3261e); }
  .small { font-size: 12px; margin: 0; }
  .btn { align-self: flex-start; }
</style>
