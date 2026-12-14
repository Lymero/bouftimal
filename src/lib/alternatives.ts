/**
 * "What if" swaps: the best other items for one slot of a solved build, each evaluated exactly
 * with the rest of the build unchanged (same characteristic points, no Dracorune or exo on the
 * new item). Same evaluation as the solver's last phase (core/swaps.ts), so a swap shown as
 * better without ⚠ cannot exist on a finished search's build.
 */
import { resolveCombo } from './core/prepare';
import type { SolveQuery } from './core/query';
import type { SolvedBuild } from './core/solve';
import { evaluateVariants, slotSwaps, type SwapContext } from './core/swaps';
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

export function slotAlternatives(data: GameData, query: SolveQuery, build: SolvedBuild, replaced: ItemVariant, n = 5): SlotAlternative[] {
	const ctx: SwapContext = {
		data,
		query,
		sets: new Map<number, ItemSet>(data.sets.map((s) => [s.id, s])),
		combo: resolveCombo(data, query)
	};
	const base = evaluateVariants(ctx, build.variants, build.allocation);
	const out: SlotAlternative[] = slotSwaps(ctx, build.variants, build.allocation, replaced, base.evaluation).map((sw) => {
		const alt: SlotAlternative = { item: sw.item, deltaScore: sw.score - base.score, breaks: sw.breaks };
		if (sw.evaluation.damage && base.evaluation.damage) alt.deltaDamage = sw.evaluation.damage.expected - base.evaluation.damage.expected;
		return alt;
	});
	// Swaps that keep every constraint first, then by objective.
	out.sort((a, b) => Number(a.breaks) - Number(b.breaks) || b.deltaScore - a.deltaScore);
	return out.slice(0, n);
}
