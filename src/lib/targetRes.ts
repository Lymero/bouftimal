/**
 * Target resistance presets and their one-line summary. The PvP profiles are rough level-200
 * Kolizéum targets, a starting point the player edits; none is the default (0 %).
 */
import { ELEMENTS, type Element } from '#lib/core/stats.ts';
import type { RangeKind, TargetRes } from '#lib/core/damage.ts';

const all = (v: number) => Object.fromEntries(ELEMENTS.map((e) => [e, v])) as Record<Element, number>;

export interface ResPreset {
	id: string;
	res: TargetRes | undefined;
	/** For the label and its help: % and fixed resistance in every element, Rés. critiques, % distance and mêlée. */
	pct: number;
	fixed: number;
	crit: number;
	range: number;
}

const pvp = (id: string, pct: number, fixed: number, crit: number, range: number): ResPreset => ({
	id,
	pct,
	fixed,
	crit,
	range,
	res: { pct: all(pct), fixed: all(fixed), crit, ranged: range, melee: range }
});

export const RES_PRESETS: ResPreset[] = [
	{ id: 'none', res: undefined, pct: 0, fixed: 0, crit: 0, range: 0 },
	pvp('pvp20', 20, 20, 20, 0),
	pvp('pvp30', 30, 40, 40, 5),
	pvp('pvp45', 45, 80, 80, 10)
];

/** Same resistances (missing values are 0). */
export function sameRes(a: TargetRes | undefined, b: TargetRes | undefined): boolean {
	const n = (v: number | undefined | null) => Number(v) || 0;
	for (const el of ELEMENTS) {
		if (n(a?.pct?.[el]) !== n(b?.pct?.[el])) return false;
		if (n(a?.fixed?.[el]) !== n(b?.fixed?.[el])) return false;
	}
	return n(a?.crit) === n(b?.crit) && n(a?.ranged) === n(b?.ranged) && n(a?.melee) === n(b?.melee);
}

export interface ResWords {
	elementLabels: Record<Element, string>;
	pct: (n: number | string) => string;
	resFixedN: (n: number) => string;
	critResN: (n: number) => string;
	rangeResN: (n: number, range: RangeKind) => string;
	sep: string;
}

/** "30 % · 40 fixes · 40 rés. crit.", or per element when they differ. Empty without resistances. */
export function resSummary(res: TargetRes | undefined, range: RangeKind, w: ResWords): string {
	if (!res) return '';
	const n = (v: number | undefined | null) => Number(v) || 0;
	const parts: string[] = [];
	const perElement = (v: Partial<Record<Element, number>> | undefined, fmt: (x: number) => string) => {
		const vals = ELEMENTS.map((e) => n(v?.[e]));
		if (vals.every((x) => x === 0)) return;
		// the most common value, then the elements that differ: "30 % (Feu -10 %)"
		const common = vals.reduce(
			(best, x) => (vals.filter((y) => y === x).length > vals.filter((y) => y === best).length ? x : best),
			vals[0]
		);
		const count = vals.filter((x) => x === common).length;
		const base = count >= 3 && common !== 0 ? common : 0;
		const others = ELEMENTS.filter((_, i) => vals[i] !== base).map((e) => `${w.elementLabels[e]} ${fmt(n(v?.[e]))}`);
		parts.push(base ? (others.length ? `${fmt(base)} (${others.join(', ')})` : fmt(base)) : others.join(', '));
	};
	perElement(res.pct, (x) => w.pct(x));
	perElement(res.fixed, (x) => w.resFixedN(x));
	if (n(res.crit)) parts.push(w.critResN(n(res.crit)));
	const r = n(range === 'melee' ? res.melee : res.ranged);
	if (r) parts.push(w.rangeResN(r, range));
	return parts.join(' · ');
}
