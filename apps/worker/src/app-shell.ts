import { escapeHtml, type RequestContext } from "@palm/core";
import { files, headTags } from "@palm/web-app";

/**
 * palm's web app (packages/web-app), built into the worker. Its files are
 * served from memory under /_palm/app/, and browsers get it on palm's own
 * URLs: app-only pages (/local, /settings/..., /login/callback) always, and
 * the public pages (/, /@name, /post/1, /c/name) once the browser is signed
 * in (the app sets a palm_web cookie). Signed-out visitors and crawlers get
 * the plain pages with the app's tags added, so link previews and no-JS
 * readers see the content and the app takes over in a browser.
 */

/** Scripts and styles from palm itself; media, and HLS segments, from wherever posts put them. */
const APP_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src * data: blob:",
  "media-src * blob:",
  "connect-src *",
  "worker-src 'self' blob:",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join("; ");

/** Pages that only the app has. */
const APP_ONLY = /^\/(home|local|forums|communities|videos|explore|me|compose|notifications|saved|search|about|login(\/callback)?|settings(\/[a-z-]+)*|auth\/edit|filters|@[^/]+\/(followers|following|vouches|vouched-by)|tags\/[^/]+|resolve|servers\/[a-z0-9.-]+(\/about)?|creator|peertube-servers|lists|blocks|votes|admin|chat(\/[A-Za-z0-9_-]+){0,3})\/?$/i;
/** Pages with a plain version too: the index, profiles, posts and communities. */
const PUBLIC_PAGE = /^\/($|@[^/]+(\/\d+)?$|post\/\d+$|comment\/\d+$|c\/[^/]+$)/;

export const isAppOnlyPath = (path: string) => APP_ONLY.test(path);
export const isPublicPagePath = (path: string) => PUBLIC_PAGE.test(path);
export const hasAppCookie = (request: Request) => /(?:^|;\s*)palm_web=1(?:;|$)/.test(request.headers.get("cookie") ?? "");

/** A built file, or null. Hashed names are kept for good; the rest briefly. */
export function serveAppFile(path: string): Response | null {
  const file = files[path];
  if (!file) return null;
  const hashed = /-[A-Za-z0-9_-]{8}\.(js|css)$/.test(path);
  return new Response(file[1], {
    headers: {
      "content-type": file[0],
      "cache-control": hashed ? "public, max-age=31536000, immutable" : "public, max-age=300",
      "x-content-type-options": "nosniff",
      "access-control-allow-origin": "*",
    },
  });
}

/** The app's page, for a route it draws entirely itself. */
export function shellResponse(ctx: RequestContext): Response {
  const name = escapeHtml(ctx.config.instance.name);
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#24704c">
<meta name="robots" content="noindex">
<title>${name}</title>
${headTags}
</head>
<body>
<noscript><p>${name} needs JavaScript for this page. Profiles and posts also have plain pages, and any Mastodon, Lemmy, Pixelfed or PeerTube app works with ${escapeHtml(ctx.domain.domain)}.</p></noscript>
</body>
</html>`;
  return new Response(html, {
    headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": APP_CSP, "cache-control": "private, no-cache", vary: "cookie" },
  });
}

/** A plain page with the app's tags added, so the app takes it over in a browser. */
export async function withApp(page: Response): Promise<Response> {
  if (!page.ok || !(page.headers.get("content-type") ?? "").startsWith("text/html")) return page;
  const html = (await page.text()).replace("</head>", `${headTags}\n</head>`);
  const response = new Response(html, page);
  response.headers.set("content-security-policy", APP_CSP);
  response.headers.delete("content-length");
  return response;
}
