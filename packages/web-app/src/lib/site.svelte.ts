/** The instance this app belongs to: its domain, name and palm version. */

interface Info {
  domain: string;
  name: string;
  description: string;
  version: string;
}

class Site {
  domain = $state(location.host);
  name = $state("palm");
  description = $state("");
  version = $state("");

  async load() {
    try {
      const res = await fetch("/api/v1/instance");
      const i = (await res.json()) as { uri?: string; title?: string; short_description?: string; description?: string; version?: string };
      this.domain = i.uri ?? this.domain;
      this.name = i.title ?? this.name;
      this.description = i.short_description || i.description || "";
      const palm = await fetch("/_palm/version").then((r) => r.json() as Promise<{ version?: string }>);
      this.version = palm.version ?? "";
    } catch {
      // The app works without it; the header shows the host.
    }
  }
}

export const site = new Site();
export type { Info };
