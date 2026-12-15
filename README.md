# Dracorune Solver

A Dofus build optimizer that runs entirely in your browser. You give it targets ("12 PA, 6 PM,
1500 Agilité, 30 % résistances partout") and/or a spell to maximize ("Torrent Arcanique"), and it
finds the stuff that does it best, **Dracorunes included**: it tells you which item to draconize
and with which rune.

- **Integer-programming solver**: the build is an integer program solved by [HiGHS](https://highs.dev)
  (compiled to WebAssembly, in a Web Worker). Slots, unique rings and Dofus, set bonuses,
  item conditions (`CA>100`, `CP<12`, trophies' "Bonus de panoplies < 2", …), two-handed weapons, characteristic points, locked and
  excluded items are all constraints of the model.
- **Closest match**: if the targets can't all be met, it returns the build that misses them by
  the least (weighted), and shows what is missing ("PA 11 / 12").
- **Four languages**: French (the default), English, Spanish and Portuguese, for the app and for
  item, set and spell names.
- **Static site**: no server, nothing to pay for hosting, builds are shareable by URL: the link
  carries the settings and the builds found, which show at once when it is opened.

## Requirements

- [Node.js](https://nodejs.org) **22.17 or newer** (`node -v` to check)
- npm (comes with Node)

## Run it

```bash
git clone https://github.com/Lymero/dracorune-solver.git
cd dracorune-solver
npm install
npm run dev
```

Then open <http://localhost:5173>.

The item data (`static/data/game.json`) is committed, so this works without downloading
anything else. To refresh it after a patch, see below.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server with hot reload on <http://localhost:5173> |
| `npm test` | Unit and regression tests (formulas, Dracorune rules, set bonuses, data parsing, solver vs brute force, real-data damage and solver benchmarks with pinned scores; run by CI on every push) |
| `npm run fetch-data` | Downloads items, sets, spells and classes from [DofusDB](https://dofusdb.fr) into `static/data/game.json` (a few seconds) |
| `npm run fetch-icons` | Downloads the item, spell and class pictures `game.json` uses into `static/icons/` as small WebP files (only new ones; `--force` redoes all, `--prune` deletes unused ones). Run it after `fetch-data` |
| `npm run build` | Production build into `build/` (plain static files, host them anywhere) |
| `npm run preview` | Serves the production build on <http://localhost:4173> |
| `npm run check` | Type-checks the Svelte and TypeScript code |

`npm run fetch-data -- --out other.json` writes the data somewhere else, and the
`DOFUSDB_API` environment variable points either script at another DofusDB mirror.

The site loads nothing from other sites: data, pictures, fonts and the solver are all served
with the page, and a Content-Security-Policy (in `vite.config.ts`) only allows the page's own
origin.

### Regression tests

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

## How it works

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

### The model in one paragraph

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

### Dracorune rules implemented

From the 3.8 patch notes, including the 2 December clarifications:

- **Ocre / Pourpre / Turquoise / Émeraude** (Force / Intelligence / Chance / Agilité) move one
  element's characteristic **and** damage line to the rune's element. Not allowed if the target
  element is already on the item (characteristic or damage, positive or negative). Negative
  lines are moved too.
- **Ivoire** moves one element's % and fixed resistances to any element not already on the item.
  Neutral resistances can't be converted, and nothing can be converted into Neutral.
- **Ébène** removes positive elemental characteristics and damage and adds
  `Puissance = 70 % of the highest characteristic` and `Dommages = 70 % of the highest damage`.
  Negative lines stay.
- One rune per item; Volkorne, Boréale and Nocturlabe items can't be draconized.

Two points the patch notes don't settle, made explicit in `src/lib/core/dracorune.ts`: Ébène
rounds down, and it counts Neutral damage as elemental damage.

### Spell combos

"Sorts à maximiser" takes one spell or several, each with a number of casts. The objective is the
sum of casts × expected damage. Each spell keeps its own base crit chance: a crit level of the
solver is "Critique ≥ N", and each spell then crits with min(100 %, its base crit + N).
Each spell is cast at range or in melee (the Distance / Mêlée switch sets the default; a weapon
hit's chip, or a spell's setting kept in a link, overrides it): it takes the % Dommages distance or mêlée and the target's %
Résistance of that range. The model linearizes the multipliers per range.

In the grid a click picks a spell (or takes off a cast) and the small + adds one. A spell's card
(on hover; on a touch screen, a tap) is read-only: name, AP, damage, crit chance; on a touch screen
it also has the buttons to pick the spell or change its casts. An imposed weapon's hit is not in
the grid but on one row above it, with its settings: casts, Distance / Mêlée and forgemagie
(choosing one picks the hit). The weapon's tooltip in a build then gives its hit in the FM
element. Under the grid, one line counts the spells picked.

### Target resistances

"Résistances de la cible" (under the spell options) scores damage against a target instead of a
dummy with 0 % everywhere, which stays the default. Each hit, after the caster's multipliers, takes
the target's % Distance / Mêlée resistance, then its fixed resistance of the element (plus
Résistances critiques on a critical hit), then its % resistance of the element, floored at 0.
Poison ticks and life-based lines take the element's resistances only. In the model the %
resistances scale each element's coefficients and the fixed ones are a constant after the
multipliers, so the solver stays linear. Presets give rough level-200 PvP profiles to start from.

### Exos and overs

In "Exos et overs disponibles" you list the exos/overs you can make (`+1 PA ×2`, `+1 PO`,
`+4 % Critique`, …). The solver decides which items get them, one per item: PA, PM, PO and
summons only on an item that has no line of that stat, never on Dofus, trophies, pets, mounts or
shields. In the model, one integer per exo kind counts how many are used, and for every subset of
kinds the exos used are at most the worn items that can take one of them (Hall's condition), so a
placement always exists; it is computed afterwards by bipartite matching. An exo only counts if
its stat is in a constraint or the objective.

### Runes de transcendance

The "Runes de transcendance" switch (in the same card, off by default) lets the solver add one
trans rune to items: Ta / Pata / Rata, e.g. +2 % Critique (Pata Cri), +8 Dommages Critiques
(Pata Do Cri), +1 % Dommages aux sorts (Ta Do Per So), +20 Intelligence (Rata Ine). The runes,
their bonuses and their caps are the Dofus wiki's "Transcendence Rune" table (`TRANS_RUNES` in
`trans.ts`). Forgemagie rules:

- One trans per item, and never on an item that has an exo or an over (an item gets one or the
  other). Not on Dofus, trophies, prysmaradites, pets or mounts; shields can take one (unlike
  exos).
- Cap: each rune has a highest value the item's line of that stat may have before the rune
  (the Dofus wiki's "max pre-transcended stat"): Ta Vi up to 301 Vitalité, Pata Vi 204, Rata Vi
  105; Ta Cri up to 6 % Critique, Pata Cri 2 %; Ta Do Per So up to 3 % Dommages aux sorts. A stat
  the item does not have always fits.
- A Dracorune can still go on a transcended item. Since a Dracorune moves or merges elemental
  lines, elemental trans runes (characteristics, damages, resistances, Puissance) are only put
  on items without a Dracorune; the others go on draconized items too.

In the model, trans runes are counted like exos, not as item copies: one integer per rune kind
(stat and rank, for the stats where more is better) counts how many are used. For one stat the
ranks' caps are nested (Rata fits on fewer items than Pata, Pata than Ta), so "the runes of the k
tightest ranks are at most the worn items the k-th fits on" is Hall's condition for that stat,
exactly. Across stats only two limits are set upfront: all trans and exos together at most the
worn items that can take one, and elemental trans at most the worn items without a Dracorune.
After each solve the exos and runes are placed by bipartite matching; when some can't be placed,
the matching gives the kinds that outnumber the items they fit on, that set is added as a cut to
every later model (Hall's condition for that subset), and the model is solved again (up to 3
times). Builds are re-scored exactly in any case. The first build is found without trans (like
exos, they slow it down), then the best trans are put on it by exact swaps (each worn item's trans
changed, added or taken off, also in the final polish).

Dominance pruning knows about trans: a variant only removes another if it still beats it once
each takes its best trans of the same stat (the weaker item may fit a bigger rune: its line under
a tighter cap, or no Dracorune in the way).

Trans runes as item copies (one per stat that helps) were tried first: 4 to 5× the candidates,
since set items are never pruned, and about 3× fewer solves in the same time. With 180 s on 2
cores, counted kinds against item copies: tank 8 475 against 8 425, Eniripsa 3 562 against
3 514, Huppermage crit 6 071 against 5 953, Huppermage 1 615 against 1 531. Runes left unplaced
after a solve: none on Huppermage, 2 in 10 000 on Eniripsa and crit, about 5 % on tank (mostly
Ivoire items, which take no elemental trans).

### Low-level set items

Set items are never removed by dominance pruning (their set bonus could matter), so every
low-level set used to stay in the model. By default, set items more than 50 levels below the
character are now left out ("Objets de panoplie" under Avancé: all levels, −80, −50 or −30).
Imposed items and the items in `KEEP_LOW_SET_ITEMS` (query.ts: Gelano, 1 PA on a level 60 ring)
are always kept, and items without a set, pets, mounts and Dofus are never cut. On 16 varied
builds (each element, multi, summoner, vita/res, heals, PA/PO, retrait, level 160 and 170, the 4
benchmarks) at 30 s, the cutoff lost nothing, used about 2.4× fewer candidates (about 2 000 →
820 at level 200) and found the best build 2 to 3 times sooner. The two biggest searches
(vita/res and tank) went from 3 115 to 6 315 and from 4 845 to 7 815: without the cutoff, 30 s
was not enough to look through their 5 000 candidates.

### Time budget

"Temps max" is the most the whole search may take (60 s by default); it ends sooner once nothing
improves any more. The search runs in steps:

1. a quick model without set bonuses and without Dracorunes, for a first valid build (or the
   closest one when the targets can't all be met). A "smallest shortfall" model runs first and
   gives the hard model its start: with targets like "30 % résistances partout" it finds a valid
   build in a second where the hard model alone searched for minutes;
2. a local search that re-optimizes two slot kinds at a time, then three, with everything else
   fixed to the best build's items: small models that HiGHS solves exactly, set bonuses and
   Dracorunes included. Up to 4 of them are solved at once, in parallel workers (one CPU core is
   left for the page). The moves are still taken one after the other, each from the build the
   ones before it left (a move solved ahead from a build that has since changed is solved
   again), so the cores only change the speed: the same query gives the same build on any PC,
   as long as the search finishes within its time. When the best build still misses a target,
   this first reduces the shortfall, then maximizes under it. In "expected" crit mode, Critique
   is valued point by point around the best build (its damage gain per point of Critique, up to
   where each spell always crits), not by crit levels: with levels only (0, 15, 40, 65, 90 %),
   Critique between two levels was worth nothing to the model and crit builds stalled;
3. exact single swaps (the "À la place" list), and the local search again if one helps;
4. a "kernel" model: every slot free, but only among the best items per slot for the objective
   and for each target, the best build's items and the other items of their sets. It finds
   moves the local search can't, such as swapping two whole sets at once (Gein for Strigide +
   Cycloïde: 6 slots); then steps 2 and 3 again;
5. restarts, with the time left: the best build is shaken (the items of three slot kinds forced
   out, a bigger move than the local search makes), steps 2 and 3 run again from there, and the
   better of the two builds is kept; up to 6 times. Draws are fixed, so this too gives the same
   build on any PC that has the time to finish it. With a 90 s budget it takes the Eniripsa query
   without Dracorunes from 3 147 to 3 205; on the other benchmarks it finds nothing more, and
   when it runs out of time the page offers more. Restarts from other good builds the search
   met were tried first: they mostly led back to the same build;
6. that's it: the search ends there. A last pass of the full model (every item, all set
   bonuses), warm-started from the best build, used to follow; it never found a better build in
   the benchmarks, so it was dropped;
7. alternatives, if asked for: the best other builds the search met along the way (each with a
   different set of items), so they cost no extra time. Only when there are not enough of them
   does the full model with "not this build again" cuts fill in.

The best build found so far is always kept, and the page shows it when the budget runs out. HiGHS
sometimes stays in one step far past its time limit, so each solve runs in its own worker that is
stopped when its time is up. When the search runs out of time before it is done, the page says
so and offers to search again with more time; when it ends sooner, hovering the search time says
it finished early (more time would not change the result).

`npx tsx scripts/bench.ts [seconds]` runs a benchmark query in Node the way the browser does
(each solve in a worker thread that is stopped when it overruns) and prints when the best build
improved. `QUERY=hupper|eni|crit|tank`, `RUNES=0`, `PAR=4` (parallel solves) and `VERBOSE=1` (every
solve) change it. Measured with it (4 cores unless noted, best build after a 60 s search):

| Query (level 200) | Before (Dec. 13) | Now: Stuff 1 | Stuff 2 / 3 (alternatives) |
| --- | --- | --- | --- |
| Huppermage, Onde Céleste + Surcharge Runique, 12 PA / 6 PM / 6 PO, Dracorunes | 1 296 (same at 180 s) | 1 482 (also on 1 core) | 1 471 / 1 411 |
| Same, without Dracorunes | 1 245 | 1 396 | 1 378 / 1 378 |
| Huppermage crit, 6 spells (Volcan, Lances Telluriques, Onde Céleste, Tribut, Tison, Torrent Arcanique), 12 PA / 6 PM / 6 PO, PA/PM/PO/crit exos, 3 Dofus imposed | 5 399 (5 446 on 1–2 cores, after 2–4 min); alternatives 3 772 | 5 630 (also on 1 core) | 5 420 / 5 337 |
| Eniripsa fire combo, 12 PA / 6 PM / 5 PO, PA and PM exos, Dracorunes | 3 063 | 3 341 | 3 160 / 3 153 |
| Same, without Dracorunes | 2 763 | 3 147, same on 1 core (3 205 with a 90 s budget) | 3 105 / 3 087 |
| Huppermage stats only, 12 PA / 6 PM / 30 % rés. partout | no valid build (closest match) | 7 805–8 225 (runs out of time) | ≈ 2–3 % below |

### Opening a build in DofusBook

"Ouvrir dans DofusBook" opens DofusBook's Dofus-Stuffer import page
(`https://www.dofusbook.net/fr/equipement/dofus-stuffer/objets?stuff=…`) in your own browser,
pre-filled with the items, the characteristic points and the scrolls. DofusBook has no field for
"this ring has a Dracorune", so what Dracorunes and exos change is summed into DofusBook's
"Forgemagie globale". The totals match; "Copier le détail" says which item carries what. Save the
stuff from DofusBook to keep it in your account. No DofusBook login goes through this site.

## Known limits (v1)

- On large queries the result is the best found within the time budget, not always the proven
  optimum (see above). Small or tightly constrained queries are solved exactly.
- To keep the model small, variants that are worse on every stat that matters are removed before
  solving. Conditions of other items (`CA>300`, …) are not taken into account there, except PA/PM,
  so in rare cases a variant that would only have helped meet another item's condition is removed.
- Exos make the model harder: on big stat-target queries, give the search more time (e.g. 60 s)
  to see them used. An item that would only be worth wearing because it can take an exo may be
  removed before solving.
- Dracorunes are never applied to Dofus, trophies, prysmaradites, pets or mounts. Shields can
  receive one, since they are smithmagicked with Façomage.
- Item passives (Dofus, legendary items) are shown in the tooltip but not counted, with one
  exception listed in `PASSIVE_STATS` (`scripts/normalize.ts`): the Dofus Tacheté counts as
  +20 Dommages, although in game the bonus only starts once the bearer has dealt damage that
  turn.
- Items no player can use (game-master items, items reserved to one named character) are left out
  of the data.
- Tests and scripts run HiGHS in-process (Node), where an overrunning solve can't be stopped: a
  query there can take longer than its budget. The website is not affected.
- Item rolls are "perfect" (or average/minimum). The only exos and overs are the ones you list.
- Trans runes: the caps come from the Dofus wiki, which has no Neutral line: Neutral damage and
  resistance runes take the other elements' values. The rune's own level is not checked against
  the item's.
- Spell lines that need an in-fight state, a counter or a set-up are left out: Torrent Arcanique,
  for example, is computed without its combination bonuses. Lines in the best, worst or a random
  element, and poisons (ticks × turns), are counted.
- A weapon hit can join the combo only once its weapon is imposed: the search does not pick a
  weapon for its hit. Its row above the grid has an "FM" menu for elemental forgemagie: with the level 80
  potions (Incendie, Tsunami, Séisme, Ouragan) every neutral damage line turns into that
  element at 100 %, as the game data says, and so does every neutral life steal (Masse de
  Glourdorak, whose lines are all steals, gets the menu too). The card marks steal lines "(vol)".
  The weaker level 20
  potions are not offered. Its damage and life-steal lines count (a steal hits like damage); its other
  effects (AP or MP removal, heals, pushes) and one unknown effect (3001, on 23 weapons) are left
  out. A critical hit adds the weapon's crit bonus to each line, and its crit chance is read as a
  percentage like a spell's; both are worth checking in game.
- Item conditions are checked against your total stats, including the item itself.

## License

The code is under the [MIT license](LICENSE). Dofus, its item, set and spell data and its pictures
(`static/data/`, `static/icons/`) belong to Ankama Games; they come from [DofusDB](https://dofusdb.fr)
and are not covered by that license. This is a fan project, not affiliated with Ankama.
