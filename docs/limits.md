# Known limits (v1)

- On large queries the result is the best found within the time budget, not always the proven
  optimum (see [search.md](search.md)). Small or tightly constrained queries are solved exactly.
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
  out. Its crit chance is the weapon's own percentage plus Critique, like a spell's. A critical
  hit adds the weapon's crit bonus to the base of each damage line, before the characteristics
  scale it; that the bonus counts once per line is worth checking in game.
- Item conditions are checked against your total stats, including the item itself.

[← Back to the README](../README.md)
