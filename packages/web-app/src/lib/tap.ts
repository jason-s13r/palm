/**
 * Taps on a card: anything that's its own link or control does its own thing
 * (a name opens that person or community, a link card the link, a picture the
 * viewer); the rest of the card (its blank space, title, text) opens the post.
 * Selecting text doesn't count as a tap.
 */
import { router } from "./router.svelte.ts";

const OWN_TARGET = "a, button, input, select, textarea, label, summary, video, audio, img[data-view], [data-no-open], [role=button]";

export function tapToOpen(node: HTMLElement, href: string | null) {
  let target = href;
  const onClick = (event: MouseEvent) => {
    if (!target || event.defaultPrevented || event.button !== 0) return;
    if ((event.target as Element | null)?.closest(OWN_TARGET)) return;
    const selection = getSelection();
    if (selection && !selection.isCollapsed && node.contains(selection.anchorNode)) return;
    if (event.metaKey || event.ctrlKey) {
      open(target, "_blank", "noopener");
      return;
    }
    router.go(target);
  };
  node.addEventListener("click", onClick);
  node.classList.toggle("tappable", !!target);
  return {
    update(next: string | null) {
      target = next;
      node.classList.toggle("tappable", !!target);
    },
    destroy() {
      node.removeEventListener("click", onClick);
    },
  };
}
