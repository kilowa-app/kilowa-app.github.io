// hreflang of the built site (_site): every page that has language versions names de, en, fr, it and x-default (= de),
// each target exists, names the same set back, and the page's own entry is its canonical URL.
// Usage: node tools/check-hreflang.mjs [_site] ; exit 1 on a fault.
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

const site = process.argv[2] ?? "_site";
const base = "https://kilowa-app.github.io";
const languages = ["de", "en", "fr", "it", "x-default"];

function pages(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name.startsWith(".") ? [] : pages(path);
    return entry.name.endsWith(".html") ? [path] : [];
  });
}

function read(file) {
  const html = readFileSync(file, "utf8");
  const alternates = {};
  for (const m of html.matchAll(/<link\b[^>]*rel="alternate"[^>]*>/g)) {
    const lang = m[0].match(/hreflang="([^"]+)"/)?.[1];
    const href = m[0].match(/href="([^"]+)"/)?.[1];
    if (lang) alternates[lang] = href;
  }
  const canonical = html.match(/<link\b[^>]*rel="canonical"[^>]*href="([^"]+)"/)?.[1];
  const lang = html.match(/<html\b[^>]*lang="([^"]+)"/)?.[1];
  return { alternates, canonical, lang };
}

function fileOf(url) {
  if (!url?.startsWith(base)) return null;
  let path = join(site, url.slice(base.length));
  if (url.endsWith("/")) path = join(path, "index.html");
  return path;
}

let faults = 0;
const fault = (page, text) => {
  faults += 1;
  console.log(`| ${page} | ${text} |`);
};
console.log("| Seite | Befund |\n|---|---|");
const all = pages(site).sort();
let checked = 0;
for (const file of all) {
  const page = relative(site, file);
  const { alternates, canonical, lang } = read(file);
  if (Object.keys(alternates).length === 0) continue; // 404 and the like
  checked += 1;
  for (const language of languages) if (!alternates[language]) fault(page, `hreflang ${language} fehlt`);
  for (const key of Object.keys(alternates)) if (!languages.includes(key)) fault(page, `hreflang ${key} unbekannt`);
  if (alternates["x-default"] !== alternates.de) fault(page, "x-default ist nicht die deutsche Seite");
  if (!canonical) fault(page, "canonical fehlt");
  if (lang && alternates[lang] !== canonical) fault(page, `eigene Sprache ${lang}: ${alternates[lang]} ≠ canonical ${canonical}`);
  for (const language of languages) {
    const other = fileOf(alternates[language]);
    if (!other || !existsSync(other)) {
      fault(page, `${language} → ${alternates[language]} gibt es nicht`);
      continue;
    }
    const back = read(other).alternates;
    for (const l of languages) {
      if (back[l] !== alternates[l]) fault(page, `${language}-Seite nennt für ${l} ${back[l]} statt ${alternates[l]}`);
    }
  }
}
console.log(`\n${checked} Seiten mit Sprachversionen geprüft, ${faults} Befunde`);
process.exit(faults ? 1 : 0);
