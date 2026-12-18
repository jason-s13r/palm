/**
 * What the admin CLI and the web app's admin pages share: the names palm
 * accepts, the key pairs it stores for actors, and the follows in another
 * server's export.
 */

/** Usernames and community names: 1 to 20 lowercase letters, digits or underscores. */
export const LOCAL_NAME = /^[a-z0-9_]{1,20}$/;

export type KeyAlgorithm = "RSASSA-PKCS1-v1_5" | "Ed25519";

/** One actor key pair as palm stores it (actor_keys, community_keys, invites, spare_keys). */
export interface KeyPairJwk {
  algorithm: KeyAlgorithm;
  publicJwk: JsonWebKey;
  privateJwk: JsonWebKey;
}

const B64URL = /^[A-Za-z0-9_-]+$/;
const field = (k: JsonWebKey, name: string, max = 1024) => {
  const v = (k as unknown as Record<string, unknown>)[name];
  return typeof v === "string" && v.length <= max && B64URL.test(v) ? v : null;
};

/**
 * Checks key pairs made elsewhere (a browser, the CLI) without the CPU of using
 * them: an RSA key of at least 2048 bits with exponent 65537 and an Ed25519 key,
 * each private half naming the same public key as its public half. Returns the
 * pairs reduced to their JWK fields, or a reason they're refused.
 */
export function checkKeyPairs(value: unknown): KeyPairJwk[] | string {
  if (!Array.isArray(value)) return "keys are a list of { algorithm, publicJwk, privateJwk }";
  const out: KeyPairJwk[] = [];
  for (const algorithm of ["RSASSA-PKCS1-v1_5", "Ed25519"] as const) {
    const pair = value.find((p) => typeof p === "object" && p !== null && (p as { algorithm?: unknown }).algorithm === algorithm) as
      | { publicJwk?: JsonWebKey; privateJwk?: JsonWebKey }
      | undefined;
    const pub = pair?.publicJwk;
    const priv = pair?.privateJwk;
    if (!pub || !priv || typeof pub !== "object" || typeof priv !== "object") return `an ${algorithm} key pair is needed`;
    if (algorithm === "RSASSA-PKCS1-v1_5") {
      const n = field(pub, "n");
      const bits = n ? Math.floor((n.replace(/=+$/, "").length * 6) / 8) * 8 : 0;
      if (pub.kty !== "RSA" || !n || bits < 2040 || pub.e !== "AQAB") return "the RSA key must be at least 2048 bits, with exponent 65537";
      if (priv.kty !== "RSA" || priv.n !== n || priv.e !== "AQAB") return "the RSA private key doesn't match its public key";
      const parts = ["d", "p", "q", "dp", "dq", "qi"].map((f) => field(priv, f));
      if (parts.some((p) => !p)) return "the RSA private key is incomplete";
      const [d, p, q, dp, dq, qi] = parts as [string, string, string, string, string, string];
      out.push({
        algorithm,
        publicJwk: { kty: "RSA", n, e: "AQAB", alg: "RS256", ext: true, key_ops: ["verify"] },
        privateJwk: { kty: "RSA", n, e: "AQAB", d, p, q, dp, dq, qi, alg: "RS256", ext: true, key_ops: ["sign"] },
      });
    } else {
      const x = field(pub, "x", 64);
      if (pub.kty !== "OKP" || pub.crv !== "Ed25519" || !x) return "the Ed25519 public key is malformed";
      const d = field(priv, "d", 64);
      if (priv.kty !== "OKP" || priv.crv !== "Ed25519" || priv.x !== x || !d) return "the Ed25519 private key doesn't match its public key";
      out.push({
        algorithm,
        publicJwk: { kty: "OKP", crv: "Ed25519", x, ext: true, key_ops: ["verify"] },
        privateJwk: { kty: "OKP", crv: "Ed25519", x, d, ext: true, key_ops: ["sign"] },
      });
    }
  }
  return out;
}

export type ImportVia = "mastodon" | "lemmy";

/**
 * The follows in an export from another server: Mastodon's
 * following_accounts.csv, Lemmy's settings export, or palm's own export.
 * People come in as Mastodon follows and communities as Lemmy subscriptions,
 * unless `via` says otherwise.
 */
export function followsIn(text: string, via?: ImportVia): { target: string; via: ImportVia }[] {
  const found: { target: string; via: ImportVia }[] = [];
  const add = (target: string, as: ImportVia) => found.push({ target, via: via ?? as });
  const urlsOf = (value: unknown) => (Array.isArray(value) ? value : []).filter((v): v is string => typeof v === "string" && /^https:\/\/\S+$/.test(v));
  if (text.trimStart().startsWith("{")) {
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return [];
    }
    // Lemmy: communities, and palm's people marked with #person.
    for (const id of urlsOf(data.followed_communities)) add(id, "lemmy");
    // palm: people and communities.
    for (const id of urlsOf(data.following)) add(id, "mastodon");
    for (const id of urlsOf(data.communities)) add(id, "lemmy");
  } else {
    // Mastodon: "Account address,Show boosts,..." then one account a line (older exports have no header).
    for (const line of text.split(/\r?\n/)) {
      const address = line.split(",")[0]!.trim().replace(/^@/, "");
      if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) add(address, "mastodon");
    }
  }
  const seen = new Set<string>();
  return found.filter((f) => {
    const key = `${f.via} ${f.target.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** An invite code: 12 characters, easy to type on a phone, with no look-alikes. */
export function inviteCode(): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  return [...crypto.getRandomValues(new Uint8Array(12))].map((b) => alphabet[b % alphabet.length]).join("");
}
