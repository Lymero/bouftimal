# Known limits (v1)

## Search

- **Not always the proven optimum**: when the time runs out, the result is the best found until then, and the
  page says so. A search that ends sooner went through every build (see [the exact search](search.md#5-exact-search)):
  none scores more than 0.1 % above Stuff 1 (0 % without spells).
- **Pruning before solving**: to keep the model small, variants that are worse on every stat that
  matters are removed first. Conditions of other items (`CA>300`, …) are not taken into account
  there, except PA/PM. So in rare cases a variant that would only have helped meet another item's
  condition is removed.
- **Exos slow the model down**: on big stat-target queries, give the search more time (e.g. 60 s)
  to see them used. An item that would only be worth wearing because it can take an exo may be
  removed before solving.
- **Tests and scripts** run HiGHS in-process (Node), where an overrunning solve can't be stopped:
  a query there can take longer than its budget. The website is not affected.

## Items and forgemagie

- **Rolls** are "perfect" (or average / minimum).
- **Exos and overs**: the only ones used are the ones you list, and those of the Dommages (%) and Résistances (%) rows.
  None takes a line past the game's limit (a weight of 101), except in builds opened from an older link,
  which show as they were shared. A % Dommages over skips an item that has a % Dommages line at the limit (6 %)
  already, even when it could go to another of the four stats.
- **Dracorunes** are never applied to Dofus, trophies, prysmaradites, pets or mounts. Shields can
  receive one, since they are smithmagicked with Façomage.
- **Trans runes**: the caps come from the Dofus wiki, which has no Neutral line, so Neutral damage
  and resistance runes take the other elements' values. The rune's own level is not checked
  against the item's.
- **Item passives** (Dofus, legendary items) are shown in the tooltip but not counted, unless
  "Effets d’objets au max" is on (see [features.md](features.md#item-effects-at-their-maximum)). One
  exception, listed in `PASSIVE_STATS` (`scripts/normalize.ts`): the Dofus Tacheté counts as
  +20 Dommages, although in game the bonus only starts once the bearer has dealt damage that turn.
- **Passives at their maximum** are assumed active whatever the combo: Turquoise without a crit, or
  the Dofus Ébène's +10 % distance with ranged spells only (in game, melee hits raise it).
- **% Dommages finaux**: several bonuses are added up, then multiply every line, poisons included.
  To check in game: no source found says how they combine.
- **Item conditions** are checked against your total stats, including the item itself.
- **Unusable items** (game-master items, items reserved to one named character) are left out of
  the data.

## Spells and weapons

**Spells**

- Left out: lines that need an in-fight state, a counter or a set-up. Torrent Arcanique, for
  example, is computed without its combination bonuses.
- Left out too: the higher line on shielded targets (Flèche Perforante, Flèche d'Abolition) and the
  delayed hit of Flèche Persécutrice (target out of sight).
- **Concentration de Chakra** counts once per trap that hits the target: its number of casts is the
  number of traps, and its PA are counted once. It hits as an ordinary life steal (fixed damage and
  % Dommages included), as the game data describes it.
- Lines that are alternatives count once, at the highest: Jormun (up to the Lance), Pyrolyse
  (smallest Bellaura), Mot Alchimique (one element, the caster's best). See `SPELL_RULES` in
  `scripts/normalize.ts`.
- Pandawa throws (Propulsion, Pandikulation, Eau-de-vie, Brancard, Cascade) and Moulin Rouge count one
  hit per target: the game data has the same line two or three times, once per zone.
- Counted: lines in the best, worst or a random element, and poisons.
- **Poisons count one tick per cast**, however long they last (the owner's call). They can crit when
  the spell can: the tick then uses the spell's critical roll.
- **Bonuses on poisons**: Dommages and the element's Dommages are added to the tick (the owner's word),
  then Dommages critiques on a crit and % Dommages aux sorts (likely, not checked in game: no source
  states it). % distance and % mêlée are left out. Chardons Ardents takes no fixed damage (`noFixed`),
  its damage depending on the MP the target uses, but it does take % Dommages aux sorts.

**Weapon hits**

- A weapon hit can join the combo only once its weapon is imposed: the search does not pick a
  weapon for its hit.
- **Elemental forgemagie**: its row above the grid has an "FM" menu with the level 80 potions
  (Incendie, Tsunami, Séisme, Ouragan).
  - Every neutral damage line turns into that element at 100 %, as the game data says.
  - So does every neutral life steal: Masse de Glourdorak, whose lines are all steals, gets the
    menu too. The card marks steal lines "(vol)".
  - The weaker level 20 potions are not offered.
- **Counted**: damage and life-steal lines (a steal hits like damage).
- **Left out**: other effects (AP or MP removal, heals, pushes), and one unknown effect (3001, on
  23 weapons).
- **Crits**: the crit chance is the weapon's own percentage plus Critique, like a spell's. A
  critical hit adds the weapon's crit bonus to the base of each damage line, before the
  characteristics scale it. That the bonus counts once per line is worth checking in game.

[← Back to the README](../README.md)
