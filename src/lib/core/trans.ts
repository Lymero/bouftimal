/**
 * Runes de transcendance ("trans"): a last forgemagie rune that adds one stat line (+2 % Critique,
 * +8 Dommages Critiques, +1 % Dommages aux sorts, …) and locks the item against any later
 * forgemagie. The solver may add one to any item it picks, when the option is on.
 *
 * Rules (Dofus forgemagie; runes, bonuses and caps from the Dofus wiki's "Transcendence Rune" table):
 * - One trans per item, and never on an item that has an exo or an over: an item gets either one
 *   exo/over from the "Exos et overs" list or one trans, not both.
 * - Not on Dofus, trophies, prysmaradites, pets, mounts or shields (like exos, see `canExo`).
 * - Cap: each rune has a highest value the item's line of that stat may have before the rune
 *   ("max pre-transcended stat"): Ta Vi up to 301 Vitalité, Pata Vi up to 204, Rata Vi up to 105;
 *   Pata Cri up to 2 % Critique, Ta Cri up to 6 %. A stat the item does not have always fits.
 * - A Dracorune can still be applied to a transcended item, after the trans. Elemental lines
 *   (characteristics, damages, resistances, Puissance, Dommages) are what Dracorunes move or
 *   merge, so their trans runes are only placed on items without a Dracorune (whose result
 *   would depend on the order); other trans runes go on draconized items too.
 */
import { canExo } from './exo';
import { ELEMENT_DAMAGE, ELEMENT_RES_FIXED, ELEMENT_RES_PCT, ELEMENT_STAT, ELEMENTS, type StatKey } from './stats';
import type { ItemVariant } from './types';

export type TransRank = 'ta' | 'pata' | 'rata';

export interface TransRune {
	stat: StatKey;
	rank: TransRank;
	value: number;
	/** Highest value the item's line of that stat may have before the rune. */
	cap: number;
}

/** "Ta", "Pata", "Rata": the rune's rank as the game names it. */
export const transRankLabel = (rank: TransRank) => rank[0].toUpperCase() + rank.slice(1);

/** [bonus, cap] per rank (Ta, Pata, Rata); undefined where the rank does not exist. */
type Tiers = [ta?: [number, number], pata?: [number, number], rata?: [number, number]];

const RANKS: readonly TransRank[] = ['ta', 'pata', 'rata'];
const runes = (stats: readonly StatKey[], tiers: Tiers): TransRune[] =>
	stats.flatMap((stat) => tiers.flatMap((t, i) => (t ? [{ stat, rank: RANKS[i], value: t[0], cap: t[1] }] : [])));

/** Every trans rune of the game, with its bonus and cap (Dofus wiki, "Transcendence Rune"). */
export const TRANS_RUNES: readonly TransRune[] = [
	...runes(
		['strength', 'intelligence', 'chance', 'agility'],
		[
			[10, 61],
			[15, 41],
			[20, 21]
		]
	),
	...runes(
		ELEMENTS.map((e) => ELEMENT_DAMAGE[e]),
		[
			[2, 12],
			[4, 8],
			[6, 4]
		]
	),
	...runes(
		['vitality'],
		[
			[50, 301],
			[75, 204],
			[100, 105]
		]
	),
	...runes(
		['initiative'],
		[
			[100, 610],
			[150, 410],
			[200, 210]
		]
	),
	...runes(
		['power'],
		[
			[6, 30],
			[9, 20],
			[12, 10]
		]
	),
	...runes(
		ELEMENTS.map((e) => ELEMENT_RES_PCT[e]),
		[[2, 3]]
	),
	...runes(
		['pushRes'],
		[
			[9, 20],
			[12, 10]
		]
	),
	...runes(
		['critRes'],
		[
			[9, 17],
			[12, 10]
		]
	),
	...runes(
		['apReduction', 'mpReduction'],
		[
			[2, 8],
			[3, 5],
			[4, 3]
		]
	),
	...runes(
		['apParry', 'mpParry'],
		[
			[2, 8],
			[4, 5],
			[6, 3]
		]
	),
	...runes(
		['pods'],
		[
			[100, 250],
			[200, 150],
			[400, 84]
		]
	),
	...runes(
		['dodge', 'lock'],
		[
			[4, 15],
			[6, 10],
			[8, 5]
		]
	),
	...runes(
		['critDamage', 'pushDamage'],
		[
			[6, 8],
			[8, 4]
		]
	),
	...runes(
		['heals'],
		[
			[4, 6],
			[7, 4],
			[10, 2]
		]
	),
	...runes(
		['crit'],
		[
			[1, 6],
			[2, 2]
		]
	),
	...runes(['rangedDmgPct', 'meleeDmgPct', 'spellDmgPct', 'weaponDmgPct', 'rangedResPct', 'meleeResPct'], [[1, 3]])
];
/** Stats a Dracorune can move or merge: their trans runes only go on items without one. */
export const DRACORUNE_STATS: ReadonlySet<StatKey> = new Set<StatKey>([
	...ELEMENTS.flatMap((e) => [ELEMENT_STAT[e], ELEMENT_DAMAGE[e], ELEMENT_RES_PCT[e], ELEMENT_RES_FIXED[e]]),
	'power',
	'damage'
]);

/** Whether the cap lets this rune go on an item with these stats. */
export function transFits(stats: ItemVariant['stats'], rune: TransRune): boolean {
	return (stats[rune.stat] ?? 0) <= rune.cap;
}

/** Whether a variant can still take a trans (forgemageable, no exo or trans yet). */
export function canTrans(v: ItemVariant): boolean {
	return canExo(v.item) && !v.exo && !v.trans;
}

/** The best trans of each stat that fits on this variant (higher ranks first). */
export function bestTransRunes(v: ItemVariant, wanted: (k: StatKey) => boolean = () => true): TransRune[] {
	if (!canTrans(v)) return [];
	const best = new Map<StatKey, TransRune>();
	for (const r of TRANS_RUNES) {
		if (!wanted(r.stat) || (v.rune && DRACORUNE_STATS.has(r.stat)) || !transFits(v.stats, r)) continue;
		const cur = best.get(r.stat);
		if (!cur || r.value > cur.value) best.set(r.stat, r);
	}
	return [...best.values()];
}

export function withTrans(v: ItemVariant, rune: TransRune): ItemVariant {
	return {
		...v,
		key: `${v.key}+trans:${rune.stat}:${rune.rank}`,
		trans: rune,
		stats: { ...v.stats, [rune.stat]: (v.stats[rune.stat] ?? 0) + rune.value }
	};
}

/** One variant per stat that matters: the variant with the best trans of that stat that fits. */
export function transVariants(v: ItemVariant, wanted: (k: StatKey) => boolean): ItemVariant[] {
	return bestTransRunes(v, wanted).map((r) => withTrans(v, r));
}
