/**
 * Appends a page to a list, keeping one of each by key. Svelte's keyed lists
 * throw on a repeated key, and servers do repeat items across pages.
 */
export function appendUnique<T>(list: T[], page: T[], key: (x: T) => string | number): T[] {
  const seen = new Set(list.map(key));
  const out = [...list];
  for (const x of page) {
    const k = key(x);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(x);
  }
  return out;
}
