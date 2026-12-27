/**
 * Overs the solver may put on any item, in place of its exo, over or trans. Two families, never both
 * on one item (`pctOver` of the variant holds either).
 *
 * "% Dommages par objet": overs of % Dommages (sorts, armes, distance, mêlée) the solver may put on
 * any item, up to a total per item chosen by the player (+1 % sorts, or +2 % sorts and +1 %
 * distance with a total of 3, …).
 *
 * Rules:
 * - It is the item's one exo/over/trans: an item gets either this, an exo or a trans.
 * - On the items an exo can go on (see canExo), and on shields.
 * - The total counts the item's own positive % Dommages lines: with a total of 3, an item that has
 *   4 % already gets nothing. Negative lines don't free any room, and passives are not lines.
 *
 * "% Résistances par objet": overs of % Rés. Neutre, Terre, Feu, Eau and Air, up to a total per item
 * chosen by the player, on the same items. Here the item's own lines don't count (nearly every
 * high-level item has 5 % or more already): the total is what the over adds.
 *
 * The game's limit: forgemagie can't take a line past a weight of 101 (nor an item's overs all
 * together). 1 % résistance weighs 6 and 1 % Dommages 15, so a line stops at 16 % résistance or
 * 6 % Dommages. The totals above never get near 101 for the item, nor 6 % Dommages for a line; only
 * the 16 % matters here.
 */
import { canExo } from './exo';
import { ELEMENTS, ELEMENT_RES_PCT, type StatKey, type StatVec } from './stats';
import type { Item, ItemVariant } from './types';

export const PCT_STATS: readonly StatKey[] = ['spellDmgPct', 'weaponDmgPct', 'rangedDmgPct', 'meleeDmgPct'];

/** Highest total per item the form and links accept. */
export const MAX_PCT_PER_ITEM = 3;

export const RES_STATS: readonly StatKey[] = ELEMENTS.map((e) => ELEMENT_RES_PCT[e]);

/** Most % résistances an over may add to an item, in the form and links. */
export const MAX_RES_PER_ITEM = 5;

/** Highest % résistance line forgemagie can reach: 16 × 6 = 96 of the 101 a line may weigh. */
export const MAX_RES_LINE = 16;

/** Every stat an over of this file can hold, in the order of a variant's key. */
export const OVER_STATS: readonly StatKey[] = [...PCT_STATS, ...RES_STATS];

const sum = (v: StatVec | undefined) => Object.values(v ?? {}).reduce((a: number, x) => a + (x ?? 0), 0);

/** The variant without its over (% Dommages or % résistances). */
export function withoutPct(v: ItemVariant): ItemVariant {
	if (!v.pctOver) return v;
	const { pctOver, ...rest } = v;
	const stats = { ...v.stats };
	for (const [k, x] of Object.entries(pctOver) as Array<[StatKey, number]>) {
		const left = (stats[k] ?? 0) - x;
		if (left) stats[k] = left;
		else delete stats[k];
	}
	return { ...rest, key: v.key.split('+pct:')[0], stats };
}

/** The variant with this over (replacing the one it has). Key: "…+pct:stat:value[:stat:value]". */
export function withPct(v: ItemVariant, over: StatVec): ItemVariant {
	const bare = withoutPct(v);
	const lines = OVER_STATS.filter((k) => (over[k] ?? 0) > 0).map((k) => [k, over[k]!] as const);
	if (!lines.length) return bare;
	const stats = { ...bare.stats };
	for (const [k, x] of lines) stats[k] = (stats[k] ?? 0) + x;
	return { ...bare, key: `${bare.key}+pct:${lines.flat().join(':')}`, pctOver: Object.fromEntries(lines), stats };
}

/** Items a % Dommages over can go on: those an exo can, and shields. */
export const canPctOver = (item: Item) => canExo(item) || item.slot === 'shield';

/** % Dommages an over can still add to the item (0: none fits), whether it has one now or not. */
export function pctRoom(v: ItemVariant, max: number): number {
	if (!max || v.exo || v.trans || !canPctOver(v.item)) return 0;
	let own = 0;
	for (const k of PCT_STATS) own += Math.max(0, (v.stats[k] ?? 0) - (v.pctOver?.[k] ?? 0) - (v.passive?.[k] ?? 0));
	return Math.max(0, max - own);
}

/** % résistance `stat` an over of at most `max` can add to the item (0: none fits), whether it has one now or not. */
export function resRoom(v: ItemVariant, max: number, stat: StatKey): number {
	if (v.exo || v.trans || !canPctOver(v.item)) return 0;
	const line = (v.stats[stat] ?? 0) - (v.pctOver?.[stat] ?? 0) - (v.passive?.[stat] ?? 0);
	return Math.max(0, Math.min(max, MAX_RES_LINE - line));
}

/** Items with the same room for each of `stats` are alike for the model: "5,5,1,5,5", or "" when nothing fits. */
export function resClass(v: ItemVariant, max: number, stats: readonly StatKey[]): string {
	const rooms = stats.map((k) => Math.floor(resRoom(v, max, k)));
	return rooms.some((n) => n > 0) ? rooms.join() : '';
}

/** Whether the variant's over is one of % résistances. */
export const hasResOver = (v: ItemVariant) => RES_STATS.some((k) => v.pctOver?.[k]);
/** Whether the variant's over is one of % Dommages. */
export const hasDmgOver = (v: ItemVariant) => PCT_STATS.some((k) => v.pctOver?.[k]);

/** What the overs of a build add up to, per stat of one family (% Dommages unless said). */
export function pctTotals(variants: readonly ItemVariant[], stats: readonly StatKey[] = PCT_STATS): StatVec {
	const out: StatVec = {};
	for (const v of variants) for (const k of stats) if (v.pctOver?.[k]) out[k] = (out[k] ?? 0) + v.pctOver[k];
	return out;
}

/**
 * The build's % résistances overs laid out again to add up to `totals`, on the items that have one now:
 * at most `max` on each, and no line past the game's limit. An item left with nothing loses its over.
 * Each point goes first where the item's own line is lowest; when those items are full, points of
 * another stat move to make room (bipartite matching). What fits nowhere is left out.
 */
export function spreadRes(variants: ItemVariant[], totals: StatVec, max: number): ItemVariant[] {
	const hosts = variants.flatMap((v, i) => (hasResOver(v) ? [{ i, bare: withoutPct(v), used: 0, over: {} as StatVec }] : []));
	if (!hosts.length) return variants;
	type Host = (typeof hosts)[number];
	const wanted = RES_STATS.filter((k) => (totals[k] ?? 0) > 0).sort((a, b) => totals[b]! - totals[a]!);
	const order = new Map(wanted.map((k) => [k, [...hosts].sort((a, b) => (a.bare.stats[k] ?? 0) - (b.bare.stats[k] ?? 0))]));
	const add = (h: Host, k: StatKey, n: number) => {
		h.over[k] = (h.over[k] ?? 0) + n;
		h.used += n;
	};
	/** Places one point of `k`, moving points of other stats off full items if need be. */
	const place = (k: StatKey, seen: Set<Host>): boolean => {
		const open = order.get(k)!.filter((h) => !seen.has(h) && (h.over[k] ?? 0) + 1 <= resRoom(h.bare, max, k));
		const free = open.find((h) => h.used + 1 <= max);
		if (free) {
			add(free, k, 1);
			return true;
		}
		for (const h of open) {
			seen.add(h);
			for (const j of wanted) {
				if (j === k || !h.over[j] || !place(j, seen)) continue;
				add(h, j, -1);
				add(h, k, 1);
				return true;
			}
		}
		return false;
	};
	for (const k of wanted) for (let n = 0; n < totals[k]! && place(k, new Set()); n++);
	const out = [...variants];
	for (const h of hosts) out[h.i] = withPct(h.bare, h.over);
	return out;
}

/**
 * The build without the % résistances overs it can do without: the model doesn't mind adding more than
 * the constraints ask for. `needed`: the most worth having of each stat.
 */
export function trimRes(variants: ItemVariant[], total: StatVec, needed: StatVec, max: number): ItemVariant[] {
	const cur = pctTotals(variants, RES_STATS);
	const next: StatVec = {};
	let changed = false;
	for (const k of RES_STATS) {
		if (!cur[k]) continue;
		next[k] = Math.max(0, cur[k] - Math.max(0, Math.floor((total[k] ?? 0) - (needed[k] ?? 0))));
		if (next[k] !== cur[k]) changed = true;
	}
	return changed ? spreadRes(variants, next, max) : variants;
}

/**
 * The same % Dommages overs (same items, same total on each) shared between the stats as in `totals`: one
 * stat after the other, so few items carry two lines. What `totals` leaves over goes to its
 * biggest stat.
 */
export function spreadPct(variants: ItemVariant[], totals: StatVec): ItemVariant[] {
	const left = PCT_STATS.filter((k) => (totals[k] ?? 0) > 0).map((k) => ({ k, n: totals[k]! }));
	if (!left.length) return variants;
	const main = left.reduce((a, b) => (b.n > a.n ? b : a)).k;
	return variants.map((v) => {
		if (!hasDmgOver(v)) return v;
		let room = sum(v.pctOver);
		const over: StatVec = {};
		for (const s of left) {
			const n = Math.min(room, s.n);
			if (n <= 0) continue;
			over[s.k] = n;
			s.n -= n;
			room -= n;
		}
		if (room > 0) over[main] = (over[main] ?? 0) + room;
		return withPct(v, over);
	});
}

/** A % Dommages over on every item that can take one, all in `stat` (spreadPct then shares it out). */
export function fillPct(variants: ItemVariant[], max: number, stat: StatKey): ItemVariant[] {
	return variants.map((v) => (v.pctOver ? v : withPct(v, { [stat]: pctRoom(v, max) })));
}

/**
 * The best way to share a build's overs between the stats, by `better` (exact scores): the linear
 * model puts them all in the stat worth most at its starting point, while two multipliers gain
 * from being close to each other.
 */
export function bestSpread<T extends { variants: ItemVariant[] }>(
	start: T,
	stats: readonly StatKey[],
	evaluate: (variants: ItemVariant[]) => T,
	better: (a: T, b: T) => boolean
): T {
	const total = sum(pctTotals(start.variants));
	if (!total || stats.length < 2) return start;
	let best = start;
	for (let step = Math.ceil(total / 2); step >= 1; step = step === 1 ? 0 : Math.ceil(step / 2)) {
		for (let moved = true; moved;) {
			moved = false;
			for (const from of stats)
				for (const to of stats) {
					const cur = pctTotals(best.variants);
					const n = Math.min(step, cur[from] ?? 0);
					if (from === to || !n) continue;
					const next = evaluate(spreadPct(best.variants, { ...cur, [from]: cur[from]! - n, [to]: (cur[to] ?? 0) + n }));
					if (better(next, best)) {
						best = next;
						moved = true;
					}
				}
		}
	}
	return best;
}
