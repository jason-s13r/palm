// Turns Vite's build into dist/embedded.js: the shell page's tags and every
// built file as a string, for the worker to serve from memory. Also writes
// about.json: every package's changelog and the libraries palm ships, for the
// app's About page: this release's notes and the libraries palm ships.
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
 * A release builds before dispat writes its changelog entry, so when the
 * worker's version is newer than its changelog's latest, this release's notes
 * come from the commits since the last release instead: the same
 * conventional-commit subjects dispat writes them from (those scoped to the
 * worker, as only those release it).
 */
function pendingNotes(version, since) {
  let subjects = [];
  try {
    const out = execFileSync("git", ["log", "--format=%s", `worker@${since}..HEAD`], { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    subjects = out.split("\n").filter(Boolean);
  } catch {
    return null;
  }
  const groups = { feat: [], fix: [] };
  for (const subject of subjects) {
    const m = /^(feat|fix)\(([^)]*)\)!?\^?:\s*(.+)$/.exec(subject);
    if (!m || !m[2].split(",").map((x) => x.trim()).includes("worker")) continue;
    groups[m[1]].push(m[3]);
  }
  if (!groups.feat.length && !groups.fix.length) return null;
  const parts = [];
  if (groups.feat.length) parts.push(`### Features\n\n${groups.feat.map((x) => `- ${x}`).join("\n\n")}`);
  if (groups.fix.length) parts.push(`### Fixes\n\n${groups.fix.map((x) => `- ${x}`).join("\n\n")}`);
  return { name: "worker", version, date: new Date().toISOString().slice(0, 10), notes: parts.join("\n\n") };
}

const workerVersion = readJson(join(repo, "apps/worker/package.json")).version;
const written = logs.get("worker")?.[0];
const pending = written && written.version !== workerVersion ? pendingNotes(workerVersion, written.version) : null;
const latest = pending ?? written;
const release = { version: latest?.version ?? "", date: latest?.date ?? "", packages: [] };
if (latest) {
  const bumped = new Map([...latest.notes.matchAll(/^- ([\w-]+): \S+ -> (\S+)$/gm)].map((m) => [m[1], m[2]]));
  release.packages.push({ name: "palm", version: latest.version, notes: latest.notes.replace(/\n### Dependencies[\s\S]*$/, "").trim() });
  // Notes made from commits are palm's alone: the packages' own entries aren't written yet.
  for (const [name, list] of pending ? [] : logs) {
    if (name === "worker") continue;
    const section = list.find((x) => x.version === bumped.get(name)) ?? (list[0]?.date === latest.date ? list[0] : undefined);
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
  `// Generated by scripts/embed.mjs from the Vite build. Do not edit.\nexport const headTags = ${JSON.stringify(head)};\nexport const files = ${JSON.stringify(files)};\n`,
);
writeFileSync(
  join(here, "../dist/embedded.d.ts"),
  `/** The stylesheet and script tags that start the app, for a page's <head>. */\nexport declare const headTags: string;\n/** Built files by path (/_palm/app/...): [content type, text]. */\nexport declare const files: Record<string, [string, string]>;\n`,
);
console.log(`embedded ${Object.keys(files).length} files; release ${release.version} with ${release.packages.length} packages' notes, ${libraries.size} libraries`);
