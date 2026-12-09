// The charging cost calculator of the built site (_site) in its four languages: runs each page's own script against a
// small stand-in for the page (the six fields and the result), with the same inputs typed with a point and with a comma,
// reads the numbers back in the page's format and compares them across the languages. Exit 1 when they differ.
// Usage: node tools/check-calculator.mjs [_site]
import { readFileSync } from "node:fs";
import { join } from "node:path";

const site = process.argv[2] ?? "_site";
const pages = { de: "ladekosten-rechner.html", en: "en/ev-charging-cost-calculator.html",
  fr: "fr/ev-charging-cost-calculator.html", it: "it/ev-charging-cost-calculator.html" };
const cases = [
  { name: "vorbefüllt", values: null },
  { name: "Punkt", values: { c: "17.5", p: "0.42", g: "12.90", k: "850", l: "7.2", b: "1.95" } },
  { name: "Komma", values: { c: "17,5", p: "0,42", g: "12,90", k: "850", l: "7,2", b: "1,95" } },
  { name: "teurer als Benzin", values: { c: "22", p: "0.69", g: "30", k: "400", l: "5", b: "1.6" } },
];

// "7,40" / "7.40" / "1 234,56" / "1,234.56" / "1’234.56" → 7.4 etc. in the page's own format.
function number(text, locale) {
  const parts = new Intl.NumberFormat(locale).formatToParts(12345.6);
  const group = parts.find((p) => p.type === "group")?.value ?? "";
  const decimal = parts.find((p) => p.type === "decimal").value;
  return Number(text.split(group).join("").replace(decimal, ".").replace(/[^\d.-]/g, ""));
}

function run(lang, values) {
  const html = readFileSync(join(site, pages[lang]), "utf8");
  const script = html.match(/<script>\s*(\(function \(\) \{[\s\S]*?var ids = \["c"[\s\S]*?\}\)\(\);)\s*<\/script>/)[1];
  const locale = script.match(/Intl\.NumberFormat\("([^"]+)"/)[1];
  const defaults = Object.fromEntries([...html.matchAll(/<input id="(\w)"[^>]*value="([^"]*)"/g)].map((m) => [m[1], m[2]]));
  const fields = {};
  for (const id of Object.keys(defaults)) {
    fields[id] = { value: values?.[id] ?? defaults[id], listeners: [], addEventListener(_, f) { this.listeners.push(f); } };
  }
  const out = { innerHTML: "" };
  const document = { getElementById: (id) => (id === "out" ? out : fields[id]) };
  new Function("document", script)(document);
  // The static result in the HTML must equal the computed one for the prefilled values.
  const staticResult = html.match(/<output[^>]*>([\s\S]*?)<\/output>/)[1];
  const numbers = [...out.innerHTML.replace(/<[^>]+>/g, " ").matchAll(/-?\d[\d\s .,’']*\d|\d/g)]
    .map((m) => m[0].trim()).filter((t) => /[.,]\d\d$/.test(t)).map((t) => number(t, locale));
  return { locale, text: out.innerHTML.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(), numbers,
    staticMatches: values ? null : staticResult.replace(/\s+/g, " ") === out.innerHTML.replace(/\s+/g, " ") };
}

let faults = 0;
console.log("| Fall | Sprache | Format | Ergebnis | Zahlen |\n|---|---|---|---|---|");
for (const c of cases) {
  const results = Object.fromEntries(Object.keys(pages).map((lang) => [lang, run(lang, c.values)]));
  const reference = JSON.stringify(results.de.numbers);
  for (const [lang, r] of Object.entries(results)) {
    const same = JSON.stringify(r.numbers) === reference;
    if (!same) faults += 1;
    if (r.staticMatches === false) faults += 1;
    console.log(`| ${c.name} | ${lang} | ${r.locale} | ${r.text} | ${r.numbers.join(" · ")}${same ? "" : " ≠ de"}` +
      `${r.staticMatches === false ? " (HTML vorab ≠ gerechnet)" : ""} |`);
  }
}
console.log(`\n${faults} Abweichungen`);
process.exit(faults ? 1 : 0);
