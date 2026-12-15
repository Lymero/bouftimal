# Development

How to run, test and build DoSolver, and how to refresh the game data after a patch.

## Requirements

- [Node.js](https://nodejs.org) **22.17 or newer** (`node -v` to check)
- npm (comes with Node)

## Run it

```bash
git clone https://github.com/Lymero/dosolver.git
cd dosolver
npm install
npm run dev
```

Then open <http://localhost:5173>.

The item data (`static/data/game.json`) is committed, so this works without downloading
anything else. To refresh it after a patch, run `npm run fetch-data`, then `npm run fetch-icons`.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server with hot reload on <http://localhost:5173> |
| `npm test` | Unit and regression tests (formulas, Dracorune rules, set bonuses, data parsing, solver vs brute force, real-data damage and solver benchmarks with pinned scores; run by CI on every push) |
| `npm run fetch-data` | Downloads items, sets, spells and classes from [DofusDB](https://dofusdb.fr) into `static/data/game.json` (a few seconds) |
| `npm run fetch-icons` | Downloads the item, spell and class pictures `game.json` uses into `static/icons/` as small WebP files (only new ones; `--force` redoes all, `--prune` deletes unused ones). Run it after `fetch-data` |
| `npm run build` | Production build into `build/` (plain static files, see [Deploy](#deploy)) |
| `npm run preview` | Serves the production build on <http://localhost:4173> |
| `npm run check` | Type-checks the Svelte and TypeScript code |
| `npm run e2e` | End-to-end tests in a real browser with Playwright (`e2e/`) |
| `npm run lint` | Prettier and ESLint checks (`npm run format` fixes the formatting) |

`npm run fetch-data -- --out other.json` writes the data somewhere else, and the
`DOFUSDB_API` environment variable points either script at another DofusDB mirror.

The site loads nothing from other sites: data, pictures, fonts and the solver are all served
with the page, and a Content-Security-Policy (in `vite.config.ts`) only allows the page's own
origin.

## Deploy

The site is plain static files in `build/`, hosted on Cloudflare and served from the domain's
root (`/`). Connect the GitHub repository in the Cloudflare dashboard, and every push to `main`
deploys.

| Setting | Workers (recommended) | Pages |
| --- | --- | --- |
| Build command | `npm run build` | `npm run build` |
| Deploy command | `npx wrangler deploy` (reads `wrangler.jsonc`) | none |
| Output directory | `build` (set in `wrangler.jsonc`) | `build` |
| Node.js | 22, from `.nvmrc` | 22, from `.nvmrc` |

`static/_headers` ends up in `build/` and sets the caching: hashed scripts and styles a year,
pictures a month, and `game.json` checked again on every visit. The data's URL also carries a
hash of its content (`data/game.json?v=…`, worked out in `vite.config.ts`), so a refreshed
`game.json` is never served from an old cache.

To serve the site from a sub-folder instead (GitHub Pages: `/dosolver/`), build with
`BASE_PATH=/dosolver npm run build`.

## Regression tests

Besides the unit tests on hand-made items, two test files run on the real data, so a change that
moves results fails the build instead of going unnoticed:

- `src/lib/core/realdata.test.ts`: damage of real spells worked out by hand (crits, multipliers,
  target resistances), Dracorunes and exos on real items, and the exact evaluation of the best
  known build of each benchmark query, pinned.
- `src/lib/core/benchmarks.test.ts`: the benchmark queries of `scripts/bench.ts` (Huppermage and
  Eniripsa, with and without Dracorunes, a crit build, a stats-only build, two against a resistant
  target) solved on a small pool of real items; each must find its pinned score again (±0.2 %).

When a change is meant to move a result (a formula fix, a data refresh after a patch), check the
new value and update the pin in `src/lib/core/test-realdata.ts`; `npx vitest run -u` updates the
inline snapshots.

## Solver benchmark

To measure search quality the way the browser runs it, see [the benchmark section of search.md](search.md#benchmark).

[← Back to the README](../README.md)
