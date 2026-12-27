# Website for CRM Lite

The public website: features, prices, comparisons, blog, forms. An app of its own, built with
[Astro](https://astro.build) into plain files that any web host can deliver. The product itself is in
`apps/web`.

Needs Node.js 22.23 or newer.

```bash
pnpm --filter site dev      # http://localhost:4500, changes show at once
pnpm --filter site build    # writes dist/
pnpm --filter site check    # after a build: dead links, missing texts, prices, what is still open
```

Settings are in `.env`; [`.env.example`](.env.example) explains each one.

**To publish,** give the content of `dist/` to a host such as Cloudflare Pages, Netlify or your own
web server. Build command `pnpm --filter site build`, folder `apps/site/dist`. The host should answer
`/pricing` with `pricing.html`, and show `404.html` for unknown addresses. Both services do so by
themselves. For Caddy: `try_files {path} {path}.html`.

[MARKETING.md](MARKETING.md) is for the people who write and advertise.
