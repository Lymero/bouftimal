# Features in detail

## Spell combos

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

## Target resistances

"Résistances de la cible" (under the spell options) scores damage against a target instead of a
dummy with 0 % everywhere, which stays the default. Each hit, after the caster's multipliers, takes
the target's % Distance / Mêlée resistance, then its fixed resistance of the element (plus
Résistances critiques on a critical hit), then its % resistance of the element, floored at 0.
Poison ticks and life-based lines take the element's resistances only. In the model the %
resistances scale each element's coefficients and the fixed ones are a constant after the
multipliers, so the solver stays linear. Presets give rough level-200 PvP profiles to start from.

## Low-level set items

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

## Opening a build in DofusBook

"Ouvrir dans DofusBook" opens DofusBook's Dofus-Stuffer import page
(`https://www.dofusbook.net/fr/equipement/dofus-stuffer/objets?stuff=…`) in your own browser,
pre-filled with the items, the characteristic points and the scrolls. DofusBook has no field for
"this ring has a Dracorune", so what Dracorunes and exos change is summed into DofusBook's
"Forgemagie globale". The totals match; "Copier le détail" says which item carries what. Save the
stuff from DofusBook to keep it in your account. No DofusBook login goes through this site.

[← Back to the README](../README.md)
