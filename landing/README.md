# niamind-landing

The public website for Niamind: the landing page, FAQ, privacy policy and terms.
Plain HTML and CSS built with Vite, so pages load fast and search engines can read them.
It shares the app's colours, fonts and feature marks, but none of its code.

## Run it

```bash
npm install
npm run dev      # http://localhost:5174
npm run build    # writes the site to dist/
npm run preview  # serves dist/ at http://localhost:4174
```

## Where the buttons go

"Join Niamind" opens `$VITE_APP_URL/auth/signup` and "Sign in" opens `$VITE_APP_URL/auth/login`.

- While developing they point at the web app's dev server, `http://localhost:5173`.
- In a build they point at `https://app.niamind.com`.
- To use another address, create `.env.local` with `VITE_APP_URL=...` (see `.env.example`), or change the default in `vite.config.ts`.

## Pages

| File | What it is |
| --- | --- |
| `index.html` | The landing page |
| `faq.html` | Questions, grouped by topic. Marked up as FAQ data, which AI search and other engines read; Google no longer shows FAQ rich results for most sites |
| `404.html` | Page not found (most static hosts serve it automatically) |
| `privacy.html` | Privacy policy |
| `terms.html` | Terms and conditions |
| `src/partials/` | The shared `<head>` tags, header and footer, written once and added to every page at build time |
| `public/` | Icons, the link-preview image (`og.png`), `robots.txt`, `sitemap.xml`, `site.webmanifest`, `llms.txt` |
| `src/styles.css` | All styles. Colour names match the app, including the four feature marks |

## Before launch

- Have a Ugandan lawyer review `privacy.html` and `terms.html`, and add the registered company name and address if you have one.
- Keep the FAQ and `llms.txt` in step with the app when features change (post times, stamps, space limits).
- Update `<lastmod>` in `public/sitemap.xml` when a page changes.
- Add the site to Google Search Console and Bing Webmaster Tools, and submit `https://niamind.com/sitemap.xml`.

## Deploying

`dist/` is a static site. Any static host works (Cloudflare Pages, Netlify, Vercel, GitHub Pages).
Point `niamind.com` at it, and make sure `/faq.html`, `/privacy.html` and `/terms.html` are served as they are.
