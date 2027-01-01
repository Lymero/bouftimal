# Forgemagie: Dracorunes, exos, % Dommages overs and trans runes

The rules the solver follows for each kind of rune, and how each is put in the model.

**Which item can take what**

| Item | Dracorune | Exo / over | Trans rune |
| --- | --- | --- | --- |
| Regular equipment | ✓ | ✓ | ✓ |
| Shields | ✓ (smithmagicked with Façomage) | ✗ | ✓ |
| Dofus, trophies | ✗ | ✗ | ✗ |
| Prysmaradites | ✗ | ✗ | ✗ |
| Pets, mounts | ✗ | ✗ | ✗ |
| Volkorne, Boréale and Nocturlabe items | ✗ | ✓ | ✓ |

- At most **one Dracorune** per item.
- At most **one exo, over or trans** per item: an item gets one or the other. A % Dommages over (below) counts as one, and is the only over a shield can take.
- A Dracorune and a trans can share an item, but not an elemental trans (see below).

## Dracorunes

From the 3.8 patch notes, including the 2 December clarifications. The "Dracorunes" switch
(Forgemagie card) is off by default. Once on, each of the six runes can be unticked (`runesOff`): the search
then leaves it out. The choice goes in the share links. The list opens with a click on "Toutes", and shows
open when a rune is unticked.

| Rune | What it does | Not allowed when |
| --- | --- | --- |
| **Ocre / Pourpre / Turquoise / Émeraude** (Force / Intelligence / Chance / Agilité) | Moves one element's characteristic **and** damage line to the rune's element. Negative lines are moved too. | The target element is already on the item (characteristic or damage, positive or negative) |
| **Ivoire** | Moves one element's % and fixed resistances to another element | The target element is already on the item; the source is Neutral; the target is Neutral |
| **Ébène** | Removes positive elemental characteristics and damage, and adds `Puissance = 70 % of the highest characteristic` and `Dommages = 70 % of the highest damage`. Negative lines stay. | |

Two points the patch notes don't settle, made explicit in `src/lib/core/dracorune.ts`:

- Ébène rounds down.
- Ébène counts Neutral damage as elemental damage.

## Exos and overs

You list the exos and overs you can make in the "Forgemagie" card, under "Exos et overs": one row each, like
the constraints, with its value and the number of items (`+3 % Critique`, on all items or on so many at most).
A new over starts with a usual value (`usualOver` in `weight.ts`: a weight of 30). The solver decides which items get them.

**Rules**

- One per item.
- One PA, one PM and one PO exo per character: the game counts no more, however many items have one
  ([devblog of update 2.3.4](https://dofus.jeuxonline.info/actualite/30454/devblog-nouvelles-restrictions-pa-pm-po)).
  `sanitizeQuery` applies it to old links too.
- At most 6 kinds at once (the model has one constraint per set of kinds).
- PA, PM, PO and summons only on an item that has no line of that stat.
- Never on Dofus, trophies, pets, mounts or shields.
- An exo only counts if its stat is in a constraint or the objective.
- **The game's limit** (`src/lib/core/weight.ts`): each point of a stat has a weight, and a line can't weigh
  more than 101 after an exo or over. The item's own line counts, once a Dracorune has moved it. A line
  whose natural maximum weighs more already stops at that maximum.

  | Stat | Weight of 1 | Highest line |
  | --- | --- | --- |
  | Force, Intelligence, Chance, Agilité | 1 | 101 |
  | Vitalité | 0.2 | 505 |
  | Puissance, fixed résistances | 2 | 50 |
  | Critique, Soins | 10 | 10 |
  | Dommages | 20 | 5 |
  | Elemental, critical and pushback damage | 5 | 20 |
  | % résistance of an element | 6 | 16 |
  | % Dommages | 15 | 6 |

  So "+4 % Critique" only goes on items with 6 % Critique or less. The form lowers a value that is past
  the limit on its own. The weights come from community rune tables, which agree but for Vitalité (0.25
  in some) and Renvoi (5 in one).

**In the model**

- One integer per exo kind counts how many are used.
- For every subset of kinds, the exos used are at most the worn items that can take one of them
  (Hall's condition), so a placement always exists.
- The placement itself is computed afterwards by bipartite matching.

## % Dommages exos and overs

The "Dommages (%)" row (same list, +1 % by default) lets the solver add % Dommages
to any item without listing them. On an item without that line it is an exo, else an over: the build says
which (`addedLines` in `weight.ts`); below, "over" stands for both. The player picks the most it may add to an item (1 to 3 %);
the solver shares it between sorts and distance, mêlée or armes, e.g. +2 % sorts and +1 % distance.

**Rules** (`src/lib/core/pctOver.ts`)

- It takes the place of the item's exo, over or trans, and goes on the items an exo can go on, plus shields.
- The total is what the over **adds**: the item's own lines don't count (they did until January 2027).
- **The game's limit**: a line can't weigh more than 101 after forgemagie, nor can an item's overs all
  together. 1 % Dommages weighs 15, so a line stops at 6 %. The room of an item is
  one number for the four stats, that of its highest line: one with 4 % sorts can get +2 %, one with 6 % mêlée nothing.

**In the model**

- One integer per "room" left on an item counts the overs on such items (at most the worn ones), and
  one per stat holds what the overs add to it. The sum over the stats is at most the room used.
- They share the placement constraints and cuts of exos and trans runes.
- The model is linear, so it tends to put everything in one stat, while two multipliers are worth
  most when they are close. So every build's overs are shared again with the exact formula
  (`bestSpread`) before it is compared.
- **First build**: found without overs, then every item that can take one gets it.
- **Dominance pruning**: an item is not removed by one that has less room.

At 45 s on one solve at a time, with a total of 3 %: Huppermage 1 442 → 1 885, Eniripsa 3 341 →
4 015.

## % Résistances exos and overs

The "Résistances (%)" row (same list, +3 % by default) does the same for % Rés. Neutre, Terre,
Feu, Eau and Air: up to 5 % per item, shared between the elements as the constraints or weights need.

- It takes the place of the item's exo, over or trans, a % Dommages over included, on the same items.
- The total is what the over **adds**: the item's own lines don't count, since nearly every high-level
  item with % résistances has 5 % or more already.
- **The game's limit**: 1 % résistance weighs 6 and a line at most 101, so an over never takes a line past
  **16 %**. An item with 15 % Feu can get +1 % Feu, or +5 % of another element. The
  weights come from community rune tables, which agree.
- **In the model**: items with the same room for each element form a class (about 25 of them, most items
  being in the one with room for 5 % everywhere). Per class, one integer counts the overs and one per
  element holds what they add to it, at most the class's room times the count.
- **Afterwards** they are laid out on the items (`spreadRes`), each element first where the item's own line
  is lowest, and those the constraints don't need are taken off (`trimRes`).

For 12 PA, 6 PM and 30 % everywhere, at 45 s on four solves at a time: Huppermage 1 434 → 1 545.

## Runes de transcendance

The "Runes de transcendance" switch (under "Runes" in the same card, with the Dracorunes; on by default) lets the solver add one
trans rune to items: Ta / Pata / Rata. For example:

| Rune | Bonus |
| --- | --- |
| Pata Cri | +2 % Critique |
| Pata Do Cri | +8 Dommages Critiques |
| Ta Do Per So | +1 % Dommages aux sorts |
| Rata Ine | +20 Intelligence |

The runes, their bonuses and their caps are the Dofus wiki's "Transcendence Rune" table
(`TRANS_RUNES` in `trans.ts`).

### Rules

- **One trans per item**, never on an item that has an exo or an over.
- **Not on** Dofus, trophies, prysmaradites, pets or mounts. Shields can take one (unlike exos).
- **Cap**: each rune has a highest value the item's line of that stat may have before the rune
  (the wiki's "max pre-transcended stat"). A stat the item does not have always fits.

  | Rune | Ta | Pata | Rata |
  | --- | --- | --- | --- |
  | Vitalité (Vi) | up to 301 | 204 | 105 |
  | Critique (Cri) | up to 6 % | 2 % | |
  | Dommages aux sorts (Do Per So) | up to 3 % | | |

- **With a Dracorune**: a Dracorune can still go on a transcended item. Since a Dracorune moves or
  merges elemental lines, elemental trans runes (characteristics, damages, resistances,
  Puissance) only go on items without a Dracorune. The others go on draconized items too.

### In the model

Trans runes are counted like exos, not as item copies.

- **Counting**: one integer per rune kind (stat and rank, for the stats where more is better)
  counts how many are used.
- **Within one stat**: the ranks' caps are nested (Rata fits on fewer items than Pata, Pata than
  Ta). So "the runes of the k tightest ranks are at most the worn items the k-th fits on" is
  Hall's condition for that stat, exactly.
- **Across stats**, only two limits are set upfront:
  - all trans and exos together: at most the worn items that can take one,
  - elemental trans: at most the worn items without a Dracorune.
- **Placement**, after each solve:

```mermaid
flowchart LR
    S[Solve] --> M[Place exos and runes<br/>by bipartite matching]
    M -->|all placed| OK[Done]
    M -->|some can't be placed| C["Add the kinds that outnumber<br/>their items as a cut<br/>(Hall's condition for that subset)"]
    C -->|"re-solve, up to 3 times"| S
```

- The cut is added to every later model. Builds are re-scored exactly in any case.
- **First build**: found without trans (like exos, they slow it down). Then the best trans are put
  on it by exact swaps: each worn item's trans changed, added or taken off, also in the final
  polish.
- **Dominance pruning**: a variant only removes another if it still beats it once each takes its
  best trans of the same stat. The weaker item may fit a bigger rune: its line under a tighter
  cap, or no Dracorune in the way.

### Tried and dropped: trans as item copies

Trans runes as item copies (one per stat that helps) were tried first:

- 4 to 5× the candidates, since set items are never pruned,
- about 3× fewer solves in the same time.

With 180 s on 2 cores:

| Query | Counted kinds (kept) | Item copies |
| --- | --- | --- |
| Tank | 8 475 | 8 425 |
| Eniripsa | 3 562 | 3 514 |
| Huppermage crit | 6 071 | 5 953 |
| Huppermage | 1 615 | 1 531 |

Runes left unplaced after a solve with counted kinds: none on Huppermage, 2 in 10 000 on Eniripsa
and crit, about 5 % on tank (mostly Ivoire items, which take no elemental trans).

[← Back to the README](../README.md)
