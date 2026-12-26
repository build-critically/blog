# Build Critically

Personal blog built with [Astro](https://astro.build) and [Tailwind CSS](https://tailwindcss.com), deployed to Cloudflare. The look (monospace type, light and dark themes, colours) follows the MIT-licensed [Astro Cactus](https://github.com/chrismwilliams/astro-theme-cactus) theme.

## Commands

Requires Node 24 (`nvm use` picks it up from `.nvmrc`).

| Command                         | What it does                                                          |
| ------------------------------- | --------------------------------------------------------------------- |
| `npm install`                   | Install dependencies                                                  |
| `npm run dev`                   | Dev server at `localhost:4321` for writing (drafts are visible)       |
| `npm run build`                 | Production build to `./dist`                                          |
| `npm run preview`               | Build, then run the site and Worker at `localhost:8787` (sends real email) |
| `npm run check`                 | Type-check the site and the Worker                                    |
| `npm run newsletter -- <slug>`  | Turn a published post into a Resend broadcast (see below)             |
| `npm run deploy`                | Build and deploy to Cloudflare from your machine                      |

## Writing a post

Add a Markdown (`.md`) or MDX (`.mdx`) file to `src/content/blog/`. The file name is the URL:
`src/content/blog/build-vs-buy.md` → `/blog/build-vs-buy`.

```md
---
title: Build vs. buy, revisited
description: One or two sentences. Used on the home page, in RSS and in link previews.
pubDate: 2026-11-12
updatedDate: 2026-12-01 # optional
tags: [architecture, leadership] # optional
cover: ./build-vs-buy/cover.jpg # optional
coverAlt: Two shipping containers on a dock # required with a cover
draft: true # optional; drafts only show in `npm run dev`
---

Post body…
```

`src/content/blog/style-guide.md` is a draft that shows every supported Markdown element. Keep it as a reference or delete it.

Images can sit next to the post (e.g. `src/content/blog/build-vs-buy/diagram.png`) and be referenced with a relative path. Astro optimises them at build time.

**Cover images.** The home page shows the newest post large, then the rest one per row with a thumbnail. `cover` is optional: a post without one gets a generated cover showing its number (and its title on the large version). A landscape image works best; covers are cropped to 16:9 for thumbnails and 16:7 for the featured post, and shown uncropped at the top of the post. The cover is also included in the newsletter email.

## URLs

| Path                 | Page                                           |
| -------------------- | ---------------------------------------------- |
| `/`                  | Intro and all posts                            |
| `/blog/<slug>`       | A post                                         |
| `/blog/tags/<tag>`   | Posts with a tag                               |
| `/newsletter`        | Newsletter signup                              |
| `/contact`           | Contact form                                   |
| `/rss.xml`           | RSS feed                                       |
| `/sitemap-index.xml` | Sitemap                                        |
| `/og/...png`         | Generated social preview images (one per post) |

`/blog` itself isn't a page yet: `public/_redirects` sends it to `/` with a temporary (302) redirect. When the home page needs to show only recent posts, add `src/pages/blog/index.astro`, delete those redirect lines, and limit the list in `src/pages/index.astro`.

To add a page such as `/about`, create `src/pages/about.astro` using `BaseLayout`, then add it to `NAV_LINKS` in `src/consts.ts`.

## Configuration

- `src/consts.ts`: site title, description, home page heading, author and navigation.
- `astro.config.mjs`: `site` must be the production URL (used for canonical links, RSS, sitemap and social images).
- `src/styles/global.css`: Tailwind setup and the colour tokens for light and dark mode. Tailwind classes like `bg-bg`, `text-muted` and `text-accent` use these tokens, so they switch with the theme.
- `src/styles/prose.css`: article typography.
- `src/lib/wordmark.ts`: the pixel logo. The "BC" mark and the wordmark are drawn in the header by `src/components/Mark.astro` and `src/components/Wordmark.astro`; `src/lib/og.ts` puts the wordmark on social images. `public/favicon.svg` is a copy of the mark, so change both together.
- `src/lib/og.ts`: the social preview images.

## Newsletter (Resend)

Signups use double opt-in and need no database:

1. The form posts to `/api/subscribe` (a small Cloudflare Worker, `worker/newsletter.ts`). It checks the email (plus a honeypot field, a per-IP rate limit and, optionally, Cloudflare Turnstile) and emails a signed confirmation link.
2. The link opens `/newsletter/confirm`, where the reader presses **Confirm**. A button rather than the link itself, so email security scanners that open links can't subscribe anyone.
3. `/api/confirm` checks the signature and adds the contact to a Resend segment.

With JavaScript, the form shows messages inline. Without it, the Worker redirects to `/newsletter/check-email`, `/confirmed`, `/expired` or `/error`. Turnstile itself needs JavaScript, so once it's set up, signing up does too, and the form says so.

`npm run preview` uses the real Resend account from `.dev.vars`: signups send real emails (with links to `localhost`) and confirming adds a real contact. To test without sending anything, add `RESEND_API_URL` to `.dev.vars`, pointing to a mock server.

### One-time setup

This setup also covers the contact form.

1. **Domain.** In Resend → Domains, add the sending domain (`news.buildcritically.com` by default; change `NEWSLETTER_FROM` in `wrangler.jsonc` to use another) and add the DNS records it lists in Cloudflare DNS.
2. **Segment.** In Resend → Audience, create a segment (e.g. "Newsletter") and put its ID in `RESEND_SEGMENT_ID` in `wrangler.jsonc`.
3. **API key.** In Resend → API Keys, create a key with full access (it needs to manage contacts).
4. **Worker secrets:**
   ```sh
   npx wrangler secret put RESEND_API_KEY
   npx wrangler secret put SIGNING_SECRET   # paste the output of: openssl rand -base64 32
   npx wrangler secret put CONTACT_TO       # your email address, for contact form messages
   ```
5. **Local files** (both gitignored): copy `.env.example` to `.env` (used by `npm run newsletter`) and `.dev.vars.example` to `.dev.vars` (used by `npm run preview`).
6. **Turnstile (recommended).** In Cloudflare → Turnstile, add a widget for your domain. Put `PUBLIC_TURNSTILE_SITE_KEY=<site key>` in `.env.production` (gitignored; used by `npm run deploy`), or set it as a build variable if Cloudflare builds from GitHub (Worker → Settings → Build → Variables). Then run `npx wrangler secret put TURNSTILE_SECRET_KEY`. Set both or neither: with only the secret, both forms reject every message. `npm run preview` uses Cloudflare's test site key, which always passes; pair it with the test secret in `.dev.vars` (see `.dev.vars.example`).

### Sending a post

1. Publish the post and wait for the deploy, since the email links to it.
2. Run:
   ```sh
   npm run build
   npm run newsletter -- build-vs-buy            # creates a draft broadcast in Resend
   ```
3. Review the draft in Resend → Broadcasts and send it.

Options: `--send` sends immediately instead of creating a draft, `--preview` only writes the email to `.newsletter/<slug>.html` so you can open it in a browser, and `--force` skips the check that the post is live.

The email contains the full post, with absolute links and the same code highlighting as the site. Every email includes Resend's unsubscribe link.

## Contact form

`/contact` sends messages to your inbox through Resend (the same account and domain as the newsletter), from `CONTACT_FROM` in `wrangler.jsonc`, with Reply-To set to the visitor so you can just hit reply. Your address is the `CONTACT_TO` secret, so it never appears in the public repo or the page.

Bots are kept out by `worker/contact.ts`, in four layers:

1. A hidden honeypot field that people never see.
2. A per-IP rate limit (3 messages a minute).
3. A signed form token: the Worker stamps the form with the time when it serves `/contact`, and rejects submissions that didn't load the page, arrive within 3 seconds, or are more than a day old.
4. Cloudflare Turnstile, once it's set up (step 6 above). Most visitors never see it.

Like the newsletter form, it works without JavaScript (redirecting to `/contact/sent` or `/contact/error`) only while Turnstile is off.

## Deploying to Cloudflare

Pages are static files. `wrangler.jsonc` tells Cloudflare to serve `./dist` as static assets, with clean URLs and `404.html` for unknown paths. Only `/api/*`, `/newsletter/confirm` and `/contact` run the Worker.

**Automatic deploys from GitHub (recommended):**

1. Cloudflare dashboard → **Workers & Pages** → **Create** → **Import a repository** → pick `build-critically/blog`. Name the Worker `buildcritically`: it must match `name` in `wrangler.jsonc`, or the build fails.
2. Build command: `npm run build`. Deploy command: `npx wrangler deploy`.
3. Every push to `main` deploys. Preview URLs for other branches need extra setup, because previews don't use the production settings or secrets: see [Worker Previews](https://developers.cloudflare.com/workers/previews/configuration/).
4. Add the custom domain under the Worker's **Settings → Domains & Routes**.

**From your machine:** `npx wrangler login` once, then `npm run deploy`.
