/**
 * What the Dracorunes of a build are worth: each rune taken off in turn (same build, same
 * characteristic points, the item kept with its exo or trans), and all of them at once. Evaluated exactly,
 * like the "À la place" swaps.
 */
import { resolveCombo } from './core/prepare';
import { plainVariant } from './core/passives';
import { withPct } from './core/pctOver';
import { withinLimit } from './core/weight';
import { withTrans } from './core/trans';
import type { SolveQuery } from './core/query';
import type { SolvedBuild } from './core/solve';
import { evaluateVariants, type SwapContext } from './core/swaps';
import type { GameData, ItemSet, ItemVariant } from './core/types';

export interface RuneGain {
	variant: ItemVariant;
	/** Objective lost without this rune (positive: the rune helps). */
	gain: number;
	/** Without it, a constraint the build meets would break. */
	needed: boolean;
}

export interface RuneValue {
	runes: RuneGain[];
	/** Same build with no rune at all, and whether it still meets every constraint (and the game's limit on overs). */
	stripped: SolvedBuild & { valid: boolean };
}

/** The same item without its Dracorune, keeping its exo, trans or over. */
export function withoutRune(v: ItemVariant, query: SolveQuery): ItemVariant {
	if (!v.rune) return v;
	const plain = plainVariant(v.item, query);
	const t = v.trans ? withTrans(plain, v.trans) : v.pctOver ? withPct(plain, v.pctOver) : plain;
	if (!v.exo) return t;
	return {
		...t,
		key: `${t.key}+exo:${v.exo.stat}:${v.exo.value}`,
		exo: v.exo,
		stats: { ...t.stats, [v.exo.stat]: (t.stats[v.exo.stat] ?? 0) + v.exo.value }
	};
}

export function runeValue(data: GameData, query: SolveQuery, build: SolvedBuild): RuneValue {
	const ctx: SwapContext = {
		data,
		query,
		sets: new Map<number, ItemSet>(data.sets.map((s) => [s.id, s])),
		combo: resolveCombo(data, query)
	};
	const base = evaluateVariants(ctx, build.variants, build.allocation);
	const met = base.evaluation.targets.filter((t) => t.met).length;
	const valid = (ev: typeof base.evaluation) =>
		ev.targets.filter((t) => t.met).length >= met && ev.unmetConditions.length <= base.evaluation.unmetConditions.length;
	const runes = build.variants
		.filter((v) => v.rune)
		.map((v) => {
			const next = evaluateVariants(
				ctx,
				build.variants.map((x) => (x === v ? withoutRune(x, query) : x)),
				build.allocation
			);
			return { variant: v, gain: base.score - next.score, needed: !valid(next.evaluation) };
		})
		.sort((a, b) => b.gain - a.gain);
	const variants = build.variants.map((x) => withoutRune(x, query));
	const all = evaluateVariants(ctx, variants, build.allocation);
	return {
		runes,
		stripped: { variants, allocation: build.allocation, ...all, valid: valid(all.evaluation) && variants.every(withinLimit) }
	};
}
