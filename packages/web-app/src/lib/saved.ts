/**
 * Copies of pages kept in the browser (IndexedDB), so a page seen before shows
 * at once, and still shows when palm can't be reached. Each person's copies are
 * their own (votes and saves differ). Best effort: without IndexedDB (a private
 * window, say) nothing is kept and nothing breaks.
 */

const DB = "palm";
const STORE = "pages";
const KEEP = 50;
const MAX_AGE = 7 * 86_400_000;

let opening: Promise<IDBDatabase | null> | undefined;

function db(): Promise<IDBDatabase | null> {
  opening ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return opening;
}

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  return db().then(
    (d) =>
      new Promise<T | undefined>((resolve) => {
        if (!d) return resolve(undefined);
        try {
          const req = work(d.transaction(STORE, mode).objectStore(STORE));
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(undefined);
        } catch {
          resolve(undefined);
        }
      }),
  );
}

interface Saved<T> {
  at: number;
  value: T;
}

/** A page kept earlier, if it's not too old. */
export async function readSaved<T>(key: string): Promise<T | undefined> {
  const found = await run<Saved<T> | undefined>("readonly", (s) => s.get(key) as IDBRequest<Saved<T> | undefined>);
  return found && Date.now() - found.at < MAX_AGE ? found.value : undefined;
}

/** Keeps a page, dropping the oldest beyond the last 50. */
export async function save<T>(key: string, value: T): Promise<void> {
  // Svelte's state is a proxy, which IndexedDB can't clone: keep a plain copy.
  let plain: T;
  try {
    plain = JSON.parse(JSON.stringify(value)) as T;
  } catch {
    return;
  }
  await run("readwrite", (s) => s.put({ at: Date.now(), value: plain } satisfies Saved<T>, key));
  const keys = await run<IDBValidKey[]>("readonly", (s) => s.getAllKeys());
  if (!keys || keys.length <= KEEP) return;
  const all = await run<Saved<unknown>[]>("readonly", (s) => s.getAll() as IDBRequest<Saved<unknown>[]>);
  if (!all) return;
  const oldest = keys.map((k, i) => [k, all[i]?.at ?? 0] as const).sort((a, b) => a[1] - b[1]).slice(0, keys.length - KEEP);
  for (const [k] of oldest) await run("readwrite", (s) => s.delete(k));
}
