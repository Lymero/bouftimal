# Features in detail

## Spell combos

"Sorts à maximiser" takes one spell or several, each with a number of casts.

**Scoring**

- The objective is the sum of **casts × expected damage**.
- Each spell keeps its own base crit chance. A crit level of the solver is "Critique ≥ N", and
  each spell then crits with **min(100 %, its base crit + N)**.
- Each spell is cast at **range or in melee**: it takes the % Dommages distance or mêlée, and the
  target's % Résistance of that range. The model linearizes the multipliers per range.
  - The Distance / Mêlée switch ("Type de dégâts") sets the default.
  - A weapon hit's own switch, or a spell's setting kept in a link, overrides it.

**The spell grid**

- A click picks a spell (or takes off a cast); the small **+** adds one.
- A spell's card (on hover) is read-only: name, AP, damage, crit chance. On a touch screen the tap
  that picks the spell also opens it right above the tile, with buttons to change its casts; a tap on
  the card closes it.
- Under the grid, one line counts the spells picked.

**Weapon hits**

- An imposed weapon's hit is not in the grid but on one row above it, with its settings: casts,
  Distance / Mêlée and forgemagie. Choosing one picks the hit.
- The weapon's tooltip in a build then gives its hit in the FM element.
- What weapon hits count and leave out: see [limits.md](limits.md#spells-and-weapons).

## Target resistances

"Résistances de la cible" (under the spell options) scores damage against a target, instead of a
dummy with 0 % everywhere (which stays the default). Presets give rough level-200 PvP profiles to
start from.

Each hit, after the caster's multipliers, goes through:

```mermaid
flowchart LR
    D[Damage after<br/>caster multipliers] --> R1["Target % Distance / Mêlée<br/>resistance"]
    R1 --> R2["minus fixed resistance of the element<br/>(+ Résistances critiques on a crit)"]
    R2 --> R3["% resistance of the element"]
    R3 --> F["Floored at 0"]
```

- Poison ticks take the element's resistances, and Rés. critiques on a crit; life-based lines the
  element's only.
- In the model, the % resistances scale each element's coefficients and the fixed ones are a
  constant after the multipliers, so the solver stays linear.

## Excluding whole types of items

"Exclure un type" (Objets card) leaves out every Dofus, trophée, prysmaradite, bouclier, familier,
montilier, monture (Dragodindes, Muldos, Volkornes) or arme, one chip each.

- Excluded items are in no build, no alternative and not in "À la place".
- An imposed item stays, even when its type is excluded.
- Without weapons, the weapon slot stays free: the build is made to stand without one.
- The types come from the DofusDB item type (weapons: from the slot; `CLASS_OF_TYPE` in `src/lib/core/items.ts`), and the
  choice is part of the share link.

## Item effects at their maximum

"Effets d’objets au max" (Objets card, off by default) counts the passives that raise the bearer's
damage as if they were active, at their last stack. The list is `MAX_PASSIVES` in
`src/lib/core/passives.ts`:

| Item | Counted as |
| --- | --- |
| Dofus Turquoise, Pourpre, Vulbis, Dofoozbz, Couronne de Brâm Barbe-Monde | +10 % Dommages finaux |
| Trompe-la-Mort | +7 % Dommages finaux |
| Ardeur d'Oto Mustam | +4 % Dommages finaux |
| Dofus Ébène | +10 % distance and +10 % mêlée |
| Courage de Dame Jhessica | +4 % Dommages sorts |

- Once on, a click on "Tous" under the name lists these items (up to the character's level), all ticked.
  An unticked item (`passivesOff`) can still be picked, for its normal stats only. The choice goes in the
  share links. The list is closed while every item is ticked, and shows open when one is not.
- Vulbis and Trompe-la-Mort don't stack: their condition is assumed to hold.
- Left out: bonuses for one turn, that alternate with a malus, or that depend on the enemies nearby
  (Dofus Nébuleux, Dofus du Cauchemar, Prynyang, Pryximite…).
- **% Dommages finaux** is a stat of its own (`finalDmgPct`), applied last. The model linearizes it
  like the other multipliers.
- The bonus is part of the worn item's stats, but not one of its lines: it doesn't count against a
  trans rune's cap or the total of % Dommages per item, and it isn't sent to DofusBook.

At 45 s on one solve at a time: Huppermage 1 442 → 1 819, Huppermage crit 5 630 → 7 448 (the bonus
itself is most of the gain).

## Low-level set items

**Why**: set items are never removed by dominance pruning (their set bonus could matter), so every
low-level set used to stay in the model.

**What**

- By default, set items **more than 50 levels below the character** are left out.
- Setting: "Objets de panoplie" under Avancé: all levels, −80, −50 or −30.
- Always kept: imposed items, and the items in `KEEP_LOW_SET_ITEMS` (`query.ts`: Gelano, 1 PA on a
  level 60 ring).
- Never cut: items without a set, pets, mounts and Dofus.

**Measured** on 16 varied builds at 30 s (each element, multi, summoner, vita/res, heals, PA/PO,
retrait, level 160 and 170, the 4 benchmarks):

- No build got worse.
- About 2.4× fewer candidates (about 2 000 → 820 at level 200).
- The best build was found 2 to 3 times sooner.

| Best score at 30 s | Without cutoff | With cutoff |
| --- | --- | --- |
| Vita/res | 3 115 | 6 315 |
| Tank | 4 845 | 7 815 |

The two biggest searches gained the most: without the cutoff, 30 s was not enough to look through
their 5 000 candidates.

## Opening a build in DofusBook

"Ouvrir dans DofusBook" opens DofusBook's Dofus-Stuffer import page
(`https://www.dofusbook.net/fr/equipement/dofus-stuffer/objets?stuff=…`) in your own browser.

- **Pre-filled** with the items, the characteristic points and the scrolls.
- **Dracorunes and exos**: DofusBook has no field for "this ring has a Dracorune", so what they
  change is summed into DofusBook's "Forgemagie globale". The totals match; "Copier le détail"
  says which item carries what.
- **Saving**: save the stuff from DofusBook to keep it in your account.
- **Privacy**: no DofusBook login goes through this site.

[← Back to the README](../README.md)
