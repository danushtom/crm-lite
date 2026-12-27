# Marketing guide for CRM Lite

Everything you need to run this site and speak about the product, without a developer.

## Who it is for, and what we say

**For** founders and sales leads of agencies with 3 to 40 people, who sell software projects of
$10,000 and more, over weeks or months.

**Their problem:** they miss calls while they work, and deals go quiet without anybody noticing.

**Our promise:** your AI picks up, books the meeting, and the CRM keeps the deal moving after that.

| Message | Why people can believe it |
|---|---|
| **Your AI on the phone, day and night** (always first) | Answers, rings leads back, qualifies, books meetings, writes the notes |
| Nobody waits for you without you knowing | Overdue, today and upcoming, a morning brief, a warning after 14 days without contact |
| Proposals in order | Numbered versions, each with its value, file and answer |
| Prepared in minutes | Research with sources, briefs before calls, first drafts |
| Good manners are built in | Introduces itself, rings at a good hour, respects a no. Say it in one calm line, never as a warning |

**We say** deal, client, handover, quiet. **We don't say** revolutionary, seamless, 10x, AI-powered.
**We never claim** that CRM Lite reads emails or WhatsApp, has own stages, or makes AI calls legal
everywhere. It doesn't.

## Before the launch

- [ ] Fill in `.env` (see `.env.example`): address, company, form, and visitor counting if you want it.
- [ ] `npm run build`, then `npm run check`. It lists everything that is still missing.
- [ ] Let a lawyer read `/notice`, `/ai-calls`, the comparison pages, and the texts in the app.
- [ ] Look the name up in the trademark registers of the countries you sell to.
- [ ] Decide whether you can keep these promises, or change the text:
      a demo of half an hour by video (`contact.astro`), setting up a sample agent (`ai-calls.astro`),
      answering security questions (`security.astro`), and not suing careful testers (`security.astro`).
- [ ] Set the same prices at Dodo Payments. What people pay is decided there, not here.
- [ ] Look at what a minute of calls really costs you after the first month. It should be about 8 to
      13 cents (phone service, listening, thinking, speaking), and customers pay 20. The trial
      gives away 30 minutes, so up to $4 for each new workspace.
- [ ] Register the site at [Google Search Console](https://search.google.com/search-console) and
      [Bing Webmaster Tools](https://www.bing.com/webmasters), and hand in `/sitemap-index.xml`.

## Connect the form

The form puts leads straight into your own CRM Lite, with the campaign they came from:

1. In the app, open Settings, **Lead capture keys**, and make one called "Website".
2. Set `PUBLIC_LEAD_URL=https://<your api>/api/v1/lead-capture` and `PUBLIC_LEAD_KEY=<the key>`.
3. Add the address of this site to `CORS_ORIGINS` of the API.

The key can be read in the page, as with every form of this kind. It can only add leads, never read
any. If someone abuses it, revoke it in the app and make a new one.

## Change something

| What | Where |
|---|---|
| A feature, a comparison, a post, a campaign page | `src/content`, one text file each. Copy one that is there |
| Prices, menu, announcement, quotes, logos | `src/settings.ts` |
| Start page and other single pages | `src/pages` |
| Titles and descriptions for search engines | At the top of each content file, or in `src/pages.ts` |

A post with `draft: true` shows only in the preview on your own computer. Pictures for sharing are drawn by
themselves from the headline. **Quotes must be real,** with written permission.

## Ready to use

### Search ads

Headlines, up to 30 characters:

- `CRM for Software Agencies`
- `Your Deals Have Gone Quiet`
- `Never Miss a Call Again`
- `From $9 per Person a Month`
- `14 Days Free, No Card Needed`
- `AI That Answers Your Phone`

Descriptions, up to 90 characters:

- `Keep long project deals moving, from the first hello to the handover. Try it for free.`
- `AI agents answer your calls, ring leads back and book meetings. With a CRM for agencies.`

Send them to `/lp/quiet-deals` or `/lp/ai-receptionist`.

### Posts

**1.** Most lost deals never said no. They said nothing. You send version 2, they go quiet, you get
busy, and three weeks later someone else has the project. CRM Lite does one thing well: it notices
silence. After 14 days without contact, the deal comes back to the top of the list.

**2.** It is half past six. A new client calls. You are on the train. Your AI agent picks up, finds out
that they need a booking system by spring, and books a call for Thursday at ten. When you open your
laptop, the notes are there. That is CRM Lite.

**3.** Six lines to write down after a first call: what hurts, in their words. What happens if they do
nothing. The budget, or the closest thing to it. Who decides, and who can stop it. When it has to be
ready, and why. What happens next, with a day. The template is on our blog.

### Emails after a sign-up

**Day 0, subject "Your first ten deals":** Bring in the deals you are working on now, not your whole
history. Ten are enough. Give each one a next step with a date. Tomorrow morning you will see why.

**Day 3, subject "Which one has gone quiet?":** Open Follow-ups and look at the overdue pile. Pick the
largest deal in it and write to them today. If you don't know what to say, we have five messages:
<link to why-deals-go-quiet>

**Day 10, subject "Four days left":** Your trial ends on <date>. Nothing is charged, as we don't have
your card. If CRM Lite has reminded you of one deal that you would have forgotten, it has paid for
itself. If it hasn't, tell us what was missing. We read every answer.

Emails like these need a sender address, a way to stop them, and in many countries an agreement.

## The first eight weeks

| Week | Do |
|---|---|
| 1 | Show it to ten agencies you know. Watch them use it, and say nothing |
| 2 | Fix what they stumbled over. Ask two of them for a quote |
| 3 | Publish the site. Post 1 |
| 4 | "Why good deals go quiet" to your own contacts, one by one. Post 3 |
| 5 | Search ads with a small budget, only for "CRM for agencies" and the like |
| 6 | Post 2, and talk about AI calls in one podcast or community |
| 7 | List it in app directories with the texts from `/press` |
| 8 | Compare what each source brought: clients, not clicks |

## Campaign links

Put these at the end of every link you pay for or post. The site carries them along to the form
and to the sign-up, without a cookie.

`?utm_source=linkedin&utm_medium=paid&utm_campaign=2027-01-launch&utm_content=video-a`

| Part | What goes there | Examples |
|---|---|---|
| `utm_source` | Where the link stands | google, linkedin, newsletter, partner-acme |
| `utm_medium` | What kind of link | paid, social, email, referral |
| `utm_campaign` | Year, month, name | 2027-01-launch |
| `utm_content` | Which version | video-a, headline-2 |

Small letters and hyphens only, or the reports split one campaign into three.

## What is counted

| Event | When |
|---|---|
| `Start` | Somebody presses a sign-up button. `where` says which one |
| `Demo` | Somebody presses a demo button |
| `SignIn` | A customer goes on to the app |
| `Lead` | A form was sent. This is the one to optimise ads for |
| `Announcement` | The line above the menu was pressed |

They go to Plausible, and to Google Tag Manager for people who agreed to cookies. In Plausible, add
them under Goals. In Tag Manager, use a trigger of the type "Custom event" with the same name.

## Look after it

- **Every month:** read what people typed into the form. Their words belong in the headlines.
- **Every quarter:** look up the facts on the comparison pages again, and change `checked`. A wrong
  price of a competitor can end in a warning letter.
- **Before every launch:** `npm run build`, then `npm run check`.
