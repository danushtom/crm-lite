import type { APIContext } from "astro";

export const GET = ({ site }: APIContext) =>
  new Response(`User-agent: *\nDisallow: /lp/\nDisallow: /thanks\n\nSitemap: ${new URL("sitemap-index.xml", site)}\n`);
