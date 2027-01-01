# Architecture

**In short**

- A static SvelteKit site: no server, everything runs in the browser.
- The solver is plain TypeScript in `src/lib/core/` (no UI, unit-tested), run in a Web Worker.
- Each build search is an **integer program** solved by [HiGHS](https://highs.dev), compiled to
  WebAssembly.
- Each HiGHS solve runs in a worker of its own, so it can be stopped when it overruns.

## How the data flows

```mermaid
flowchart TD
    subgraph Offline["Once per game patch"]
        direction LR
        API[(DofusDB API)] -->|fetch-data + normalize| GJ["static/data/game.json"]
        API -->|fetch-icons| IC["static/icons/*.webp"]
    end
    subgraph Page["In the browser"]
        Form[Form<br/>+page.svelte] -->|query| SW[solver.worker]
        SW --> Prep["prepare<br/>(candidates)"]
        Prep --> Model["model<br/>(integer program)"]
        Model --> LP["lp workers<br/>(HiGHS)"]
        LP --> Eval["evaluate<br/>(exact score)"]
        Eval -->|progress, best build| Res[Results<br/>ResultsPanel]
    end
    GJ --> Form
```

The data flows one way: query → `prepare` → `model` → HiGHS → `evaluate` → results. How the
search loops over these steps is in [search.md](search.md).

## What the model covers

All of these are constraints of the integer program:

- slots, unique rings and Dofus
- set bonuses
- item conditions (`CA>100`, `CP<12`, trophies' "Bonus de panoplies < 2", …)
- two-handed weapons
- characteristic points
- locked and excluded items, one by one or by type (all Dofus, all trophies…)

## The model

| Part | How it is modelled |
| --- | --- |
| Items | Every item, and every legal Dracorune variant of it, is a 0/1 variable (0..2 for rings that are not part of a set, since you can wear two of them) |
| Set bonuses | One binary per "k items of this set worn" (Dofus set bonuses are per threshold, not cumulative) |
| Stats | A linear sum of the items, plus the naked character, scrolls and characteristic points (bought in 1/2/3/4-point tiers), plus what characteristics add (below) |
| Vitalité | The model has the characteristic. The results show it with the character's own life added (55 + 5 per level after 1, 1050 at level 200), as the game does, and a "Vitalité ≥ X" target is on that shown value (`prepare.ts` takes the base life off for the model). Item conditions (`CV>1999`) check the characteristic |
| Item conditions | Big-M constraints that only apply when the item is worn |
| "Bonus de panoplies < 2" | Counts n − 1 per set worn with n ≥ 2 items, so a trophy with it allows at most one set of 2 items |
| Spell damage per hit | `base × (100 + carac + puissance) / 100 + dommages + dommages élément (+ dommages critiques)`, linear in item stats |
| Crit chance | It multiplies damage, so the solver runs once per crit level (base, 25 %, 50 %, 75 %, 100 %) with "Critique ≥ level" as a constraint, and keeps the best |
| `% dommages sorts` (spells), `% dommages d'armes` (weapon hits), `% distance / mêlée`, `% dommages finaux` (item passives) | Linearized around the previous solution, then re-solved. Poisons get the first and the last, not distance / mêlée; life-based lines only the last (see [limits.md](limits.md)) |
| Final score | Every final build is re-scored with the exact formula, with the in-game rounding |

What characteristics add (totals checked against DofusBook; floors modelled exactly with one
integer each):

| Characteristic | Adds |
| --- | --- |
| Agilité | Tacle and Fuite, +1 per 10 |
| Sagesse | Esquive and Retrait PA/PM, +1 per 10 |
| Chance | Prospection, +1 per 10 |
| Force | Pods, +5 per point |
| Force, Intelligence, Chance, Agilité | Initiative, +1 per point |

More on each part: [forgemagie.md](forgemagie.md) (Dracorunes, exos, trans runes),
[features.md](features.md) (spell combos, target resistances, set-item cutoff, DofusBook export)
and [search.md](search.md) (how the search spends its time).

## File map

### `scripts/` (Node)

| File | What it does |
| --- | --- |
| `fetch-data.ts` | DofusDB API → `static/data/game.json` (run once per patch) |
| `fetch-icons.ts` | DofusDB pictures → `static/icons/*.webp` (run after fetch-data) |
| `site-images.ts` | App icons and link preview cards (`static/icon-*.png`, `static/og/*.png`) from the mark |
| `normalize.ts` | Raw DofusDB documents → compact items / sets / spells (unit-tested) |
| `apply-spell-details.ts` | Rebuilds spell lines from a full DofusDB spell dump |
| `audit-spells.ts` | Lists the spell effects the damage model ignores |
| `bench.ts` | Solver benchmark in Node, the browser's way (threadRunner + lp-thread) |
| `references.ts` | The reference searches, each with its best score known |
| `compare.ts`, `ref-run.ts` | Score and time of two versions of the solver on the reference searches |
| `prove.ts` | Proves how close to the best a reference's score is |
| `run-eni.ts` | One Eniripsa query, printed as text with its DofusBook link |

### `src/lib/core/`: the solver (pure TypeScript, no UI)

| File | What it does |
| --- | --- |
| `types.ts` | Game data types (items, sets, spells, slots) |
| `stats.ts` | Stat keys, DofusDB characteristic ids, elements |
| `items.ts` | Item rolls (perfect / average / minimum), types of items a search can leave out |
| `spells.ts` | Spell grades by character level, spells of a class |
| `character.ts` | Base stats, characteristic point costs, scrolls |
| `conditions.ts` | Item conditions parser (`CA>100&CP<12`, `PG=8`, `PL>50`, `pk<2`…) |
| `dracorune.ts` | Dracorune rules (Ocre/Pourpre/Turquoise/Émeraude, Ivoire, Ébène) |
| `exo.ts` | Exos and overs: which items can take them, placement by matching |
| `weight.ts` | Weight of each stat, and the game's limit of 101 on a line |
| `pctOver.ts` | % Dommages and % résistances overs: room on an item, sharing between the stats |
| `passives.ts` | Passives counted at their maximum; an item as worn without forgemagie |
| `trans.ts` | Runes de transcendance: the runes and their caps, trans variants |
| `damage.ts` | Spell damage formula, target resistances, crit levels, linear form |
| `query.ts` | The search query, its defaults, and sanitizing (links, old versions) |
| `prepare.ts` | Candidates: filtering, rolls, Dracorune variants, dominance pruning |
| `lp.ts` | Tiny CPLEX-LP text builder |
| `model.ts` | The integer program |
| `highsRunner.ts` | One HiGHS solve (warm start, streamed solutions) |
| `evaluate.ts` | Exact evaluation of a build (totals, sets, damage, conditions) |
| `swaps.ts` | Exact single-item swaps (solver polish and the "À la place" list) |
| `solve.ts` | Orchestration: first build, local and kernel search, alternatives |
| `exact.ts` | Exact search: goes through every build, box by box, to find a better one or show there is none |
| `test-fixtures.ts` | Hand-made items for unit tests |
| `test-realdata.ts` | Benchmark queries and pinned results on the real data |

### `src/lib/worker/` and the client

| File | What it does |
| --- | --- |
| `worker/solver.worker.ts` | Runs `solveQuery` off the page, streams progress and the best build |
| `worker/lp.worker.ts` | One HiGHS solve per message (WebAssembly) |
| `worker/lpWorkerRunner.ts` | Pool of lp workers, each stopped when its solve overruns |
| `solverClient.ts` | The page's side of solver.worker (start, stop) |

### `src/lib/`: result helpers used by the UI

| File | What it does |
| --- | --- |
| `alternatives.ts` | "À la place": best other items for one slot |
| `runeValue.ts` | What each Dracorune of a build is worth |
| `statImpact.ts` | What one more point of each stat adds to the damage |
| `targetRes.ts` | Target resistance presets |
| `dofusbook.ts` | "Ouvrir dans DofusBook" import link |
| `exportText.ts` | Text export (full detail) |
| `linkCodec.ts` | Share links (`#s=`): the query and the builds found, packed as bytes (list positions instead of names, alternatives as changes from the first build), then base64url; about 225 characters for an Eniripsa search with 3 builds |
| `share.ts` | Old share links (`#q=`, query as base64 JSON), still read |
| `buildLink.ts` | Builds in the share link, evaluated again on load (and the old `&b=` format, still read) |
| `data.ts` | Loads game.json; search text normalization |
| `icons.ts`, `statStyle.ts` | Item / spell / class pictures (`static/icons/`), bold key stats |
| `i18n/` | fr (reference, defines the keys), en, es, pt |
| `seo.ts` | Search engine and link preview tags, and the text shown until the app starts (filled in by `src/hooks.server.ts` when the pages are prerendered) |

### UI

| File | What it does |
| --- | --- |
| `src/routes/+page.svelte` | The form (Personnage, Objets, Contraintes, Exos, Sorts) and the page |
| `src/routes/[lang]/` | The same page at `/fr`, `/en`, `/es`, `/pt`, in that language |
| `components/ResultsPanel` | Live progress, result tabs, export buttons |
| `components/BuildView` | One build: equipment, totals, damage, item tooltips and tools |
| `components/CompareView` | Two builds side by side |
| `components/ItemsBox`, `BreedPicker`, `StatPicker` | Form pickers |
| `components/ItemImg`, `SpellImg`, `SlotIcon`, `StatIcon`, `AppMark` | Small display pieces |

[← Back to the README](../README.md)
