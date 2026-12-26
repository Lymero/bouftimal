/**
 * "% Dommages par objet": overs of % Dommages (sorts, armes, distance, mêlée) the solver may put on
 * any item, up to a total per item chosen by the player (+1 % sorts, or +2 % sorts and +1 %
 * distance with a total of 3, …).
 *
 * Rules:
 * - It is the item's one exo/over/trans: an item gets either this, an exo or a trans.
 * - On the items an exo can go on (see canExo), and on shields.
 * - The total counts the item's own positive % Dommages lines: with a total of 3, an item that has
 *   4 % already gets nothing. Negative lines don't free any room, and passives are not lines.
 */
import { canExo } from './exo';
import type { StatKey, StatVec } from './stats';
import type { Item, ItemVariant } from './types';

export const PCT_STATS: readonly StatKey[] = ['spellDmgPct', 'weaponDmgPct', 'rangedDmgPct', 'meleeDmgPct'];

/** Highest total per item the form and links accept. */
export const MAX_PCT_PER_ITEM = 10;

const sum = (v: StatVec | undefined) => Object.values(v ?? {}).reduce((a: number, x) => a + (x ?? 0), 0);

/** The variant without its % Dommages over. */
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

/** The variant with this % Dommages over (replacing the one it has). Key: "…+pct:stat:value[:stat:value]". */
export function withPct(v: ItemVariant, over: StatVec): ItemVariant {
	const bare = withoutPct(v);
	const lines = PCT_STATS.filter((k) => (over[k] ?? 0) > 0).map((k) => [k, over[k]!] as const);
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

/** What the overs of a build add up to, per stat. */
export function pctTotals(variants: readonly ItemVariant[]): StatVec {
	const out: StatVec = {};
	for (const v of variants) for (const [k, x] of Object.entries(v.pctOver ?? {})) out[k as StatKey] = (out[k as StatKey] ?? 0) + (x ?? 0);
	return out;
}

/**
 * The same overs (same items, same total on each) shared between the stats as in `totals`: one
 * stat after the other, so few items carry two lines. What `totals` leaves over goes to its
 * biggest stat.
 */
export function spreadPct(variants: ItemVariant[], totals: StatVec): ItemVariant[] {
	const left = PCT_STATS.filter((k) => (totals[k] ?? 0) > 0).map((k) => ({ k, n: totals[k]! }));
	if (!left.length) return variants;
	const main = left.reduce((a, b) => (b.n > a.n ? b : a)).k;
	return variants.map((v) => {
		if (!v.pctOver) return v;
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

/** An over on every item that can take one, all in `stat` (spreadPct then shares it out). */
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
