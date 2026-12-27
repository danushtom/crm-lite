import rss from "@astrojs/rss";
import type { APIContext } from "astro";
import { brand } from "../settings";
import { PAGES, posts } from "../pages";

export const GET = async (context: APIContext) =>
  rss({
    title: `${brand.name} blog`,
    description: PAGES["/blog"].description,
    site: context.site!,
    items: (await posts()).map((p) => ({ title: p.data.title, description: p.data.description, pubDate: p.data.date, link: `/blog/${p.id}` })),
  });
