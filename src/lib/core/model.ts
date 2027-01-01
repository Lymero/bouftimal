/**
 * Integer program for one solve.
 *
 * Variables
 *   x{i}      number of copies of candidate variant i (0/1, or 0..2 for set-less rings)
 *   y{s}_{k}  1 if exactly k items of set s are worn
 *   z{n}      1 if the conditions (one OR-clause) of an item are enforced
 *   a_{c}_{t} characteristic points bought in cost tier t (when auto-allocating)
 *   s_{stat}  total value of a stat (free variable, defined by an equality)
 *   p{n}      slack of a soft target (closest-match mode)
 *
 * Spell damage is linear in stats for a fixed crit chance c. The % multipliers (Dommages sorts,
 * distance/mêlée) are linearized around the previous solution (first-order Taylor), which the
 * orchestrator iterates; final builds are always re-evaluated with the exact formula.
 */
import { COST_TIERS, DERIVED_STATS, nakedStats, statPoints, valueForPoints } from './character';
import { exoEligible, normalizeExos, type ExoOffer } from './exo';
import { PCT_STATS, RES_STATS, canPctOver, pctRoom, resClass } from './pctOver';
import {
	DRACORUNE_STATS,
	TRANS_RUNES,
	canTrans,
	exoKindKey,
	pctKindKey,
	resKindKey,
	transEligible,
	transKindKey,
	type TransRune
} from './trans';
import { RANGES, comboAt, comboLinear, rangeStat, type LinearExpr } from './damage';
import { LpBuilder, type Term } from './lp';
import type { CritLevel, Prepared } from './prepare';
import type { SolveQuery } from './query';
import { CHARACTERISTICS, STAT_CAP, type Characteristic, type StatKey, type StatVec } from './stats';
import { SLOT_CAPACITY, type ItemVariant, type SlotKind } from './types';

/** Where the % multipliers are linearized: a build's values. */
export interface TaylorPoint {
	/** % Dommages sorts at the point. */
	m1: number;
	/** % Dommages d'armes at the point. */
	mw: number;
	/** % Dommages finaux at the point. */
	mf: number;
	/**
	 * Per range (the spells cast at range, those cast in melee), at the point: their expected
	 * damage before multipliers (E0: spells, W0: weapon hits, D0: poisons, which take spell % but not
	 * the range's, P0: life-based lines, which only take % Dommages finaux), and % Dommages distance
	 * or mêlée.
	 */
	ranged: { E0: number; W0: number; D0: number; P0: number; m: number };
	melee: { E0: number; W0: number; D0: number; P0: number; m: number };
}

export const ZERO_TAYLOR: TaylorPoint = {
	m1: 0,
	mw: 0,
	mf: 0,
	ranged: { E0: 0, W0: 0, D0: 0, P0: 0, m: 0 },
	melee: { E0: 0, W0: 0, D0: 0, P0: 0, m: 0 }
};

export interface ModelOptions {
	/**
	 * Crit levels. With one level, its crit chance is used directly. With several, the model
	 * picks one (binary per level, "Critique >= level" enforced) and gets that level's damage.
	 */
	levels: CritLevel[];
	taylor: TaylorPoint;
	mode: 'hard' | 'minPenalty' | 'penaltyCapped';
	/** Ignore set bonuses (much easier model, used to get a fast warm start). */
	noSets?: boolean;
	/** Only model the bonuses of these sets (others still count in the exact evaluation). */
	setIds?: ReadonlySet<number>;
	/** Forbid Dracorune variants (smaller model, used to get a fast warm start). */
	noRunes?: boolean;
	penaltyCap?: number;
	/** Rows that bring the model without whole numbers closer to the one with them: 1 item of a set, or also pairs. */
	tightSets?: 1 | 2;
	/**
	 * Values Critique around a build instead of by levels (local search): the single level's
	 * crit chances are taken at the build's Critique `c0`, and each critting spell adds
	 * `gain` × (min(Critique, cap) − min(c0, cap)), its expected damage per point of Critique at
	 * the build (first order: (crit damage − normal damage) / 100), up to where it always crits,
	 * times `mult`, the % multiplier of the spell's range at the build (spell % is the model's; gain
	 * holds % Dommages finaux).
	 */
	critTangent?: { c0: number; spells: Array<{ cap: number; gain: number; mult?: number }> };
	/** Previous solutions to exclude: lists of [varName, value]. */
	cuts?: Array<Array<[string, number]>>;
	/**
	 * Placement cuts: sets of exo/trans kinds (see placeFinalities) whose units must not
	 * outnumber the worn items one of them fits on.
	 */
	hallCuts?: readonly string[][];
}

export interface BuiltModel {
	lp: string;
	xVars: Array<{ name: string; cand: number }>;
	allocVars: Array<{ name: string; char: Characteristic }>;
	penaltyVars: Array<{ name: string; target: number }>;
	setVars: Array<{ setId: number; prefix: string; K: number }>;
	condVars: Array<{ itemId: number; clauses: string[] }>;
	damageExpr?: LinearExpr;
	objectiveConstant: number;
	/** Exo kinds in the model, with the integer variable counting how many are used. */
	exoVars: Array<{ name: string; offer: ExoOffer }>;
	/** Trans rune kinds in the model, with the integer variable counting how many are used. */
	transVars: Array<{ name: string; rune: TransRune }>;
	/** % Dommages overs: how many go on items with `room` left for one, and their total per stat. */
	pctVars: Array<{ name: string; room: number }>;
	pctStatVars: Array<{ name: string; stat: StatKey }>;
	/** % résistances overs, per class of items with the same room (see resClass): how many, and their total per stat. */
	resVars: Array<{ name: string; cls: string }>;
	resStatVars: Array<{ name: string; stat: StatKey; cls: string }>;
	/** The stats these classes give the room for, in order, and what one over adds at most. */
	resOverStats: StatKey[];
	resMax: number;
	/** floor(characteristic / div) integer variables (Tacle from Agilité, …). */
	derivedVars: Array<{ name: string; from: Characteristic; div: number }>;
}

/** What a variant can take: each exo and trans rune of the model, a trans at all, and its room for overs. */
interface Fits {
	exo: boolean[];
	trans: boolean[];
	canTrans: boolean;
	pct: number;
	res: string;
}
/**
 * The search builds hundreds of models from the same variants, and what each can take only depends
 * on the query's runes and overs (`key`): it is worked out once.
 */
const fitsCache = new WeakMap<ItemVariant, { key: string; fits: Fits }>();

const statVar = (k: StatKey) => `s_${k}`;

/** Most items worn at once (every slot filled): a bound on how many trans runes a build has. */
const MAX_WORN = Object.values(SLOT_CAPACITY).reduce((a, b) => a + b, 0);

/** Trans runes the model may use: those of stats where more is better. */
export function transKinds(prep: Prepared, query: SolveQuery): TransRune[] {
	if (!query.allowTrans) return [];
	return TRANS_RUNES.filter((r) => prep.directions.get(r.stat) === 1);
}

/** The % Dommages stats the solver may add as overs: those where more is better. */
export function pctStats(prep: Prepared, query: SolveQuery): StatKey[] {
	return query.pctPerItem ? PCT_STATS.filter((k) => prep.directions.get(k) === 1) : [];
}

/** The % résistances the solver may add as overs: those where more is better. */
export function resStats(prep: Prepared, query: SolveQuery): StatKey[] {
	return query.resPerItem ? RES_STATS.filter((k) => prep.directions.get(k) === 1) : [];
}

export function modelStats(prep: Prepared): StatKey[] {
	return [...prep.directions.keys()];
}

const setRanges = new WeakMap<object, Map<StatKey, [number, number]>>();
/** The most and the least every set's bonuses can add to a stat, all sets together. */
function setRange(sets: Prepared['sets'], k: StatKey): [number, number] {
	let m = setRanges.get(sets);
	if (!m) setRanges.set(sets, (m = new Map()));
	let r = m.get(k);
	if (!r) {
		r = [0, 0];
		for (const set of sets.values()) {
			let shi = 0;
			let slo = 0;
			for (const bonus of set.bonuses) {
				shi = Math.max(shi, bonus[k] ?? 0);
				slo = Math.min(slo, bonus[k] ?? 0);
			}
			r[0] += shi;
			r[1] += slo;
		}
		m.set(k, r);
	}
	return r;
}

/** Rough lower/upper bounds of each stat, for big-M constants. */
function statBounds(prep: Prepared, query: SolveQuery, stats: StatKey[]) {
	const naked = nakedStats(query.character.level, query.character.scrolls);
	const points = statPoints(query.character.level);
	const bySlot = new Map<SlotKind, { hi: StatVec; lo: StatVec }>();
	for (const c of prep.candidates) {
		const slot = c.variant.item.slot;
		if (!bySlot.has(slot)) bySlot.set(slot, { hi: {}, lo: {} });
		const b = bySlot.get(slot)!;
		for (const k of stats) {
			const v = c.variant.stats[k] ?? 0;
			if (v > (b.hi[k] ?? 0)) b.hi[k] = v;
			if (v < (b.lo[k] ?? 0)) b.lo[k] = v;
		}
	}
	const ub: StatVec = {};
	const lb: StatVec = {};
	for (const k of stats) {
		let hi = naked[k] ?? 0;
		let lo = naked[k] ?? 0;
		if ((CHARACTERISTICS as readonly string[]).includes(k)) {
			hi += query.character.autoAllocate
				? valueForPoints(k as Characteristic, points)
				: (query.character.allocation[k as Characteristic] ?? 0);
			if (!query.character.autoAllocate) lo += query.character.allocation[k as Characteristic] ?? 0;
		}
		for (const [slot, b] of bySlot) {
			hi += SLOT_CAPACITY[slot] * (b.hi[k] ?? 0);
			lo += SLOT_CAPACITY[slot] * (b.lo[k] ?? 0);
		}
		const [shi, slo] = setRange(prep.sets, k);
		hi += shi;
		lo += slo;
		for (const e of normalizeExos(query.exos)) {
			if (e.stat !== k) continue;
			if (e.value > 0) hi += e.value * e.count;
			else lo += e.value * e.count;
		}
		if (query.allowTrans) hi += Math.max(0, ...TRANS_RUNES.filter((r) => r.stat === k).map((r) => r.value)) * MAX_WORN;
		if (query.pctPerItem && PCT_STATS.includes(k)) hi += query.pctPerItem * MAX_WORN;
		if (query.resPerItem && RES_STATS.includes(k)) hi += query.resPerItem * MAX_WORN;
		ub[k] = hi;
		lb[k] = lo;
	}
	for (const d of DERIVED_STATS) {
		if (ub[d.stat] === undefined || ub[d.from] === undefined) continue;
		const f = d.div ? 1 / d.div : (d.mul ?? 1);
		ub[d.stat]! += Math.max(0, Math.ceil(ub[d.from]! * f));
		lb[d.stat]! += Math.min(0, Math.floor((lb[d.from] ?? 0) * f));
	}
	return { ub, lb };
}

export function buildModel(prep: Prepared, query: SolveQuery, opts: ModelOptions): BuiltModel {
	const lp = new LpBuilder();
	const stats = modelStats(prep);
	const statSet = new Set(stats);
	const naked = nakedStats(query.character.level, query.character.scrolls);
	const ch = query.character;

	// --- what each candidate can take
	const exoOffers = normalizeExos(query.exos).filter((e) => statSet.has(e.stat));
	const runeKinds = transKinds(prep, query).filter((r) => statSet.has(r.stat));
	const resKinds = resStats(prep, query).filter((k) => statSet.has(k));
	const fitKey = JSON.stringify([exoOffers, runeKinds, resKinds, query.pctPerItem ?? 0, query.resPerItem ?? 0]);
	const fits = prep.candidates.map(({ variant: v }): Fits => {
		const known = fitsCache.get(v);
		if (known?.key === fitKey) return known.fits;
		const f: Fits = {
			exo: exoOffers.map((e) => exoEligible(v, e)),
			trans: runeKinds.map((r) => transEligible(v, r)),
			canTrans: canTrans(v),
			pct: pctRoom(v, query.pctPerItem ?? 0),
			res: resKinds.length ? resClass(v, query.resPerItem ?? 0, resKinds) : ''
		};
		fitsCache.set(v, { key: fitKey, fits: f });
		return f;
	});
	const xn = prep.candidates.map((_, i) => `x${i}`);

	// --- item variables
	const xVars: BuiltModel['xVars'] = [];
	const byItem = new Map<number, number[]>();
	prep.candidates.forEach((c, i) => {
		const name = `x${i}`;
		if (opts.noRunes && c.variant.rune) lp.addVar(name, 'integer', 0, 0);
		else if (c.copies > 1) lp.addVar(name, 'integer', 0, c.copies);
		else lp.addVar(name, 'binary');
		xVars.push({ name, cand: i });
		const id = c.variant.item.id;
		if (!byItem.has(id)) byItem.set(id, []);
		byItem.get(id)!.push(i);
	});

	// --- stat variables (defined first so constraints can reference them)
	for (const k of stats) lp.addVar(statVar(k), 'continuous', -Infinity, Infinity);
	const statTerms = new Map<StatKey, Term[]>(stats.map((k) => [k, [[1, statVar(k)]]]));
	const statConst = new Map<StatKey, number>(stats.map((k) => [k, naked[k] ?? 0]));

	prep.candidates.forEach((c, i) => {
		for (const [k, v] of Object.entries(c.variant.stats)) {
			if (!v || !statSet.has(k as StatKey)) continue;
			statTerms.get(k as StatKey)!.push([-v, xn[i]]);
		}
	});

	// --- exos/overs: e_j = how many of kind j are used. One per item, eligible items only (not
	// an item with a rune de transcendance: its variant already holds the item's one finality):
	// by Hall's theorem a placement exists iff, for every subset J of kinds, the exos of J are
	// at most the worn items eligible for some kind of J.
	const exoVars: BuiltModel['exoVars'] = [];
	for (const offer of exoOffers) {
		const name = `e${exoVars.length}`;
		lp.addVar(name, 'integer', 0, offer.count);
		statTerms.get(offer.stat)!.push([-offer.value, name]);
		exoVars.push({ name, offer });
	}
	// --- % Dommages overs (see pctOver.ts), which take the place of the item's exo: po_r = how many
	// go on items with r % of room, pu_s = what they add to stat s in all (sum of pu <= sum of r po_r).
	// Any split of the total between stats can be laid out on the items.
	const pctVars: BuiltModel['pctVars'] = [];
	const pctStatVars: BuiltModel['pctStatVars'] = [];
	const pctMax = query.pctPerItem ?? 0;
	const overs = pctStats(prep, query).filter((k) => statSet.has(k));
	if (overs.length) {
		const byRoom = new Map<number, Term[]>();
		prep.candidates.forEach((c, i) => {
			const room = fits[i].pct;
			if (!room) return;
			if (!byRoom.has(room)) byRoom.set(room, []);
			byRoom.get(room)!.push([-1, xn[i]]);
		});
		const budget: Term[] = [];
		for (const [room, terms] of byRoom) {
			const name = lp.addVar(`po_${room}`, 'integer', 0, MAX_WORN);
			pctVars.push({ name, room });
			budget.push([-room, name]);
			lp.addConstraint([[1, name], ...terms], '<=', 0, 'pct');
		}
		for (const stat of pctVars.length ? overs : []) {
			const name = lp.addVar(`pu_${stat}`, 'integer', 0, pctMax * MAX_WORN);
			pctStatVars.push({ name, stat });
			statTerms.get(stat)!.push([-1, name]);
			budget.push([1, name]);
		}
		if (pctVars.length) lp.addConstraint(budget, '<=', 0, 'pct');
	}

	// --- % résistances overs. Items with the same room for every stat are one class c: ro_c = how many
	// overs go on them, ru_c_s = what these add to stat s in all. At most resMax on each item, and no
	// more than the class's room for s (the game's limit on a line): any such split can be laid out.
	const resVars: BuiltModel['resVars'] = [];
	const resStatVars: BuiltModel['resStatVars'] = [];
	const resMax = query.resPerItem ?? 0;
	const resOvers = resKinds;
	if (resOvers.length) {
		const byClass = new Map<string, Term[]>();
		const all: Term[] = [];
		prep.candidates.forEach((c, i) => {
			if (!c.variant.trans && canPctOver(c.variant.item)) all.push([-1, xn[i]]);
			const cls = fits[i].res;
			if (!cls) return;
			if (!byClass.has(cls)) byClass.set(cls, []);
			byClass.get(cls)!.push([-1, xn[i]]);
		});
		for (const [cls, terms] of byClass) {
			const n = resVars.length;
			const name = lp.addVar(`ro_${n}`, 'integer', 0, MAX_WORN);
			resVars.push({ name, cls });
			lp.addConstraint([[1, name], ...terms], '<=', 0, 'res');
			const budget: Term[] = [[-resMax, name]];
			cls.split(',').forEach((room, s) => {
				if (!Number(room)) return;
				const stat = resOvers[s];
				const ru = lp.addVar(`ru_${n}_${s}`, 'integer', 0, Number(room) * MAX_WORN);
				resStatVars.push({ name: ru, stat, cls });
				statTerms.get(stat)!.push([-1, ru]);
				budget.push([1, ru]);
				if (Number(room) < resMax)
					lp.addConstraint(
						[
							[1, ru],
							[-Number(room), name]
						],
						'<=',
						0,
						'res'
					);
			});
			lp.addConstraint(budget, '<=', 0, 'res');
		}
		// one exo or over per item, whatever its kind
		if (resVars.length) lp.addConstraint([...[...resVars, ...pctVars, ...exoVars].map((v) => [1, v.name] as Term), ...all], '<=', 0, 'res');
	}

	// (the % Dommages overs count as one more kind, on the items with room for one)
	const withOvers = pctVars.length ? 1 << exoVars.length : 0;
	for (let mask = 1; mask < (withOvers || 1) << (withOvers ? 1 : exoVars.length); mask++) {
		const kinds = exoVars.filter((_, j) => mask & (1 << j));
		if (!kinds.length) continue;
		const terms: Term[] = kinds.map((k) => [1, k.name] as Term);
		if (mask & withOvers) terms.push(...pctVars.map((p) => [1, p.name] as Term));
		prep.candidates.forEach((c, i) => {
			if (c.variant.trans) return;
			const f = fits[i];
			let ok = !!(mask & withOvers) && f.pct > 0;
			for (let j = 0; !ok && j < exoVars.length; j++) ok = !!(mask & (1 << j)) && f.exo[j];
			if (ok) terms.push([-1, xn[i]]);
		});
		lp.addConstraint(terms, '<=', 0, 'exo');
	}

	// --- runes de transcendance: t_k = how many runes of kind k (stat, rank) are used, at most
	// one per item and never on an item with an exo. For one stat, the ranks' caps are nested
	// (Rata fits on fewer items than Pata, Pata than Ta), so "the runes of the k tightest ranks
	// are at most the worn items the k-th fits on" is Hall's condition for that stat, exactly.
	// Across stats (and with exos) only the total is bounded upfront; when a solution can't be
	// placed, the search adds the violated subset as a cut (opts.hallCuts) and solves again.
	const transVars: BuiltModel['transVars'] = [];
	for (const rune of runeKinds) {
		const name = `t${transVars.length}`;
		lp.addVar(name, 'integer', 0, MAX_WORN);
		statTerms.get(rune.stat)!.push([-rune.value, name]);
		transVars.push({ name, rune });
	}
	const eligibleTerms = (ok: (c: (typeof prep.candidates)[number], i: number) => boolean): Term[] => {
		const terms: Term[] = [];
		prep.candidates.forEach((c, i) => {
			if (ok(c, i)) terms.push([-1, xn[i]]);
		});
		return terms;
	};
	for (const stat of new Set(transVars.map((t) => t.rune.stat))) {
		const ranks = transVars.filter((t) => t.rune.stat === stat).sort((a, b) => a.rune.cap - b.rune.cap);
		ranks.forEach((t, j) => {
			const terms: Term[] = ranks.slice(0, j + 1).map((x) => [1, x.name] as Term);
			terms.push(...eligibleTerms((_, i) => fits[i].trans[runeKinds.indexOf(t.rune)]));
			lp.addConstraint(terms, '<=', 0, 'tr');
		});
	}
	// elemental runes don't go on items with a Dracorune (often most of the build's items)
	const elemental = transVars.filter((t) => DRACORUNE_STATS.has(t.rune.stat));
	if (elemental.length > 1) {
		const ei = elemental.map((t) => runeKinds.indexOf(t.rune));
		const terms: Term[] = elemental.map((t) => [1, t.name] as Term);
		terms.push(...eligibleTerms((_, i) => ei.some((j) => fits[i].trans[j])));
		lp.addConstraint(terms, '<=', 0, 'tr');
	}
	if (transVars.length) {
		const terms: Term[] = [...transVars, ...exoVars, ...pctVars, ...resVars].map((t) => [1, t.name] as Term);
		terms.push(...eligibleTerms((_, i) => fits[i].canTrans));
		lp.addConstraint(terms, '<=', 0, 'tr');
	}
	const kindVars = new Map<string, { name: string; fits: (c: (typeof prep.candidates)[number]) => boolean }>();
	for (const t of transVars) kindVars.set(transKindKey(t.rune), { name: t.name, fits: (c) => transEligible(c.variant, t.rune) });
	for (const e of exoVars)
		kindVars.set(exoKindKey(e.offer), { name: e.name, fits: (c) => !c.variant.trans && exoEligible(c.variant, e.offer) });
	for (const p of pctVars) kindVars.set(pctKindKey(p.room), { name: p.name, fits: (c) => pctRoom(c.variant, pctMax) === p.room });
	for (const v of resVars) kindVars.set(resKindKey(v.cls), { name: v.name, fits: (c) => resClass(c.variant, resMax, resOvers) === v.cls });
	for (const cut of opts.hallCuts ?? []) {
		const kinds = cut.map((k) => kindVars.get(k)).filter((k) => k !== undefined);
		if (!kinds.length) continue;
		const terms: Term[] = kinds.map((k) => [1, k.name] as Term);
		// the items one kind of the cut fits on (kinds not in this model are left out: still valid)
		terms.push(...eligibleTerms((c) => kinds.some((k) => k.fits(c))));
		lp.addConstraint(terms, '<=', 0, 'hall');
	}

	// --- characteristic points
	const allocVars: BuiltModel['allocVars'] = [];
	const baseTerms = new Map<Characteristic, Term[]>();
	const baseConst = new Map<Characteristic, number>();
	for (const c of CHARACTERISTICS) {
		baseConst.set(c, naked[c] ?? 0);
		baseTerms.set(c, []);
	}
	if (ch.autoAllocate) {
		const costTerms: Term[] = [];
		for (const c of CHARACTERISTICS) {
			if (!statSet.has(c)) continue;
			let prev = 0;
			COST_TIERS[c].forEach(([upTo, price], t) => {
				const name = `a_${c}_${t}`;
				lp.addVar(name, 'integer', 0, upTo === Infinity ? Infinity : upTo - prev);
				allocVars.push({ name, char: c });
				costTerms.push([price, name]);
				statTerms.get(c)!.push([-1, name]);
				baseTerms.get(c)!.push([1, name]);
				prev = upTo;
			});
		}
		if (costTerms.length) lp.addConstraint(costTerms, '<=', statPoints(ch.level), 'pts');
	} else {
		for (const c of CHARACTERISTICS) {
			const v = ch.allocation[c] ?? 0;
			baseConst.set(c, (baseConst.get(c) ?? 0) + v);
			if (statSet.has(c)) statConst.set(c, (statConst.get(c) ?? 0) + v);
		}
	}

	// --- sets
	let yCount = 0;
	const setVars: BuiltModel['setVars'] = [];
	const setMembers = new Map<number, Map<number, number[]>>(); // set id -> item id -> candidate indices
	prep.candidates.forEach((c, i) => {
		const { setId, id } = c.variant.item;
		if (setId === undefined) return;
		let m = setMembers.get(setId);
		if (!m) setMembers.set(setId, (m = new Map()));
		const l = m.get(id);
		if (l) l.push(i);
		else m.set(id, [i]);
	});
	for (const [sid, set] of opts.noSets ? [] : prep.sets) {
		if (opts.setIds && !opts.setIds.has(sid)) continue;
		const members = setMembers.get(sid);
		if (!members || members.size < 2) continue;
		// Most items of a set that can be worn together (slot capacities).
		const perSlot = new Map<SlotKind, number>();
		for (const idx of members.values()) {
			const slot = prep.candidates[idx[0]].variant.item.slot;
			perSlot.set(slot, (perSlot.get(slot) ?? 0) + 1);
		}
		let wearable = 0;
		for (const [slot, n] of perSlot) wearable += Math.min(n, SLOT_CAPACITY[slot]);
		const K = Math.min(wearable, members.size);
		if (K < 2) continue;
		const bonusAt = (k: number) => set.bonuses[Math.min(k, set.bonuses.length - 1)] ?? {};
		const relevant = Array.from({ length: K }, (_, i) => bonusAt(i + 1)).some((b) =>
			Object.keys(b).some((st) => statSet.has(st as StatKey))
		);
		if (!relevant) continue;
		// w_k = 1 if at least k items of the set are worn (w_1 >= w_2 >= ...), so the bonus is
		// sum_k (B_k - B_{k-1}) w_k and the count is sum_k w_k.
		const s = yCount++;
		setVars.push({ setId: sid, prefix: `w${s}_`, K });
		const count: Term[] = [];
		for (let k = 1; k <= K; k++) {
			const name = `w${s}_${k}`;
			lp.addVar(name, 'binary');
			count.push([1, name]);
			if (k > 1)
				lp.addConstraint(
					[
						[1, name],
						[-1, `w${s}_${k - 1}`]
					],
					'<=',
					0,
					'set'
				);
			const cur = bonusAt(k);
			const prev = bonusAt(k - 1);
			for (const st of new Set([...Object.keys(cur), ...Object.keys(prev)])) {
				const key = st as StatKey;
				const d = (cur[key] ?? 0) - (prev[key] ?? 0);
				if (d && statSet.has(key)) statTerms.get(key)!.push([-d, name]);
			}
		}
		for (const idx of members.values()) for (const i of idx) count.push([-1, xn[i]]);
		lp.addConstraint(count, '=', 0, 'set');
		// Any items of the set (at most one per group) are no more than the first as many tiers: with whole
		// numbers the rows above say it already, but without them one item of a set of three got a third
		// of the whole set's bonus, and the model's bound was a third too high.
		if (opts.tightSets) {
			const groups: Term[][] = [];
			const bySlot = new Map<SlotKind, Term[]>();
			for (const idx of members.values()) {
				const slot = prep.candidates[idx[0]].variant.item.slot;
				const terms = idx.map((i) => [1, xn[i]] as Term);
				if (SLOT_CAPACITY[slot] > 1) groups.push(terms);
				else if (bySlot.has(slot)) bySlot.get(slot)!.push(...terms);
				else bySlot.set(slot, terms);
			}
			groups.push(...bySlot.values());
			const tiers = (n: number) => Array.from({ length: n }, (_, k) => [-1, `w${s}_${k + 1}`] as Term);
			for (const g of groups) lp.addConstraint([...g, ...tiers(1)], '<=', 0, 'set');
			if (opts.tightSets > 1 && K > 2)
				groups.forEach((g, i) => groups.slice(0, i).forEach((h) => lp.addConstraint([...g, ...h, ...tiers(2)], '<=', 0, 'set')));
		}
	}

	// --- what characteristics add (Tacle from Agilité, …). Floors are exact: q = floor(c / 10)
	// with c - 9 <= 10 q <= c.
	const derivedVars: BuiltModel['derivedVars'] = [];
	for (const d of DERIVED_STATS) {
		if (!statSet.has(d.stat) || !statSet.has(d.from)) continue;
		if (d.div) {
			let q = derivedVars.find((v) => v.from === d.from && v.div === d.div)?.name;
			if (!q) {
				q = `dq_${d.from}_${d.div}`;
				lp.addVar(q, 'integer', -Infinity, Infinity);
				lp.addConstraint(
					[
						[d.div, q],
						[-1, statVar(d.from)]
					],
					'<=',
					0,
					'der'
				);
				lp.addConstraint(
					[
						[d.div, q],
						[-1, statVar(d.from)]
					],
					'>=',
					-(d.div - 1),
					'der'
				);
				derivedVars.push({ name: q, from: d.from, div: d.div });
			}
			statTerms.get(d.stat)!.push([-1, q]);
		} else statTerms.get(d.stat)!.push([-(d.mul ?? 1), statVar(d.from)]);
	}

	// --- stat definitions
	for (const k of stats) lp.addConstraint(statTerms.get(k)!, '=', statConst.get(k)!, 'st');

	// --- slots, copies, special rules
	const slots = new Map<SlotKind, Term[]>();
	const twoHandedOrShield: Term[] = [];
	const prysma: Term[] = [];
	prep.candidates.forEach((c, i) => {
		const it = c.variant.item;
		if (!slots.has(it.slot)) slots.set(it.slot, []);
		slots.get(it.slot)!.push([1, xn[i]]);
		if (it.twoHanded || it.slot === 'shield') twoHandedOrShield.push([1, xn[i]]);
		if (it.prysmaradite) prysma.push([1, xn[i]]);
	});
	for (const [slot, terms] of slots) lp.addConstraint(terms, '<=', SLOT_CAPACITY[slot], 'slot');
	if (twoHandedOrShield.some(([, n]) => prep.candidates[Number(n.slice(1))].variant.item.twoHanded))
		lp.addConstraint(twoHandedOrShield, '<=', 1, 'twoh');
	if (prysma.length > 1) lp.addConstraint(prysma, '<=', 1, 'prysma');
	for (const [id, idx] of byItem) {
		const copies = prep.candidates[idx[0]].copies;
		if (idx.length > 1)
			lp.addConstraint(
				idx.map((i) => [1, xn[i]] as Term),
				'<=',
				copies,
				'copy'
			);
		if (query.lockedItems.includes(id))
			lp.addConstraint(
				idx.map((i) => [1, xn[i]] as Term),
				'>=',
				1,
				'lock'
			);
	}

	// --- item conditions (big-M, gated by z)
	const { ub, lb } = statBounds(prep, query, stats);
	let zCount = 0;
	const condVars: BuiltModel['condVars'] = [];
	for (const [itemId, idx] of byItem) {
		const cand = prep.candidates[idx[0]];
		if (!cand.dnf) continue;
		const zs: Term[] = [];
		const cv = { itemId, clauses: [] as string[] };
		condVars.push(cv);
		for (const clause of cand.dnf) {
			const z = `z${zCount++}`;
			lp.addVar(z, 'binary');
			cv.clauses.push(z);
			zs.push([cand.copies, z]);
			for (const atom of clause) {
				if (atom.op === '!') continue;
				let terms: Term[];
				let cst: number;
				let lo: number;
				let hi: number;
				if (atom.base) {
					const c = atom.stat as Characteristic;
					terms = [...baseTerms.get(c)!];
					cst = baseConst.get(c)!;
					lo = cst;
					hi = cst + (ch.autoAllocate ? valueForPoints(c, statPoints(ch.level)) : 0);
				} else {
					terms = [[1, statVar(atom.stat)]];
					cst = 0;
					lo = lb[atom.stat] ?? 0;
					hi = ub[atom.stat] ?? 0;
				}
				// stat >= v  <=>  terms + cst >= v - M (1 - z)
				if (atom.op === '>' || atom.op === '=') {
					const v = atom.op === '>' ? atom.value + 1 : atom.value;
					const M = Math.max(0, v - lo);
					if (M > 0) lp.addConstraint([...terms, [-M, z]], '>=', v - cst - M, 'cond');
				}
				if (atom.op === '<' || atom.op === '=') {
					const v = atom.op === '<' ? atom.value - 1 : atom.value;
					const M = Math.max(0, hi - v);
					if (M > 0) lp.addConstraint([...terms, [M, z]], '<=', v - cst + M, 'cond');
				}
			}
		}
		// worn => one clause enforced
		lp.addConstraint([...idx.map((i) => [1, xn[i]] as Term), ...zs.map(([c, z]) => [-c, z] as Term)], '<=', 0, 'condg');
	}

	// --- "Bonus de panoplies < N" (trophies): b_s >= (items of set s) - 1, and wearing such an
	// item caps sum(b_s). Independent of whether set bonuses are in the model.
	const limited = [...byItem].filter(([, idx]) => prep.candidates[idx[0]].maxSetBonus !== undefined);
	if (limited.length) {
		const bySet = new Map<number, number[]>();
		prep.candidates.forEach((c, i) => {
			const sid = c.variant.item.setId;
			if (sid === undefined) return;
			if (!bySet.has(sid)) bySet.set(sid, []);
			bySet.get(sid)!.push(i);
		});
		const bTerms: Term[] = [];
		for (const [sid, idx] of bySet) {
			if (new Set(idx.map((i) => prep.candidates[i].variant.item.id)).size < 2) continue;
			const b = lp.addVar(`pk${sid}`, 'continuous', 0, Infinity);
			lp.addConstraint([[1, b], ...idx.map((i) => [-1, xn[i]] as Term)], '>=', -1, 'pkset');
			bTerms.push([1, b]);
		}
		const M = 16; // at most 16 items worn
		if (bTerms.length)
			for (const [, idx] of limited) {
				const limit = prep.candidates[idx[0]].maxSetBonus!;
				lp.addConstraint([...bTerms, ...idx.map((i) => [M, xn[i]] as Term)], '<=', limit + M, 'pk');
			}
	}

	// --- targets
	const penaltyVars: BuiltModel['penaltyVars'] = [];
	const penaltyTerms: Term[] = [];
	prep.targets.forEach((t, ti) => {
		const sv = statVar(t.stat);
		const scale = (100 * t.weight) / Math.max(1, Math.abs(t.value));
		const soft = opts.mode !== 'hard';
		const addSoft = () => {
			const p = `p${penaltyVars.length}`;
			lp.addVar(p, 'continuous', 0, Infinity);
			penaltyVars.push({ name: p, target: ti });
			penaltyTerms.push([scale, p]);
			return p;
		};
		if (t.op === '>=' || t.op === '=') {
			if (soft)
				lp.addConstraint(
					[
						[1, sv],
						[1, addSoft()]
					],
					'>=',
					t.value,
					'tgt'
				);
			else lp.addConstraint([[1, sv]], '>=', t.value, 'tgt');
		}
		if (t.op === '<=' || t.op === '=') {
			if (soft)
				lp.addConstraint(
					[
						[1, sv],
						[-1, addSoft()]
					],
					'<=',
					t.value,
					'tgt'
				);
			else lp.addConstraint([[1, sv]], '<=', t.value, 'tgt');
		}
	});
	if (opts.mode === 'penaltyCapped' && penaltyTerms.length) lp.addConstraint(penaltyTerms, '<=', opts.penaltyCap ?? 0, 'pen');

	// --- no-good cuts
	for (const cut of opts.cuts ?? []) {
		// the previous picks cannot all be taken again
		const total = cut.reduce((a, [, v]) => a + v, 0);
		if (cut.length && cut.every(([n]) => lp.hasVar(n)))
			lp.addConstraint(
				cut.map(([n]) => [1, n] as Term),
				'<=',
				total - 1,
				'cut'
			);
	}

	// --- objective
	let damageExpr: LinearExpr | undefined;
	if (opts.mode === 'minPenalty') {
		lp.sense = 'min';
		for (const [c, n] of penaltyTerms) lp.addObjective(c, n);
	} else {
		lp.sense = 'max';
		for (const [k, w] of Object.entries(query.weights)) {
			if (!w || !statSet.has(k as StatKey)) continue;
			const cap = STAT_CAP[k as StatKey];
			if (cap !== undefined && w > 0) {
				// points above the cap are worth nothing: u <= stat, u <= cap, maximized
				const u = `cap_${k}`;
				lp.addVar(u, 'continuous', -Infinity, cap);
				lp.addConstraint(
					[
						[1, u],
						[-1, statVar(k as StatKey)]
					],
					'<=',
					0,
					'cap'
				);
				lp.addObjective(w, u);
			} else lp.addObjective(w, statVar(k as StatKey));
		}
		const dw = query.damageWeight ?? 1;
		if (prep.combo && dw) {
			const combo = prep.combo;
			const { m1, mw, mf } = opts.taylor;
			const A0 = 1 + m1 / 100;
			const Aw = 1 + mw / 100;
			const F0 = 1 + mf / 100;
			// Per range g (spells cast at range, spells cast in melee), with B = 1 + % Dommages g:
			// f_g(level) = dw * [A0 B0 E_g(x) + E0 B0 (m1 - m1_0)/100 + E0 A0 (m_g - m_g0)/100]
			// all of it times F0 = 1 + % Dommages finaux, plus (f_g before F at the point) (mf - mf_0)/100.
			// The target's fixed resistances (post) come off after the multipliers: a constant at
			// one crit level, but they make the levels' damages differ.
			const groups = RANGES.map((g) => ({ g, sub: comboAt(combo, g, query.range), ...opts.taylor[g] })).filter((x) => x.sub.length);
			const objectiveFor = (level: CritLevel): LinearExpr => {
				const out: LinearExpr = { constant: 0, coef: {} };
				const add = (k: StatKey, v: number) => (out.coef[k] = (out.coef[k] ?? 0) + v);
				for (const { g, sub, E0, W0, D0, P0, m } of groups) {
					const B0 = 1 + m / 100;
					for (const [cls, mult] of [
						['spell', A0 * B0 * F0],
						['weapon', Aw * B0 * F0],
						['poison', A0 * F0],
						['flat', F0]
					] as const) {
						const e = comboLinear(sub, level, query.targetRes, g, cls);
						out.constant += dw * (mult * e.constant + (e.post ?? 0));
						for (const [st, v] of Object.entries(e.coef)) add(st as StatKey, dw * mult * (v ?? 0));
					}
					if (W0 > 0) {
						add('weaponDmgPct', (dw * W0 * B0 * F0) / 100);
						add(rangeStat(g), (dw * W0 * Aw * F0) / 100);
						out.constant -= (dw * W0 * B0 * F0 * mw) / 100 + (dw * W0 * Aw * F0 * m) / 100;
					}
					if (E0 > 0) {
						add('spellDmgPct', (dw * E0 * B0 * F0) / 100);
						add(rangeStat(g), (dw * E0 * A0 * F0) / 100);
						out.constant -= (dw * E0 * B0 * F0 * m1) / 100 + (dw * E0 * A0 * F0 * m) / 100;
					}
					if (D0 > 0) {
						add('spellDmgPct', (dw * D0 * F0) / 100);
						out.constant -= (dw * D0 * F0 * m1) / 100;
					}
					if (statSet.has('finalDmgPct')) {
						const S0 = E0 * A0 * B0 + W0 * Aw * B0 + D0 * A0 + P0;
						add('finalDmgPct', (dw * S0) / 100);
						out.constant -= (dw * S0 * mf) / 100;
					}
				}
				return out;
			};
			const levels: CritLevel[] = opts.levels.length ? opts.levels : [{ critMin: 0 }];
			damageExpr = comboLinear(combo, levels[0], query.targetRes, query.range);
			if (levels.length === 1) {
				const f = objectiveFor(levels[0]);
				const cm = levels[0].critMin ?? 0;
				if (cm > 0 && statSet.has('crit')) lp.addConstraint([[1, statVar('crit')]], '>=', cm, 'crit');
				const tan = opts.critTangent;
				if (tan && statSet.has('crit')) {
					tan.spells.forEach(({ cap, gain, mult = 1 }, i) => {
						// the spell's % multipliers: spell %, and the % of its range
						const scale = dw * A0 * mult;
						if (gain <= 0) return;
						// u <= Critique, u <= cap: maximizing makes u = min(Critique, cap)
						const u = lp.addVar(`cu${i}`, 'continuous', -1000, cap);
						lp.addConstraint(
							[
								[1, u],
								[-1, statVar('crit')]
							],
							'<=',
							0,
							'cu'
						);
						lp.addObjective(scale * gain, u);
						lp.addObjectiveConstant(-scale * gain * Math.min(tan.c0, cap));
					});
				}
				lp.addObjectiveConstant(f.constant);
				for (const [st, c] of Object.entries(f.coef)) if (c && statSet.has(st as StatKey)) lp.addObjective(c, statVar(st as StatKey));
			} else {
				const pick: Term[] = [];
				const critTerms: Term[] = [];
				levels.forEach((l, i) => {
					const tv = lp.addVar(`t${i}`, 'binary');
					pick.push([1, tv]);
					if (l.critMin) critTerms.push([-l.critMin, tv]);
					const f = objectiveFor(l);
					let M = Math.abs(f.constant);
					for (const [st, c] of Object.entries(f.coef)) {
						const k = st as StatKey;
						M += Math.abs(c ?? 0) * Math.max(Math.abs(ub[k] ?? 0), Math.abs(lb[k] ?? 0));
					}
					M = M * 1.1 + 100;
					const zv = lp.addVar(`dz${i}`, 'continuous', -M, M);
					// z <= f(x) + M (1 - t)
					const terms: Term[] = [
						[1, zv],
						[M, tv]
					];
					for (const [st, c] of Object.entries(f.coef)) if (c && statSet.has(st as StatKey)) terms.push([-c, statVar(st as StatKey)]);
					lp.addConstraint(terms, '<=', f.constant + M, 'dmg');
					// z <= M t
					lp.addConstraint(
						[
							[1, zv],
							[-M, tv]
						],
						'<=',
						0,
						'dmg'
					);
					lp.addObjective(1, zv);
				});
				lp.addConstraint(pick, '=', 1, 'lvl');
				if (critTerms.length && statSet.has('crit')) lp.addConstraint([[1, statVar('crit')], ...critTerms], '>=', 0, 'crit');
			}
		}
	}

	return {
		lp: lp.toString(),
		xVars,
		allocVars,
		penaltyVars,
		setVars,
		condVars,
		derivedVars,
		damageExpr,
		objectiveConstant: lp.objectiveConstant,
		exoVars,
		transVars,
		pctVars,
		pctStatVars,
		resVars,
		resStatVars,
		resOverStats: resOvers,
		resMax
	};
}
