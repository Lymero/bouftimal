# Development

How to run, test and build Bouftimal, and how to refresh the game data after a patch.

## Requirements

- [Node.js](https://nodejs.org) **22.17 or newer** (`node -v` to check)
- npm (comes with Node)

## Run it

```bash
git clone https://github.com/Lymero/bouftimal.git
cd bouftimal
npm install
npm run dev
```

Then open <http://localhost:5173>.

The item data is committed, so this works without downloading anything else (to refresh it after
a patch, see [below](#refreshing-the-game-data)).

## Commands

**Everyday**

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server with hot reload on <http://localhost:5173> |
| `npm test` | Unit and regression tests (run by CI on every push; see [below](#tests)) |
| `npm run check` | Type-checks the Svelte and TypeScript code |
| `npm run e2e` | End-to-end tests in a real browser with Playwright (`e2e/`) |
| `npm run lint` | Prettier and ESLint checks (`npm run format` fixes the formatting) |

**Build**

| Command | What it does |
| --- | --- |
| `npm run build` | Production build into `build/` (plain static files, see [Deploy](#deploy)) |
| `npm run preview` | Serves the production build on <http://localhost:4173> |

## Refreshing the game data

The item data (`static/data/game.json`) is committed. After a game patch:

```mermaid
flowchart LR
    API[(DofusDB)] -->|npm run fetch-data<br/>a few seconds| GJ["static/data/game.json<br/>items, sets, spells, classes"]
    GJ -->|npm run fetch-icons| IC["static/icons/*.webp<br/>item, spell, class pictures"]
```

| Command | What it does |
| --- | --- |
| `npm run fetch-data` | Downloads items, sets, spells and classes from [DofusDB](https://dofusdb.fr) into `static/data/game.json` (a few seconds) |
| `npm run fetch-icons` | Downloads the pictures `game.json` uses, and the Dracorunes', into `static/icons/` as small WebP files. Run it after `fetch-data` |

Options:

- `npm run fetch-data -- --out other.json` writes the data somewhere else.
- `npm run fetch-icons` only downloads new pictures; `--force` redoes all, `--prune` deletes
  unused ones.
- The `DOFUSDB_API` environment variable points either script at another DofusDB mirror.

## No third-party requests

The site loads nothing from other sites: data, pictures, fonts and the solver are all served with
the page. A Content-Security-Policy (in `vite.config.ts`) only allows the page's own origin.

## Deploy

- The site is plain static files in `build/`, hosted on Cloudflare and served from the domain's
  root (`/`).
- Connect the GitHub repository in the Cloudflare dashboard, and every push to `main` deploys.

| Setting | Workers (recommended) | Pages |
| --- | --- | --- |
| Build command | `npm run build` | `npm run build` |
| Deploy command | `npx wrangler deploy` (reads `wrangler.jsonc`) | none |
| Output directory | `build` (set in `wrangler.jsonc`) | `build` |
| Node.js | 22, from `.nvmrc` | 22, from `.nvmrc` |

**Caching**: `static/_headers` ends up in `build/` and sets it.

| Files | Cached for |
| --- | --- |
| Hashed scripts and styles | a year |
| Pictures | a month |
| `game.json` | checked again on every visit |

The data's URL also carries a hash of its content (`data/game.json?v=…`, worked out in
`vite.config.ts`), so a refreshed `game.json` is never served from an old cache.

**Sub-folder**: to serve the site from a sub-folder instead (GitHub Pages: `/bouftimal/`), build
with `BASE_PATH=/bouftimal npm run build`.

## Search engines and link previews

The site is at <https://bouftimal.org>.

| Page | Language |
| --- | --- |
| `/` | Saved choice, then the link's, then the browser's, then French (hreflang `x-default`); always French for search engine robots, which run the app with an English browser |
| `/fr`, `/en`, `/es`, `/pt` | Always that one; picking a language in the menu goes to its page |

- The app renders in the browser only, so `src/hooks.server.ts` writes each page's title,
  description, canonical URL, hreflang links, Open Graph / Twitter tags and JSON-LD into the
  prerendered HTML (`src/lib/seo.ts`, texts under `seo*` in `src/lib/i18n/`). It also adds a
  short text about the site, for crawlers that don't run scripts; the app removes it when it
  starts, and it only fades in if the start is slow. The app keeps the page's `lang` and
  description in step with the language shown, and its footer shows the description, so a
  search engine that runs the app finds a readable sentence to put under the title instead of
  writing its snippet from the form's labels.
- `static/robots.txt` and `static/sitemap.xml` list the five pages. Add a page there if one is
  added.
- `npx tsx scripts/site-images.ts` draws the link preview cards (`static/og/*.png`, 1200×630,
  one per language, with the subtitle) and the manifest icons. Run it after the mark or the
  subtitle changes (`CHROMIUM_PATH=…` for a Chromium Playwright didn't install).
- Once per domain, by hand: add the site to Google Search Console and Bing Webmaster Tools,
  and submit `https://bouftimal.org/sitemap.xml`; have `www.bouftimal.org` redirect to
  `bouftimal.org` (a Cloudflare redirect rule) so it isn't indexed twice.

## Tests

`npm test` runs the unit and regression tests: formulas, Dracorune rules, set bonuses, data
parsing, solver vs brute force, and real-data damage and solver benchmarks with pinned scores.

Besides the unit tests on hand-made items, two test files run on the **real data**, so a change
that moves results fails the build instead of going unnoticed:

| File | What it pins |
| --- | --- |
| `src/lib/core/realdata.test.ts` | Damage of real spells worked out by hand (crits, multipliers, target resistances); Dracorunes and exos on real items; the exact evaluation of the best known build of each benchmark query |
| `src/lib/core/benchmarks.test.ts` | The benchmark queries of `scripts/bench.ts` (Huppermage and Eniripsa, with and without Dracorunes, a crit build, a stats-only build, two against a resistant target), solved on a small pool of real items. Each must find its pinned score again (±0.2 %) |

**When a change is meant to move a result** (a formula fix, a data refresh after a patch):

1. Check the new value.
2. Update the pin in `src/lib/core/test-realdata.ts`.
3. `npx vitest run -u` updates the inline snapshots.

## Solver benchmark

To measure search quality the way the browser runs it, see [the benchmark section of search.md](search.md#benchmark).

[← Back to the README](../README.md)
