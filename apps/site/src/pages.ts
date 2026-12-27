import { getCollection } from "astro:content";

/** Title and description of every page that is not written in src/content. */
export const PAGES: Record<string, { title: string; description: string }> = {
  "/": { title: "CRM Lite: AI phone agents and CRM for agencies", description: "AI agents that answer your calls, ring leads back and book meetings, with a CRM that keeps every deal moving. Made for software agencies." },
  "/features": { title: "Features", description: "What CRM Lite does for an agency: AI phone agents, one pipeline, follow-ups that don't slip, proposals, AI research and reports." },
  "/ai-calls": { title: "AI phone agents", description: "AI agents that answer your calls day and night, ring leads back, qualify them and book meetings. See what they do, and how a call goes." },
  "/pricing": { title: "Pricing", description: "From $9 per person and month. Try everything for 14 days with up to five people, without a card. Work out what your team would pay." },
  "/compare": { title: "How CRM Lite compares", description: "CRM Lite next to HubSpot Sales Hub and to the spreadsheet you use today. Facts with sources, and an honest word on when not to choose us." },
  "/security": { title: "Security", description: "How CRM Lite keeps workspaces apart, signs people in, limits what AI can see and deletes data for good. For whoever has to approve it." },
  "/blog": { title: "Blog", description: "Notes on selling software projects: first calls, proposals, follow-ups and putting AI on the phone." },
  "/changelog": { title: "What's new", description: "Every change to CRM Lite worth knowing about, newest first." },
  "/sign-in": { title: "Sign in", description: "Go to your workspace in CRM Lite, set a new password, or get help when you can't get in." },
  "/contact": { title: "Ask for a demo", description: "See CRM Lite with a pipeline like yours in it, or ask about moving over, AI calls and prices. We answer by email." },
  "/thanks": { title: "Thank you", description: "Your message has arrived. We will answer by email as soon as we can. Here is something to read until then." },
  "/press": { title: "Press and brand", description: "Logo, colours, screenshots and short texts about CRM Lite, ready to use in articles, talks and app directories." },
  "/notice": { title: "Legal notice and privacy", description: "Who runs this website, what it knows about you when you visit or write to us, and what you can ask of us." },
  "/404": { title: "Page not found", description: "There is no page at this address. It may have moved, or the link has a typing mistake in it." },
};

/** Posts, newest first. Drafts show only in the preview on one's own computer. */
export const posts = async () =>
  (await getCollection("blog", ({ data }) => import.meta.env.DEV || !data.draft))
    .sort((a, b) => +b.data.date - +a.data.date);

export const inOrder = <T extends { data: { order: number } }>(list: T[]) => list.sort((a, b) => a.data.order - b.data.order);

/** Every address with its title, for the pictures that show when somebody shares a link. */
export async function allTitles() {
  const of = async (name: "features" | "compare" | "campaigns", base: string) =>
    (await getCollection(name)).map((e) => [`${base}/${e.id}`, e.data.headline] as const);
  return new Map<string, string>([
    ...Object.entries(PAGES).map(([path, p]) => [path, path === "/" ? "Your AI picks up. You win the project" : p.title] as const),
    ...(await of("features", "/features")),
    ...(await of("compare", "/compare")),
    ...(await of("campaigns", "/lp")),
    ...(await posts()).map((p) => [`/blog/${p.id}`, p.data.title] as const),
  ]);
}
export const pictureOf = (path: string) => `/og${path === "/" ? "/home" : path}.png`;
