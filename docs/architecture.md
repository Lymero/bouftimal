# Architecture

The build is an integer program solved by [HiGHS](https://highs.dev) (compiled to WebAssembly).
Slots, unique rings and Dofus, set bonuses, item conditions (`CA>100`, `CP<12`, trophies' "Bonus de
panoplies < 2", …), two-handed weapons, characteristic points, locked and excluded items are all
constraints of the model.

A static SvelteKit site. The solver is plain TypeScript in `src/lib/core/` (no UI, unit-tested),
run in a Web Worker; each HiGHS solve runs in a worker of its own so it can be stopped when it
overruns. The data flows one way: query → `prepare` (candidates) → `model` (integer program) →
HiGHS → `evaluate` (exact score) → results.

```
scripts/
  fetch-data.ts         DofusDB API ──► static/data/game.json   (run once per patch)
  fetch-icons.ts        DofusDB pictures ──► static/icons/*.webp (run after fetch-data)
  normalize.ts          raw DofusDB documents ──► compact items / sets / spells (unit-tested)
  apply-spell-details.ts  rebuilds spell lines from a full DofusDB spell dump
  audit-spells.ts       lists the spell effects the damage model ignores
  bench.ts              solver benchmark in Node, the browser's way (threadRunner + lp-thread)
  run-eni.ts            one Eniripsa query, printed as text with its DofusBook link

src/lib/core/           pure TypeScript, no UI
  types.ts              game data types (items, sets, spells, slots)
  stats.ts              stat keys, DofusDB characteristic ids, elements
  items.ts              item rolls (perfect / average / minimum)
  spells.ts             spell grades by character level, spells of a class
  character.ts          base stats, characteristic point costs, scrolls
  conditions.ts         item conditions parser (CA>100&CP<12, PG=8, PL>50, pk<2…)
  dracorune.ts          Dracorune rules (Ocre/Pourpre/Turquoise/Émeraude, Ivoire, Ébène)
  exo.ts                exos and overs: which items can take them, placement by matching
  trans.ts              runes de transcendance: the runes and their caps, trans variants
  damage.ts             spell damage formula, target resistances, crit levels, linear form
  query.ts              the search query, its defaults, and sanitizing (links, old versions)
  prepare.ts            candidates: filtering, rolls, Dracorune variants, dominance pruning
  lp.ts                 tiny CPLEX-LP text builder
  model.ts              the integer program
  highsRunner.ts        one HiGHS solve (warm start, streamed solutions)
  evaluate.ts           exact evaluation of a build (totals, sets, damage, conditions)
  swaps.ts              exact single-item swaps (solver polish and the "À la place" list)
  solve.ts              orchestration: first build, local and kernel search, alternatives
  test-fixtures.ts      hand-made items for unit tests
  test-realdata.ts      benchmark queries and pinned results on the real data

src/lib/worker/
  solver.worker.ts      runs solveQuery off the page, streams progress and the best build
  lp.worker.ts          one HiGHS solve per message (WebAssembly)
  lpWorkerRunner.ts     pool of lp workers, each stopped when its solve overruns
src/lib/solverClient.ts the page's side of solver.worker (start, stop)

src/lib/                result helpers used by the UI
  alternatives.ts       "À la place": best other items for one slot
  runeValue.ts          what each Dracorune of a build is worth
  statImpact.ts         what one more point of each stat adds to the damage
  targetRes.ts          target resistance presets
  dofusbook.ts          "Ouvrir dans DofusBook" import link
  exportText.ts         text export (full detail)
  share.ts              share links (query in the URL hash, sanitized on load)
  buildLink.ts          builds in the share link, evaluated again on load
  data.ts               loads game.json; search text normalization
  icons.ts, statStyle.ts  item / spell / class pictures (static/icons/), bold key stats
  i18n/                 fr (reference, defines the keys), en, es, pt

src/routes/+page.svelte the form (Personnage, Objets, Contraintes, Exos, Sorts) and the page
src/lib/components/
  ResultsPanel          live progress, result tabs, export buttons
  BuildView             one build: equipment, totals, damage, item tooltips and tools
  CompareView           two builds side by side
  ItemsBox, BreedPicker, StatPicker  form pickers
  ItemImg, SpellImg, SlotIcon, StatIcon, RuneMark, Hint  small display pieces
```

## The model in one paragraph

Every item, and every legal Dracorune variant of it, is a 0/1 variable (0..2 for rings that
are not part of a set, since you can wear two of them). Set bonuses use one binary per
"k items of this set worn" (Dofus set bonuses are per threshold, not cumulative). Each stat is
a linear sum of these, plus the naked character, scrolls and characteristic points (bought in
1/2/3/4-point tiers), plus what characteristics add: Tacle and Fuite +1 per 10 Agilité, Esquive
and Retrait PA/PM +1 per 10 Sagesse, Prospection +1 per 10 Chance (floors modelled exactly with
one integer each), Pods +5 per Force, Initiative +1 per Force/Intelligence/Chance/Agilité
(totals checked against DofusBook). Item conditions are big-M constraints that only apply when the item is
worn. "Bonus de panoplies < 2" counts n − 1 per set worn with n ≥ 2 items, so a trophy with it
allows at most one set of 2 items. Spell damage per hit is `base × (100 + carac + puissance) / 100 + dommages + dommages
élément (+ dommages critiques)`, which is linear in item stats. Crit chance multiplies damage,
so the solver runs once per crit level (base, 25 %, 50 %, 75 %, 100 %) with "Critique ≥ level"
as a constraint and keeps the best. The `% dommages sorts` and `% distance / mêlée` multipliers
are linearized around the previous solution and re-solved. Every final build is re-scored with
the exact formula (with the in-game rounding).

The details of each part are in [forgemagie.md](forgemagie.md) (Dracorunes, exos, trans runes), [features.md](features.md) (spell combos, target resistances, set-item cutoff, DofusBook export) and [search.md](search.md) (how the search spends its time).

[← Back to the README](../README.md)
