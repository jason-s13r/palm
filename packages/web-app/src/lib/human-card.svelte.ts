/** The card a human badge opens: which person, and what palm said about them. */
import type { Human } from "./humans.svelte.ts";

class HumanCard {
  open = $state<{ url: string; human: Human } | null>(null);
  show(url: string, human: Human) {
    this.open = { url, human };
  }
  close() {
    this.open = null;
  }
}

export const humanCard = new HumanCard();
