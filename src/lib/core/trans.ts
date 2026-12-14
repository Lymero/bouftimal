/**
 * Runes de transcendance ("trans"): a last forgemagie rune that adds one stat line (+2 % Critique,
 * +8 Dommages Critiques, +1 % Dommages aux sorts, …) and locks the item against any later
 * forgemagie. The solver may add one to any item it picks, when the option is on.
 *
 * Rules (Dofus forgemagie; the rune list is the in-game one, 81 runes in three ranks):
 * - One trans per item, and never on an item that has an exo or an over: an item gets either one
 *   exo/over from the "Exos et overs" list or one trans, not both.
 * - Not on Dofus, trophies, prysmaradites, pets, mounts or shields (like exos, see `canExo`).
 * - Threshold: when the item already has a line of the rune's stat, that line's weight plus the
 *   rune's weight (Ta 40, Pata 60, Rata 80) must stay at most 100. So a Ta Vi (+50) goes on items
 *   with up to 300 Vitalité, a Pata Vi (+75) up to 200 and a Rata Vi (+100) up to 100; a Pata Cri
 *   (+2 %) up to 4 % Critique. A stat the item does not have is always allowed.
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
}

/** "Ta", "Pata", "Rata": the rune's rank as the game names it. */
export const transRankLabel = (rank: TransRank) => rank[0].toUpperCase() + rank.slice(1);

/** Weight a trans rune counts for in the threshold, by rank. */
export const TRANS_RANK_WEIGHT: Record<TransRank, number> = { ta: 40, pata: 60, rata: 80 };

/** Line weight + rune weight may not go past this. */
export const TRANS_LIMIT = 100;

/** Forgemagie weight of one point of each stat (the rune weights of the game). */
export const STAT_WEIGHT: Partial<Record<StatKey, number>> = {
	vitality: 0.2,
	strength: 1,
	intelligence: 1,
	chance: 1,
	agility: 1,
	power: 2,
	crit: 10,
	critDamage: 5,
	neutralDamage: 5,
	earthDamage: 5,
	fireDamage: 5,
	waterDamage: 5,
	airDamage: 5,
	pushDamage: 5,
	heals: 10,
	initiative: 0.1,
	pods: 0.25,
	lock: 4,
	dodge: 4,
	apReduction: 7,
	mpReduction: 7,
	apParry: 7,
	mpParry: 7,
	critRes: 2,
	pushRes: 2,
	neutralResPct: 6,
	earthResPct: 6,
	fireResPct: 6,
	waterResPct: 6,
	airResPct: 6,
	spellDmgPct: 15,
	weaponDmgPct: 15,
	rangedDmgPct: 15,
	meleeDmgPct: 15,
	rangedResPct: 15,
	meleeResPct: 15
};

const ranks = (stat: StatKey, ta?: number, pata?: number, rata?: number): TransRune[] =>
	(
		[
			['ta', ta],
			['pata', pata],
			['rata', rata]
		] as const
	)
		.filter(([, v]) => v !== undefined)
		.map(([rank, value]) => ({ stat, rank, value: value! }));

/**
 * The trans runes of the game (values read from the in-game items). Pata Ré Cri and Rata Pod
 * are left out: their values could not be checked.
 */
export const TRANS_RUNES: readonly TransRune[] = [
	...(['strength', 'intelligence', 'chance', 'agility'] as const).flatMap((k) => ranks(k, 10, 15, 20)),
	...ranks('vitality', 50, 75, 100),
	...ranks('power', 6, 9, 12),
	...ranks('heals', 4, 7, 10),
	...ELEMENTS.flatMap((e) => ranks(ELEMENT_DAMAGE[e], 2, 4, 6)),
	...ranks('crit', 1, 2),
	...ranks('critDamage', 6, 8),
	...ranks('pushDamage', 6, 8),
	...ranks('critRes', 9),
	...ranks('pushRes', 9, 12),
	...(['apReduction', 'mpReduction'] as const).flatMap((k) => ranks(k, 2, 3, 4)),
	...(['apParry', 'mpParry'] as const).flatMap((k) => ranks(k, 2, 4, 6)),
	...(['lock', 'dodge'] as const).flatMap((k) => ranks(k, 4, 6, 8)),
	...ranks('initiative', 100, 150, 200),
	...ranks('pods', 100, 200),
	...ELEMENTS.flatMap((e) => ranks(ELEMENT_RES_PCT[e], 2)),
	...(['spellDmgPct', 'weaponDmgPct', 'rangedDmgPct', 'meleeDmgPct', 'rangedResPct', 'meleeResPct'] as const).flatMap((k) => ranks(k, 1))
];

/** Stats a Dracorune can move or merge: their trans runes only go on items without one. */
export const DRACORUNE_STATS: ReadonlySet<StatKey> = new Set<StatKey>([
	...ELEMENTS.flatMap((e) => [ELEMENT_STAT[e], ELEMENT_DAMAGE[e], ELEMENT_RES_PCT[e], ELEMENT_RES_FIXED[e]]),
	'power',
	'damage'
]);

/** Whether the threshold lets this rune go on an item with these stats. */
export function transFits(stats: ItemVariant['stats'], rune: TransRune): boolean {
	const line = stats[rune.stat] ?? 0;
	if (line <= 0) return true;
	return line * (STAT_WEIGHT[rune.stat] ?? 0) + TRANS_RANK_WEIGHT[rune.rank] <= TRANS_LIMIT + 1e-9;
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
