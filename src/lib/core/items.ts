import type { StatVec } from './stats';
import type { Item, ItemSet, RollMode, StatLine } from './types';

/**
 * Classes of items a search can do without ("Exclure un type"), by DofusDB item type; all weapon types are one class. Share links
 * write a class as its place here: new ones go at the end.
 */
export const ITEM_CLASSES = ['dofus', 'trophy', 'prysmaradite', 'shield', 'pet', 'petsmount', 'mount', 'weapon'] as const;
export type ItemClass = (typeof ITEM_CLASSES)[number];

const CLASS_OF_TYPE: Partial<Record<number, ItemClass>> = {
	23: 'dofus',
	151: 'trophy',
	217: 'prysmaradite',
	82: 'shield',
	18: 'pet',
	121: 'petsmount',
	331: 'mount', // Dragodindes
	332: 'mount', // Muldos
	333: 'mount' // Volkornes
};

/** The class an item belongs to; undefined for the ones that can only be excluded one by one. */
export const itemClass = (item: Item): ItemClass | undefined => (item.slot === 'weapon' ? 'weapon' : CLASS_OF_TYPE[item.typeId]);

/** Items left out of a search, one by one or with their class. */
export function exclusionFilter(query: { excludedItems: number[]; excludedClasses?: ItemClass[] }): (item: Item) => boolean {
	const ids = new Set(query.excludedItems);
	const classes = new Set<ItemClass | undefined>(query.excludedClasses);
	return (item) => ids.has(item.id) || classes.has(itemClass(item));
}

export function rollLine(line: StatLine, mode: RollMode): number {
	const lo = Math.min(line.min, line.max);
	const hi = Math.max(line.min, line.max);
	// "max" = the most favourable roll: highest bonus, smallest malus.
	if (mode === 'max') return hi;
	if (mode === 'min') return lo;
	return Math.floor((lo + hi) / 2);
}

export function resolveItemStats(item: Item, mode: RollMode): StatVec {
	const out: StatVec = {};
	for (const l of item.lines) {
		const v = rollLine(l, mode);
		if (v === 0) continue;
		const next = (out[l.stat] ?? 0) + v;
		if (next === 0) delete out[l.stat];
		else out[l.stat] = next;
	}
	return out;
}

/** Set bonus for k worn items of the set (bonuses are not cumulative across thresholds). */
export function setBonus(set: ItemSet, count: number): StatVec {
	if (count <= 0) return {};
	const idx = Math.min(count, set.bonuses.length - 1);
	return set.bonuses[idx] ?? {};
}

/** Two copies of the same ring are allowed only if the ring is not part of a set. */
export function maxCopies(item: Item): number {
	return item.slot === 'ring' && item.setId === undefined ? 2 : 1;
}
