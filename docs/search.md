# The search and its time budget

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

## Benchmark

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

[← Back to the README](../README.md)
