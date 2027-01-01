/**
 * Exos and overs: extra stat lines added by forgemagie that the player can provide
 * ("+1 PA", "+1 PO", "+4 % Critique", …). One per item. The solver decides which items get them.
 */
import type { StatKey } from './stats';
import type { Item, ItemVariant } from './types';
import { lineRoom } from './weight';

export interface ExoOffer {
	stat: StatKey;
	value: number;
	/** How many of these the player can make. */
	count: number;
}

/** True exos: only possible on an item that has no line of that stat at all. */
export const EXO_ONLY_STATS: readonly StatKey[] = ['ap', 'mp', 'range', 'summons'];

/**
 * Exos that count once on a character, however many items have one: "1 PA, 1 PM et 1 bonus de portée au
 * maximum pour l'ensemble des forgemagies exotiques portées" (devblog of update 2.3.4).
 */
export const SINGLE_EXOS: readonly StatKey[] = ['ap', 'mp', 'range'];

/** From this count on, an exo or over is for every item (no build has more items that can take one). */
export const EXO_EVERYWHERE = 8;

/** Most distinct exo kinds handled at once (the model has one constraint per subset of kinds). */
export const MAX_EXO_KINDS = 6;

/** Items that can be forgemaged: not Dofus/trophies/prysmaradites, pets/mounts or shields. */
export function canExo(item: Item): boolean {
	return item.slot !== 'dofus' && item.slot !== 'pet' && item.slot !== 'shield' && !item.prysmaradite;
}

/** Whether this exo or over can go on the item, within the game's limit on a line (see weight.ts). */
export function exoEligible(v: ItemVariant, { stat, value }: { stat: StatKey; value: number }): boolean {
	if (!canExo(v.item)) return false;
	if (EXO_ONLY_STATS.includes(stat) && v.item.lines.some((l) => l.stat === stat)) return false;
	return value <= 0 || value <= lineRoom(v, stat);
}

/** Merges duplicates, drops empty lines and keeps at most MAX_EXO_KINDS kinds. */
export function normalizeExos(exos: ExoOffer[] | undefined): ExoOffer[] {
	const byKey = new Map<string, ExoOffer>();
	for (const e of exos ?? []) {
		const count = Math.floor(e.count);
		if (!e.value || !(count > 0)) continue;
		const key = `${e.stat}:${e.value}`;
		const cur = byKey.get(key);
		if (cur) cur.count += count;
		else byKey.set(key, { stat: e.stat, value: e.value, count });
	}
	return [...byKey.values()].slice(0, MAX_EXO_KINDS);
}

/**
 * Places counts[j] exos of kind j on the worn items (one per item, eligible items only), by
 * bipartite matching. The model guarantees a placement exists (Hall's condition); if one can't
 * be completed, the remaining exos are left out.
 */
export function assignExos(variants: ItemVariant[], exos: ExoOffer[], counts: number[]): ItemVariant[] {
	const units: number[] = [];
	exos.forEach((_, j) => {
		for (let k = 0; k < (counts[j] ?? 0); k++) units.push(j);
	});
	const owner: Array<number | undefined> = variants.map(() => undefined); // item -> unit
	const tryUnit = (u: number, seen: Set<number>): boolean => {
		const e = exos[units[u]];
		for (let i = 0; i < variants.length; i++) {
			if (seen.has(i) || variants[i].exo || variants[i].trans || !exoEligible(variants[i], e)) continue;
			seen.add(i);
			const prev = owner[i];
			if (prev === undefined || tryUnit(prev, seen)) {
				owner[i] = u;
				return true;
			}
		}
		return false;
	};
	units.forEach((_, u) => tryUnit(u, new Set()));
	return variants.map((v, i) => {
		const u = owner[i];
		if (u === undefined) return v;
		const e = exos[units[u]];
		return {
			...v,
			key: `${v.key}+exo:${e.stat}:${e.value}`,
			exo: { stat: e.stat, value: e.value },
			stats: { ...v.stats, [e.stat]: (v.stats[e.stat] ?? 0) + e.value }
		};
	});
}
