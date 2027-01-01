/**
 * The game's limit on forgemagie. Each point of a stat has a weight; after exos and overs, a line
 * may not weigh more than 101 (unless its natural maximum already does: then that maximum is the
 * limit), nor may what an item's exos and overs add all together. The solver gives an item one of them at
 * most, so the limit on its line covers both.
 *
 * The weights are the community's rune tables (Dofus Fashionista, Sigilos, Forgemaj, Tofus, Dafous),
 * which agree on all of them but two: Vitalité (0.2 here, 0.25 in two of them) and Renvoi (10, 5 in one).
 */
import { STAT_KEYS, type StatKey } from './stats';
import type { ItemVariant } from './types';

const MAX_WEIGHT = 101;

/** Weight of one point of each stat. Stats without a rune are left out. */
const STAT_WEIGHT: Partial<Record<StatKey, number>> = {
	vitality: 0.2,
	wisdom: 3,
	strength: 1,
	intelligence: 1,
	chance: 1,
	agility: 1,
	ap: 100,
	mp: 90,
	range: 51,
	summons: 30,
	crit: 10,
	power: 2,
	damage: 20,
	critDamage: 5,
	neutralDamage: 5,
	earthDamage: 5,
	fireDamage: 5,
	waterDamage: 5,
	airDamage: 5,
	pushDamage: 5,
	heals: 10,
	initiative: 0.1,
	prospecting: 3,
	pods: 0.25,
	lock: 4,
	dodge: 4,
	apReduction: 7,
	mpReduction: 7,
	apParry: 7,
	mpParry: 7,
	neutralResPct: 6,
	earthResPct: 6,
	fireResPct: 6,
	waterResPct: 6,
	airResPct: 6,
	neutralRes: 2,
	earthRes: 2,
	fireRes: 2,
	waterRes: 2,
	airRes: 2,
	critRes: 2,
	pushRes: 2,
	spellDmgPct: 15,
	weaponDmgPct: 15,
	rangedDmgPct: 15,
	meleeDmgPct: 15,
	spellResPct: 15,
	weaponResPct: 15,
	rangedResPct: 15,
	meleeResPct: 15,
	trapDamage: 5,
	trapPower: 2,
	reflect: 10
};

/** Highest value forgemagie can take a line of this stat to (Infinity: no known weight). */
export function maxLine(stat: StatKey): number {
	const w = STAT_WEIGHT[stat];
	// (rounded first: 101 / 0.1 is not exactly 1010)
	return w ? Math.floor(Math.round((MAX_WEIGHT / w) * 1000) / 1000) : Infinity;
}

/** A usual over of a stat, about as hard to make for all of them (a weight of 30): +3 % Critique, +15 Puissance. */
export const usualOver = (stat: StatKey) => Math.max(1, Math.floor(30 / (STAT_WEIGHT[stat] ?? 30)));

/** The item's own line of a stat, without the passive, exo or over counted in the variant's stats. */
export function ownLine(v: ItemVariant, stat: StatKey): number {
	return (v.stats[stat] ?? 0) - (v.passive?.[stat] ?? 0) - (v.pctOver?.[stat] ?? 0) - (v.exo?.stat === stat ? v.exo.value : 0);
}

/** How much forgemagie can add to the item's line of this stat (0: nothing). */
export function lineRoom(v: ItemVariant, stat: StatKey): number {
	// (a Dracorune moves or merges lines: the item's natural maximum no longer says anything)
	const natural = v.rune ? 0 : Math.max(0, ...v.item.lines.filter((l) => l.stat === stat).map((l) => l.max));
	return Math.max(0, Math.max(maxLine(stat), natural) - ownLine(v, stat));
}

/**
 * What forgemagie adds to the item, in the players' words: an exo is a line the item doesn't have, an
 * over raises one it has.
 */
export function addedLines(v: ItemVariant): Array<{ stat: StatKey; value: number; kind: 'exo' | 'over' }> {
	const added = STAT_KEYS.map((stat) => ({ stat, value: (v.pctOver?.[stat] ?? 0) + (v.exo?.stat === stat ? v.exo.value : 0) }));
	return added.filter((l) => l.value).map((l) => ({ ...l, kind: ownLine(v, l.stat) ? 'over' : 'exo' }));
}

/** Whether the exo or over the variant has is one the game allows. */
export function withinLimit(v: ItemVariant): boolean {
	const added = { ...v.pctOver, ...(v.exo ? { [v.exo.stat]: v.exo.value } : {}) };
	return Object.entries(added).every(([k, n]) => n <= 0 || n <= lineRoom(v, k as StatKey));
}
