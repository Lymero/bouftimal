/**
 * "Passifs au maximum": what the passives of some items give once at their maximum, for the option
 * that counts them (query.maxPassives). Off by default: these bonuses depend on how the fight goes.
 *
 * Counted: the passives that raise the bearer's damage by a %, building up over the fight (at their
 * last stack), and two that are all or nothing (Vulbis, Trompe-la-Mort), as if their condition held.
 * Left out: bonuses for a single turn, that alternate with a malus, or that depend on how many
 * enemies stand near (Dofus Nébuleux, Dofus du Cauchemar, Prynyang, Pryximite…).
 */
import { dracoruneVariants, type VariantFilter } from './dracorune';
import { resolveItemStats } from './items';
import type { StatVec } from './stats';
import type { Item, ItemVariant, RollMode } from './types';

export const MAX_PASSIVES: Readonly<Record<number, StatVec>> = {
	739: { finalDmgPct: 10 }, // Dofus Turquoise: 1 % per critical hit, 10 times
	694: { finalDmgPct: 10 }, // Dofus Pourpre: 1 % per attack taken, 10 times
	31794: { finalDmgPct: 10 }, // Dofoozbz: 1 % per attack on a summon, 10 times
	20359: { finalDmgPct: 10 }, // Couronne de Brâm Barbe-Monde: 2 % per AP or MP removal attempt, 5 times
	32114: { finalDmgPct: 4 }, // Ardeur d'Oto Mustam: 1 % per living enemy, 4 times
	6980: { finalDmgPct: 10 }, // Dofus Vulbis: 10 % when not attacked since the last turn
	20358: { finalDmgPct: 7 }, // Trompe-la-Mort: 7 % above 50 % of life
	7114: { rangedDmgPct: 10, meleeDmgPct: 10 }, // Dofus Ébène: 2 % melee per ranged attack and the reverse, 5 times
	20366: { spellDmgPct: 4 } // Courage de Dame Jhessica: 1 % per enemy touched, 4 times
};

export interface VariantOptions {
	rollMode: RollMode;
	maxPassives?: boolean;
	/** Items whose passive is left out all the same. */
	passivesOff?: readonly number[];
}

/** An item as worn without any forgemagie: its rolls, and its passive when the option counts it. */
export function plainVariant(item: Item, { rollMode, maxPassives, passivesOff }: VariantOptions): ItemVariant {
	const stats = resolveItemStats(item, rollMode);
	const passive = maxPassives && !passivesOff?.includes(item.id) ? MAX_PASSIVES[item.id] : undefined;
	if (!passive) return { item, key: String(item.id), stats };
	for (const [k, v] of Object.entries(passive) as Array<[keyof StatVec, number]>) stats[k] = (stats[k] ?? 0) + v;
	return { item, key: String(item.id), stats, passive };
}

/** The Dracorune variants of a plain variant (they keep its passive). */
export function runeVariants(plain: ItemVariant, filter?: VariantFilter): ItemVariant[] {
	const out = dracoruneVariants(plain.item, plain.stats, filter);
	return plain.passive ? out.map((v) => ({ ...v, passive: plain.passive })) : out;
}
