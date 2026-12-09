// Renders pages of the built site (_site) in headless Chrome at 390 and 1280 px (DevTools protocol, no packages):
// no horizontal overflow (scrollWidth > window width, elements past the right edge outside a scrolling strip), no text
// cut by its box (overflow hidden or ellipsis with scrollWidth > clientWidth). Writes a full-page PNG per page and
// width to the output folder. Usage: node tools/check-render.mjs [_site] [out] [--pages fr/,it/] ; exit 1 on a fault.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, readdirSync, mkdirSync, writeFileSync, mkdtempSync } from "node:fs";
import { join, extname, relative } from "node:path";
import { tmpdir } from "node:os";

const args = process.argv.slice(2);
const positional = args.filter((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
const site = positional[0] ?? "_site";
const out = positional[1] ?? "build/render";
const prefixes = (args[args.indexOf("--pages") + 1] ?? "fr/,it/").split(",");
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".webp": "image/webp",
  ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".json": "application/json", ".txt": "text/plain" };

const server = createServer((request, response) => {
  let path = join(site, decodeURIComponent(new URL(request.url, "http://x").pathname));
  if (existsSync(path) && statSync(path).isDirectory()) path = join(path, "index.html");
  if (!existsSync(path)) { response.writeHead(404); response.end(); return; }
  response.writeHead(200, { "content-type": types[extname(path)] ?? "application/octet-stream" });
  response.end(readFileSync(path));
}).listen(0);
const port = server.address().port;

function pages(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name.startsWith(".") ? [] : pages(path);
    return entry.name.endsWith(".html") ? [relative(site, path)] : [];
  });
}

const profile = mkdtempSync(join(tmpdir(), "render-"));
const browser = spawn(chrome, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
  "--hide-scrollbars", "--no-first-run", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const endpoint = await new Promise((resolve) => {
  browser.stderr.on("data", (chunk) => {
    const match = String(chunk).match(/ws:\/\/[^\s]+/);
    if (match) resolve(match[0]);
  });
});

const socket = new WebSocket(endpoint);
await new Promise((resolve) => socket.addEventListener("open", resolve));
let nextId = 0;
const waiting = new Map();
const listeners = [];
socket.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (message.id && waiting.has(message.id)) {
    waiting.get(message.id)(message);
    waiting.delete(message.id);
  } else {
    listeners.forEach((listener) => listener(message));
  }
});
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  const id = ++nextId;
  waiting.set(id, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
  socket.send(JSON.stringify({ id, method, params, sessionId }));
});

const { targetId } = await send("Target.createTarget", { url: "about:blank" });
const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
await send("Page.enable", {}, sessionId);
await send("Runtime.enable", {}, sessionId);
const loaded = () => new Promise((resolve) => {
  const listener = (m) => {
    if (m.method === "Page.loadEventFired" && m.sessionId === sessionId) {
      listeners.splice(listeners.indexOf(listener), 1);
      resolve();
    }
  };
  listeners.push(listener);
});

const probe = `(() => {
  const width = document.documentElement.clientWidth;
  const scrolls = (e) => { for (let p = e.parentElement; p; p = p.parentElement) {
    const s = getComputedStyle(p); if (/(auto|scroll)/.test(s.overflowX)) return true; } return false; };
  const label = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') +
    (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\\s+/).join('.') : '');
  // Decorative elements (aria-hidden, the colour bands) may run past the edge on purpose: their section clips them.
  const all = [...document.querySelectorAll('body *')]
    .filter((e) => e.getClientRects().length && !e.closest('[aria-hidden="true"]'));
  const past = all.filter((e) => { const r = e.getBoundingClientRect();
    return r.width > 0 && r.right > width + 1 && getComputedStyle(e).position !== 'fixed' && !scrolls(e); })
    .slice(0, 6).map((e) => label(e) + ' ' + Math.round(e.getBoundingClientRect().right));
  // Cut text: a line of text reaching past the box of an ancestor that clips (overflow hidden or ellipsis).
  const cut = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node && cut.length < 6; node = walker.nextNode()) {
    if (!node.textContent.trim() || node.parentElement.closest('[aria-hidden="true"],script,style,noscript')) continue;
    const range = document.createRange(); range.selectNodeContents(node);
    const lines = [...range.getClientRects()];
    for (let box = node.parentElement; box && box !== document.body; box = box.parentElement) {
      const s = getComputedStyle(box);
      if (!(s.textOverflow === 'ellipsis' || /hidden|clip/.test(s.overflowX) || /hidden|clip/.test(s.overflowY))) continue;
      const r = box.getBoundingClientRect();
      if (lines.some((l) => l.width > 0 && (l.right > r.right + 1 || l.left < r.left - 1 || l.bottom > r.bottom + 1))) {
        cut.push(label(box) + ' «' + node.textContent.trim().slice(0, 40) + '»');
      }
      break;
    }
  }
  return JSON.stringify({ overflow: document.documentElement.scrollWidth > width, scrollWidth: document.documentElement.scrollWidth,
    width, past, cut, height: document.documentElement.scrollHeight });
})()`;

mkdirSync(out, { recursive: true });
let faults = 0;
console.log("| Seite | Breite | Überlauf | abgeschnitten | Bild |\n|---|---|---|---|---|");
for (const page of pages(site).filter((p) => prefixes.some((prefix) => p.startsWith(prefix))).sort()) {
  for (const width of [390, 1280]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: width < 500 ? 844 : 900,
      deviceScaleFactor: width < 500 ? 2 : 1, mobile: width < 500 }, sessionId);
    const done = loaded();
    await send("Page.navigate", { url: `http://localhost:${port}/${page.replace(/index\.html$/, "")}` }, sessionId);
    await done;
    await send("Runtime.evaluate", { expression: "document.fonts.ready.then(() => 1)", awaitPromise: true }, sessionId);
    await new Promise((r) => setTimeout(r, 400));
    const { result } = await send("Runtime.evaluate", { expression: probe, returnByValue: true }, sessionId);
    const found = JSON.parse(result.value);
    const name = `${page.replace(/\//g, "-").replace(/\.html$/, "")}-${width}.png`;
    const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true,
      clip: { x: 0, y: 0, width, height: found.height, scale: 1 } }, sessionId);
    writeFileSync(join(out, name), Buffer.from(shot.data, "base64"));
    const over = found.overflow || found.past.length ? `ja (${found.scrollWidth} px; ${found.past.join(", ")})` : "nein";
    const cut = found.cut.length ? found.cut.join(", ") : "nein";
    if (over !== "nein" || cut !== "nein") faults += 1;
    console.log(`| ${page} | ${width} | ${over} | ${cut} | ${name} |`);
  }
}
console.log(`\n${faults} Befunde`);
socket.close();
browser.kill();
server.close();
process.exit(faults ? 1 : 0);
