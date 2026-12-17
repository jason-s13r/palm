/**
 * Post HTML comes from other servers, so it's cleaned before it's shown:
 * only a small set of text elements survive, links get safe attributes, and
 * everything else keeps just its text. The app holds sign-in tokens, so this
 * runs on every bit of HTML it renders.
 */

const ALLOWED = new Set(["P", "BR", "A", "SPAN", "STRONG", "EM", "B", "I", "U", "S", "DEL", "UL", "OL", "LI", "BLOCKQUOTE", "CODE", "PRE", "H1", "H2", "H3", "H4", "H5", "H6", "HR", "SUP", "SUB"]);

function clean(node: Node, out: Node) {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      out.appendChild(document.createTextNode(child.textContent ?? ""));
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as Element;
    if (el.tagName === "SCRIPT" || el.tagName === "STYLE") continue;
    if (!ALLOWED.has(el.tagName)) {
      clean(el, out);
      continue;
    }
    const copy = document.createElement(el.tagName.toLowerCase());
    if (el.tagName === "A") {
      const href = el.getAttribute("href") ?? "";
      if (/^(https?:|mailto:|\/)/i.test(href)) copy.setAttribute("href", href);
      copy.setAttribute("rel", "nofollow noopener noreferrer");
      // Mentions and hashtags carry these classes on Mastodon.
      const cls = (el.getAttribute("class") ?? "").split(/\s+/).filter((c) => c === "mention" || c === "hashtag" || c === "u-url").join(" ");
      if (cls) copy.setAttribute("class", cls);
      if (!href.startsWith("/")) copy.setAttribute("target", "_blank");
    }
    clean(el, copy);
    out.appendChild(copy);
  }
}

const cache = new Map<string, string>();

export function sanitize(html: string | null | undefined): string {
  if (!html) return "";
  const hit = cache.get(html);
  if (hit !== undefined) return hit;
  const doc = new DOMParser().parseFromString(html, "text/html");
  const out = document.createElement("div");
  clean(doc.body, out);
  const result = out.innerHTML;
  if (cache.size > 500) cache.clear();
  cache.set(html, result);
  return result;
}

/** Plain text from HTML or Markdown-ish text, for titles and previews. */
export function textOf(html: string | null | undefined): string {
  if (!html) return "";
  return new DOMParser().parseFromString(html, "text/html").body.textContent?.trim() ?? "";
}

/**
 * Lemmy bodies are Markdown. This handles what posts mostly use (paragraphs,
 * line breaks, links, emphasis, code, quotes, lists) and then sanitizes.
 */
export function markdown(text: string | null | undefined): string {
  if (!text) return "";
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const inline = (s: string) =>
    esc(s)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>")
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>')
      .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2">$2</a>');
  const blocks = text.replace(/\r\n/g, "\n").split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  const html = blocks
    .map((b) => {
      if (/^```/.test(b)) return `<pre><code>${esc(b.replace(/^```\w*\n?|```$/g, ""))}</code></pre>`;
      if (/^>\s?/.test(b)) return `<blockquote><p>${inline(b.replace(/^>\s?/gm, "")).replace(/\n/g, "<br>")}</p></blockquote>`;
      if (/^([-*]|\d+\.)\s/.test(b)) {
        const ordered = /^\d+\./.test(b);
        const items = b.split(/\n(?=(?:[-*]|\d+\.)\s)/).map((i) => `<li>${inline(i.replace(/^([-*]|\d+\.)\s/, ""))}</li>`);
        return ordered ? `<ol>${items.join("")}</ol>` : `<ul>${items.join("")}</ul>`;
      }
      if (/^#{1,6}\s/.test(b)) return `<h4>${inline(b.replace(/^#+\s/, ""))}</h4>`;
      return `<p>${inline(b).replace(/\n/g, "<br>")}</p>`;
    })
    .join("");
  return sanitize(html);
}
