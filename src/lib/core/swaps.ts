/**
 * Single-item swaps of a build, evaluated exactly: every other item for one slot, with the rest
 * of the build unchanged (same characteristic points; the new item without Dracorune or exo).
 * Used by the solver's last phase (so its build has no better swap left) and by the
 * "À la place" panel (so both always agree).
 */
import { evaluateBuild, type BuildEvaluation } from './evaluate';
import { maxCopies, resolveItemStats } from './items';
import type { SolveQuery } from './query';
import type { Combo } from './damage';
import { capped, type StatKey } from './stats';
import type { GameData, Item, ItemSet, ItemVariant } from './types';
import type { Characteristic } from './stats';

export interface Swap {
	item: Item;
	variants: ItemVariant[];
	evaluation: BuildEvaluation;
	score: number;
	/** Breaks a constraint the current build meets, or adds an unmet item condition. */
	breaks: boolean;
}

export interface SwapContext {
	data: GameData;
	query: SolveQuery;
	sets: Map<number, ItemSet>;
	combo: Combo | undefined;
}

/** Exact objective: sum(weights * stats) + damageWeight * expected damage. */
export function exactScore(query: SolveQuery, ev: BuildEvaluation): number {
	let s = 0;
	for (const [k, w] of Object.entries(query.weights)) s += (w ?? 0) * capped(k as StatKey, ev.total[k as StatKey] ?? 0);
	if (ev.damage) s += (query.damageWeight ?? 1) * ev.damage.expected;
	return s;
}

export function evaluateVariants(ctx: SwapContext, variants: ItemVariant[], allocation: Partial<Record<Characteristic, number>>) {
	const { query } = ctx;
	const evaluation = evaluateBuild(
		variants,
		ctx.sets,
		query.character,
		allocation,
		query.targets,
		ctx.combo,
		query.range,
		query.critMode,
		query.targetRes
	);
	return { evaluation, score: exactScore(query, evaluation) };
}

const targetKey = (t: { stat: string; op: string; source: number }) => `${t.stat}${t.op}${t.source}`;

export function slotSwaps(
	ctx: SwapContext,
	variants: ItemVariant[],
	allocation: Partial<Record<Characteristic, number>>,
	replaced: ItemVariant,
	current = evaluateVariants(ctx, variants, allocation).evaluation
): Swap[] {
	const { data, query } = ctx;
	const metBefore = new Set(current.targets.filter((t) => t.met).map(targetKey));
	const others = variants.filter((v) => v !== replaced);
	const excluded = new Set(query.excludedItems);
	const hasShield = others.some((v) => v.item.slot === 'shield');
	const twoHandedWeapon = others.some((v) => v.item.twoHanded);
	const otherPrysma = others.some((v) => v.item.prysmaradite);
	const out: Swap[] = [];
	for (const item of data.items) {
		if (item.slot !== replaced.item.slot || item.id === replaced.item.id) continue;
		if (item.level > query.character.level || excluded.has(item.id)) continue;
		if (others.filter((v) => v.item.id === item.id).length >= maxCopies(item)) continue;
		if (item.twoHanded && hasShield) continue;
		if (item.slot === 'shield' && twoHandedWeapon) continue;
		if (item.prysmaradite && otherPrysma) continue;
		const next = [...others, { item, key: String(item.id), stats: resolveItemStats(item, query.rollMode) }];
		const { evaluation, score } = evaluateVariants(ctx, next, allocation);
		const breaks =
			evaluation.unmetConditions.length > current.unmetConditions.length ||
			evaluation.targets.some((t) => !t.met && metBefore.has(targetKey(t)));
		out.push({ item, variants: next, evaluation, score, breaks });
	}
	return out;
}
