/**
 * Signing in, through palm's own Mastodon OAuth (with PKCE, so no secret
 * lives in the browser). The token it gives works for palm's Mastodon,
 * Lemmy and PeerTube APIs alike. Several accounts can be signed in at once;
 * one is active. A cookie marks the browser as signed in, so palm serves the
 * app for its pages rather than the plain ones.
 */

export interface SignedIn {
  id: string;
  acct: string;
  username: string;
  displayName: string;
  avatar: string;
  token: string;
  admin: boolean;
}

const ACCOUNTS = "palm.accounts";
const ACTIVE = "palm.active";
const CLIENT = "palm.client";
const PENDING = "palm.pending";
const SCOPES = "read write follow push";

const load = (): SignedIn[] => {
  try {
    return JSON.parse(localStorage.getItem(ACCOUNTS) ?? "[]") as SignedIn[];
  } catch {
    return [];
  }
};

class Auth {
  accounts = $state<SignedIn[]>(load());
  activeId = $state<string | null>(localStorage.getItem(ACTIVE));
  current = $derived(this.accounts.find((a) => a.id === this.activeId) ?? this.accounts[0] ?? null);

  save() {
    localStorage.setItem(ACCOUNTS, JSON.stringify(this.accounts));
    if (this.current) localStorage.setItem(ACTIVE, this.current.id);
    else localStorage.removeItem(ACTIVE);
    // A marker only: the token itself never goes in a cookie.
    document.cookie = this.accounts.length
      ? "palm_web=1; Path=/; Max-Age=31536000; SameSite=Lax; Secure"
      : "palm_web=; Path=/; Max-Age=0; SameSite=Lax; Secure";
  }

  switchTo(id: string) {
    this.activeId = id;
    this.save();
  }

  upsert(account: SignedIn) {
    this.accounts = [...this.accounts.filter((a) => a.id !== account.id), account];
    this.activeId = account.id;
    this.save();
  }

  async signOut(id: string) {
    const account = this.accounts.find((a) => a.id === id);
    const client = clientOf();
    if (account && client) {
      await fetch("/oauth/revoke", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: account.token, client_id: client.clientId }),
      }).catch(() => undefined);
    }
    this.accounts = this.accounts.filter((a) => a.id !== id);
    if (this.activeId === id) this.activeId = this.accounts[0]?.id ?? null;
    this.save();
  }
}

export const auth = new Auth();

interface Client {
  clientId: string;
  redirectUri: string;
}

function clientOf(): Client | null {
  try {
    const c = JSON.parse(localStorage.getItem(CLIENT) ?? "null") as Client | null;
    return c && c.redirectUri === `${location.origin}/login/callback` ? c : null;
  } catch {
    return null;
  }
}

/** This browser's OAuth app, registered once. */
export async function ensureClient(): Promise<Client> {
  const existing = clientOf();
  if (existing) return existing;
  const redirectUri = `${location.origin}/login/callback`;
  const res = await fetch("/api/v1/apps", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_name: "palm web", redirect_uris: redirectUri, scopes: SCOPES, website: location.origin }),
  });
  if (!res.ok) throw new Error("Couldn't register this browser with palm.");
  const app = (await res.json()) as { client_id: string };
  const client = { clientId: app.client_id, redirectUri };
  localStorage.setItem(CLIENT, JSON.stringify(client));
  return client;
}

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** Sends the browser to palm's sign-in page; it comes back to /login/callback. */
export async function beginSignIn(returnTo = location.pathname) {
  const client = await ensureClient();
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
  sessionStorage.setItem(PENDING, JSON.stringify({ verifier, state, returnTo: returnTo.startsWith("/login") ? "/" : returnTo }));
  const url = new URL("/oauth/authorize", location.origin);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: client.clientId,
    redirect_uri: client.redirectUri,
    scope: SCOPES,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  location.assign(url.toString());
}

/** Finishes signing in on /login/callback. Returns where to go next. */
export async function finishSignIn(): Promise<string> {
  const params = new URLSearchParams(location.search);
  const pending = JSON.parse(sessionStorage.getItem(PENDING) ?? "null") as { verifier: string; state: string; returnTo: string } | null;
  sessionStorage.removeItem(PENDING);
  const client = clientOf();
  const code = params.get("code");
  if (!pending || !client || !code || params.get("state") !== pending.state) throw new Error("That sign-in didn't come from this browser. Try again.");
  const res = await fetch("/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ grant_type: "authorization_code", code, client_id: client.clientId, redirect_uri: client.redirectUri, code_verifier: pending.verifier }),
  });
  if (!res.ok) throw new Error("palm didn't accept that sign-in. Try again.");
  const { access_token: token } = (await res.json()) as { access_token: string };
  await signInWithToken(token);
  return pending.returnTo || "/";
}

/** Adds the account a token belongs to and makes it the current one. */
export async function signInWithToken(token: string): Promise<void> {
  const me = await fetch("/api/v1/accounts/verify_credentials", { headers: { authorization: `Bearer ${token}` } });
  if (!me.ok) throw new Error("Signed in, but palm couldn't find the account.");
  const a = (await me.json()) as { id: string; acct: string; username: string; display_name: string; avatar: string; role?: { name?: string; permissions?: string } };
  auth.upsert({
    id: a.id,
    acct: a.acct,
    username: a.username,
    displayName: a.display_name || a.username,
    avatar: a.avatar,
    token,
    admin: /admin|owner/i.test(a.role?.name ?? ""),
  });
}
