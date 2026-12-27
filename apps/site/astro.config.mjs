import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";

try {
  process.loadEnvFile();
} catch {
  // No .env file: the settings come from the hosting service, or are not there yet.
}

export default defineConfig({
  site: process.env.SITE_URL || "https://example.com",
  trailingSlash: "never",
  build: { format: "file" },
  server: { port: 4500 },
  devToolbar: { enabled: false },
  // The next page is made ready while somebody points at its link, so that it opens at once.
  prefetch: { prefetchAll: true },
  experimental: { clientPrerender: true },
  // Pages that people should only reach through a form or an ad stay out of search engines.
  integrations: [sitemap({ filter: (page) => !/\/(thanks|lp)(\/|$)/.test(new URL(page).pathname) })],
});
