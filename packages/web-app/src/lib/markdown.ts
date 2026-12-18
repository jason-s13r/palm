/**
 * Markdown as Lemmy writes it: markdown-it with the extras lemmy-ui turns on
 * (superscript ^x^, subscript ~x~, footnotes, ::: spoiler blocks, tables),
 * links found in plain text, and !community@host / @person@host made into
 * links to their pages here. The HTML still goes through sanitize().
 */
import MarkdownIt from "markdown-it";
import container from "markdown-it-container";
import footnote from "markdown-it-footnote";
import sub from "markdown-it-sub";
import sup from "markdown-it-sup";

const md = new MarkdownIt({ html: false, linkify: true, breaks: true, typographer: false });
md.use(sup).use(sub).use(footnote);
md.use(container, "spoiler", {
  validate: (params: string) => /^spoiler\b/.test(params.trim()),
  render: (tokens: { nesting: number; info: string }[], idx: number) => {
    const t = tokens[idx]!;
    if (t.nesting !== 1) return "</details>\n";
    const title = t.info.trim().replace(/^spoiler\s*/, "") || "Spoiler";
    return `<details><summary>${md.utils.escapeHtml(title)}</summary>\n`;
  },
});

// !community@host and @person@host, outside links and code.
const MENTION = /(^|[^\w/@!])([!@])([a-z0-9_]+)@([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi;
md.core.ruler.push("palm_mentions", (state) => {
  for (const block of state.tokens) {
    if (block.type !== "inline" || !block.children) continue;
    const out: typeof block.children = [];
    let inLink = 0;
    for (const tok of block.children) {
      if (tok.type === "link_open") inLink++;
      if (tok.type === "link_close") inLink--;
      if (tok.type !== "text" || inLink > 0 || !MENTION.test(tok.content)) {
        out.push(tok);
        continue;
      }
      MENTION.lastIndex = 0;
      let at = 0;
      const text = tok.content;
      const push = (s: string) => {
        if (!s) return;
        const t = new state.Token("text", "", 0);
        t.content = s;
        out.push(t);
      };
      for (const m of text.matchAll(MENTION)) {
        const start = m.index! + m[1]!.length;
        push(text.slice(at, start));
        const [, , sigil, name, host] = m;
        const open = new state.Token("link_open", "a", 1);
        open.attrSet("href", sigil === "!" ? `/c/${name}@${host}` : `/@${name}@${host}`);
        open.attrSet("class", "mention");
        out.push(open);
        push(`${sigil}${name}@${host}`);
        out.push(new state.Token("link_close", "a", -1));
        at = start + m[0].length - m[1]!.length;
      }
      push(text.slice(at));
    }
    block.children = out;
  }
});

export function renderMarkdown(text: string): string {
  return md.render(text);
}
