/**
 * The builds of a search in the share link: items (with their Dracorune, exo or trans) and
 * characteristic points. Opening the link evaluates them again with the current data, so the
 * results show at once, without a new search.
 */
import { dracoruneVariants } from './core/dracorune';
import { resolveItemStats } from './core/items';
import { TRANS_RUNES, bestTransRunes, transFits, withTrans } from './core/trans';
import { resolveCombo } from './core/prepare';
import type { SolveQuery } from './core/query';
import type { SolveResult, SolvedBuild } from './core/solve';
import { CHARACTERISTICS, STAT_KEYS, type Characteristic, type StatKey } from './core/stats';
import { evaluateVariants, type SwapContext } from './core/swaps';
import type { GameData, ItemSet, ItemVariant } from './core/types';
import { fromBase64Url, toBase64Url } from './share';

/** One item: its variant key ("id" or "id:rune:from:to", then "+trans:stat:rank"), then its exo if any. */
export type LinkedItem = [string] | [string, StatKey, number];
export interface LinkedBuild {
	i: LinkedItem[];
	a: Partial<Record<Characteristic, number>>;
}

/** At most this many builds go in a link (the search shows up to 3, plus room). */
const MAX_BUILDS = 5;

/** The builds as the link names them (see linkCodec.ts for how they are written). */
export function linkedBuilds(builds: SolvedBuild[]): LinkedBuild[] {
	return builds.slice(0, MAX_BUILDS).map((b) => ({
		i: b.variants.map((v) => {
			const key = v.key.split('+exo:')[0];
			return v.exo ? [key, v.exo.stat, v.exo.value] : [key];
		}),
		a: Object.fromEntries(Object.entries(b.allocation).filter(([, n]) => n))
	}));
}

/** The old link format (`&b=`, base64 JSON): only tests write it now, old links still carry it. */
export function encodeBuilds(builds: SolvedBuild[]): string {
	return toBase64Url(JSON.stringify(linkedBuilds(builds)));
}

/** The item variant a link names, rebuilt from the current data; undefined if it no longer exists. */
function variantOf(data: GameData, query: SolveQuery, [key, stat, value]: LinkedItem): ItemVariant | undefined {
	const [base, transPart] = key.split('+trans:');
	const id = Number(base.split(':')[0]);
	const item = data.items.find((i) => i.id === id);
	if (!item) return undefined;
	const stats = resolveItemStats(item, query.rollMode);
	const plain: ItemVariant | undefined = base.includes(':')
		? dracoruneVariants(item, stats).find((x) => x.key === base)
		: { item, key: String(item.id), stats };
	if (!plain) return undefined;
	let v = plain;
	if (transPart !== undefined) {
		// "+trans:stat:rank": the rune again, if it still fits the item's current stats
		const [tStat, tRank] = transPart.split(':');
		const rune = TRANS_RUNES.find((r) => r.stat === tStat && r.rank === tRank);
		if (!rune || !bestTransRunes(plain).some((r) => r.stat === rune.stat) || !transFits(plain.stats, rune)) return undefined;
		v = withTrans(plain, rune);
	}
	if (stat === undefined) return v;
	if (!STAT_KEYS.includes(stat) || typeof value !== 'number' || !Number.isFinite(value)) return undefined;
	return { ...v, key: `${v.key}+exo:${stat}:${value}`, exo: { stat, value }, stats: { ...v.stats, [stat]: (v.stats[stat] ?? 0) + value } };
}

/**
 * The builds of an old link (`&b=`), evaluated exactly against `query`, as a search result. Null
 * when the text can't be read or no build in it matches the current data.
 */
export function decodeBuilds(text: string, data: GameData, query: SolveQuery): SolveResult | null {
	let raw: unknown;
	try {
		raw = JSON.parse(fromBase64Url(text));
	} catch {
		return null;
	}
	return Array.isArray(raw) ? buildsFromLink(raw, data, query) : null;
}

/**
 * Linked builds, rebuilt from the current data and evaluated exactly against `query`, as a
 * search result. Null when no build matches the current data.
 */
export function buildsFromLink(raw: unknown[], data: GameData, query: SolveQuery): SolveResult | null {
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
