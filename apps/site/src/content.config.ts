import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const from = (folder: string) => glob({ pattern: "**/[^_]*.md", base: `./src/content/${folder}` });
const faq = z.array(z.object({ q: z.string(), a: z.string() })).default([]);
/** Search engines cut titles after about 60 characters and descriptions after about 160. */
const seo = { title: z.string().max(65), description: z.string().min(50).max(165) };

const features = defineCollection({
  loader: from("features"),
  schema: ({ image }) => z.object({
    ...seo,
    name: z.string(),
    order: z.number(),
    headline: z.string(),
    lead: z.string(),
    shot: image(),
    alt: z.string(),
    /** Name of a film in public/clips that takes the place of the picture. */
    clip: z.string().optional(),
    note: z.string().optional(),
    points: z.array(z.object({ title: z.string(), text: z.string() })),
    faq,
  }),
});

const compare = defineCollection({
  loader: from("compare"),
  schema: z.object({
    ...seo,
    name: z.string(),
    order: z.number(),
    headline: z.string(),
    lead: z.string(),
    /** The day the facts were last looked up. Look again at least every quarter. */
    checked: z.coerce.date(),
    rows: z.array(z.object({ topic: z.string(), us: z.string(), them: z.string() })),
    chooseUs: z.array(z.string()),
    chooseThem: z.array(z.string()),
    sources: z.array(z.object({ name: z.string(), url: z.url() })),
    trademark: z.string().default(""),
    faq,
  }),
});

const blog = defineCollection({
  loader: from("blog"),
  schema: z.object({
    ...seo,
    date: z.coerce.date(),
    updated: z.coerce.date().optional(),
    topic: z.string(),
    author: z.string().optional(),
    draft: z.boolean().default(false),
  }),
});

const changelog = defineCollection({
  loader: from("changelog"),
  schema: z.object({ title: z.string(), date: z.coerce.date() }),
});

/** Pages for ads: one message, one form, no menu. The file name is the address, /lp/<name>. */
const campaigns = defineCollection({
  loader: from("campaigns"),
  schema: ({ image }) => z.object({
    ...seo,
    headline: z.string(),
    lead: z.string(),
    points: z.array(z.string()),
    shot: image(),
    alt: z.string(),
    clip: z.string().optional(),
    topic: z.string(),
    button: z.string().default("Ask for a demo"),
  }),
});

export const collections = { features, compare, blog, changelog, campaigns };
