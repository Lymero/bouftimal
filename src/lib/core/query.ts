import type { CharacterBase } from './character';
import type { RangeKind, TargetRes } from './damage';
import {
	CHARACTERISTICS,
	ELEMENT_RES_PCT,
	ELEMENT_RES_FIXED,
	ELEMENTS,
	MAIN_ELEMENTS,
	STAT_KEYS,
	type Element,
	type MainElement,
	type StatKey,
	type StatVec
} from './stats';
import type { DracoruneKind, RollMode } from './types';
import { DRACORUNES } from './dracorune';
import { SINGLE_EXOS, type ExoOffer } from './exo';
import { ITEM_CLASSES, type ItemClass } from './items';
import { maxLine } from './weight';
import { MAX_PASSIVES } from './passives';
import { MAX_PCT_PER_ITEM, MAX_RES_PER_ITEM } from './pctOver';

export type TargetOp = '>=' | '<=' | '=';
/** Pseudo-stats expanded into one target per element. */
export type TargetStat = StatKey | 'resPctAll' | 'resPctMain' | 'resFixedAll';

export interface Target {
	stat: TargetStat;
	op: TargetOp;
	value: number;
	/** Importance when the targets cannot all be met (default 1). */
	weight?: number;
}

export type CritMode = 'expected' | 'normal' | 'critical';
/** Crit chance a crit mode assumes: none for "expected" (each spell's real chance). */
export const fixedCritOf = (mode: CritMode | undefined) => (mode === 'normal' ? 0 : mode === 'critical' ? 1 : undefined);

/**
 * Default search time (s). Measured in the browser on typical Huppermage searches: those with
 * Dracorunes or a single spell kept finding better builds until 45–60 s; 20 s lost up to 20 %.
 */
export const DEFAULT_TIME_LIMIT = 60;

/** Most casts of one spell in a combo (the page's + button and links alike). */
export const MAX_CASTS = 20;

/** One spell of the combo (or a weapon hit: spellId = -itemId), with its casts. */
export interface ComboEntry {
	spellId: number;
	casts: number;
	/** The spell's own range, when it differs from the query's. */
	range?: RangeKind;
	/** Weapon hit: elemental forgemagie of the weapon (its neutral damage in this element). */
	fm?: MainElement;
}

export interface SolveQuery {
	character: CharacterBase;
	targets: Target[];
	/** Objective weight per point of stat (e.g. { vitality: 0.1, agility: 1 }). */
	weights: StatVec;
	/** Single spell to maximize (kept for old links; `combo` wins when set). */
	spellId?: number;
	/** Spells to maximize together, each with its number of casts. */
	combo?: ComboEntry[];
	/** Weight of one point of expected spell damage in the objective (default 1). */
	damageWeight?: number;
	range: RangeKind;
	/** Resistances of the target the damage is scored against (unset: none, 0 %). */
	targetRes?: TargetRes;
	critMode: CritMode;
	rollMode: RollMode;
	allowDracorunes: boolean;
	/** Dracorunes left out when `allowDracorunes` is on. */
	runesOff?: DracoruneKind[];
	lockedItems: number[];
	excludedItems: number[];
	/** Whole classes of items left out (Dofus, trophies…); an imposed item is kept all the same. */
	excludedClasses?: ItemClass[];
	/** Number of alternative builds to compute after the best one. */
	alternatives: number;
	/**
	 * Set items below this level are ignored (set items cannot be pruned by dominance because of
	 * their set bonus, so low-level sets would otherwise bloat the model). Set-less items are
	 * always considered.
	 */
	minSetItemLevel?: number;
	/**
	 * Set items more than this many levels below the character are ignored, apart from
	 * `KEEP_LOW_SET_ITEMS` and locked items (0 or unset: all levels). They almost never beat
	 * high-level items and slow the search a lot. Default 50.
	 */
	setLevelGap?: number;
	/** Exos/overs the player can make; the solver places them (one per item). */
	exos?: ExoOffer[];
	/** Let the solver add a rune de transcendance to items (one per item, not on an exo/over item). */
	allowTrans?: boolean;
	/** Highest total of % Dommages per item the solver may reach with overs (0 or unset: none, see pctOver.ts). */
	pctPerItem?: number;
	/** % résistances the solver may add to an item with an over (0 or unset: none, see pctOver.ts). */
	resPerItem?: number;
	/** Count the % Dommages passives of items at their maximum (see passives.ts). */
	maxPassives?: boolean;
	/** Items left out of `maxPassives`: they can be worn, for their normal stats only. */
	passivesOff?: number[];
	/** Finer crit search: try a crit level every `critStep` % (slower; default: 25 % steps, at most 6 levels). */
	critStep?: number;
	/** Total time budget in seconds (the best build found so far is returned when it runs out). */
	timeLimit?: number;
}

export interface ExpandedTarget {
	stat: StatKey;
	op: TargetOp;
	value: number;
	weight: number;
	/** Index of the user target it comes from. */
	source: number;
}

/** The stats each pseudo-stat stands for. `resPctMain`: every element but Neutre, often worth less. */
const TARGET_GROUPS: Partial<Record<TargetStat, StatKey[]>> = {
	resPctAll: ELEMENTS.map((e) => ELEMENT_RES_PCT[e]),
	resPctMain: MAIN_ELEMENTS.map((e) => ELEMENT_RES_PCT[e]),
	resFixedAll: ELEMENTS.map((e) => ELEMENT_RES_FIXED[e])
};

export function expandTargets(targets: Target[]): ExpandedTarget[] {
	const out: ExpandedTarget[] = [];
	targets.forEach((t, i) => {
		const weight = t.weight ?? 1;
		for (const stat of TARGET_GROUPS[t.stat] ?? [t.stat as StatKey]) out.push({ stat, op: t.op, value: t.value, weight, source: i });
	});
	return out;
}

/** A real number (an emptied number field gives null or '', which Number() turns into 0). */
const isNum = (v: unknown) => v !== null && v !== '' && v !== undefined && Number.isFinite(Number(v));
const num = (v: unknown, def: number, min: number, max: number) => (isNum(v) ? Math.min(max, Math.max(min, Number(v))) : def);
const int = (v: unknown, def: number, min: number, max: number) => Math.round(num(v, def, min, max));
/** An array from a link, cut to `max` entries (a crafted link could hold thousands). */
const list = <T>(v: unknown, max = 200): T[] => (Array.isArray(v) ? (v as T[]).slice(0, max) : []);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], def: T): T => (allowed.includes(v as T) ? (v as T) : def);
const bool = (v: unknown, def: boolean) => (typeof v === 'boolean' ? v : def);

/**
 * Stat names end up as variable names in the LP text sent to HiGHS: only known keys may pass,
 * or a crafted link could add hidden constraints to the model.
 */
const STAT_SET = new Set<string>(STAT_KEYS);
const isStat = (k: unknown): k is StatKey => typeof k === 'string' && STAT_SET.has(k);
const isTargetStat = (k: unknown): k is TargetStat => isStat(k) || (typeof k === 'string' && Object.hasOwn(TARGET_GROUPS, k));
const TARGET_OPS: readonly TargetOp[] = ['>=', '<=', '='];

/** Clamped target resistances without zeros; undefined when none is left (the default). */
export function sanitizeRes(raw: unknown): TargetRes | undefined {
	if (!raw || typeof raw !== 'object') return undefined;
	const r = raw as TargetRes;
	const out: TargetRes = {};
	const perElement = (v: unknown, min: number, max: number) => {
		if (!v || typeof v !== 'object') return undefined;
		const o: Partial<Record<Element, number>> = {};
		for (const el of ELEMENTS) {
			const x = (v as Record<string, unknown>)[el];
			if (isNum(x) && Number(x) !== 0) o[el] = int(x, 0, min, max);
		}
		return Object.keys(o).length ? o : undefined;
	};
	const pct = perElement(r.pct, -100, 100);
	const fixed = perElement(r.fixed, -5000, 5000);
	if (pct) out.pct = pct;
	if (fixed) out.fixed = fixed;
	for (const [k, min, max] of [
		['crit', -5000, 5000],
		['ranged', -100, 100],
		['melee', -100, 100]
	] as const) {
		const x = r[k];
		if (isNum(x) && Number(x) !== 0) out[k] = int(x, 0, min, max);
	}
	return Object.keys(out).length ? out : undefined;
}

/**
 * Makes any query safe to solve: fills missing fields (old or hand-edited links), clamps
 * numbers (an emptied number field is null) and drops incomplete rows.
 */
export function sanitizeQuery(raw: Partial<SolveQuery> | null | undefined): SolveQuery {
	const d = defaultQuery();
	const q = { ...d, ...(raw ?? {}) } as SolveQuery;
	const ch = { ...d.character, ...(raw?.character ?? {}) };
	ch.level = int(ch.level, 200, 1, 200);
	ch.breedId = int(ch.breedId, d.character.breedId, 1, 1000);
	const alloc: Record<string, unknown> = ch.allocation && typeof ch.allocation === 'object' ? ch.allocation : {};
	ch.allocation = {};
	for (const c of CHARACTERISTICS) if (alloc[c] !== undefined) ch.allocation[c] = int(alloc[c], 0, 0, 2000);
	ch.scrolls = bool(ch.scrolls, d.character.scrolls);
	ch.autoAllocate = bool(ch.autoAllocate, d.character.autoAllocate);
	const combo: ComboEntry[] = list<ComboEntry>(raw?.combo)
		.filter((e) => e && isNum(e.spellId))
		.map((e) => ({
			spellId: Number(e.spellId),
			casts: int(e.casts, 1, 1, MAX_CASTS),
			// a spell's own range, when it has one (else the query's)
			...(e.range === 'ranged' || e.range === 'melee' ? { range: e.range } : {}),
			// a weapon hit's forgemagie element
			...(Number(e.spellId) < 0 && (MAIN_ELEMENTS as readonly string[]).includes(e.fm as string) ? { fm: e.fm } : {})
		}));
	if (!combo.length && raw?.spellId !== undefined && raw.spellId !== null) combo.push({ spellId: Number(raw.spellId), casts: 1 });
	// Old links with a damage weight other than 1: the same objective with damage at 1 and the
	// stat weights divided by it (the page has no damage weight field any more).
	let weightsIn = q.weights && typeof q.weights === 'object' ? q.weights : {};
	let damageWeight = num(q.damageWeight, 1, -1000, 1000);
	if (damageWeight > 0 && damageWeight !== 1) {
		const dw = damageWeight;
		weightsIn = Object.fromEntries(Object.entries(weightsIn).map(([k, w]) => [k, isNum(w) ? Number(w) / dw : w]));
		damageWeight = 1;
	}
	return {
		...q,
		character: ch,
		targets: list<Target>(raw?.targets ?? d.targets)
			.filter((t) => t && isTargetStat(t.stat) && isNum(t.value))
			.map((t) => ({
				stat: t.stat,
				op: oneOf(t.op, TARGET_OPS, '>='),
				value: Number(t.value),
				weight: t.weight === undefined || t.weight === null ? undefined : num(t.weight, 1, 0, 100)
			})),
		weights: Object.fromEntries(
			Object.entries(weightsIn)
				.filter(([k, w]) => isStat(k) && isNum(w) && Number(w) !== 0)
				.map(([k, w]) => [k, Number(w)])
		),
		spellId: undefined,
		combo,
		damageWeight,
		targetRes: sanitizeRes(q.targetRes),
		range: oneOf(q.range, ['ranged', 'melee'] as const, d.range),
		critMode: oneOf(q.critMode, ['expected', 'normal', 'critical'] as const, d.critMode),
		rollMode: oneOf(q.rollMode, ['max', 'avg', 'min'] as const, d.rollMode),
		// Runes and overs a link leaves out: not the defaults of a new search, old links must find the
		// builds they were shared with (Dracorunes were on by default then)
		allowDracorunes: bool(raw?.allowDracorunes, true),
		runesOff: DRACORUNES.filter((r) => list(q.runesOff).includes(r)),
		minSetItemLevel: isNum(q.minSetItemLevel) ? int(q.minSetItemLevel, 0, 0, 200) : undefined,
		setLevelGap: int(q.setLevelGap, DEFAULT_SET_LEVEL_GAP, 0, 200),
		lockedItems: list<number>(q.lockedItems, 2000).filter(isNum).map(Number),
		excludedItems: list<number>(q.excludedItems, 2000).filter(isNum).map(Number),
		excludedClasses: ITEM_CLASSES.filter((c) => list(q.excludedClasses).includes(c)),
		exos: list<ExoOffer>(q.exos)
			.filter((e) => e && isStat(e.stat) && isNum(e.value) && Number(e.value) !== 0)
			.map((e) => ({ stat: e.stat, value: Math.min(Number(e.value), maxLine(e.stat)), count: int(e.count, 1, 1, 15) }))
			// one PA, one PM and one PO at most, whatever an old link says
			.filter((e, i, all) => !SINGLE_EXOS.includes(e.stat) || all.findIndex((x) => x.stat === e.stat) === i)
			.map((e) => (SINGLE_EXOS.includes(e.stat) ? { ...e, value: 1, count: 1 } : e)),
		allowTrans: bool(raw?.allowTrans, false),
		pctPerItem: int(raw?.pctPerItem, 0, 0, MAX_PCT_PER_ITEM),
		resPerItem: int(raw?.resPerItem, 0, 0, MAX_RES_PER_ITEM),
		maxPassives: bool(q.maxPassives, false),
		passivesOff: [...new Set(list<number>(q.passivesOff).map(Number))].filter((id) => id in MAX_PASSIVES).sort((a, b) => a - b),
		alternatives: int(q.alternatives, 2, 0, 5),
		critStep: isNum(q.critStep) && Number(q.critStep) > 0 ? int(q.critStep, 5, 1, 25) : undefined,
		timeLimit: int(q.timeLimit, DEFAULT_TIME_LIMIT, 3, 3600)
	};
}

/** Default `setLevelGap`: no score loss on 16 varied builds, best build found 2-3x sooner. */
export const DEFAULT_SET_LEVEL_GAP = 50;

/** Low-level set items kept whatever `setLevelGap` says (rare lines for their slot). */
export const KEEP_LOW_SET_ITEMS: ReadonlySet<number> = new Set([
	2469 // Gelano: 1 AP on a level 60 ring
]);

/** Lowest level of the set items the search considers. */
export const minSetLevel = (query: SolveQuery) =>
	Math.max(query.minSetItemLevel ?? 0, query.setLevelGap ? query.character.level - query.setLevelGap : 0);

/** % Dommages per item a new search starts with; a link or query without the field gets none. */
const DEFAULT_PCT_PER_ITEM = 1;
/** % résistances per item a new search starts with; same rule for links. */
const DEFAULT_RES_PER_ITEM = 3;

export function defaultQuery(): SolveQuery {
	return {
		character: {
			level: 200,
			breedId: 17,
			scrolls: true,
			allocation: {},
			autoAllocate: true
		},
		targets: [
			{ stat: 'ap', op: '>=', value: 12 },
			{ stat: 'mp', op: '>=', value: 6 }
		],
		weights: {},
		spellId: undefined,
		damageWeight: 1,
		range: 'ranged',
		critMode: 'expected',
		rollMode: 'max',
		allowDracorunes: false,
		allowTrans: true,
		lockedItems: [],
		excludedItems: [],
		excludedClasses: [],
		alternatives: 2,
		setLevelGap: DEFAULT_SET_LEVEL_GAP,
		exos: [],
		pctPerItem: DEFAULT_PCT_PER_ITEM,
		resPerItem: DEFAULT_RES_PER_ITEM,
		combo: [],
		timeLimit: DEFAULT_TIME_LIMIT
	};
}
