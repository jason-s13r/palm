/**
 * Post HTML comes from other servers, so it's cleaned before it's shown:
 * only a small set of text elements survive, links get safe attributes, and
 * everything else keeps just its text. The app holds sign-in tokens, so this
 * runs on every bit of HTML it renders.
 */

import { renderMarkdown } from "./markdown.ts";

const ALLOWED = new Set(["P", "BR", "A", "SPAN", "STRONG", "EM", "B", "I", "U", "S", "DEL", "UL", "OL", "LI", "BLOCKQUOTE", "CODE", "PRE", "H1", "H2", "H3", "H4", "H5", "H6", "HR", "SUP", "SUB", "DETAILS", "SUMMARY", "TABLE", "THEAD", "TBODY", "TR", "TH", "TD", "SECTION", "IMG"]);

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
    if (el.tagName === "IMG") {
      // Pictures in Markdown bodies: web addresses only, and never larger than the post.
      const src = el.getAttribute("src") ?? "";
      if (!/^(https:|\/)/i.test(src)) continue;
      copy.setAttribute("src", src);
      copy.setAttribute("alt", el.getAttribute("alt") ?? "");
      copy.setAttribute("loading", "lazy");
      // Custom emoji, sized to the text around them.
      if (el.classList.contains("emoji")) copy.setAttribute("class", "emoji");
      out.appendChild(copy);
      continue;
    }
    if (el.tagName === "TH" || el.tagName === "TD") {
      const align = /text-align:\s*(left|right|center)/.exec(el.getAttribute("style") ?? "")?.[1];
      if (align) copy.setAttribute("style", `text-align:${align}`);
    }
    if (el.tagName === "LI" && /^fn\d/.test(el.getAttribute("id") ?? "")) copy.setAttribute("id", el.getAttribute("id")!);
    if (el.tagName === "SECTION" && el.classList.contains("footnotes")) copy.setAttribute("class", "footnotes");
    if (el.tagName === "SUP" && el.classList.contains("footnote-ref")) copy.setAttribute("class", "footnote-ref");
    if (el.tagName === "A") {
      const href = el.getAttribute("href") ?? "";
      if (/^(https?:|mailto:|\/|#fn)/i.test(href)) copy.setAttribute("href", href);
      copy.setAttribute("rel", "nofollow noopener noreferrer");
      // Mentions and hashtags carry these classes on Mastodon.
      const cls = (el.getAttribute("class") ?? "").split(/\s+/).filter((c) => c === "mention" || c === "hashtag" || c === "u-url").join(" ");
      if (cls) copy.setAttribute("class", cls);
      if (!href.startsWith("/") && !href.startsWith("#")) copy.setAttribute("target", "_blank");
      // Footnote links jump within the post.
      const id = el.getAttribute("id");
      if (id && /^fn/.test(id)) copy.setAttribute("id", id);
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

/** Lemmy bodies are Markdown, rendered as lemmy-ui renders them and then sanitized. */
export function markdown(text: string | null | undefined): string {
  if (!text) return "";
  return sanitize(renderMarkdown(text));
}
