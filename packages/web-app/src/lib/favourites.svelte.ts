/** Starred communities, kept per browser and listed first, as Voyager does. */
const KEY = "palm.favouriteCommunities";

function read(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

class Favourites {
  list = $state<string[]>(read());

  has(acct: string) {
    return this.list.includes(acct);
  }

  toggle(acct: string) {
    this.list = this.has(acct) ? this.list.filter((a) => a !== acct) : [...this.list, acct];
    try {
      localStorage.setItem(KEY, JSON.stringify(this.list));
    } catch {
      // Private browsing: kept for this visit.
    }
  }
}

export const favourites = new Favourites();
