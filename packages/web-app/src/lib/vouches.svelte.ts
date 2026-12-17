/**
 * The signed-in person's human.json vouches, loaded once per account and kept
 * in step as they vouch or take one back.
 */
import { humanUrl, palm, type Vouch } from "./api.ts";
import { auth } from "./auth.svelte.ts";
import { humans } from "./humans.svelte.ts";

class VouchStore {
  list = $state<Vouch[]>([]);
  humanJson = $state("");
  loadedFor = $state<string | null>(null);
  #pending: Promise<void> | null = null;

  /** Loads the current account's vouches, unless they're already here. */
  load(force = false): Promise<void> {
    const id = auth.current?.id ?? null;
    if (!id) return Promise.resolve();
    if (!force && this.loadedFor === id) return Promise.resolve();
    if (this.#pending && !force) return this.#pending;
    this.#pending = palm.vouches().then(
      (v) => {
        this.list = v.vouches;
        this.humanJson = v.human_json;
        this.loadedFor = id;
      },
      () => undefined,
    );
    return this.#pending.finally(() => (this.#pending = null));
  }

  has(url: string | null | undefined): boolean {
    const key = url ? humanUrl(url) : null;
    return !!key && this.loadedFor === auth.current?.id && this.list.some((v) => v.url === key);
  }

  async add(url: string): Promise<void> {
    const vouch = await palm.vouch(url);
    this.list = [vouch, ...this.list.filter((v) => v.url !== vouch.url)];
    humans.forget();
  }

  async remove(url: string): Promise<void> {
    const key = humanUrl(url) ?? url;
    await palm.unvouch(key);
    this.list = this.list.filter((v) => v.url !== key);
    humans.forget();
  }
}

export const vouches = new VouchStore();
