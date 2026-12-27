// Everything the pages do in the browser. Nothing is stored on the visitor's device, except the
// answer to the consent question once they gave one.

type Tracked = Window & {
  plausible?: (name: string, options?: { props?: Record<string, string> }) => void;
  dataLayer?: unknown[];
};
const page = window as Tracked;

/** Tells the visitor counters about something that matters, such as a click on "Start free". */
export function track(name: string, props: Record<string, string> = {}) {
  page.plausible?.(name, { props });
  page.dataLayer?.push({ event: name, ...props });
}

document.addEventListener("click", (event) => {
  const link = (event.target as Element).closest<HTMLElement>("[data-event]");
  if (link) track(link.dataset.event!, { where: link.dataset.where ?? location.pathname });
});

// Where a visitor came from travels along in the links instead of in a cookie.
const UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];
const here = new URLSearchParams(location.search);
export const campaign = Object.fromEntries(UTM.flatMap((key) => (here.get(key) ? [[key, here.get(key)!]] : [])));
if (Object.keys(campaign).length) {
  const app = document.documentElement.dataset.app;
  for (const link of document.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin && !(app && url.href.startsWith(app))) continue;
    for (const [key, value] of Object.entries(campaign)) if (!url.searchParams.has(key)) url.searchParams.set(key, value);
    link.href = url.href;
  }
}

// The menu on small screens.
const menu = document.querySelector<HTMLButtonElement>("[data-menu]");
menu?.addEventListener("click", () => {
  const open = menu.getAttribute("aria-expanded") !== "true";
  menu.setAttribute("aria-expanded", String(open));
  document.body.classList.toggle("menu-open", open);
});
// The menu closes while the next page comes.
document.getElementById("menu")?.addEventListener("click", (event) => {
  if ((event.target as Element).closest("a") && menu?.getAttribute("aria-expanded") === "true") menu.click();
});
addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menu?.getAttribute("aria-expanded") === "true") { menu.click(); menu.focus(); }
});

// Films play while they can be seen, and stop for good when somebody presses the button. People
// who asked their device for less motion, or to save data, start them by hand.
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches || (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
const seen = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    const video = target.querySelector("video")!;
    if (!isIntersecting) video.pause();
    else if ((target as HTMLElement).dataset.film !== "stopped") video.play().catch(() => {});
  }
}, { threshold: 0.35 });
for (const frame of document.querySelectorAll<HTMLElement>("[data-film]")) {
  const video = frame.querySelector("video")!;
  const button = frame.querySelector<HTMLButtonElement>("[data-play]")!;
  video.controls = false;
  button.hidden = false;
  const show = () => {
    button.setAttribute("aria-label", video.paused ? "Play the film" : "Stop the film");
    frame.classList.toggle("paused", video.paused);
  };
  video.addEventListener("play", show);
  video.addEventListener("pause", show);
  button.addEventListener("click", () => {
    frame.dataset.film = video.paused ? "" : "stopped";
    if (video.paused) video.play().catch(() => {});
    else video.pause();
  });
  if (calm) frame.dataset.film = "stopped";
  show();
  seen.observe(frame);
}

// Forms.
for (const form of document.querySelectorAll<HTMLFormElement>("form[data-lead]")) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const note = form.querySelector<HTMLElement>("[data-note]")!;
    const button = form.querySelector<HTMLButtonElement>("button[type=submit]")!;
    const field = (name: string) => String(new FormData(form).get(name) ?? "").trim();
    // People don't see this field. Programs that fill in every field do.
    if (field("leave_empty")) { location.href = "/thanks"; return; }
    const about = [field("topic") && `About: ${field("topic")}`, field("size") && `Team: ${field("size")}`, field("message")].filter(Boolean).join("\n");
    const label = button.textContent;
    button.disabled = true;
    button.textContent = "Sending…";
    note.hidden = true;
    try {
      const response = await fetch(form.dataset.lead!, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Capture-Key": form.dataset.key ?? "" },
        body: JSON.stringify({
          full_name: field("name"),
          email: field("email"),
          company_name: field("company"),
          role: field("role") || null,
          message: about.slice(0, 2000) || null,
          ...campaign,
          landing_page_url: location.href.slice(0, 2000),
          referrer_url: document.referrer.slice(0, 2000) || null,
        }),
      });
      if (!response.ok) throw new Error(String(response.status));
      track("Lead", { form: form.dataset.form ?? "contact" });
      location.href = "/thanks";
    } catch {
      note.textContent = form.dataset.failed!;
      note.hidden = false;
      button.disabled = false;
      button.textContent = label;
    }
  });
}

// Consent. Google Tag Manager is loaded only after a yes, and never asked for again after a no.
const bar = document.querySelector<HTMLElement>("[data-consent]");
if (bar) {
  const load = () => {
    page.dataLayer = [{ "gtm.start": Date.now(), event: "gtm.js" }];
    const script = document.createElement("script");
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtm.js?id=${bar.dataset.consent}`;
    document.head.append(script);
  };
  const answer = localStorage.getItem("consent");
  // A page that is only being made ready, because somebody points at a link, is not a visit yet.
  if (answer === "yes") {
    if ((document as Document & { prerendering?: boolean }).prerendering) document.addEventListener("prerenderingchange", load, { once: true });
    else load();
  }
  bar.hidden = answer !== null;
  bar.addEventListener("click", (event) => {
    const choice = (event.target as HTMLElement).dataset.choice;
    if (!choice) return;
    localStorage.setItem("consent", choice);
    bar.hidden = true;
    if (choice === "yes") load();
  });
  document.querySelector("[data-consent-again]")?.addEventListener("click", () => {
    localStorage.removeItem("consent");
    location.reload();
  });
}
