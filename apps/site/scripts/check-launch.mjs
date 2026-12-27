// Looks through the built pages (dist) for what would embarrass us: dead links, missing or double
// titles, pictures without a description. It also lists what only the owner can supply.
// Run it after `npm run build`. It fails when something is broken.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const files = readdirSync("dist", { recursive: true }).map(String).filter((f) => f.endsWith(".html"));
const pages = files.map((f) => ({ path: `/${f.replaceAll("\\", "/").replace(/(index)?\.html$/, "").replace(/\/$/, "")}`, html: readFileSync(join("dist", f), "utf8") }));
if (!pages.length) { console.error("Nothing in dist. Run `npm run build` first."); process.exit(1); }

const broken = [], missing = new Map(), titles = new Map(), texts = new Map();
const pick = (html, pattern) => html.match(pattern)?.[1]?.trim();
const ids = Object.fromEntries(pages.map((p) => [p.path, new Set([...p.html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))]));
const exists = (path) => ids[path] || (existsSync(join("dist", path)) && statSync(join("dist", path)).isFile());

for (const { path, html } of pages) {
  const note = (text) => broken.push(`${path}: ${text}`);
  for (const [store, value, what] of [[titles, pick(html, /<title>([^<]*)/), "title"], [texts, pick(html, /<meta name="description" content="([^"]*)/), "description"]]) {
    if (!value) note(`no ${what}`);
    else if (store.has(value)) note(`same ${what} as ${store.get(value)}`);
    else store.set(value, path);
  }
  if ((html.match(/<h1[\s>]/g) ?? []).length !== 1) note("needs exactly one h1");
  for (const [tag] of html.matchAll(/<img\b[^>]*>/g)) if (!/\salt(=|\s|>)/.test(tag)) note(`picture without alt: ${tag.slice(0, 80)}`);
  const picture = pick(html, /<meta property="og:image" content="([^"]*)/);
  if (!picture || !exists(new URL(picture).pathname)) note("no share picture");
  for (const [, href] of html.matchAll(/<a\b[^>]*\shref="([^"]+)"/g)) {
    if (/^(https?:|mailto:|tel:)/.test(href)) continue;
    const [target, hash] = href.replaceAll("&amp;", "&").split("#");
    const to = target === "" ? path : target.split("?")[0].replace(/(.)\/$/, "$1");
    if (!exists(to)) note(`dead link to ${href}`);
    else if (hash && !ids[to]?.has(hash)) note(`no place called #${hash} on ${to}`);
  }
}

// The prices on the site have to be those the app shows, which are in packages/billing.
const catalogue = "../../packages/billing/src/dracara_billing/__init__.py";
if (existsSync(catalogue)) {
  const app = readFileSync(catalogue, "utf8"), site = readFileSync("src/settings.ts", "utf8");
  const plans = [...app.matchAll(/id="(\w+)",\s*name="[^"]*",\s*price_per_seat_usd=(\d+),\s*ai_seat_usd=(\d+)/g)];
  const real = [...plans.map((m) => `${m[1]} ${+m[2] + +m[3]}`), `everyone ${plans[0]?.[2]}`, `a minute ${+app.match(/CALL_CENTS_PER_MINUTE = (\d+)/)?.[1] / 100}`, `trial ${app.match(/TRIAL_CALL_MINUTES = (\d+)/)?.[1]} minutes`];
  const shown = [...[...site.matchAll(/id: "(\w+)", name: "[^"]*", price: (\d+)/g)].map((m) => `${m[1]} ${m[2]}`), `everyone ${site.match(/basePrice = (\d+)/)?.[1]}`, `a minute ${site.match(/callMinute = ([\d.]+)/)?.[1]}`, `trial ${site.match(/trialMinutes = (\d+)/)?.[1]} minutes`];
  if (!plans.length || real.join() !== shown.join()) broken.push(`prices: the site says ${shown.join(", ")}, the app says ${real.join(", ") || "something this script can't read"}`);
}

const settings = readFileSync("src/settings.ts", "utf8");
const page = (path) => pages.find((p) => p.path === path)?.html ?? "";
for (const [, plan] of settings.matchAll(/name: "([^"]+)", price: null/g)) missing.set(`Price of the ${plan} plan. Until then the page says "On request"`, ["src/settings.ts"]);
if (!/<\/a><br>[^<]+<br>[^<]+<br><a href="mailto/.test(page("/notice"))) missing.set("Street address, and the registered name of the company", [".env"]);
if (!page("/contact").includes("data-lead=")) missing.set("Where the contact form sends its answers. Until then the page shows the email address", [".env"]);
if (/export const quotes[^=]*= \[\];/.test(settings)) missing.set("Quotes from real customers, with their written permission", ["src/settings.ts"]);
if (pages[0] && pages.some((p) => p.html.includes("https://example.com/"))) missing.set("Address of this website (SITE_URL)", ["every page"]);
if (!pages.some((p) => /href="https?:[^"]*\/legal\/terms"/.test(p.html))) missing.set("Address of the application (PUBLIC_APP_URL). Until then the sign-in page can't lead customers there", [".env"]);

console.log(`${pages.length} pages in ${relative(".", "dist")}`);
console.log(broken.length ? `\nBroken:\n- ${broken.join("\n- ")}` : "Links, titles, descriptions and pictures are fine.");
if (missing.size) console.log(`\nOnly you can supply:\n${[...missing].map(([what, where]) => `- ${what} (${where.slice(0, 3).join(", ")})`).join("\n")}`);
process.exit(broken.length ? 1 : 0);
