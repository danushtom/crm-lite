// What the whole site shares. Texts of single pages are in src/content and src/pages.
const env = import.meta.env;

export const app = (env.PUBLIC_APP_URL ?? "").replace(/\/$/, "");

export const brand = {
  name: "CRM Lite",
  maker: "Dracara",
  tagline: "AI phone agents and CRM for software agencies",
  description: "AI agents that answer the phone and book meetings, with a CRM that keeps every deal moving.",
  theme: "#1d4fd8",
};

/** Who runs the site, as the legal notice, the footer and the forms show it. */
export const company = {
  name: env.PUBLIC_COMPANY_NAME || "Dracara",
  address: env.PUBLIC_COMPANY_ADDRESS || "",
  city: "Chennai, India",
  email: env.PUBLIC_COMPANY_EMAIL || "hello@dracara.dev",
  site: "https://dracara.dev",
};

/** A line above the menu, for a launch or an event. Leave the text empty for none. */
export const announcement = { text: "", link: "", button: "" };

export const nav = [
  { name: "AI phone agents", href: "/ai-calls" },
  { name: "Features", href: "/features" },
  { name: "Pricing", href: "/pricing" },
  { name: "Compare", href: "/compare" },
  { name: "Blog", href: "/blog" },
];

export const trialDays = 14;
export const trialSeats = 5;
/** Minutes on the phone that the trial includes, and what a minute costs after it, in dollars. */
export const trialMinutes = 30;
export const callMinute = 0.2;
/** What everyone costs who does without AI, on every plan. */
export const basePrice = 9;
/**
 * For a person with AI, a month, in US dollars. `npm run check` compares them with packages/billing, which
 * is what the app itself shows. What people pay is set at the payment provider.
 */
export const plans: { id: string; name: string; price: number; about: string; popular?: boolean; extras: string[] }[] = [
  { id: "starter", name: "Starter", price: 9, about: "The whole pipeline, without AI.", extras: ["Leads, deals and proposals", "Follow-ups and the morning brief", "Google Calendar, both ways", "Leads from your website and ads", "Reports, roles and two-factor sign-in"] },
  { id: "growth", name: "Growth", price: 29, about: "AI for those who write and prepare a lot.", extras: ["Everything in Starter", "Company research and pre-call briefs", "First drafts of proposals", "Notes and next steps from calls", "A nightly look at deals at risk", "Questions to your pipeline"] },
  { id: "scale", name: "Scale", price: 69, about: "Your own AI on the phone, day and night.", popular: true, extras: ["Everything in Growth", "AI agents that answer your calls", "AI agents that ring your leads", "Negotiating, within your limits", "Meetings booked into your calendar", "Your script, tone and documents", "Transcript and notes of every call"] },
];

/**
 * What customers said and who they are. Only real ones, with their permission in writing: made-up
 * reviews are illegal in the EU, the UK and the USA. Nothing shows while the lists are empty.
 */
export const quotes: { text: string; name: string; role: string; company: string }[] = [];
export const logos: { name: string; file: string }[] = [];

export const lead = { url: env.PUBLIC_LEAD_URL ?? "", key: env.PUBLIC_LEAD_KEY ?? "" };
export const newsletter = env.PUBLIC_NEWSLETTER_URL ?? "";
export const plausible = { domain: env.PUBLIC_PLAUSIBLE_DOMAIN ?? "", src: env.PUBLIC_PLAUSIBLE_SRC || "https://plausible.io/js/script.js" };
export const gtm = env.PUBLIC_GTM_ID ?? "";
export const googleVerification = env.PUBLIC_GOOGLE_VERIFICATION ?? "";

/** Links into the application. Without its address they lead to the contact form. */
export const signUp = app ? `${app}/signup` : "/contact";
export const signIn = "/sign-in";
export const legal = (page: string) => (app ? `${app}/legal/${page}` : "/notice");
export const day = (date: Date) => date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
