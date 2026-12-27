// A short guide to the site for AI assistants that answer questions about the product.
import type { APIContext } from "astro";
import { getCollection } from "astro:content";
import { brand } from "../settings";
import { PAGES, inOrder, posts } from "../pages";

export const GET = async ({ site }: APIContext) => {
  const line = (path: string, name: string, about: string) => `- [${name}](${new URL(path, site)}): ${about}`;
  const list = ["/pricing", "/ai-calls", "/security", "/changelog", "/contact"].map((p) => line(p, PAGES[p].title, PAGES[p].description));
  const features = inOrder(await getCollection("features")).map((f) => line(`/features/${f.id}`, f.data.name, f.data.description));
  const compare = inOrder(await getCollection("compare")).map((c) => line(`/compare/${c.id}`, c.data.title, c.data.description));
  const blog = (await posts()).map((p) => line(`/blog/${p.id}`, p.data.title, p.data.description));
  return new Response(`# ${brand.name}\n\n> ${brand.description}\n\n## Product\n\n${[...features, ...list].join("\n")}\n\n## Comparisons\n\n${compare.join("\n")}\n\n## Blog\n\n${blog.join("\n")}\n`);
};
