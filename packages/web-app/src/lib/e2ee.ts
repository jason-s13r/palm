/**
 * End-to-end encryption for chat channels, in the browser.
 *
 * Each browser is a device with two P-256 key pairs: ECDH, to wrap session keys
 * for other devices, and ECDSA, to sign what it sends. The private halves are
 * made non-extractable and kept in IndexedDB; palm only ever sees the public
 * halves (registered at /devices).
 *
 * A sender encrypts under its own session for the channel, as Megolm does: a
 * random 32-byte key, and for message n a key derived from it with HKDF, so no
 * two messages share a key. The session key is wrapped for every device that
 * may read the channel (ECDH between the two devices, then HKDF and AES-GCM) and
 * stored by palm, which can't unwrap it. Sessions rotate every 100 messages,
 * after 7 days, and when a device that may read the channel no longer can.
 *
 * What this doesn't give: forward secrecy within a session (a session key reads
 * the whole session), or protection from a server that adds a device to an
 * account, since palm says which devices are whose. Harmony's scheme has the same
 * limits; MLS is the way past them.
 */
import { chatApi, type ChatDevice, type Envelope } from "./chat.svelte.ts";

const ROTATE_AFTER = 100;
const ROTATE_DAYS = 7;
const te = new TextEncoder();
const td = new TextDecoder();

// --- bytes ----------------------------------------------------------------------

const b64 = (bytes: ArrayBuffer | Uint8Array) => {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// --- storage --------------------------------------------------------------------

interface StoredDevice {
  key: string;
  id: string | null;
  uuid: string;
  ecdh: CryptoKeyPair;
  signing: CryptoKeyPair;
  ecdhJwk: JsonWebKey;
  signingJwk: JsonWebKey;
}

interface StoredSession {
  key: string;
  channel: string;
  session: string;
  raw: Uint8Array<ArrayBuffer>;
}

interface Outbound {
  key: string;
  session: string;
  next: number;
  created: number;
  /** Devices the session key was wrapped for. */
  shared: string[];
}

let dbPromise: Promise<IDBDatabase> | null = null;
function idb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const open = indexedDB.open("palm-e2ee", 1);
    open.onupgradeneeded = () => {
      const db = open.result;
      for (const store of ["devices", "sessions", "outbound"]) if (!db.objectStoreNames.contains(store)) db.createObjectStore(store, { keyPath: "key" });
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  return dbPromise;
}

async function get<T>(store: string, key: string): Promise<T | undefined> {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(store).objectStore(store).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function put(store: string, value: unknown): Promise<void> {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function remove(store: string, key: string): Promise<void> {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// --- this device ------------------------------------------------------------------

/** Keys are per account and origin: several accounts in one browser are several devices. */
const deviceKey = (accountId: string) => `${location.host}|${accountId}`;

async function makeDevice(key: string): Promise<StoredDevice> {
  // Generated extractable only to read the public halves; the private halves are re-imported locked.
  const ecdh = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const signing = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const lock = async (pair: CryptoKeyPair, alg: EcKeyImportParams, usages: KeyUsage[]) => {
    const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
    return crypto.subtle.importKey("jwk", jwk, alg, false, usages);
  };
  const ecdhJwk = await crypto.subtle.exportKey("jwk", ecdh.publicKey);
  const signingJwk = await crypto.subtle.exportKey("jwk", signing.publicKey);
  return {
    key,
    id: null,
    uuid: crypto.randomUUID(),
    ecdh: { publicKey: ecdh.publicKey, privateKey: await lock(ecdh, { name: "ECDH", namedCurve: "P-256" }, ["deriveBits"]) },
    signing: { publicKey: signing.publicKey, privateKey: await lock(signing, { name: "ECDSA", namedCurve: "P-256" }, ["sign"]) },
    ecdhJwk: { kty: "EC", crv: "P-256", x: ecdhJwk.x!, y: ecdhJwk.y! },
    signingJwk: { kty: "EC", crv: "P-256", x: signingJwk.x!, y: signingJwk.y! },
  };
}

const deviceName = () => {
  const ua = navigator.userAgent;
  const browser = /Firefox\//.test(ua) ? "Firefox" : /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
};

const devices = new Map<string, Promise<StoredDevice>>();

/** This browser's device for an account, made and registered the first time. */
export function thisDevice(accountId: string): Promise<StoredDevice> {
  const key = deviceKey(accountId);
  let found = devices.get(key);
  if (!found) {
    found = (async () => {
      let device = (await get<StoredDevice>("devices", key)) ?? (await makeDevice(key));
      const register = () => chatApi.registerDevice({ uuid: device.uuid, name: deviceName(), ecdh_key: device.ecdhJwk, signing_key: device.signingJwk });
      let registered = await register().catch((e: { status?: number }) => (e.status === 409 ? null : Promise.reject(e)));
      // Removed (from another device) or unknown: start again with new keys.
      if (!registered) {
        device = await makeDevice(key);
        registered = await register();
      }
      device.id = registered.id;
      await put("devices", device);
      return device;
    })();
    found.catch(() => devices.delete(key));
    devices.set(key, found);
  }
  return found;
}

/** Forgets this browser's keys for an account (after it was removed as a device). */
export async function forgetThisDevice(accountId: string): Promise<void> {
  devices.delete(deviceKey(accountId));
  await remove("devices", deviceKey(accountId));
}

// --- keys between devices -----------------------------------------------------------

const publicKeys = new Map<string, Promise<CryptoKey>>();
function importPublic(jwk: string, alg: "ECDH" | "ECDSA"): Promise<CryptoKey> {
  const id = `${alg}|${jwk}`;
  let key = publicKeys.get(id);
  if (!key) {
    key = crypto.subtle.importKey("jwk", JSON.parse(jwk) as JsonWebKey, { name: alg, namedCurve: "P-256" }, false, alg === "ECDH" ? [] : ["verify"]);
    publicKeys.set(id, key);
  }
  return key;
}

/** The key two devices share for wrapping one session's key. */
async function wrappingKey(mine: StoredDevice, theirEcdh: string, session: string): Promise<CryptoKey> {
  const bits = await crypto.subtle.deriveBits({ name: "ECDH", public: await importPublic(theirEcdh, "ECDH") }, mine.ecdh.privateKey, 256);
  const base = await crypto.subtle.importKey("raw", bits, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: te.encode(session), info: te.encode("palm-chat-wrap") },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

async function wrapFor(mine: StoredDevice, theirs: ChatDevice, session: string, raw: Uint8Array<ArrayBuffer>): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await wrappingKey(mine, theirs.ecdh_key, session), raw));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv);
  out.set(ct, 12);
  return b64(out);
}

async function unwrapFrom(mine: StoredDevice, theirs: ChatDevice, session: string, wrapped: string): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = unb64(wrapped);
  const raw = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.subarray(0, 12) }, await wrappingKey(mine, theirs.ecdh_key, session), bytes.subarray(12));
  return new Uint8Array(raw);
}

// --- message keys -----------------------------------------------------------------

async function messageKey(raw: Uint8Array<ArrayBuffer>, session: string, n: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", raw, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: te.encode(session), info: te.encode(`palm-chat/${n}`) },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** What the signature covers: everything that places the message, so it can't be moved or replayed elsewhere. */
const signed = (channel: string, e: Omit<Envelope, "sig" | "v">) => te.encode(`palm-chat/1|${channel}|${e.s}|${e.n}|${e.d}|${e.iv}|${e.ct}`);
const aad = (channel: string, e: Pick<Envelope, "s" | "n" | "d">) => te.encode(`${channel}|${e.s}|${e.n}|${e.d}`);

// --- sending ----------------------------------------------------------------------

const readers = new Map<string, { at: number; devices: ChatDevice[] }>();
async function readersOf(channel: string, fresh = false): Promise<ChatDevice[]> {
  const cached = readers.get(channel);
  if (cached && !fresh && Date.now() - cached.at < 60_000) return cached.devices;
  const devices = await chatApi.channelDevices(channel);
  readers.set(channel, { at: Date.now(), devices });
  return devices;
}

/** The plaintext of a message: its text, and who it mentions (named beside it in clear too, for notifications). */
export interface Plain {
  t: string;
  m?: string[];
}

/** Encrypts a message for everyone who may read the channel, sharing (or rotating) this device's session first. */
export async function encrypt(accountId: string, channel: string, plain: Plain): Promise<Envelope> {
  const me = await thisDevice(accountId);
  const devicesNow = await readersOf(channel, true);
  const ids = new Set(devicesNow.map((d) => d.id));
  const outKey = `${me.key}|${channel}`;
  let out = await get<Outbound>("outbound", outKey);
  const stale =
    !out ||
    out.next >= ROTATE_AFTER ||
    Date.now() - out.created > ROTATE_DAYS * 86_400_000 ||
    // Someone (or a device) can't read the channel anymore: they mustn't read what comes next.
    out.shared.some((id) => !ids.has(id));
  if (stale) {
    const raw = crypto.getRandomValues(new Uint8Array(32));
    out = { key: outKey, session: crypto.randomUUID(), next: 0, created: Date.now(), shared: [] };
    await put("sessions", { key: `${channel}|${out.session}`, channel, session: out.session, raw } satisfies StoredSession);
  }
  const session = (await get<StoredSession>("sessions", `${channel}|${out!.session}`))!;
  // Newcomers get the key; they can read this session from its start, as in Megolm.
  const fresh = devicesNow.filter((d) => !out!.shared.includes(d.id));
  if (fresh.length) {
    const shares = await Promise.all(fresh.map(async (d) => ({ session: out!.session, device_id: d.id, wrapped: await wrapFor(me, d, out!.session, session.raw) })));
    await chatApi.putKeys(channel, me.id!, shares);
    out!.shared = [...out!.shared, ...fresh.map((d) => d.id)];
  }
  const n = out!.next;
  out!.next = n + 1;
  await put("outbound", out);

  const iv = crypto.getRandomValues(new Uint8Array(12));
  const head = { s: out!.session, n, d: Number(me.id) };
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(channel, head) }, await messageKey(session.raw, head.s, n), te.encode(JSON.stringify(plain)));
  const body = { ...head, iv: b64(iv), ct: b64(ct) };
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, me.signing.privateKey, signed(channel, body));
  return { v: 1, ...body, sig: b64(sig) };
}

// --- reading ----------------------------------------------------------------------

const senders = new Map<string, Promise<ChatDevice | null>>();
function senderDevice(id: number): Promise<ChatDevice | null> {
  const key = String(id);
  let found = senders.get(key);
  if (!found) {
    found = chatApi.devicesByIds([key]).then((list) => list[0] ?? null);
    found.catch(() => senders.delete(key));
    senders.set(key, found);
  }
  return found;
}

const asked = new Set<string>();

/** Fetches (and keeps) the session keys wrapped for this device; asks for those still missing. */
async function sessionKeys(accountId: string, channel: string, sessions: string[]): Promise<void> {
  const me = await thisDevice(accountId);
  const missing: string[] = [];
  for (const s of new Set(sessions)) if (!(await get<StoredSession>("sessions", `${channel}|${s}`))) missing.push(s);
  if (!missing.length) return;
  const shares = await chatApi.keys(channel, me.id!, missing).catch(() => []);
  for (const share of shares) {
    if (!share.from_device) continue;
    const raw = await unwrapFrom(me, share.from_device, share.session, share.wrapped).catch(() => null);
    if (raw) await put("sessions", { key: `${channel}|${share.session}`, channel, session: share.session, raw } satisfies StoredSession);
  }
  const still = missing.filter((s) => !shares.some((k) => k.session === s));
  const toAsk = still.filter((s) => !asked.has(`${channel}|${s}`));
  if (toAsk.length) {
    toAsk.forEach((s) => asked.add(`${channel}|${s}`));
    await chatApi.requestKeys(channel, me.id!, toAsk).catch(() => undefined);
  }
}

export type Opened = { ok: true; plain: Plain } | { ok: false; reason: "no-key" | "bad" };

/**
 * Opens envelopes: checks each signature against its sender's device (which
 * must be the author's), then decrypts. Fetches keys for all of them at once.
 */
export async function decryptAll(
  accountId: string,
  channel: string,
  items: { id: string; authorId: string | null; envelope: Envelope }[],
): Promise<Map<string, Opened>> {
  const out = new Map<string, Opened>();
  if (!items.length) return out;
  await sessionKeys(accountId, channel, items.map((i) => i.envelope.s)).catch(() => undefined);
  for (const { id, authorId, envelope: e } of items) {
    try {
      const session = await get<StoredSession>("sessions", `${channel}|${e.s}`);
      if (!session) {
        out.set(id, { ok: false, reason: "no-key" });
        continue;
      }
      const sender = await senderDevice(e.d);
      const verified =
        !!sender &&
        sender.account_id === authorId &&
        (await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, await importPublic(sender.signing_key, "ECDSA"), unb64(e.sig), signed(channel, e)));
      if (!verified) {
        out.set(id, { ok: false, reason: "bad" });
        continue;
      }
      const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(e.iv), additionalData: aad(channel, e) }, await messageKey(session.raw, e.s, e.n), unb64(e.ct));
      const parsed = JSON.parse(td.decode(plain)) as Plain;
      out.set(id, typeof parsed.t === "string" ? { ok: true, plain: parsed } : { ok: false, reason: "bad" });
    } catch {
      out.set(id, { ok: false, reason: "bad" });
    }
  }
  return out;
}

/** Answers other devices' requests for session keys this device holds. */
export async function answerKeyRequests(accountId: string): Promise<number> {
  const me = await thisDevice(accountId);
  const requests = await chatApi.keyRequests(me.id!).catch(() => []);
  const byChannel = new Map<string, { session: string; device_id: string; wrapped: string }[]>();
  for (const r of requests) {
    const session = await get<StoredSession>("sessions", `${r.channel_id}|${r.session}`);
    if (!session) continue;
    const wrapped = await wrapFor(me, r.device, r.session, session.raw);
    byChannel.set(r.channel_id, [...(byChannel.get(r.channel_id) ?? []), { session: r.session, device_id: r.device.id, wrapped }]);
  }
  let sent = 0;
  for (const [channel, shares] of byChannel) sent += (await chatApi.putKeys(channel, me.id!, shares).catch(() => ({ stored: 0 }))).stored;
  return sent;
}

/** A short fingerprint of a device's keys, to compare by eye between devices. */
export async function fingerprint(d: Pick<ChatDevice, "ecdh_key" | "signing_key">): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", te.encode(`${d.ecdh_key}|${d.signing_key}`)));
  return [...hash.subarray(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("").match(/.{4}/g)!.join(" ");
}
