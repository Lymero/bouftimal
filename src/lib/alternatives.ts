/**
 * "What if" swaps: the best other items for one slot of a solved build, each evaluated exactly
 * with the rest of the build unchanged (same characteristic points, no Dracorune or exo on the
 * new item).
 */
import { evaluateBuild } from './core/evaluate';
import { maxCopies, resolveItemStats } from './core/items';
import { resolveCombo } from './core/prepare';
import type { SolveQuery } from './core/query';
import { exactScore, type SolvedBuild } from './core/solve';
import type { GameData, Item, ItemSet, ItemVariant } from './core/types';

export interface SlotAlternative {
	item: Item;
	/** Objective change (spell damage + weighted stats) vs the current item. */
	deltaScore: number;
	/** Expected combo damage change, when spells are maximised. */
	deltaDamage?: number;
	/** The swap breaks a constraint the current build meets, or an item condition. */
	breaks: boolean;
}

export function slotAlternatives(
	data: GameData,
	query: SolveQuery,
	build: SolvedBuild,
	replaced: ItemVariant,
	n = 5
): SlotAlternative[] {
	const sets = new Map<number, ItemSet>(data.sets.map((s) => [s.id, s]));
	const combo = resolveCombo(data, query);
	const allocation = build.allocation;
	const evaluate = (variants: ItemVariant[]) => {
		const ev = evaluateBuild(variants, sets, query.character, allocation, query.targets, combo, query.range);
		return { ev, score: exactScore(query, ev) };
	};
	const others = build.variants.filter((v) => v !== replaced);
	const base = evaluate(build.variants);
	const metBefore = new Set(base.ev.targets.filter((t) => t.met).map((t) => `${t.stat}${t.op}${t.source}`));

	const excluded = new Set(query.excludedItems);
	const hasShield = others.some((v) => v.item.slot === 'shield');
	const twoHandedWeapon = others.some((v) => v.item.twoHanded);
	const otherPrysma = others.some((v) => v.item.prysmaradite);
	const out: SlotAlternative[] = [];
	for (const item of data.items) {
		if (item.slot !== replaced.item.slot || item.id === replaced.item.id) continue;
		if (item.level > query.character.level || excluded.has(item.id)) continue;
		if (others.filter((v) => v.item.id === item.id).length >= maxCopies(item)) continue;
		if (item.twoHanded && hasShield) continue;
		if (item.slot === 'shield' && twoHandedWeapon) continue;
		if (item.prysmaradite && otherPrysma) continue;
		const variant: ItemVariant = { item, key: String(item.id), stats: resolveItemStats(item, query.rollMode) };
		const { ev, score } = evaluate([...others, variant]);
		const breaks =
			ev.unmetConditions.length > base.ev.unmetConditions.length ||
			ev.targets.some((t) => !t.met && metBefore.has(`${t.stat}${t.op}${t.source}`));
		const alt: SlotAlternative = { item, deltaScore: score - base.score, breaks };
		if (ev.damage && base.ev.damage) alt.deltaDamage = ev.damage.expected - base.ev.damage.expected;
		out.push(alt);
	}
	// Swaps that keep every constraint first, then by objective.
	out.sort((a, b) => Number(a.breaks) - Number(b.breaks) || b.deltaScore - a.deltaScore);
	return out.slice(0, n);
}
