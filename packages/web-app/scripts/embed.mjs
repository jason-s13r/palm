// Turns Vite's build into dist/embedded.js: the shell page's tags and every
// built file as a string, for the worker to serve from memory. Also writes
// about.json: palm's release notes for the About page (the written changelog, or
// dispat's preview of what's pending) and the libraries palm ships.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const here = dirname(new URL(import.meta.url).pathname);
const repo = join(here, "../../..");
const out = join(here, "../dist/client");
const TYPES = { js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", svg: "image/svg+xml", json: "application/json; charset=utf-8", webmanifest: "application/manifest+json" };

// --- about.json ---------------------------------------------------------------

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

/** A changelog's sections, newest first: "## name@version (date)" and its notes. */
function sections(text) {
  return [...text.matchAll(/^## (\S+)@(\S+) \(([^)]+)\)\n([\s\S]*?)(?=^## |(?![\s\S]))/gm)].map((m) => ({ name: m[1], version: m[2], date: m[3], notes: m[4].trim() }));
}

const logs = new Map();
for (const space of ["apps", "packages"]) {
  for (const name of readdirSync(join(repo, space)).sort()) {
    const file = join(repo, space, name, "CHANGELOG.md");
    if (existsSync(file)) logs.set(name, sections(readFileSync(file, "utf8")));
  }
}

// The release this build is: palm's (the worker's) newest notes, and the notes
// of the internal packages that release brought in: those its notes list under
// Dependencies, and any released the same day.
/**
 * A build between releases (staging, from main): how far HEAD is past the last
 * release, from `git describe` against the worker's tags. Null for a release's
 * own build (its version is already ahead of the tag) and for the release
 * commit itself, and when git or the tags aren't there (a shallow clone).
 */
function buildInfo(version) {
  try {
    const described = execFileSync("git", ["describe", "--tags", "--long", "--match", "worker@*"], { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const m = /^worker@(.+)-(\d+)-g([0-9a-f]+)$/.exec(described);
    if (!m || m[1] !== version || m[2] === "0") return null;
    return { since: m[1], count: Number(m[2]), hash: m[3].slice(0, 7) };
  } catch {
    return null;
  }
}

/**
 * The pending release notes, as dispat itself words them (`dispat preview`):
 * every package's entry, keyed by package. Null when dispat can't run here.
 */
function dispatPreview() {
  const local = join(repo, "node_modules/.bin/dispat");
  for (const bin of [local, "dispat"]) {
    if (bin === local && !existsSync(local)) continue;
    try {
      const out = execFileSync(bin, ["preview", "-p", "*", "--quiet-parser", "--log-level", "error"], { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
      return new Map(sections(out).map((x) => [x.name, x]));
    } catch {
      // Not installed, or no git history: try the next, then go without.
    }
  }
  return null;
}

const workerVersion = readJson(join(repo, "apps/worker/package.json")).version;
const build = buildInfo(workerVersion);
/** Appended to palm's version in a build between releases: "-7-abcdef1". */
const buildSuffix = build ? `-${build.count}-${build.hash}` : "";
const written = logs.get("worker")?.[0];
const today = new Date().toISOString().slice(0, 10);
/**
 * Notes not yet in a CHANGELOG, from dispat: a build between releases, or a
 * release's own build (it runs before dispat writes the entry, so the worker's
 * version is already ahead of its changelog's latest).
 */
const preview = build || (written && written.version !== workerVersion) ? dispatPreview() : null;
const pendingWorker = preview?.get("worker");

const release = { version: "", date: "", unreleased: !!build && !!pendingWorker, packages: [] };
if (pendingWorker) {
  release.version = build ? `${workerVersion}${buildSuffix}` : pendingWorker.version;
  release.date = today;
  release.packages.push({ name: "palm", version: pendingWorker.version, notes: pendingWorker.notes.replace(/\n### Dependencies[\s\S]*$/, "").trim() });
  for (const [name, entry] of preview) if (name !== "worker") release.packages.push({ name, version: entry.version, notes: entry.notes.replace(/\n### Dependencies[\s\S]*$/, "").trim() });
} else if (written) {
  // The release this build is: palm's (the worker's) newest notes, and the notes
  // of the internal packages that release brought in: those its notes list under
  // Dependencies, and any released the same day.
  release.version = `${written.version}${buildSuffix}`;
  release.date = written.date;
  const bumped = new Map([...written.notes.matchAll(/^- ([\w-]+): \S+ -> (\S+)$/gm)].map((m) => [m[1], m[2]]));
  release.packages.push({ name: "palm", version: written.version, notes: written.notes.replace(/\n### Dependencies[\s\S]*$/, "").trim() });
  for (const [name, list] of logs) {
    if (name === "worker") continue;
    const section = list.find((x) => x.version === bumped.get(name)) ?? (list[0]?.date === written.date ? list[0] : undefined);
    if (section) release.packages.push({ name, version: section.version, notes: section.notes });
  }
}

/** A dependency's package directory, as seen from a workspace package (pnpm links them there). */
function packageDir(from, name) {
  for (let dir = from; ; dir = dirname(dir)) {
    // In pnpm's store a package's own dependencies sit beside it, in the
    // node_modules folder that holds it.
    for (const candidate of [join(dir, "node_modules", name), ...(dir.endsWith("/node_modules") ? [join(dir, name)] : [])]) {
      if (existsSync(join(candidate, "package.json"))) return realpathSync(candidate);
    }
    if (dir === dirname(dir)) return null;
  }
}

function licenseText(dir) {
  const file = readdirSync(dir).find((f) => /^(licen[sc]e|copying)(\.(md|txt))?$/i.test(f));
  return file ? readFileSync(join(dir, file), "utf8").trim() : "";
}

const libraries = new Map();
function addLibrary(from, name, usedBy, depth = 0) {
  if (name.startsWith("@palm/") || name.startsWith("@types/")) return;
  const dir = packageDir(from, name);
  if (!dir) return;
  const pkg = readJson(join(dir, "package.json"));
  const existing = libraries.get(name);
  if (existing) {
    if (!existing.usedBy.includes(usedBy)) existing.usedBy += `, ${usedBy}`;
    return;
  }
  const repoUrl = typeof pkg.repository === "string" ? pkg.repository : pkg.repository?.url;
  libraries.set(name, {
    name,
    version: pkg.version,
    license: typeof pkg.license === "string" ? pkg.license : (pkg.license?.type ?? "see licence"),
    homepage: pkg.homepage ?? (repoUrl ? repoUrl.replace(/^git\+/, "").replace(/\.git$/, "").replace(/^git:/, "https:") : `https://www.npmjs.com/package/${name}`),
    usedBy,
    licenseText: licenseText(dir),
  });
  // One level down: what the libraries palm uses directly bring with them at runtime.
  if (depth === 0) for (const dep of Object.keys(pkg.dependencies ?? {})) addLibrary(dir, dep, `${usedBy} (via ${name})`, 1);
}

const worker = join(repo, "apps/worker");
for (const name of Object.keys(readJson(join(worker, "package.json")).dependencies ?? {})) addLibrary(worker, name, "server");
// Bundled into the worker rather than installed.
addLibrary(join(repo, "packages/adapter-mastodon"), "hono", "server");
// The app's libraries are compiled into it; their own dependencies are build tools, not shipped.
addLibrary(join(here, ".."), "svelte", "web app", 1);
addLibrary(join(here, ".."), "hls.js", "web app (video)", 1);

writeFileSync(join(out, "about.json"), JSON.stringify({ release, libraries: [...libraries.values()].sort((a, b) => a.name.localeCompare(b.name)) }));

// --- embedded.js ------------------------------------------------------------------

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));

const files = {};
for (const path of walk(out)) {
  const rel = relative(out, path).split("\\").join("/");
  if (rel === "index.html") continue;
  const type = TYPES[rel.split(".").pop()];
  if (!type) throw new Error(`No content type for ${rel}`);
  files[`/_palm/app/${rel}`] = [type, readFileSync(path, "utf8")];
}

// The tags Vite put in index.html's head: the stylesheet and the entry script.
const index = readFileSync(join(out, "index.html"), "utf8");
const head = [...index.matchAll(/<(?:script|link)\b[^>]*>(?:<\/script>)?/g)].map((m) => m[0]).filter((t) => t.includes("/_palm/app/")).join("\n");
if (!head.includes("<script")) throw new Error("No entry script in the build's index.html");

writeFileSync(
  join(here, "../dist/embedded.js"),
  `// Generated by scripts/embed.mjs from the Vite build. Do not edit.\nexport const headTags = ${JSON.stringify(head)};\nexport const files = ${JSON.stringify(files)};\nexport const buildSuffix = ${JSON.stringify(buildSuffix)};\n`,
);
writeFileSync(
  join(here, "../dist/embedded.d.ts"),
  `/** The stylesheet and script tags that start the app, for a page's <head>. */\nexport declare const headTags: string;\n/** Built files by path (/_palm/app/...): [content type, text]. */\nexport declare const files: Record<string, [string, string]>;\n/** Between releases, how far past the last one this build is ("-7-abcdef1"); empty in a release. */\nexport declare const buildSuffix: string;\n`,
);
console.log(`embedded ${Object.keys(files).length} files; ${pendingWorker ? "dispat preview" : "release"} ${release.version} with ${release.packages.length} packages' notes, ${libraries.size} libraries`);
