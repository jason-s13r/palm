import type { ActorKeyPair } from "./api.ts";

/**
 * A new actor's signing keys, made in this browser: RSA (2048 bits, for HTTP
 * Signatures, which the whole fediverse checks) and Ed25519 (for integrity
 * proofs). palm stores both halves, as the CLI does; making them in the Worker
 * would cost more CPU than a request gets on the free plan.
 */
export async function makeActorKeys(): Promise<ActorKeyPair[]> {
  const rsa = (await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const ed = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const pair = async (algorithm: ActorKeyPair["algorithm"], keys: CryptoKeyPair): Promise<ActorKeyPair> => ({
    algorithm,
    publicJwk: await crypto.subtle.exportKey("jwk", keys.publicKey),
    privateJwk: await crypto.subtle.exportKey("jwk", keys.privateKey),
  });
  return [await pair("RSASSA-PKCS1-v1_5", rsa), await pair("Ed25519", ed)];
}

/** Several sets, one after another (each RSA key takes a moment). */
export async function makeActorKeySets(count: number, progress?: (done: number) => void): Promise<ActorKeyPair[][]> {
  const sets: ActorKeyPair[][] = [];
  for (let i = 0; i < count; i++) {
    sets.push(await makeActorKeys());
    progress?.(i + 1);
  }
  return sets;
}
