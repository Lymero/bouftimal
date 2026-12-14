/**
 * The builds of a search in the share link: items (with their Dracorune and exo) and
 * characteristic points. Opening the link evaluates them again with the current data, so the
 * results show at once, without a new search.
 */
import { dracoruneVariants } from './core/dracorune';
import { resolveItemStats } from './core/items';
import { resolveCombo } from './core/prepare';
import type { SolveQuery } from './core/query';
import type { SolveResult, SolvedBuild } from './core/solve';
import { CHARACTERISTICS, STAT_KEYS, type Characteristic, type StatKey } from './core/stats';
import { evaluateVariants, type SwapContext } from './core/swaps';
import type { GameData, ItemSet, ItemVariant } from './core/types';
import { fromBase64Url, toBase64Url } from './share';

/** One item: its variant key ("id" or "id:rune:from:to"), then its exo if any. */
type LinkedItem = [string] | [string, StatKey, number];
interface LinkedBuild {
	i: LinkedItem[];
	a: Partial<Record<Characteristic, number>>;
}

/** At most this many builds go in a link (the search shows up to 3, plus room). */
const MAX_BUILDS = 5;

export function encodeBuilds(builds: SolvedBuild[]): string {
	const out: LinkedBuild[] = builds.slice(0, MAX_BUILDS).map((b) => ({
		i: b.variants.map((v) => {
			const key = v.key.split('+exo:')[0];
			return v.exo ? [key, v.exo.stat, v.exo.value] : [key];
		}),
		a: Object.fromEntries(Object.entries(b.allocation).filter(([, n]) => n))
	}));
	return toBase64Url(JSON.stringify(out));
}

/** The item variant a link names, rebuilt from the current data; undefined if it no longer exists. */
function variantOf(data: GameData, query: SolveQuery, [key, stat, value]: LinkedItem): ItemVariant | undefined {
	const id = Number(key.split(':')[0]);
	const item = data.items.find((i) => i.id === id);
	if (!item) return undefined;
	const stats = resolveItemStats(item, query.rollMode);
	const v: ItemVariant | undefined = key.includes(':')
		? dracoruneVariants(item, stats).find((x) => x.key === key)
		: { item, key: String(item.id), stats };
	if (!v) return undefined;
	if (stat === undefined) return v;
	if (!STAT_KEYS.includes(stat) || typeof value !== 'number' || !Number.isFinite(value)) return undefined;
	return { ...v, key: `${v.key}+exo:${stat}:${value}`, exo: { stat, value }, stats: { ...v.stats, [stat]: (v.stats[stat] ?? 0) + value } };
}

/**
 * The builds of a link, evaluated exactly against `query`, as a search result. Null when the
 * text can't be read or no build in it matches the current data.
 */
export function decodeBuilds(text: string, data: GameData, query: SolveQuery): SolveResult | null {
	let raw: unknown;
	try {
		raw = JSON.parse(fromBase64Url(text));
	} catch {
		return null;
	}
	if (!Array.isArray(raw)) return null;
	const ctx: SwapContext = {
		data,
		query,
		sets: new Map<number, ItemSet>(data.sets.map((s) => [s.id, s])),
		combo: resolveCombo(data, query)
	};
	const builds: SolvedBuild[] = [];
	for (const b of raw.slice(0, MAX_BUILDS) as LinkedBuild[]) {
		if (!b || !Array.isArray(b.i) || !b.i.length) continue;
		const variants = b.i.map((x) => (Array.isArray(x) && typeof x[0] === 'string' ? variantOf(data, query, x) : undefined));
		if (variants.some((v) => !v)) continue;
		const allocation: Partial<Record<Characteristic, number>> = {};
		for (const c of CHARACTERISTICS) {
			const n = Number(b.a?.[c]);
			if (n > 0 && Number.isFinite(n)) allocation[c] = Math.floor(n);
		}
		const { evaluation, score } = evaluateVariants(ctx, variants as ItemVariant[], allocation);
		builds.push({ variants: variants as ItemVariant[], allocation: evaluation.allocation, evaluation, score });
	}
	if (!builds.length) return null;
	const ev = builds[0].evaluation;
	return {
		status: ev.targets.every((t) => t.met) && ev.unmetConditions.length === 0 ? 'met' : 'closest',
		builds,
		info: { candidates: 0, variants: 0, pruned: 0, solves: 0, ms: 0, timeLimited: false, lastImprovementMs: 0 },
		fromLink: true
	};
}
