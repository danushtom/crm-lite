// Films short clips of a real app. A scene drives the app with the mouse and the keyboard. While it
// runs, only the page is recorded, at double size. The pointer, the clicks and the camera are drawn
// over it afterwards, from the noted times, so they stay smooth however busy the computer was.
//
// Needs ffmpeg, and Chrome or Edge.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer-core";

const SIZE = { width: 1600, height: 1000 };
const FPS = 60;
const browserPath = [
  process.env.BROWSER,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].find((path) => path && existsSync(path));

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const ease = (u) => (u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2);
/** Hands don't move in straight lines. The same sum is done again when the pointer is drawn. */
const along = (a, b, u) => {
  const e = ease(Math.min(1, Math.max(0, u)));
  const bend = Math.sin(Math.PI * e) * 0.05;
  return { x: a.x + (b.x - a.x) * e - (b.y - a.y) * bend, y: a.y + (b.y - a.y) * e + (b.x - a.x) * bend };
};

/** What a scene can do. Places are CSS selectors, { x, y }, or texts:
 * "text=Save" for what starts with it, "li has=Save" for what contains it. */
class Hand {
  constructor(page, view) {
    this.page = page;
    this.view = view;
    this.at = { x: view.width * 0.6, y: view.height * 0.7 };
    this.log = [];
  }
  note(kind, more = {}) {
    this.log.push({ kind, t: Date.now(), ...more });
  }
  /** Where something is, once it stands still. `last` takes the last one of several. */
  async box(place, { within = "body", last = false } = {}) {
    if (typeof place === "object") return { ...place, width: 0, height: 0 };
    let before = "";
    for (let tries = 0; tries < 60; tries++) {
      const box = await this.page.evaluate((place, within, last) => {
        const root = [...document.querySelectorAll(within)].at(-1) ?? document.body;
        const [, inside] = place.split("has=");
        const [css, text] = inside ? [place.split("has=")[0].trim(), null] : place.includes("text=") ? [place.split("text=")[0].trim() || "button, a, label, summary, [role=button], [role=option], [role=menuitem], [role=tab], p, span, h3", place.split("text=")[1]] : [place, null];
        const all = [...root.querySelectorAll(css)].filter((e) => e.getClientRects().length && (!inside || e.textContent.includes(inside)) && (text === null || e.textContent.trim().startsWith(text) || (e.role === "option" && e.textContent.includes(text)) || e.getAttribute("aria-label") === text));
        const found = all.at(last ? -1 : 0);
        if (!found) return null;
        const r = found.getBoundingClientRect();
        if (r.bottom > innerHeight - 8 || r.top < 0) { found.scrollIntoView({ block: "center", behavior: "smooth" }); return "moving"; }
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      }, place, within, last);
      if (box && box !== "moving" && JSON.stringify(box) === before) return box;
      before = JSON.stringify(box);
      await wait(box === "moving" ? 160 : 60);
    }
    await this.page.screenshot({ path: "clip-stopped-here.png" });
    throw new Error(`Nothing on the page is called ${place}. See clip-stopped-here.png`);
  }
  async move(place, { ms, dx = 0.5, dy = 0.5, within, last } = {}) {
    const box = await this.box(place, { within, last });
    const to = { x: box.x + box.width * dx, y: box.y + box.height * dy };
    const from = this.at;
    const time = ms ?? Math.min(1000, 330 + Math.hypot(to.x - from.x, to.y - from.y) * 0.75);
    const start = Date.now();
    this.note("move", { from, to, ms: time });
    for (let u = 0; u < 1; ) {
      u = Math.min(1, (Date.now() - start) / time);
      const p = along(from, to, u);
      await this.page.mouse.move(p.x, p.y);
      await wait(9);
    }
    this.at = to;
    return box;
  }
  async click(place, options) {
    if (place) await this.move(place, options);
    await wait(90);
    this.note("down");
    await this.page.mouse.down();
    await wait(70);
    await this.page.mouse.up();
    this.note("up");
    await wait(options?.then ?? 350);
  }
  /** `ghost`: the browser's own picture of what is dragged is not in the film, so draw one. */
  async drag(from, to, { ghost = false, ms = 1100, dx = 0.5, dy = 0.5, last = false, grab = {}, then = 700 } = {}) {
    const box = await this.move(from, { dx: 0.62, dy: 0.4, last, ...grab });
    await wait(160);
    this.note("down", ghost ? { ghost: box } : {});
    await this.page.mouse.down();
    await wait(140);
    await this.move(to, { ms, dx, dy });
    await wait(170);
    await this.page.mouse.up();
    this.note("up");
    await wait(then);
  }
  async type(text, ms = 42) {
    for (const letter of text) {
      await this.page.keyboard.type(letter);
      await wait(ms * (0.6 + Math.random() * 0.8) + (letter === " " ? 18 : 0));
    }
    await wait(250);
  }
  /** Turns the wheel under the pointer. */
  async scroll(distance, ms = 700) {
    const start = Date.now();
    for (let u = 0, done = 0; u < 1; ) {
      u = Math.min(1, (Date.now() - start) / ms);
      const next = distance * ease(u);
      await this.page.mouse.wheel({ deltaY: next - done });
      done = next;
      await wait(12);
    }
    await wait(250);
  }
  key(name) {
    return this.page.keyboard.press(name);
  }
  /** Moves the camera to a place. Without one, back to the whole window. */
  async look(place, { scale = 1.6, ms = 900, within, last } = {}) {
    const box = place ? await this.box(place, { within, last }) : { x: 0, y: 0, ...this.view };
    this.note("look", { to: { x: box.x + box.width / 2, y: box.y + box.height / 2, scale: place ? scale : 1 }, ms });
  }
  wait(ms) {
    return wait(ms);
  }
}

/** Films one scene and writes `<name>.mp4` and `<name>.webp`, its first picture. */
export async function film({ name, folder, open, scene, view = { width: 1280, height: 800 } }) {
  const work = mkdtempSync(join(tmpdir(), "clip-"));
  const browser = await puppeteer.launch({ executablePath: browserPath, headless: true, args: ["--hide-scrollbars", "--force-color-profile=srgb"] });
  try {
    const page = await browser.newPage();
    await page.setViewport({ ...view, deviceScaleFactor: 2 });
    await open(page);
    const hand = new Hand(page, view);
    await page.mouse.move(hand.at.x, hand.at.y);
    await wait(500);

    const cdp = await page.createCDPSession();
    const frames = [];
    cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
      const file = `${frames.length}.jpg`;
      frames.push({ file, t: metadata.timestamp * 1000 });
      writeFileSync(join(work, file), Buffer.from(data, "base64"));
      cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
    });
    await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: view.width * 2, maxHeight: view.height * 2 });
    await wait(500);
    const start = Date.now();
    await scene(hand);
    const end = Date.now();
    await cdp.send("Page.stopScreencast");
    await compose(browser, { work, frames, log: hand.log, start, end, view, first: { x: view.width * 0.6, y: view.height * 0.7 } });
    mkdirSync(folder, { recursive: true });
    const out = join(folder, `${name}.mp4`);
    ffmpeg("-framerate", FPS, "-i", join(work, "raw.h264"), "-an", "-c:v", "libx264", "-preset", "slow", "-crf", "25", "-pix_fmt", "yuv420p", "-r", FPS, "-movflags", "+faststart", out);
    ffmpeg("-i", out, "-frames:v", 1, "-c:v", "libwebp", "-quality", 84, join(folder, `${name}.webp`));
    return { seconds: (end - start) / 1000, pictures: frames.length, size: readFileSync(out).length };
  } finally {
    await browser.close();
    rmSync(work, { recursive: true, force: true });
  }
}

function ffmpeg(...args) {
  const run = spawnSync("ffmpeg", ["-y", "-loglevel", "error", ...args.map(String)], { encoding: "utf8" });
  if (run.status !== 0) throw new Error(run.error ? "ffmpeg is needed for this." : run.stderr);
}

/** Puts the film together in a page of its own, where drawing with fractions of a pixel is easy. */
async function compose(browser, { work, frames, log, start, end, first, view }) {
  const server = createServer((request, response) => {
    if (request.method === "POST") {
      const parts = [];
      request.on("data", (part) => parts.push(part));
      request.on("end", () => { writeFileSync(join(work, "raw.h264"), Buffer.concat(parts)); response.end(); });
      return;
    }
    const file = join(work, request.url.slice(1));
    response.end(/^\/\d+\.jpg$/.test(request.url) ? readFileSync(file) : "<!doctype html>");
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const page = await browser.newPage();
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.evaluate(draw, { frames, log, start, end, first, VIEW: view, SIZE, FPS, ease: ease.toString(), along: along.toString() });
  } finally {
    await page.close();
    server.close();
  }
}

/** Runs inside the page. */
async function draw({ frames, log, start, end, first, VIEW, SIZE, FPS, ease: easeText, along: alongText }) {
  const ease = (0, eval)(easeText);
  globalThis.ease = ease;
  const along = (0, eval)(alongText);
  const canvas = new OffscreenCanvas(SIZE.width, SIZE.height);
  const pen = canvas.getContext("2d");
  pen.imageSmoothingQuality = "high";
  const arrow = new Path2D("M0 0V17.2L4.1 13.4 6.9 19.8 9.9 18.5 7.2 12.3H12.7Z");

  const kept = new Map();
  const picture = async (i) => {
    if (!kept.has(i)) {
      kept.set(i, await createImageBitmap(await (await fetch(`/${frames[i].file}`)).blob()));
      for (const old of kept.keys()) if (old !== 0 && old < i - 1 && !ghosts.has(old)) { kept.get(old).close(); kept.delete(old); }
    }
    return kept.get(i);
  };
  const frameAt = (t) => { let i = 0; while (i + 1 < frames.length && frames[i + 1].t <= t) i++; return i; };
  const ghosts = new Set(log.filter((e) => e.ghost).map((e) => frameAt(e.t)));

  const moves = log.filter((e) => e.kind === "move"), looks = log.filter((e) => e.kind === "look");
  const pointer = (t) => { let at = first; for (const m of moves) { if (m.t > t) break; at = along(m.from, m.to, (t - m.t) / m.ms); } return at; };
  const camera = (t) => {
    let now = { x: VIEW.width / 2, y: VIEW.height / 2, scale: 1 };
    for (const [i, l] of looks.entries()) {
      if (l.t > t) break;
      const before = i ? looks[i - 1].to : now;
      const u = ease(Math.min(1, (t - l.t) / l.ms));
      now = { x: before.x + (l.to.x - before.x) * u, y: before.y + (l.to.y - before.y) * u, scale: Math.exp(Math.log(before.scale) + (Math.log(l.to.scale) - Math.log(before.scale)) * u) };
    }
    const w = VIEW.width / now.scale, h = VIEW.height / now.scale;
    return { x: Math.min(VIEW.width - w, Math.max(0, now.x - w / 2)), y: Math.min(VIEW.height - h, Math.max(0, now.y - h / 2)), w, h };
  };

  const paint = async (t) => {
    const c = camera(t), k = SIZE.width / c.w, place = (p) => [(p.x - c.x) * k, (p.y - c.y) * k];
    const image = await picture(frameAt(t)), r = image.width / VIEW.width;
    pen.drawImage(image, c.x * r, c.y * r, c.w * r, c.h * r, 0, 0, SIZE.width, SIZE.height);
    const p = pointer(t);

    const last = log.filter((e) => e.kind === "down" && e.t <= t).at(-1);
    const up = last && log.find((e) => e.kind === "up" && e.t > last.t);
    if (last?.ghost && up && t < up.t) {
      const g = last.ghost, from = pointer(last.t), lift = Math.min(1, (t - last.t) / 180);
      const [x, y] = place({ x: g.x + p.x - from.x, y: g.y + p.y - from.y });
      pen.save();
      pen.translate(x + (g.width * k) / 2, y + (g.height * k) / 2);
      pen.rotate(0.035 * lift);
      pen.scale(1 + 0.03 * lift, 1 + 0.03 * lift);
      pen.shadowColor = "#0b1f1d44"; pen.shadowBlur = 34 * lift; pen.shadowOffsetY = 14 * lift;
      pen.beginPath(); pen.roundRect((-g.width * k) / 2, (-g.height * k) / 2, g.width * k, g.height * k, 9 * k); pen.fillStyle = "#fff"; pen.fill();
      pen.shadowColor = "transparent"; pen.clip();
      pen.drawImage(await picture(frameAt(last.t)), g.x * r, g.y * r, g.width * r, g.height * r, (-g.width * k) / 2, (-g.height * k) / 2, g.width * k, g.height * k);
      pen.restore();
    }

    const [x, y] = place(p), size = 1.55 * (0.72 + 0.28 * k);
    const age = last ? (t - last.t) / 480 : 1;
    if (age < 1) {
      const [cx, cy] = place(pointer(last.t));
      pen.beginPath(); pen.arc(cx, cy, (6 + 22 * ease(age)) * size * 0.8, 0, 7);
      pen.fillStyle = `rgb(20 30 40 / ${0.2 * (1 - age)})`; pen.fill();
    }
    const held = last && (!up || t < up.t) ? 0.88 : 1;
    pen.save();
    pen.translate(x, y); pen.scale(size * held, size * held);
    pen.shadowColor = "#00000055"; pen.shadowBlur = 5; pen.shadowOffsetY = 2;
    pen.fillStyle = "#111"; pen.fill(arrow);
    pen.shadowColor = "transparent"; pen.strokeStyle = "#fff"; pen.lineWidth = 1.5; pen.lineJoin = "round"; pen.stroke(arrow); pen.fill(arrow);
    pen.restore();
  };

  const parts = [];
  let trouble = null;
  const encoder = new VideoEncoder({ output: (chunk) => { const b = new Uint8Array(chunk.byteLength); chunk.copyTo(b); parts.push(b); }, error: (e) => { trouble = e; } });
  encoder.configure({ codec: "avc1.64002a", ...SIZE, framerate: FPS, bitrate: 24e6, avc: { format: "annexb" } });
  // The last moment fades into the first one, so that the loop has no jump.
  await paint(start);
  const opening = await createImageBitmap(canvas);
  const total = Math.round(((end - start) / 1000) * FPS), fade = Math.round(FPS * 0.5);
  for (let i = 0; i < total && !trouble; i++) {
    await paint(start + (i * 1000) / FPS);
    if (i > total - fade) { pen.globalAlpha = ease((i - total + fade) / fade); pen.drawImage(opening, 0, 0); pen.globalAlpha = 1; }
    const frame = new VideoFrame(canvas, { timestamp: (i * 1e6) / FPS, duration: 1e6 / FPS });
    encoder.encode(frame, { keyFrame: i % (FPS * 2) === 0 });
    frame.close();
    if (encoder.encodeQueueSize > 8) await new Promise((done) => encoder.addEventListener("dequeue", done, { once: true }));
  }
  await encoder.flush();
  if (trouble) throw trouble;
  await fetch("/", { method: "POST", body: new Blob(parts) });
}
