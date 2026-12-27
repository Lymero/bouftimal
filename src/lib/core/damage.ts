/**
 * Spell damage formulas.
 *
 * Per damage line (element e, base roll b):
 *   hit = floor( b * max(0, 100 + Carac_e + Puissance) / 100 + Dommages + Dommages_e [+ Dommages critiques] )
 *   hit = floor( hit * (100 + %Dommages sorts) / 100 )
 *   hit = floor( hit * (100 + %Dommages distance | %Dommages mêlée) / 100 )
 * Carac_e is Force for Neutre and Terre, Intelligence for Feu, Chance for Eau, Agilité for Air.
 * Life-based lines ('hp', e.g. Châtiment): floor( pct * (base life + Vitalité) / 100 ), at full
 * life, with no other bonus.
 * Poison lines (damage over time, e.g. Sadida infections) count each turn of their duration:
 *   tick = floor( b * max(0, 100 + Carac_e + Puissance) / 100 + Dommages + Dommages_e [+ Dommages critiques] )
 *   tick = floor( tick * (100 + %Dommages sorts) / 100 ), total = tick * turns
 * with no % distance / mêlée. Fixed damage counts on every tick (the owner's word), except on lines
 * marked `noFixed` (Chardons Ardents). % sorts and Dommages critiques: likely, not tested in game.
 * Lines of random outcomes (share < 1) count as share × hit.
 * Crit chance = base crit of the spell + Critique, capped to [0, 100] %. Spells with 0 base crit
 * cannot crit.
 *
 * % Dommages finaux (item passives, see passives.ts) multiply every line last, poisons and
 * life-based lines too: hit = floor( hit * (100 + %Dommages finaux) / 100 ). Several add up.
 *
 * Target resistances (default none), applied to each hit after the caster's multipliers:
 *   hit = floor( hit * (100 - %Rés. distance | %Rés. mêlée) / 100 )
 *   hit = max(0, floor( (hit - Rés. fixe_e [- Rés. critiques]) * (100 - %Rés_e) / 100 ))
 * Fixed resistances come before % resistances; Rés. critiques only on critical hits (it offsets
 * Dommages critiques). Poison ticks do not take the % resistance of the range; life-based lines take
 * the element's resistances only.
 *
 * Everything before the % multipliers is linear in item stats, which is what lets the solver
 * maximize damage exactly (see model.ts for how crit chance and % multipliers are handled).
 */
import { baseLife } from './character';
import { ELEMENT_DAMAGE, ELEMENT_STAT, MAIN_ELEMENTS, type Element, type StatKey, type StatVec } from './stats';
import type { Spell, SpellDamageLine } from './types';

export type RangeKind = 'ranged' | 'melee';

/**
 * Resistances of the target the damage is scored against. Missing values are 0: the default,
 * a target without resistances.
 */
export interface TargetRes {
	/** % resistance per element (negative: a weakness). */
	pct?: Partial<Record<Element, number>>;
	/** Fixed resistance per element. */
	fixed?: Partial<Record<Element, number>>;
	/** Résistances critiques, taken off critical hits. */
	crit?: number;
	/** % Résistance distance, for ranged hits. */
	ranged?: number;
	/** % Résistance mêlée, for melee hits. */
	melee?: number;
}

/** A target's resistances as the formulas use them, for one range. */
export interface ResFactors {
	/** (100 - %Rés_e) / 100 per element. */
	factor: Record<Element, number>;
	fixed: Record<Element, number>;
	crit: number;
	/** (100 - %Rés. distance | mêlée) / 100. */
	range: number;
}

const NO_RES: ResFactors = {
	factor: { neutral: 1, earth: 1, fire: 1, water: 1, air: 1 },
	fixed: { neutral: 0, earth: 0, fire: 0, water: 0, air: 0 },
	crit: 0,
	range: 1
};

const pctFactor = (pct: number | undefined) => Math.max(0, 100 - Math.min(100, pct ?? 0)) / 100;

/** Last factors per range (a combo can mix ranged and melee spells). */
const memo: Partial<Record<RangeKind, { res: TargetRes; f: ResFactors }>> = {};

export function resFactors(res: TargetRes | undefined, range: RangeKind): ResFactors {
	if (!res) return NO_RES;
	const m = memo[range];
	if (m && m.res === res) return m.f;
	const f = computeFactors(res, range);
	memo[range] = { res, f };
	return f;
}

function computeFactors(res: TargetRes, range: RangeKind): ResFactors {
	const factor = { ...NO_RES.factor };
	const fixed = { ...NO_RES.fixed };
	for (const el of Object.keys(factor) as Element[]) {
		factor[el] = pctFactor(res.pct?.[el]);
		fixed[el] = res.fixed?.[el] ?? 0;
	}
	return { factor, fixed, crit: res.crit ?? 0, range: pctFactor(range === 'melee' ? res.melee : res.ranged) };
}

/** Whether a target has any resistance (or weakness) at all. */
export function hasRes(res: TargetRes | undefined): boolean {
	if (!res) return false;
	const any = (v: Partial<Record<Element, number>> | undefined) => Object.values(v ?? {}).some((x) => !!x);
	return any(res.pct) || any(res.fixed) || !!res.crit || !!res.ranged || !!res.melee;
}

/** A hit after the target's resistances of its element (fixed first, then %). */
const resist = (hit: number, f: ResFactors, el: Element, crit: boolean) =>
	Math.max(0, Math.floor((hit - f.fixed[el] - (crit ? f.crit : 0)) * f.factor[el] + 1e-9));

export interface DamageOptions {
	range: RangeKind;
	/** Resistances of the target (default: none). */
	res?: TargetRes;
	/** Character level, for spells based on the caster's life (default 200). */
	level?: number;
	/**
	 * Crit chance assumed for every spell that can crit, instead of its real one: 0 for the crit
	 * mode "no crit", 1 for "always crit" (see CritMode). Unset: the real chance.
	 */
	fixedCrit?: number;
}

export interface HitRange {
	min: number;
	max: number;
	avg: number;
}

export interface SpellDamageResult {
	normal: HitRange;
	critical: HitRange;
	critChance: number; // 0..1
	expected: number;
}

const g = (s: StatVec, k: StatKey) => s[k] ?? 0;

/** A line's element: for "best/worst element" lines, the caster's highest/lowest characteristic. */
export function elementOf(line: SpellDamageLine, stats?: StatVec): Element {
	if (!line.pick || line.pick === 'random' || !stats) return line.element;
	const choices = line.alts ?? MAIN_ELEMENTS;
	let pick: Element = choices[0];
	for (const el of choices) {
		const v = g(stats, ELEMENT_STAT[el]);
		const cur = g(stats, ELEMENT_STAT[pick]);
		if (line.pick === 'best' ? v > cur : v < cur) pick = el;
	}
	return pick;
}

export function lineHit(line: SpellDamageLine, base: number, stats: StatVec, crit: boolean, opts: DamageOptions, weapon = false): number {
	if (line.share !== undefined && line.share !== 1) {
		// random outcome: expected value
		return line.share * lineHit({ ...line, share: undefined }, base, stats, crit, opts, weapon);
	}
	if (line.pick === 'random' && line.alts?.length) {
		// random element: average of the hit in each element
		let sum = 0;
		for (const el of line.alts) sum += lineHit({ ...line, element: el, pick: undefined }, base, stats, crit, opts, weapon);
		return sum / line.alts.length;
	}
	const res = opts.res ? resFactors(opts.res, opts.range) : undefined;
	const final = g(stats, 'finalDmgPct');
	const finish = (hit: number) => (final ? Math.floor((hit * Math.max(0, 100 + final)) / 100 + 1e-9) : hit);
	if (line.kind === 'hp') {
		const hit = finish(Math.floor((base * (baseLife(opts.level) + g(stats, 'vitality'))) / 100 + 1e-9));
		return res ? resist(hit, res, line.element, false) : hit;
	}
	const element = elementOf(line, stats);
	const carac = g(stats, ELEMENT_STAT[element]);
	const scale = Math.max(0, 100 + carac + g(stats, 'power') + (weapon ? g(stats, 'weaponPower') : 0));
	if (line.kind === 'poison') {
		const fixed = line.noFixed ? 0 : g(stats, 'damage') + g(stats, ELEMENT_DAMAGE[element]) + (crit ? g(stats, 'critDamage') : 0);
		let tick = Math.max(0, Math.floor((base * scale) / 100 + fixed + 1e-9));
		tick = finish(Math.floor((tick * Math.max(0, 100 + g(stats, 'spellDmgPct'))) / 100 + 1e-9));
		return (res ? resist(tick, res, element, crit) : tick) * (line.turns ?? 1);
	}
	const flat = g(stats, 'damage') + g(stats, ELEMENT_DAMAGE[element]) + (crit ? g(stats, 'critDamage') : 0);
	let hit = Math.floor((base * scale) / 100 + flat + 1e-9);
	hit = Math.max(0, hit);
	hit = Math.floor((hit * Math.max(0, 100 + g(stats, weapon ? 'weaponDmgPct' : 'spellDmgPct'))) / 100 + 1e-9);
	const rangePct = opts.range === 'melee' ? g(stats, 'meleeDmgPct') : g(stats, 'rangedDmgPct');
	hit = finish(Math.floor((hit * Math.max(0, 100 + rangePct)) / 100 + 1e-9));
	if (res) {
		hit = Math.floor(hit * res.range + 1e-9);
		hit = resist(hit, res, element, crit);
	}
	return hit;
}

function linesRange(lines: SpellDamageLine[], stats: StatVec, crit: boolean, opts: DamageOptions, weapon = false): HitRange {
	let min = 0;
	let max = 0;
	for (const l of lines) {
		const lo = Math.min(l.min, l.max);
		const hi = Math.max(l.min, l.max);
		min += lineHit(l, lo, stats, crit, opts, weapon);
		max += lineHit(l, hi, stats, crit, opts, weapon);
	}
	return { min, max, avg: (min + max) / 2 };
}

export function critChance(spell: Spell, stats: StatVec): number {
	if (spell.critChance <= 0 || spell.critical.length === 0) return 0;
	return Math.min(1, Math.max(0, (spell.critChance + g(stats, 'crit')) / 100));
}

export function spellDamage(spell: Spell, stats: StatVec, opts: DamageOptions): SpellDamageResult {
	const normal = linesRange(spell.normal, stats, false, opts, spell.weapon);
	const critical = spell.critical.length ? linesRange(spell.critical, stats, true, opts, spell.weapon) : { ...normal };
	const c = opts.fixedCrit !== undefined && canCrit(spell) ? opts.fixedCrit : critChance(spell, stats);
	return { normal, critical, critChance: c, expected: (1 - c) * normal.avg + c * critical.avg };
}

/**
 * Linear expression: constant + sum(coef[stat] * stat), before the % multipliers. `post` is added
 * after them: what the target's fixed resistances take off (negative or 0).
 */
export interface LinearExpr {
	constant: number;
	coef: StatVec;
	post?: number;
}

function addCoef(e: LinearExpr, k: StatKey, v: number) {
	e.coef[k] = (e.coef[k] ?? 0) + v;
}

/**
 * Which % multipliers a line gets: spell % and the range's, weapon % and the range's, spell % only
 * ('poison'), or none ('flat': life-based lines).
 */
export type LineClass = 'spell' | 'weapon' | 'poison' | 'flat';

const lineClass = (l: SpellDamageLine, weapon: boolean): LineClass =>
	l.kind === 'hp' ? 'flat' : l.kind === 'poison' ? 'poison' : weapon ? 'weapon' : 'spell';

function linesLinear(
	lines: SpellDamageLine[],
	crit: boolean,
	weight: number,
	e: LinearExpr,
	weapon = false,
	res: ResFactors = NO_RES,
	only?: LineClass
) {
	for (const l of lines) {
		if (only && only !== lineClass(l, weapon)) continue;
		if (l.share !== undefined && l.share !== 1) {
			linesLinear([{ ...l, share: undefined }], crit, weight * l.share, e, weapon, res, only);
			continue;
		}
		if (l.pick === 'random' && l.alts?.length) {
			const share = weight / l.alts.length;
			linesLinear(
				l.alts.map((el) => ({ ...l, element: el, pick: undefined })),
				crit,
				share,
				e,
				weapon,
				res,
				only
			);
			continue;
		}
		const avg = (l.min + l.max) / 2;
		// the target's % resistances scale the line, its fixed ones come off after the multipliers
		const kept = res.factor[l.element];
		if (l.kind === 'hp') {
			const w = weight * kept;
			e.constant += (w * avg * baseLife()) / 100;
			addCoef(e, 'vitality', (w * avg) / 100);
			e.post = (e.post ?? 0) - w * res.fixed[l.element];
			continue;
		}
		if (l.kind === 'poison') {
			// Over its whole duration, without the resistance of the range.
			const w = weight * (l.turns ?? 1) * kept;
			e.constant += w * avg;
			addCoef(e, ELEMENT_STAT[l.element], (w * avg) / 100);
			addCoef(e, 'power', (w * avg) / 100);
			if (!l.noFixed) {
				addCoef(e, 'damage', w);
				addCoef(e, ELEMENT_DAMAGE[l.element], w);
				if (crit) addCoef(e, 'critDamage', w);
			}
			e.post = (e.post ?? 0) - w * (res.fixed[l.element] + (crit ? res.crit : 0));
			continue;
		}
		const w = weight * kept * res.range;
		e.constant += w * avg;
		addCoef(e, ELEMENT_STAT[l.element], (w * avg) / 100);
		addCoef(e, 'power', (w * avg) / 100);
		if (weapon) addCoef(e, 'weaponPower', (w * avg) / 100);
		addCoef(e, 'damage', w);
		addCoef(e, ELEMENT_DAMAGE[l.element], w);
		if (crit) addCoef(e, 'critDamage', w);
		const fixed = res.fixed[l.element] + (crit ? res.crit : 0);
		if (fixed) e.post = (e.post ?? 0) - weight * kept * fixed;
	}
}

/**
 * Expected average damage before % multipliers and floors, for a FIXED crit chance c (0..1):
 *   (1 - c) * normal + c * critical
 * This is linear in the stats.
 */
export function expectedDamageLinear(spell: Spell, c: number, res?: ResFactors, only?: LineClass): LinearExpr {
	const e: LinearExpr = { constant: 0, coef: {} };
	const crit = spell.critical.length ? c : 0;
	linesLinear(spell.normal, false, 1 - crit, e, spell.weapon, res, only);
	if (crit > 0) linesLinear(spell.critical, true, crit, e, spell.weapon, res, only);
	return e;
}

export function evalLinear(e: LinearExpr, stats: StatVec): number {
	let v = e.constant;
	for (const k in e.coef) v += (e.coef[k as StatKey] ?? 0) * g(stats, k as StatKey);
	return v;
}

/** Stats that influence a spell's damage. */
/**
 * Stats a spell's damage uses. With `stats` (a finished build), "best/worst element" lines count
 * only the element they resolve to; without, every element they could pick.
 */
export function damageStats(spell: Spell, range: RangeKind, stats?: StatVec): StatKey[] {
	const set = new Set<StatKey>(['power', 'damage', spell.weapon ? 'weaponDmgPct' : 'spellDmgPct']);
	if (spell.weapon) set.add('weaponPower');
	set.add(range === 'melee' ? 'meleeDmgPct' : 'rangedDmgPct');
	if (stats?.finalDmgPct) set.add('finalDmgPct');
	for (const l of [...spell.normal, ...spell.critical]) {
		if (l.kind === 'hp') {
			set.add('vitality');
			continue;
		}
		const els = !l.pick ? [l.element] : stats && l.pick !== 'random' ? [elementOf(l, stats)] : (l.alts ?? MAIN_ELEMENTS);
		for (const el of els) {
			set.add(ELEMENT_STAT[el]);
			if (!l.noFixed) set.add(ELEMENT_DAMAGE[el]);
		}
	}
	if (spell.critChance > 0 && spell.critical.length) {
		set.add('crit');
		set.add('critDamage');
	}
	return [...set];
}

// ---------------------------------------------------------------- combos

/** Several spells, each cast a number of times per turn/rotation. */
export interface ComboEntry {
	spell: Spell;
	casts: number;
	/** Cast at range or in melee (% Distance / % Mêlée); unset: the query's choice. */
	range?: RangeKind;
}
export type Combo = ComboEntry[];

export const RANGES: readonly RangeKind[] = ['ranged', 'melee'];
/** The % damage stat of a range. */
export const rangeStat = (r: RangeKind): StatKey => (r === 'melee' ? 'meleeDmgPct' : 'rangedDmgPct');
/** The spells of a combo cast at one range (`def`: the range of entries without one). */
export const comboAt = (combo: Combo, range: RangeKind, def: RangeKind): Combo => combo.filter((e) => (e.range ?? def) === range);

export interface ComboDamage {
	spells: Array<{ spell: Spell; casts: number; range: RangeKind; result: SpellDamageResult }>;
	/** Sum over spells of casts × expected damage. */
	expected: number;
	/** The fixed crit chance used, if any (crit modes "no crit" / "always crit"). */
	fixedCrit?: number;
	/** The target's resistances, if any. */
	res?: TargetRes;
}

export const canCrit = (spell: Spell) => spell.critChance > 0 && spell.critical.length > 0;

/**
 * A crit level of the solver: "Critique >= critMin" is enforced, and each spell is assumed to
 * crit with min(1, (its base crit + critMin) / 100). With `fixed`, every spell that can crit is
 * assumed to crit with that chance instead (crit modes "normal" = 0 and "critical" = 1).
 */
export interface CritLevel {
	/** Enforced in the model: Critique >= critMin. */
	critMin: number;
	/**
	 * Critique assumed for the crit chances when higher than critMin, e.g. because a target
	 * already asks for "Critique >= 89" (not enforced again here: the target does that).
	 */
	assumed?: number;
	fixed?: number;
}

export function critAt(spell: Spell, level: CritLevel): number {
	if (!canCrit(spell)) return 0;
	if (level.fixed !== undefined) return level.fixed;
	return Math.min(1, (spell.critChance + Math.max(level.critMin, level.assumed ?? 0)) / 100);
}

export function comboDamage(combo: Combo, stats: StatVec, opts: DamageOptions): ComboDamage {
	const spells = combo.map(({ spell, casts, range = opts.range }) => ({
		spell,
		casts,
		range,
		result: spellDamage(spell, stats, { ...opts, range })
	}));
	const out: ComboDamage = { spells, expected: spells.reduce((s, x) => s + x.casts * x.result.expected, 0) };
	if (opts.fixedCrit !== undefined) out.fixedCrit = opts.fixedCrit;
	if (hasRes(opts.res)) out.res = opts.res;
	return out;
}

/**
 * Linear expected combo damage (before % multipliers) at a crit level, against a target (each
 * spell with the target's resistance for its range; `range` for spells without one).
 */
export function comboLinear(
	combo: Combo,
	level: CritLevel,
	targetRes: TargetRes | undefined,
	range: RangeKind,
	only?: LineClass
): LinearExpr {
	const out: LinearExpr = { constant: 0, coef: {} };
	for (const { spell, casts, range: r = range } of combo) {
		const e = expectedDamageLinear(spell, critAt(spell, level), resFactors(targetRes, r), only);
		out.constant += casts * e.constant;
		if (e.post) out.post = (out.post ?? 0) + casts * e.post;
		for (const [k, v] of Object.entries(e.coef)) addCoef(out, k as StatKey, casts * (v ?? 0));
	}
	return out;
}

/**
 * Expected combo damage before % multipliers, with the build's actual crit chances (what the
 * target's % resistances leave of it; its fixed resistances are not in it).
 */
export function comboPreMultiplier(
	combo: Combo,
	stats: StatVec,
	targetRes: TargetRes | undefined,
	range: RangeKind,
	only?: LineClass,
	fixedCrit?: number
): number {
	let v = 0;
	for (const { spell, casts, range: r = range } of combo)
		v +=
			casts *
			evalLinear(
				expectedDamageLinear(
					spell,
					fixedCrit !== undefined && canCrit(spell) ? fixedCrit : critChance(spell, stats),
					resFactors(targetRes, r),
					only
				),
				stats
			);
	return v;
}

export function comboDamageStats(combo: Combo, range: RangeKind, fixedCrit?: number, stats?: StatVec): StatKey[] {
	const all = new Set(combo.flatMap(({ spell, range: r = range }) => damageStats(spell, r, stats)));
	// Crit chance fixed by the crit mode: Critique no longer matters, nor crit damage without crits.
	if (fixedCrit !== undefined) all.delete('crit');
	if (fixedCrit === 0) all.delete('critDamage');
	return [...all];
}

/** Crit levels the solver tries for a combo, depending on the crit mode. */
export function critLevels(
	combo: Combo | undefined,
	mode: 'expected' | 'normal' | 'critical',
	/** Critique the targets already require (levels below it are pointless). */
	floor = 0,
	/** Finer search: also try every `step` % of crit chance per spell, and up to `max` levels. */
	fine?: { step: number; max: number }
): CritLevel[] {
	const critting = (combo ?? []).filter(({ spell }) => canCrit(spell));
	if (!critting.length) return [{ critMin: 0 }];
	if (mode === 'critical') return [{ critMin: 0, fixed: 1 }];
	if (mode === 'normal') return [{ critMin: 0, fixed: 0 }];
	const mins = new Set<number>([0]);
	for (const { spell } of critting)
		for (const c of fine
			? Array.from({ length: Math.floor(100 / fine.step) }, (_, i) => ((i + 1) * fine.step) / 100)
			: [0.25, 0.5, 0.75, 1]) {
			const m = Math.ceil(c * 100 - spell.critChance - 1e-9);
			if (m > 0) mins.add(m);
		}
	let list = [...mins].filter((m) => m === 0 || m > floor).sort((a, b) => a - b);
	// all spells already crit every time at the floor: one level is enough
	if (critting.every(({ spell }) => spell.critChance + floor >= 100)) list = [0];
	const cap = fine?.max ?? 6;
	if (list.length > cap) {
		const last = list.length - 1;
		list = [...new Set(Array.from({ length: cap }, (_, i) => list[Math.round((i * last) / (cap - 1))]))];
	}
	return list.map((critMin) => (critMin === 0 && floor > 0 ? { critMin, assumed: floor } : { critMin }));
}
