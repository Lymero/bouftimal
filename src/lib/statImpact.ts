import { comboDamage, comboDamageStats, type Combo, type RangeKind } from '#lib/core/damage.ts';
import type { BuildEvaluation } from '#lib/core/evaluate.ts';
import type { StatKey, StatVec } from '#lib/core/stats.ts';

/** Points added to measure a stat's effect: characteristics come by tens on items, the rest by ones. */
const STEP: Partial<Record<StatKey, number>> = {
	strength: 10,
	intelligence: 10,
	chance: 10,
	agility: 10,
	power: 10,
	weaponPower: 10
};

export interface StatImpact {
	step: number;
	/** Extra expected combo damage for `step` more points. */
	gain: number;
	/** Same, as a share of the current combo damage (0.031 = +3.1 %). */
	share: number;
}

/** Combo of an evaluated build, as cast in its damage summary. */
export function comboOf(ev: BuildEvaluation): Combo {
	return (ev.damage?.spells ?? []).map(({ spell, casts, range }) => ({ spell, casts, range }));
}

/** What a few more points of each damage stat would add to the build's combo damage. */
export function statImpacts(ev: BuildEvaluation, range: RangeKind): Map<StatKey, StatImpact> {
	const out = new Map<StatKey, StatImpact>();
	const combo = comboOf(ev);
	if (!combo.length) return out;
	const base = comboDamage(combo, ev.total, { range, fixedCrit: ev.damage?.fixedCrit, res: ev.damage?.res }).expected;
	for (const k of comboDamageStats(combo, range, ev.damage?.fixedCrit, ev.total)) {
		const step = STEP[k] ?? 1;
		const stats: StatVec = { ...ev.total, [k]: (ev.total[k] ?? 0) + step };
		const gain = comboDamage(combo, stats, { range, fixedCrit: ev.damage?.fixedCrit, res: ev.damage?.res }).expected - base;
		out.set(k, { step, gain, share: base > 0 ? gain / base : 0 });
	}
	return out;
}

/** Stats that matter for this build: the ones its damage uses and the ones its targets ask for. */
export function relevantStats(ev: BuildEvaluation, range: RangeKind): Set<StatKey> {
	const set = new Set<StatKey>(comboDamageStats(comboOf(ev), range, ev.damage?.fixedCrit, ev.total));
	for (const tg of ev.targets) set.add(tg.stat);
	return set;
}
