/**
 * The builds of a search in the share link: items (with their Dracorune, exo or trans) and
 * characteristic points. Opening the link evaluates them again with the current data, so the
 * results show at once, without a new search.
 */
import { plainVariant, runeVariants } from './core/passives';
import { MAX_PCT_PER_ITEM, MAX_RES_PER_ITEM, PCT_STATS, RES_STATS, canPctOver, resRoom, withPct } from './core/pctOver';
import { TRANS_RUNES, transEligible, withTrans } from './core/trans';
import { resolveCombo } from './core/prepare';
import type { SolveQuery } from './core/query';
import type { SolveResult, SolvedBuild } from './core/solve';
import { CHARACTERISTICS, STAT_KEYS, type Characteristic, type StatKey, type StatVec } from './core/stats';
import { evaluateVariants, type SwapContext } from './core/swaps';
import type { GameData, ItemSet, ItemVariant } from './core/types';
import { fromBase64Url, toBase64Url } from './share';

/** One item: its variant key ("id" or "id:rune:from:to", then "+trans:stat:rank" or "+pct:stat:value…"), then its exo if any. */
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
	const [withRune, pctPart] = key.split('+pct:');
	const [base, transPart] = withRune.split('+trans:');
	const id = Number(base.split(':')[0]);
	const item = data.items.find((i) => i.id === id);
	if (!item) return undefined;
	const worn = plainVariant(item, query);
	const plain: ItemVariant | undefined = base.includes(':') ? runeVariants(worn).find((x) => x.key === base) : worn;
	if (!plain) return undefined;
	let v = plain;
	if (transPart !== undefined) {
		// "+trans:stat:rank": the rune again, if it still fits the item's current stats
		const [tStat, tRank] = transPart.split(':');
		const rune = TRANS_RUNES.find((r) => r.stat === tStat && r.rank === tRank);
		if (!rune || !transEligible(plain, rune)) return undefined;
		v = withTrans(plain, rune);
	}
	if (pctPart !== undefined) {
		// "+pct:stat:value[:stat:value]": % Dommages or % résistances over, never with a trans or an exo
		const parts = pctPart.split(':');
		const over: StatVec = {};
		const [stats, max] = RES_STATS.includes(parts[0] as StatKey) ? [RES_STATS, MAX_RES_PER_ITEM] : [PCT_STATS, MAX_PCT_PER_ITEM];
		let total = 0;
		for (let i = 0; i < parts.length; i += 2) {
			const n = Number(parts[i + 1]);
			if (!stats.includes(parts[i] as StatKey) || !Number.isInteger(n) || n < 1 || (total += n) > max) return undefined;
			over[parts[i] as StatKey] = n;
		}
		if (transPart !== undefined || stat !== undefined || !canPctOver(item)) return undefined;
		// past the game's limit on a line (a link from before the solver knew it)
		if (RES_STATS.some((k) => (over[k] ?? 0) > resRoom(plain, MAX_RES_PER_ITEM, k))) return undefined;
		return withPct(plain, over);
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
