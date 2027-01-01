# The search and its time budget

**In short**

- "Temps max" is the most the whole search may take (**60 s** by default).
- It ends sooner once every build has been gone through: nothing scores more (0.1 % more at most, with spells).
- The best build found so far is always kept, and shown if the budget runs out.
- The same query gives the same build on any PC, as long as the search finishes within its time.

## The steps

```mermaid
flowchart TD
    A["1. First build<br/>quick model, no set bonuses, no Dracorunes"] --> B
    B["2. Local search<br/>re-optimize 2, then 3 slot kinds at a time"] --> C
    C["3. Exact single swaps<br/>(the 'À la place' list)"] -->|a swap helped| B
    C --> D["4. Kernel model<br/>every slot free, best items only"]
    D --> B2["Steps 2 and 3 again"]
    B2 --> X["5. Exact search<br/>every build, as long as steps 1 to 4 took"]
    X --> P["Same search without Dracorunes,<br/>then steps 2 and 3 from its best build"]
    P --> E{"Every build<br/>gone through?"}
    E -->|no| F["6. Up to 6 restarts<br/>shake the best build, steps 2 and 3,<br/>keep the better build"]
    F --> Y["Exact search again, from where it was,<br/>until it is done or the time is up"]
    Y --> H
    E -->|yes| H["7. Alternatives<br/>other good builds met on the way"]
```

### 0. "Best element" spells: which element?

- Spells such as Tribut or Fouet hit in the character's highest characteristic, but the model is
  linear: it needs their element upfront.
- When the combo has one and no other spell sets the element, each element gets a first build.
  Those within 10 % of the best get a short local search (pairs only, at most a tenth of the time
  each), and the best element gets the full search with the time left.
- When other spells set the element, only the one they use most is searched. When the first build
  misses a target, only Terre is.

### 1. First build

- A quick model **without set bonuses and without Dracorunes**, for a first valid build (or the
  closest one when the targets can't all be met).
- Its set bonuses are counted afterwards. If they break an item condition (PA < 12), the search
  starts from that build all the same, or from the best valid one met.
- A "smallest shortfall" model runs first and gives the hard model its start, which then gets 3 s at
  most. With targets like "30 % résistances partout" it finds a valid build in a second, where the
  hard model alone searched for minutes. (With exos, a hard model without them used to run first:
  13 s instead of 5 s on a Huppermage query with 90 % Critique, for a worse build.)

### 2. Local search

- Re-optimizes **two slot kinds at a time, then three**, with everything else fixed to the best
  build's items.
- These are small models that HiGHS solves exactly, set bonuses and Dracorunes included.
- **Short list first**: a first climb on the pairs only looks at the most promising items (the kernel
  model's list, step 4), in models several times smaller. Then come the pairs and triples with every
  item, so nothing is left out.
- **Parallel**: up to 4 of them are solved at once, in parallel workers (one CPU core is left for
  the page).
- **Deterministic**: the moves are still taken one after the other, each from the build the ones
  before it left. The moves solved ahead from a build that has since changed are all solved again at
  once, in parallel. So the cores only change the speed.
- **No model twice**: what each model solved to the end gave is kept. The checks after a climb, and the
  restarts that come back to a build already checked, ask for the same ones again (45 % of the solving
  time on an Eniripsa query with 900 candidates).
- **Missed targets**: when the best build still misses a target, this first reduces the
  shortfall, then maximizes under it.
- **"Expected" crit mode**: Critique is valued point by point around the best build (its damage
  gain per point of Critique, up to where each spell always crits), not by crit levels. With
  levels only (0, 15, 40, 65, 90 %), Critique between two levels was worth nothing to the model
  and crit builds stalled.

### 3. Exact single swaps

- The "À la place" list: every single-item swap, scored exactly.
- If one helps, the local search runs again.

### 4. Kernel model

- Every slot is free, but only among:
  - the best items per slot for the objective and for each target,
  - the best build's items (with their trans or over) and the other items of their sets.
- It finds moves the local search can't, such as swapping two whole sets at once (Gein for
  Strigide + Cycloïde: 6 slots).
- Then steps 2 and 3 run again.

### 5. Exact search

- The steps above only look around the builds they meet, so a better one can be far from all of them. The
  exact search (`exact.ts`) goes through **every** build: it finds a better one, or shows that there is none.
- It starts once the steps above have settled, for as long as they took (a third of the time left at most).
  If it is not done by then, it goes on after the restarts, from where it was, until the time is up.
- **How**: the damage is a sum of parts (ranged spells, weapon hits, poisons…), each a linear damage times its
  % multipliers. Logarithms make sums of these products, and a logarithm lies under its tangents, so a few
  linear rows per part let through every build that reaches a given score, and next to nothing else. Added to a
  model with every item and every set, they make HiGHS look for a build that scores more than the best one.
- Two things don't become linear that way: Critique, and how the score is shared between the parts when there are
  several. The builds are cut into boxes along these (a range of Critique, a range for each share). A box where no
  build scores more is closed. In the others the build found is scored exactly: it is a better one, or the box is
  cut in two. 1 to 30 boxes are enough on most queries.
- In each box, the items that can't be in a better build are taken out first (a linear problem without whole
  numbers gives what each one costs). Rows such as "one item of a set gives no more than its first tier" keep that
  problem close to the real one.
- **What it shows**: first that no build scores 0.5 % more than the best one, then not even 0.1 % more. Without spells
  the score is linear, and the best build is exactly the best.
- A first version cut the builds along each % Dommages too: a query with spells and a weapon (6 such values) was
  not done in 10 minutes, and takes 9 s now.
- It holds for the items the search keeps (see the 50-level gap) and spells that hit at least as hard when they
  crit. It is skipped when a target is missed.
- "Best element" spells: the builds of each element are gone through.

### Without Dracorunes too

- When Dracorunes are on, the same search then runs **without them** (steps 1 to 4, no restarts), and
  every build it meets is ranked with the others. The local search climbs from build to build, so it
  could pass by the best build without Dracorunes, and show a worse one as Stuff 2 or 3.
- The best one found is also a start for steps 2 and 3 with Dracorunes, as in a restart.
- It takes a bit over half the time the search with Dracorunes took. When less time is left than that
  search took, the restarts go first and this one gets what remains; if it is cut short, the page
  offers more time.
- Skipped when the best build misses a target.
- Huppermage, 8 spells, 90 % Critique (4 cores): Stuff 2 / 3 go from 8 451 / 8 371 to 8 473 / 8 429 at
  60 s, the best build without Dracorunes being worth 8 423. Stuff 1 is the same.

### 6. Restarts (with the time left)

- Only when the exact search was not done yet.

- The best build is shaken: the items of three slot kinds are forced out, a bigger move than the
  local search makes.
- Steps 2 and 3 run again from there, and the better of the two builds is kept. Up to 6 times.
- Draws are fixed, so this too gives the same build on any PC that has the time to finish it.
- With a 90 s budget it takes the Eniripsa query without Dracorunes from 3 147 to 3 205. On the
  other benchmarks it finds nothing more, and when it runs out of time the page offers more.
- Tried and dropped: restarts from other good builds the search met. They mostly led back to the
  same build.

### Before the end

- Dropped on purpose: a last pass of the full model (every item, all set bonuses, multipliers at the best
  build's), warm-started from the best build. It never found a better build in the benchmarks; the exact
  search is what goes further.
- **Dofus Ocre first**: when the build gets PA from another Dofus or trophy (Remueur, Turbulent,
  Pryssion…) and Dofus Ocre would do as well, it takes its place. Only on a tie: same targets and
  conditions met, no lower score. An imposed trophy stays, and an excluded Ocre is never
  brought in. The alternatives get the same treatment.

### 7. Alternatives (if asked for)

- The best other builds the search met along the way, each with a different set of items, so they
  cost no extra time.
- With trans runes or % overs on, the 30 best builds met first get their best ones, scored exactly:
  the search only does that for its best build, and the very first build has none. If one of them
  then beats Stuff 1, it takes its place.
- Only when there are not enough of them does the full model with "not this build again" cuts
  fill in.

## Time limits

- HiGHS sometimes stays in one step far past its time limit, so **each solve runs in its own
  worker** that is stopped when its time is up.
- When the search runs out of time before it is done, the page says so and offers to search again
  with more time.
- When it ends sooner, there is no such line: every build was gone through.

## HiGHS settings

- **Presolve is off.** With a "Rés. partout" target and Dracorunes the item list is about 4×
  bigger (every item's resistances become a dimension of the pruning, and the Ivoire variants
  survive): about 3 600 candidates instead of 900. There HiGHS' presolve led to restarts with
  slow root work, and the small local-search models took 3 to 10× longer, often past their 3 s cap.
  Replayed on 210 such models: 120 s with presolve, 41 s without, never a worse objective.
- On the Huppermage query of 15 Dec. (PA 12, PM 5, 25 % rés. partout, mêlée, 4 spells,
  Dracorunes and trans, 3 Dofus imposed, 180 s, 3 cores) the best build went from 3 359 at the end
  of the 180 s to the same build at 69 s, and 3 542 at 98 s.
- Same best builds on every benchmark below, found 20–30 % sooner; "tank" goes from 8 155 to 8 195.

## Benchmark

```bash
npx tsx scripts/bench.ts [seconds]
```

Runs a benchmark query in Node the way the browser does (each solve in a worker thread that is
stopped when it overruns) and prints when the best build improved.

| Variable | Effect |
| --- | --- |
| `QUERY=hupper\|eni\|crit\|tank` | Which query |
| `LINK=<share link>` | A query from the site instead (the whole link or its `#s=` part, old `#q=` links too; the time is the script's) |
| `RUNES=0` | Without Dracorunes |
| `PAR=4` | Parallel solves |
| `VERBOSE=1` | Print every solve |

Results (4 cores unless noted, best build after a 60 s search):

| Query (level 200) | Before (Dec. 13) | Now: Stuff 1 | Stuff 2 / 3 (alternatives) |
| --- | --- | --- | --- |
| Huppermage, Onde Céleste + Surcharge Runique, 12 PA / 6 PM / 6 PO, Dracorunes | 1 296 (same at 180 s) | 1 482 (also on 1 core) | 1 471 / 1 411 |
| Same, without Dracorunes | 1 245 | 1 396 | 1 378 / 1 378 |
| Huppermage crit, 6 spells (Volcan, Lances Telluriques, Onde Céleste, Tribut, Tison, Torrent Arcanique), 12 PA / 6 PM / 6 PO, PA/PM/PO/crit exos, 3 Dofus imposed | 5 399 (5 446 on 1–2 cores, after 2–4 min); alternatives 3 772 | 5 630 (also on 1 core) | 5 420 / 5 337 |
| Eniripsa fire combo, 12 PA / 6 PM / 5 PO, PA and PM exos, Dracorunes | 3 063 | 3 341 | 3 160 / 3 153 |
| Same, without Dracorunes | 2 763 | 3 147, same on 1 core (3 205 with a 90 s budget) | 3 105 / 3 087 |
| Huppermage stats only, 12 PA / 6 PM / 30 % rés. partout | no valid build (closest match) | 8 195 (runs out of time; 7 805–8 225 with presolve) | 8 155 / 8 155 |

## Judging a change

```bash
npx tsx scripts/compare.ts [git ref, default origin/main] [reference…]
```

Runs the reference searches of `scripts/references.ts` with the working tree and with another version,
both at the same time on the same machine, and prints for each: how far the final score is from the best
known, the time to a build within 0.5 % of it, and the time to the end. It ends with the searches that lost
score, if any. `SECONDS=60` is the time limit of each search, `PAR=2` the models solved at once by each side.
All of them take about 15 minutes; run nothing else meanwhile.

The references are 20 searches with varied settings: 11 classes, levels 60 to 200, with and without
Dracorunes, trans, exos and overs, crit modes, a resistant target, a weapon hit, poisons, a "best element"
spell, and stats only. Each has its best score known. `proven` on a reference means that `scripts/prove.ts`
showed that no build beats that score by more than the margin (0.1 % for most, 0.5 % for the two biggest, 0 for
stats only). compare.ts says so when a run beats one.

```bash
npx tsx scripts/prove.ts <reference> [margin, default 0.005] [seconds, default 600]
```

Runs the exact search alone, as above. With `START=0.97`, from 97 % of the best score known: it must then find the
best build again by itself.

[← Back to the README](../README.md)
