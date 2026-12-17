/** Appearance settings, kept per browser and applied to <html> as data attributes. */

export type Density = "roomy" | "default" | "compact";
export type Theme = "auto" | "light" | "dark";

const read = <T extends string>(key: string, allowed: readonly T[], fallback: T): T => {
  try {
    const v = localStorage.getItem(key) as T | null;
    return v && allowed.includes(v) ? v : fallback;
  } catch {
    return fallback;
  }
};

const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private browsing: the choice lasts this visit.
  }
};

class Prefs {
  density = $state<Density>(read("palm.density", ["roomy", "default", "compact"] as const, "default"));
  theme = $state<Theme>(read("palm.theme", ["auto", "light", "dark"] as const, "auto"));
  keepPlaying = $state(read("palm.keepPlaying", ["on", "off"] as const, "on") === "on");
  startTab = $state(read("palm.startTab", ["following", "local", "forums", "videos"] as const, "following"));

  set<K extends "density" | "theme" | "startTab">(key: K, value: this[K]) {
    this[key] = value;
    write(`palm.${key}`, value as string);
    apply();
  }

  setKeepPlaying(on: boolean) {
    this.keepPlaying = on;
    write("palm.keepPlaying", on ? "on" : "off");
  }
}

export const prefs = new Prefs();

export function apply() {
  const root = document.documentElement;
  root.dataset.density = prefs.density;
  root.dataset.theme = prefs.theme;
}
