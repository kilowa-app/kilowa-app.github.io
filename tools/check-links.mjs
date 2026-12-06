// Every link of every page of the built site (_site): internal pages and files, anchors, images, scripts and styles,
// the App Store links (asked for real) and mailto (form only). Prints a Markdown table and a summary; exit 1 on a fault.
// Usage: node tools/check-links.mjs [_site] [--base https://kilowa-app.github.io]
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs";
import { join, dirname, relative } from "node:path";

const args = process.argv.slice(2);
const site = args.find((a) => !a.startsWith("--")) ?? "_site";
const baseIndex = args.indexOf("--base");
const base = baseIndex >= 0 ? args[baseIndex + 1] : "https://kilowa-app.github.io";

function pages(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name.startsWith(".") ? [] : pages(path);
    return entry.name.endsWith(".html") ? [path] : [];
  });
}

const decode = (s) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'");

function links(html) {
  const found = [];
  const pattern = /<(a|link|img|script|source|iframe)\b[^>]*?\s(href|src|srcset)\s*=\s*"([^"]*)"/gi;
  for (const match of html.matchAll(pattern)) {
    const [, tag, attribute, value] = match;
    // Alternates and canonical are checked by check-hreflang.mjs; preconnect hints are no links.
    if (tag.toLowerCase() === "link" && /rel="(alternate|canonical|preconnect|dns-prefetch)"/i.test(match[0])) continue;
    const urls = attribute === "srcset" ? value.split(",").map((part) => part.trim().split(/\s+/)[0]) : [value];
    for (const url of urls) found.push({ tag: tag.toLowerCase(), url: decode(url) });
  }
  return found;
}

const ids = new Map();
function idsOf(file) {
  if (!ids.has(file)) {
    const html = readFileSync(file, "utf8");
    ids.set(file, new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])));
  }
  return ids.get(file);
}

function target(page, url) {
  const [pathPart] = url.split(/[?#]/);
  let path = pathPart.startsWith("/") ? join(site, pathPart) : join(dirname(page), pathPart);
  if (pathPart === "") path = page;
  if (existsSync(path) && statSync(path).isDirectory()) path = join(path, "index.html");
  return path;
}

const external = new Map();
async function fetchStatus(url) {
  if (!external.has(url)) {
    external.set(url, (async () => {
      try {
        const response = await fetch(url, { redirect: "follow", headers: { "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15" } });
        return response.status;
      } catch (error) {
        return `Fehler ${error.cause?.code ?? error.message}`;
      }
    })());
  }
  return external.get(url);
}

const rows = [];
let faults = 0;
for (const page of pages(site).sort()) {
  const html = readFileSync(page, "utf8");
  for (const { tag, url } of links(html)) {
    let status;
    let kind;
    if (url.startsWith("tel:")) {
      kind = "tel";
      status = /^tel:\+\d{6,15}$/.test(url) ? "ok" : "Form falsch";
    } else if (url.startsWith("mailto:")) {
      kind = "mailto";
      status = /^mailto:[^@\s]+@[^@\s]+\.[a-z]{2,}(\?.*)?$/i.test(url) ? "ok" : "Form falsch";
    } else if (/^https?:\/\//.test(url)) {
      if (url.startsWith(base)) {
        kind = "intern (absolut)";
        const local = url.slice(base.length) || "/";
        const file = target(page, local);
        status = existsSync(file) ? "ok" : "fehlt";
      } else {
        kind = "extern";
        let code = await fetchStatus(url);
        // apps.apple.com without a storefront redirects to the one of this computer's IP; Kilowa is not offered in
        // every storefront. The Swiss one tells whether the app page exists.
        if (code === 404 && /^https:\/\/apps\.apple\.com\/app\//.test(url)) {
          const swiss = await fetchStatus(url.replace("apps.apple.com/app/", "apps.apple.com/ch/app/"));
          if (swiss === 200) code = "200 (ch)";
        }
        status = code === 200 || code === "200 (ch)" ? "200" : String(code);
        if (code === "200 (ch)") status = "200";
      }
    } else if (url.startsWith("#")) {
      kind = "Anker";
      status = url === "#" || idsOf(page).has(url.slice(1)) ? "ok" : "Anker fehlt";
    } else if (url.startsWith("data:") || url.startsWith("javascript:")) {
      continue;
    } else {
      kind = tag === "a" ? "Seite" : tag === "img" || tag === "source" ? "Bild" : "Datei";
      const file = target(page, url);
      if (!existsSync(file)) {
        status = "fehlt";
      } else if (url.includes("#") && file.endsWith(".html")) {
        status = idsOf(file).has(url.split("#")[1]) ? "ok" : "Anker fehlt";
      } else {
        status = "ok";
      }
    }
    const fine = status === "ok" || status === "200";
    if (!fine) faults += 1;
    rows.push({ page: relative(site, page), kind, url, status });
  }
}

console.log("| Seite | Art | Link | Status |\n|---|---|---|---|");
for (const row of rows) console.log(`| ${row.page} | ${row.kind} | \`${row.url}\` | ${row.status} |`);
const count = (kind) => rows.filter((row) => row.kind === kind).length;
console.log(`\n${rows.length} Links auf ${new Set(rows.map((r) => r.page)).size} Seiten: ` +
  ["Seite", "Anker", "Bild", "Datei", "intern (absolut)", "extern", "mailto", "tel"].map((k) => `${k} ${count(k)}`).join(", ") +
  `; ${faults} Fehler`);
process.exit(faults ? 1 : 0);
