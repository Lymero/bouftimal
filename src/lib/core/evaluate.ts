/** Exact evaluation of a build: totals with set bonuses, conditions, targets and damage. */
import { allocationStats, allocationTotalCost, baseLife, derivedStats, nakedStats, statPoints, type CharacterBase } from './character';
import { checkDnf, parseCriteria, setBonusCount, setBonusLimit, toStatDnf } from './conditions';
import { comboDamage, type Combo, type ComboDamage, type RangeKind, type TargetRes } from './damage';
import { setBonus } from './items';
import { expandTargets, fixedCritOf, type CritMode, type Target } from './query';
export { fixedCritOf };
import { CHARACTERISTICS, addInto, type Characteristic, type StatKey, type StatVec } from './stats';
import type { Item, ItemSet, ItemVariant } from './types';

export interface TargetReport {
	stat: StatKey;
	op: Target['op'];
	value: number;
	actual: number;
	met: boolean;
	source: number;
}

export interface BuildEvaluation {
	/** Totals; `vitality` is the characteristic (see `shownTotal` for what the game shows). */
	total: StatVec;
	/** Life of the character without Vitalité, added to it wherever Vitalité is shown or targeted. */
	baseLife: number;
	setCounts: Array<{ set: ItemSet; count: number; bonus: StatVec }>;
	allocation: Partial<Record<Characteristic, number>>;
	pointsUsed: number;
	pointsAvailable: number;
	unmetConditions: number[]; // item ids
	targets: TargetReport[];
	damage?: ComboDamage;
}

/**
 * An item's conditions, parsed once per item and character (the solver's polish and the
 * "À la place" list evaluate thousands of builds).
 */
const parsed = new WeakMap<Item, { key: string; dnf: ReturnType<typeof toStatDnf>; limit: number | undefined }>();
function conditionsOf(item: Item, ctx: { level: number; breedId: number }) {
	const key = `${ctx.level}:${ctx.breedId}`;
	let c = parsed.get(item);
	if (!c || c.key !== key) {
		const tree = parseCriteria(item.criteria);
		c = { key, dnf: toStatDnf(tree, ctx), limit: setBonusLimit(tree) };
		parsed.set(item, c);
	}
	return c;
}

export function evaluateBuild(
	variants: ItemVariant[],
	sets: Map<number, ItemSet>,
	character: CharacterBase,
	allocation: Partial<Record<Characteristic, number>>,
	targets: Target[],
	combo: Combo | undefined,
	range: RangeKind,
	/** "normal" / "critical": damage as if no spell / every spell crits (as the solver models it). */
	critMode: CritMode = 'expected',
	/** Resistances of the target (default: none). */
	res?: TargetRes
): BuildEvaluation {
	const total: StatVec = {};
	const baseChars: StatVec = {};
	addInto(total, nakedStats(character.level, character.scrolls));
	addInto(total, allocationStats(allocation));
	for (const c of CHARACTERISTICS) baseChars[c] = total[c] ?? 0;

	const counts = new Map<number, Set<number>>();
	for (const v of variants) {
		addInto(total, v.stats);
		const sid = v.item.setId;
		if (sid !== undefined) {
			if (!counts.has(sid)) counts.set(sid, new Set());
			counts.get(sid)!.add(v.item.id);
		}
	}
	const setCounts: BuildEvaluation['setCounts'] = [];
	for (const [sid, ids] of counts) {
		const set = sets.get(sid);
		if (!set) continue;
		const bonus = setBonus(set, ids.size);
		addInto(total, bonus);
		setCounts.push({ set, count: ids.size, bonus });
	}
	addInto(total, derivedStats(total));

	const ctx = { level: character.level, breedId: character.breedId };
	const unmet: number[] = [];
	const bonusesWorn = setBonusCount([...counts.values()].map((ids) => ids.size));
	for (const v of variants) {
		const { dnf, limit } = conditionsOf(v.item, ctx);
		const ok =
			checkDnf(dnf, (stat, base) => (base ? (baseChars[stat] ?? 0) : (total[stat] ?? 0))) && (limit === undefined || bonusesWorn <= limit);
		if (!ok && !unmet.includes(v.item.id)) unmet.push(v.item.id);
	}

	const life = baseLife(character.level);
	const reports: TargetReport[] = expandTargets(targets).map((t) => {
		const actual = (total[t.stat] ?? 0) + (t.stat === 'vitality' ? life : 0);
		const met = t.op === '>=' ? actual >= t.value : t.op === '<=' ? actual <= t.value : actual === t.value;
		return { stat: t.stat, op: t.op, value: t.value, actual, met, source: t.source };
	});

	return {
		total,
		baseLife: life,
		setCounts,
		allocation,
		pointsUsed: allocationTotalCost(allocation),
		pointsAvailable: statPoints(character.level),
		unmetConditions: unmet,
		targets: reports,
		damage: combo ? comboDamage(combo, total, { range, level: character.level, fixedCrit: fixedCritOf(critMode), res }) : undefined
	};
}

/** A total as the game shows it: Vitalité counts the character's own life too. */
export function shownTotal(ev: Pick<BuildEvaluation, 'total' | 'baseLife'>, k: StatKey): number {
	const v = ev.total[k] ?? 0;
	return k === 'vitality' ? v + ev.baseLife : v;
}
