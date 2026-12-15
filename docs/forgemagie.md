# Forgemagie: Dracorunes, exos and trans runes

The rules the solver follows for each kind of rune, and how each is put in the model.

## Dracorunes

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

## Exos and overs

In "Exos et overs disponibles" you list the exos/overs you can make (`+1 PA ×2`, `+1 PO`,
`+4 % Critique`, …). The solver decides which items get them, one per item: PA, PM, PO and
summons only on an item that has no line of that stat, never on Dofus, trophies, pets, mounts or
shields. In the model, one integer per exo kind counts how many are used, and for every subset of
kinds the exos used are at most the worn items that can take one of them (Hall's condition), so a
placement always exists; it is computed afterwards by bipartite matching. An exo only counts if
its stat is in a constraint or the objective.

## Runes de transcendance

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

[← Back to the README](../README.md)
