/**
 * Lemmy's cross-posts: the new post's body starts "cross-posted from: <link>"
 * (lemmy-ui writes it, other apps copy it), usually followed by the original's
 * body as a quote. Shown as a line above the post, like a boost, rather than
 * as text.
 */
export interface CrossPost {
  /** The original's address. */
  from: string;
  /** What to call it: "a post on lemmy.world". */
  label: string;
  /** The body without the cross-post line. */
  rest: string;
}

const LINE = /^\s*cross-?posted from:?\s*(?:\[[^\]]*\]\()?(https?:\/\/[^\s)>\]]+)\)?\s*/i;

export function crossPost(body: string | null | undefined): CrossPost | null {
  if (!body) return null;
  const m = LINE.exec(body);
  if (!m) return null;
  const from = m[1]!.replace(/[.,;]+$/, "");
  let host = from;
  try {
    host = new URL(from).host;
  } catch {
    return null;
  }
  const kind = /\/comment\//.test(from) ? "a comment" : "a post";
  return { from, label: `${kind} on ${host}`, rest: body.slice(m[0].length).trim() };
}
