// The clips on the CRM Lite website. Film one or all:
//   node clips/scenes.mjs                 all
//   node clips/scenes.mjs pipeline brief  some
// They need the web app running against clips/stand-in.mjs; clips/README.md says how.
import { film } from "./studio.mjs";

const BASE = process.env.APP_URL ?? "http://localhost:3100";
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const view = { width: 1360, height: 850 };
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

const at = (path, ready = "main") => async (page) => {
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle2" });
  // The stand-in lets everybody in. This isn't anyone's password.
  await page.type("input[type=email]", "asha@example.com");
  await page.type("input[type=password]", "made-up-for-filming");
  await page.click("button[type=submit]");
  await page.waitForFunction(() => !location.pathname.startsWith("/login"));
  await page.goto(BASE + path, { waitUntil: "load" });
  await page.waitForSelector(ready);
  await pause(1500);
};
/** Cards are called "Kite Payments, $32,600". */
const deal = (name) => `[aria-roledescription][aria-label^='${name}']`;
// The name is a link, so a card is taken where there is none.
const grab = { dx: 0.5, dy: 0.86 };

const scenes = {
  // Two deals move on, and the sums above the columns with them.
  pipeline: {
    open: at("/opportunities", "[aria-roledescription]"),
    async scene(hand) {
      await hand.wait(300);
      await hand.drag(deal("Kite Payments"), deal("Harbor Steelworks, $54"), { grab, dy: 0.5, then: 1200 });
      await hand.drag(deal("Lumen Analytics, $61"), deal("Cedar Insurance, $69"), { grab, dy: 0.5, then: 1700 });
      await hand.wait(700);
    },
  },
  // One is done, one can wait until tomorrow.
  followups: {
    open: at("/follow-ups", "main button"),
    async scene(hand) {
      await hand.wait(300);
      await hand.look({ x: 760, y: 330 }, { scale: 1.3, ms: 900 });
      await hand.click("main buttontext=Complete", { then: 1500 });
      await hand.click("main buttontext=Snooze", { then: 600 });
      await hand.click("[role=menuitem]", { then: 1500 });
      await hand.look(null, { ms: 900 });
      await hand.wait(900);
    },
  },
  // A question about the pipeline, in plain words.
  assistant: {
    open: at("/opportunities", "[aria-roledescription]"),
    async scene(hand) {
      await hand.wait(300);
      await hand.click("main buttontext=Ask AI", { then: 700 });
      await hand.look({ x: 1160, y: 560 }, { scale: 1.45, ms: 1000 });
      await hand.click("[placeholder^='Ask about']", { dx: 0.3 });
      await hand.type("Which deals have gone quiet?");
      await hand.key("Enter");
      await hand.look({ x: 1160, y: 250 }, { scale: 1.45, ms: 900 });
      await hand.wait(4300);
      await hand.look(null, { ms: 900 });
      await hand.wait(900);
    },
  },
  // Two minutes before the call.
  brief: {
    open: at(`/leads/${id(300)}`, "main button"),
    async scene(hand) {
      await hand.wait(300);
      await hand.click("main buttontext=Write brief", { then: 300 });
      await hand.look({ x: 470, y: 560 }, { scale: 1.5, ms: 1000 });
      await hand.wait(1300);
      await hand.scroll(230);
      await hand.wait(1700);
      await hand.look(null, { ms: 900 });
      await hand.wait(900);
    },
  },
  // A customer's email becomes a next step, a note and an entry on the timeline.
  message: {
    open: at(`/leads/${id(302)}`, "textarea[aria-label='Their message']"),
    async scene(hand) {
      await hand.wait(400);
      await hand.click("textarea[aria-label='Their message']", { then: 200 });
      await hand.look("textarea[aria-label='Their message']", { scale: 1.45, ms: 900 });
      await hand.type("We like the plan for the app, but the price is above what we planned for this year. What would a smaller first version cost, and can our old bookings move over? Can we talk on Friday morning, with our CFO?", 6);
      await hand.click("main buttontext=Read it", { then: 1500 });
      await hand.look("main buttontext=Add the task", { scale: 1.4, ms: 1000 });
      await hand.wait(900);
      await hand.click("main buttontext=Add the task", { then: 800 });
      await hand.click("main buttontext=Note it", { then: 900 });
      await hand.look(null, { ms: 900 });
      await hand.wait(1700);
    },
  },
  // From notes to a first draft, which says what it doesn't know.
  proposal: {
    open: at(`/opportunities/${id(400)}/proposals`, "main button"),
    async scene(hand) {
      await hand.wait(300);
      await hand.click("main buttontext=Draft with AI", { then: 900 });
      await hand.look({ x: 1020, y: 430 }, { scale: 1.4, ms: 1000 });
      await hand.move({ x: 1000, y: 560 }, { ms: 900 });
      await hand.wait(2300);
      await hand.look(null, { ms: 800 });
      await hand.click("[role=dialog] buttonhas=Close", { last: true, then: 1300 });
    },
  },
  // What is left of a call: outcome, summary, next step and every word.
  call: {
    view: { width: 1600, height: 1000 },
    open: at("/voice-agents", "main table button"),
    async scene(hand) {
      await hand.wait(300);
      await hand.click("main table tbody buttontext=Open", { then: 700 });
      await hand.look({ x: 1300, y: 330 }, { scale: 1.7, ms: 1000 });
      await hand.move({ x: 1330, y: 520 }, { ms: 900 });
      await hand.wait(1700);
      await hand.scroll(420, 1000);
      await hand.look({ x: 1300, y: 640 }, { scale: 1.7, ms: 900 });
      await hand.wait(2600);
      await hand.look(null, { ms: 900 });
      await hand.wait(700);
    },
  },
  // A script is filled in, not programmed.
  script: {
    open: at(`/voice-agents/${id(41)}`, "main button"),
    async scene(hand) {
      await hand.wait(300);
      await hand.click("main buttontext=Book a meeting", { then: 900 });
      await hand.click("main buttontext=Upbeat", { then: 900 });
      await hand.scroll(330);
      await hand.look({ x: 640, y: 420 }, { scale: 1.3, ms: 800 });
      await hand.click("[aria-label='Talking point 2']", { dx: 0.7, then: 200 });
      await hand.key("End");
      await hand.type(", for a fixed price", 38);
      await hand.look(null, { ms: 800 });
      await hand.click("text=Save", { last: true, then: 1700 });
    },
  },
  // How far it may go on a price.
  prices: {
    open: at(`/voice-agents/${id(41)}?tab=prices`, "[role=switch]"),
    async scene(hand) {
      await hand.wait(300);
      await hand.click("[role=switch]", { then: 600 });
      await hand.click("main buttontext=Add a price", { then: 500 });
      await hand.look({ x: 760, y: 560 }, { scale: 1.3, ms: 800 });
      await hand.click("main labeltext=What it is for", { then: 150 });
      await hand.type("Web app", 45);
      await hand.click("main labeltext=List price", { then: 150 });
      await hand.type("18000", 60);
      await hand.click("main labeltext=Lowest price", { then: 150 });
      await hand.type("15000", 60);
      await hand.look(null, { ms: 700 });
      await hand.scroll(330);
      await hand.click("#may-ask", { then: 150 });
      await hand.type("Half of it up front", 38);
      await hand.click("text=Save", { last: true, then: 1700 });
    },
  },
};

const wanted = process.argv.slice(2);
for (const name of wanted.length ? wanted : Object.keys(scenes)) {
  const made = await film({ name, folder: process.env.OUT ?? "public/clips", view, ...scenes[name] });
  console.log(`${name}: ${made.seconds.toFixed(1)} s, ${made.pictures} pictures, ${Math.round(made.size / 1024)} KB`);
}
