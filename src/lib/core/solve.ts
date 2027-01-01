/**
 * Orchestrates the solves for one query.
 *
 *  1. A fast model WITHOUT set bonuses or Dracorunes gives a first build (hard targets; if they
 *     are impossible, the weighted shortfall is minimized first: "closest match").
 *  2. A local search re-optimizes 2, then 3 slot kinds at a time with everything else fixed:
 *     small exact models (set bonuses, Dracorunes, Critique valued around the build), several
 *     in parallel. Exact single swaps then catch what the linearised objective missed, and a
 *     "kernel" model (all slots free, promising items only) finds multi-slot moves such as
 *     switching sets.
 *     (A last pass of the full model, warm-started from the best build, was dropped: it never
 *     found a better build in the benchmarks.) Then the exact search goes through every build
 *     (exact.ts): the search ends once it has shown that none does better. If that takes too
 *     long, restarts go first, and it goes on with the time left.
 *     With Dracorunes on, the same search then runs without them, so that no better build
 *     without Dracorunes is left out of the ranking.
 *  3. Every build is scored with the exact formula; the best wins. Alternatives are the best
 *     other builds met on the way.
 */
import { CHARACTERISTICS, STAT_CAP, type Characteristic, type MainElement, type StatKey, type StatVec } from './stats';
import { COST_TIERS } from './character';
import { checkDnf } from './conditions';
import {
	RANGES,
	canCrit,
	comboAt,
	comboLinear,
	comboPreMultiplier,
	evalLinear,
	expectedDamageLinear,
	rangeStat,
	resFactors,
	type LineClass,
	type RangeKind
} from './damage';
import { evaluateBuild, type BuildEvaluation } from './evaluate';
import { exactScore, slotSwaps, type SwapContext } from './swaps';
import { exactSearch, type ExactSearch } from './exact';
import type { LpRun, LpRunner } from './highsRunner';
import { DRACORUNES } from './dracorune';
import { assignExos } from './exo';
import {
	RES_STATS,
	bestSpread,
	fillPct,
	hasDmgOver,
	hasResOver,
	pctRoom,
	pctTotals,
	resClass,
	resRoom,
	spreadPct,
	spreadRes,
	trimRes,
	withPct,
	withoutPct
} from './pctOver';
import { bestTransRunes, placeFinalities, withTrans, withoutTrans } from './trans';
import { ZERO_TAYLOR, buildModel, pctStats, resStats, type BuiltModel, type ModelOptions, type TaylorPoint } from './model';
import { bestElements, prepare, resolveCombo, wantsDamage, type CritLevel, type Prepared } from './prepare';
import { DEFAULT_TIME_LIMIT, fixedCritOf, type SolveQuery } from './query';
import { SLOT_KINDS, type GameData, type ItemVariant, type SlotKind } from './types';

export interface SolvedBuild {
	variants: ItemVariant[];
	allocation: Partial<Record<Characteristic, number>>;
	evaluation: BuildEvaluation;
	/** Exact objective: sum(weights * stats) + damageWeight * expected damage. */
	score: number;
}

/**
 * met: the best build meets every target and item condition (the best found in the time, not a
 * proven optimum); closest: it misses some, by the least found; infeasible / error: no build.
 */
export type SolveStatus = 'met' | 'closest' | 'infeasible' | 'error';

export interface SolveResult {
	status: SolveStatus;
	builds: SolvedBuild[];
	info: {
		candidates: number;
		variants: number;
		pruned: number;
		solves: number;
		ms: number;
		/** The search ran out of its time budget (it ends early once nothing improves). */
		timeLimited: boolean;
		/** When the best build last improved (ms since the start). */
		lastImprovementMs: number;
	};
	message?: SolveMsg;
	/** Builds read from a share link and evaluated again, not searched. */
	fromLink?: boolean;
}

/** Progress and failure messages as keys: the UI words them in the user's language. */
export interface SolveMsg {
	key:
		| 'prep'
		| 'first'
		| 'closest'
		| 'optimize'
		| 'optimizeCrit'
		| 'local'
		| 'exact'
		| 'alternatives'
		| 'noSpell'
		| 'noBuildTime'
		| 'noBuildLocked'
		| 'noSolution';
	args?: number[];
}

export interface SolveOptions {
	/** How many local-search models may be solved at the same time (one worker each). */
	parallel?: number;
	/**
	 * Stops the search: no new solve starts and every phase ends, so the best build so far comes
	 * back at once (the runner ends the solves already running).
	 */
	signal?: AbortSignal;
	/** Restarts at most, with the time left once the search has settled (default MAX_RESTARTS). */
	restarts?: number;
	/** Goes through every build with the time left after that (default true, see exact.ts). */
	exact?: boolean;
	/** What the exact search does (scripts). */
	log?: (...x: unknown[]) => void;
}

export type ProgressFn = (msg: SolveMsg) => void;

/** Local-search jobs started ahead, per parallel solve (the runner queues those past `parallel`). */
const LOOKAHEAD = 5;
/** Restarts tried at most once the search has settled (see restarts in solveQuery). */
const MAX_RESTARTS = 6;
/**
 * The exact search first looks for builds better by more than 0.5 %, then by more than 0.1 % (the last bit would
 * take it much longer). Without damage there is no margin.
 */
const EXACT_MARGINS = [0.005, 0.001];

/** Receives the best result found so far, each time it improves. */
export type SnapshotFn = (r: SolveResult) => void;

export { exactScore };

interface Picked {
	variants: ItemVariant[];
	allocation: Partial<Record<Characteristic, number>>;
	counts: Map<number, number>; // candidate index -> copies
}

/** A build scored with the exact formula. */
type Evaluated = Picked & { evaluation: BuildEvaluation; score: number };

/** `overMax`: the totals per item of the query's overs (`pct`: % Dommages, `res`: % résistances). */
export function extract(r: LpRun, model: BuiltModel, prep: Prepared, overMax = { pct: 0, res: 0 }): Picked & { hall?: string[] } {
	const variants: ItemVariant[] = [];
	const counts = new Map<number, number>();
	for (const { name, cand } of model.xVars) {
		const v = Math.round(r.values.get(name) ?? 0);
		if (v <= 0) continue;
		counts.set(cand, v);
		for (let i = 0; i < v; i++) variants.push(prep.candidates[cand].variant);
	}
	const allocation: Partial<Record<Characteristic, number>> = {};
	for (const { name, char } of model.allocVars) {
		const v = Math.round(r.values.get(name) ?? 0);
		if (v > 0) allocation[char] = (allocation[char] ?? 0) + v;
	}
	const exos = model.exoVars.map((e) => e.offer);
	const exoCounts = model.exoVars.map((e) => Math.round(r.values.get(e.name) ?? 0));
	if (!model.transVars.length && !model.pctVars.length && !model.resVars.length) {
		return { variants: exoCounts.some((n) => n > 0) ? assignExos(variants, exos, exoCounts) : variants, allocation, counts };
	}
	const runes = model.transVars.map((t) => t.rune);
	const runeCounts = model.transVars.map((t) => Math.round(r.values.get(t.name) ?? 0));
	const overs = model.pctStatVars.map((p) => [p.stat, Math.round(r.values.get(p.name) ?? 0)] as const);
	const pct = overs.length
		? {
				max: overMax.pct,
				stat: overs[0][0],
				counts: model.pctVars.map((p) => [p.room, Math.round(r.values.get(p.name) ?? 0)] as [number, number])
			}
		: undefined;
	const resTotals: StatVec = {};
	for (const p of model.resStatVars) resTotals[p.stat] = (resTotals[p.stat] ?? 0) + Math.round(r.values.get(p.name) ?? 0);
	const res = model.resVars.length
		? {
				max: overMax.res,
				stats: model.resOverStats,
				counts: model.resVars.map((p) => [p.cls, Math.round(r.values.get(p.name) ?? 0)] as [string, number])
			}
		: undefined;
	const placed = placeFinalities(variants, exos, exoCounts, runes, runeCounts, pct, res);
	let out = placed.variants;
	if (pct) out = spreadPct(out, Object.fromEntries(overs));
	if (res) out = spreadRes(out, resTotals, overMax.res);
	return { variants: out, allocation, counts, hall: placed.hall };
}

/** Solves again of one model with a new placement cut (trans runes, % Dommages overs), at most. */
const MAX_HALL_RETRIES = 3;

/** A build's item as a candidate of the model: its key without the exo, trans or over the solver added. */
const candidateKey = (v: ItemVariant) => v.key.split('+')[0];

/** Dofus Ocre: preferred to the other Dofus and trophies that give PA (see preferOchre). */
const OCHRE_DOFUS = 7754;
const givesAp = (v: ItemVariant) => v.item.slot === 'dofus' && (v.stats.ap ?? 0) > 0;

/** Above this many candidates, modelling every set bonus at once makes HiGHS stall for minutes. */
const EXACT_SETS_MAX_CANDIDATES = 2500;

/** The best builds met that get their best trans runes and overs before the alternatives are picked. */
const FINISHED_BUILDS = 30;

const setsOf = (...builds: Array<{ variants: ItemVariant[] } | undefined>) => {
	const ids = new Set<number>();
	for (const b of builds) for (const v of b?.variants ?? []) if (v.item.setId !== undefined) ids.add(v.item.setId);
	return ids;
};

/** Integer values of a model's columns that reproduce a known build (partial MIP start). */
function startFor(build: Picked & { evaluation: BuildEvaluation }, model: BuiltModel, prep: Prepared): Map<string, number> {
	const start = new Map<string, number>();
	// Map the build's variants onto this model's candidates (by key, else another surviving
	// variant of the same item, which dominates the pruned one).
	const byKey = new Map(prep.candidates.map((c, i) => [c.variant.key, i]));
	const byItem = new Map<number, number[]>();
	prep.candidates.forEach((c, i) => {
		const id = c.variant.item.id;
		if (!byItem.has(id)) byItem.set(id, []);
		byItem.get(id)!.push(i);
	});
	/** The surviving variant of the same item that loses the least of the pruned one's stats. */
	const closest = (v: ItemVariant): number | undefined => {
		let bestI: number | undefined;
		let bestLoss = Infinity;
		for (const i of byItem.get(v.item.id) ?? []) {
			const st = prep.candidates[i].variant.stats;
			let loss = 0;
			for (const [k, x] of Object.entries(v.stats)) loss += Math.max(0, (x ?? 0) - (st[k as StatKey] ?? 0));
			if (loss < bestLoss) [bestI, bestLoss] = [i, loss];
		}
		return bestI;
	};
	const counts = new Map<number, number>();
	for (const v of build.variants) {
		const i = byKey.get(candidateKey(v)) ?? closest(v);
		if (i !== undefined) counts.set(i, (counts.get(i) ?? 0) + 1);
	}
	for (const { name, cand } of model.xVars) start.set(name, counts.get(cand) ?? 0);
	// exos the build places (a start without them would miss the targets they reach)
	for (const { name, offer } of model.exoVars) {
		const n = build.variants.filter((v) => v.exo && v.exo.stat === offer.stat && v.exo.value === offer.value).length;
		start.set(name, Math.min(offer.count, n));
	}
	// trans runes the build has
	for (const { name, rune } of model.transVars) {
		start.set(name, build.variants.filter((v) => v.trans && v.trans.stat === rune.stat && v.trans.rank === rune.rank).length);
	}
	// % Dommages overs the build has (each fills its item's room)
	const pct = pctTotals(build.variants);
	const sizes = build.variants.filter(hasDmgOver).map((v) => Object.values(v.pctOver ?? {}).reduce((a: number, x) => a + (x ?? 0), 0));
	for (const { name, room } of model.pctVars) start.set(name, sizes.filter((n) => n === room).length);
	for (const { name, stat } of model.pctStatVars) start.set(name, pct[stat] ?? 0);
	// and its % résistances overs
	const resOf = Map.groupBy(build.variants.filter(hasResOver), (v) => resClass(v, model.resMax, model.resOverStats));
	for (const { name, cls } of model.resVars) start.set(name, resOf.get(cls)?.length ?? 0);
	for (const { name, stat, cls } of model.resStatVars) start.set(name, pctTotals(resOf.get(cls) ?? [], RES_STATS)[stat] ?? 0);
	// floor(characteristic / 10) helpers
	for (const { name, from, div } of model.derivedVars) start.set(name, Math.floor((build.evaluation.total[from] ?? 0) / div));
	// characteristic points, cheapest tiers first
	const byChar = new Map<Characteristic, string[]>();
	for (const { name, char } of model.allocVars) {
		if (!byChar.has(char)) byChar.set(char, []);
		byChar.get(char)!.push(name);
	}
	for (const c of CHARACTERISTICS) {
		const names = byChar.get(c);
		if (!names) continue;
		let left = build.allocation[c] ?? 0;
		let prev = 0;
		COST_TIERS[c].forEach(([upTo], t) => {
			const n = Math.max(0, Math.min(left, upTo - prev));
			start.set(names[t], n);
			left -= n;
			prev = upTo;
		});
	}
	// set thresholds
	const setCount = new Map<number, Set<number>>();
	for (const v of build.variants) {
		const sid = v.item.setId;
		if (sid === undefined) continue;
		if (!setCount.has(sid)) setCount.set(sid, new Set());
		setCount.get(sid)!.add(v.item.id);
	}
	for (const sv of model.setVars) {
		const n = setCount.get(sv.setId)?.size ?? 0;
		for (let k = 1; k <= sv.K; k++) start.set(`${sv.prefix}${k}`, n >= k ? 1 : 0);
	}
	// conditions: enforce the first clause the build satisfies
	const total = build.evaluation.total;
	const worn = new Set(build.variants.map((v) => v.item.id));
	const dnfOf = new Map(prep.candidates.map((c) => [c.variant.item.id, c.dnf]));
	for (const cv of model.condVars) {
		const dnf = dnfOf.get(cv.itemId);
		let chosen = -1;
		if (worn.has(cv.itemId) && dnf) {
			chosen = dnf.findIndex((clause) => checkDnf([clause], (st) => total[st] ?? 0));
			if (chosen < 0) chosen = 0;
		}
		cv.clauses.forEach((z, i) => start.set(z, i === chosen ? 1 : 0));
	}
	return start;
}

/** Fewest missed targets and conditions, then highest score. */
const ahead = (a: SolvedBuild, b: SolvedBuild) => {
	const miss = ({ evaluation: ev }: SolvedBuild) => ev.targets.filter((t) => !t.met).length + ev.unmetConditions.length;
	return miss(a) !== miss(b) ? miss(a) < miss(b) : a.score > b.score + 1e-9;
};

/** First builds this close to the best one are worth a short local search (see solveQuery). */
const ELEMENT_KEEP = 0.9;

/**
 * Searches the best builds of a query (see the top of this file).
 *
 * "Best element" spells hit in the caster's highest characteristic, but the model is linear and
 * needs their element upfront. When no other spell of the combo sets one, each element gets a
 * first build, the close ones a short local search, and the best of them the full search, with
 * the time left.
 */
export async function solveQuery(
	data: GameData,
	query: SolveQuery,
	runner: LpRunner,
	onProgress: ProgressFn = () => {},
	onSnapshot: SnapshotFn = () => {},
	opts: SolveOptions = {}
): Promise<SolveResult> {
	// every Dracorune left out: a search without them (no second one to compare with)
	if (query.allowDracorunes && DRACORUNES.every((r) => query.runesOff?.includes(r))) query = { ...query, allowDracorunes: false };
	const elements = bestElements(resolveCombo(data, query));
	if (elements.length < 2) return search(data, query, runner, onProgress, onSnapshot, opts);

	const t0 = Date.now();
	const budget = query.timeLimit ?? DEFAULT_TIME_LIMIT;
	const left = () => budget - (Date.now() - t0) / 1000;
	let solves = 0;
	let lastImprovementMs = 0;
	let shown: SolvedBuild | undefined;
	/** One step of the search in one element; its time and solves count in the whole. */
	const step = async (element: MainElement, timeLimit: number, s: Omit<SearchStep, 'element'>) => {
		const from = Date.now() - t0;
		const r = await search(
			data,
			{ ...query, timeLimit },
			runner,
			(m) => {
				if (m.key !== 'prep' || !from) onProgress(m);
			},
			(snap) => {
				const b = snap.builds[0];
				if (shown && !ahead(b, shown)) return;
				// Small gains (< 0.5 %) don't count as "still improving".
				if (!shown || b.score > shown.score * 1.005 || snap.status !== 'met') lastImprovementMs = Date.now() - t0;
				shown = b;
				onSnapshot({ ...snap, info: { ...snap.info, solves: solves + snap.info.solves, ms: Date.now() - t0, lastImprovementMs } });
			},
			opts,
			{ ...s, element }
		);
		solves += r.info.solves;
		return { element, r, build: r.builds[0] as SolvedBuild | undefined };
	};
	const total = (r: SolveResult): SolveResult => ({ ...r, info: { ...r.info, solves, ms: Date.now() - t0, lastImprovementMs } });

	const guess = await step(elements[0], budget, { depth: 'first' });
	if (!guess.build) return total(guess.r);
	let tries = [guess as typeof guess & { build: SolvedBuild }];
	// Targets already hard to meet: the element matters less than the time it would take.
	if (guess.r.status === 'met') {
		const others = await Promise.all(
			elements.slice(1).map((e) => step(e, Math.max(3, budget / 15), { depth: 'first', initial: guess.build }))
		);
		for (const o of others) if (o.build) tries.push(o as (typeof tries)[number]);
		const top = Math.max(...tries.map((x) => x.build.score));
		tries = tries.filter((x) => x.r.status === 'met' && x.build.score >= (top > 0 ? top * ELEMENT_KEEP : top));
		if (tries.length > 1) {
			for (const [i, x] of tries.entries()) {
				const s = await step(x.element, Math.max(3, Math.min(budget / 10, left() / 2)), { depth: 'pairs', initial: x.build });
				if (s.build) tries[i] = s as (typeof tries)[number];
			}
		}
		tries.sort((a, b) => (ahead(a.build, b.build) ? -1 : ahead(b.build, a.build) ? 1 : 0));
	}
	const best = tries[0] ?? guess;
	return total((await step(best.element, Math.max(3, left()), { depth: 'full', initial: best.build })).r);
}

/** One step of a search that tries several elements (see solveQuery). Unset: the whole search. */
interface SearchStep {
	/** Element the "best element" lines are modelled in. */
	element?: MainElement;
	/** A build to start from, instead of looking for a first one. */
	initial?: SolvedBuild;
	/** first: a first build only; pairs: also the local search on pairs of slots; full: everything. */
	depth?: 'first' | 'pairs' | 'full';
	/** Gets every valid build met (each time one set of items gets a better one). */
	onMet?: (b: Evaluated) => void;
}

async function search(
	data: GameData,
	query: SolveQuery,
	runner: LpRunner,
	onProgress: ProgressFn,
	onSnapshot: SnapshotFn,
	opts: SolveOptions,
	{ element, initial, depth = 'full', onMet }: SearchStep = {}
): Promise<SolveResult> {
	const t0 = Date.now();
	let solves = 0;
	let timeLimited = false;
	/** Set once the improvement phases are over: did they stop on the budget? */
	let outOfTime: boolean | undefined;
	let lastImprovementMs = 0;
	onProgress({ key: 'prep' });
	const prep = prepare(data, query, element);
	const info = () => ({
		candidates: prep.candidates.length,
		variants: prep.totalVariants,
		pruned: prep.removedByDominance,
		solves,
		ms: Date.now() - t0,
		timeLimited: outOfTime ?? timeLimited,
		lastImprovementMs
	});
	if (wantsDamage(query) && !prep.combo) {
		return { status: 'error', builds: [], info: info(), message: { key: 'noSpell' } };
	}

	/** Total time budget (s). Each solve gets at most what is left. */
	const budget = query.timeLimit ?? DEFAULT_TIME_LIMIT;
	const aborted = () => !!opts.signal?.aborted;
	const remaining = () => (aborted() ? 0 : Math.max(1, budget - (Date.now() - t0) / 1000));
	const run = async (
		model: BuiltModel,
		start?: Map<string, number>,
		cap = Infinity,
		onIncumbent?: (values: Map<string, number>) => void
	): Promise<LpRun> => {
		if (aborted()) return { status: 'none', objective: NaN, values: new Map(), timeLimited: true };
		solves++;
		const r = await runner(model.lp, { timeLimit: Math.min(cap, remaining()), start, onIncumbent });
		if (r.timeLimited) timeLimited = true;
		return r;
	};
	const ok = (r: LpRun) => r.status === 'optimal' || r.status === 'feasible';

	/**
	 * Placement cuts met so far (see placeFinalities): every later model gets them. Returns true
	 * when `hall` is a new one, so the model that broke it is worth solving again.
	 */
	const hallCuts: string[][] = [];
	const hallSeen = new Set<string>();
	const addHall = (hall: string[] | undefined) => {
		if (!hall || hallSeen.has(hall.join('|'))) return false;
		hallSeen.add(hall.join('|'));
		hallCuts.push(hall);
		return true;
	};
	const build = (p: Prepared, q: SolveQuery, o: ModelOptions) => buildModel(p, q, { ...o, hallCuts });

	const evaluateAs = (p: Picked): Evaluated => {
		const evaluation = evaluateBuild(
			p.variants,
			prep.sets,
			query.character,
			query.character.autoAllocate ? p.allocation : query.character.allocation,
			query.targets,
			prep.combo,
			query.range,
			query.critMode,
			query.targetRes
		);
		return { ...p, evaluation, score: exactScore(query, evaluation) };
	};

	let bestSoFar: Evaluated | undefined;
	const snapshotOf = (found: Evaluated): SolveResult => {
		const b = preferOchre(found);
		return {
			status: b.evaluation.targets.every((t) => t.met) && b.evaluation.unmetConditions.length === 0 ? 'met' : 'closest',
			builds: [{ variants: b.variants, allocation: b.evaluation.allocation, evaluation: b.evaluation, score: b.score }],
			info: { ...info(), timeLimited: true }
		};
	};
	/** Weighted shortfall on the targets, as the closest-match model counts it. */
	const penaltyOf = (x: Evaluated) => {
		const total = x.evaluation.total;
		let pen = 0;
		for (const t of prep.targets) {
			const v = total[t.stat] ?? 0;
			const short = t.op === '>=' ? t.value - v : t.op === '<=' ? v - t.value : Math.abs(v - t.value);
			if (short > 0) pen += (short * 100 * t.weight) / Math.max(1, Math.abs(t.value));
		}
		return pen;
	};
	/**
	 * Feasible builds are compared by score; closest-match builds by number of missed targets,
	 * then by weighted shortfall, then by score.
	 */
	const better = (a: Evaluated, b: Evaluated | undefined) => {
		if (!b) return true;
		const miss = (x: Evaluated) => x.evaluation.targets.filter((t) => !t.met).length + x.evaluation.unmetConditions.length;
		if (miss(a) !== miss(b)) return miss(a) < miss(b);
		if (miss(a) > 0) {
			const pa = penaltyOf(a);
			const pb = penaltyOf(b);
			if (Math.abs(pa - pb) > 1e-6 * Math.max(1, pb)) return pa < pb;
		}
		return a.score > b.score + 1e-9;
	};
	const ochre = prep.candidates.find((c) => c.variant.item.id === OCHRE_DOFUS)?.variant;
	/**
	 * The build with Dofus Ocre in place of another Dofus or trophy that gives PA (Remueur,
	 * Turbulent, Pryssion…), when nothing asked for gets worse: same targets and conditions met, no
	 * lower score. The search itself sees these as ties and keeps whichever it met first.
	 */
	const preferOchre = (b: Evaluated): Evaluated => {
		if (!ochre || b.variants.some((v) => v.item.id === OCHRE_DOFUS)) return b;
		let pick: Evaluated | undefined;
		for (const v of b.variants) {
			if (!givesAp(v) || query.lockedItems.includes(v.item.id)) continue;
			const x = evaluateAs({ ...b, variants: b.variants.map((w) => (w === v ? ochre : w)) });
			if (x.evaluation.unmetConditions.length > b.evaluation.unmetConditions.length || better(b, x)) continue;
			if (better(x, pick)) pick = x;
		}
		return pick ?? b;
	};
	/** % Dommages overs: the total per item, and the stats they can go in. */
	const pctMax = query.pctPerItem ?? 0;
	const overStats = pctStats(prep, query);
	/** % résistances overs: what one adds at most, the stats they can go in, and how much of each is worth having. */
	const resMax = query.resPerItem ?? 0;
	const resOverStats = resStats(prep, query);
	const resNeeded: StatVec = {};
	for (const k of resOverStats) {
		const goals = prep.targets.filter((t) => t.stat === k && t.op === '>=').map((t) => t.value);
		resNeeded[k] = Math.max(0, ...goals, (query.weights[k] ?? 0) > 0 ? (STAT_CAP[k] ?? Infinity) : 0);
	}
	const overMax = { pct: pctMax, res: resMax };
	/** A build scored exactly, its % Dommages overs shared between the stats the best way, without needless % résistances. */
	const evaluate = (p: Picked): Evaluated => {
		let b = evaluateAs(p);
		if (resOverStats.length && p.variants.some(hasResOver)) {
			const variants = trimRes(b.variants, b.evaluation.total, resNeeded, resMax);
			const trimmed = variants === b.variants ? b : evaluateAs({ ...p, variants });
			if (!better(b, trimmed)) {
				b = trimmed;
				p = { ...p, variants };
			}
		}
		if (!overStats.length || !p.variants.some(hasDmgOver)) return b;
		return bestSpread(b, overStats, (variants) => evaluateAs({ ...p, variants }), better);
	};
	/**
	 * Every valid build the search met, the best one per set of items: the alternatives (Stuff
	 * 2, 3…) are taken from here, at no extra cost.
	 */
	const itemsKey = (b: Evaluated) =>
		b.variants
			.map((v) => v.item.id)
			.sort((x, y) => x - y)
			.join(',');
	const pool = new Map<string, Evaluated>();
	/** At least `min` items differ between the builds (an alternative, or a restart, worth its time). */
	const differs = (a: Picked, b: Picked, min = 2) => {
		const ids = new Map<number, number>();
		for (const v of b.variants) ids.set(v.item.id, (ids.get(v.item.id) ?? 0) + 1);
		let diff = 0;
		for (const v of a.variants) {
			const n = ids.get(v.item.id) ?? 0;
			if (n > 0) ids.set(v.item.id, n - 1);
			else diff++;
		}
		return diff >= min;
	};
	const offer = (b: Evaluated) => {
		if (b.evaluation.unmetConditions.length) return;
		if (query.alternatives > 0 || onMet) {
			const k = itemsKey(b);
			const prev = pool.get(k);
			if (!prev || better(b, prev)) {
				pool.set(k, b);
				onMet?.(b);
			}
			if (pool.size > 3000) {
				const keep = [...pool].sort((x, y) => (better(x[1], y[1]) ? -1 : better(y[1], x[1]) ? 1 : 0)).slice(0, 1500);
				pool.clear();
				for (const [kk, v] of keep) pool.set(kk, v);
			}
		}
		if (better(b, bestSoFar)) {
			// Small gains (< 0.5 %) don't count as "still improving".
			if (!bestSoFar || b.score > bestSoFar.score * 1.005 || !b.evaluation.targets.every((t) => t.met)) lastImprovementMs = Date.now() - t0;
			bestSoFar = b;
			onSnapshot(snapshotOf(b));
		}
	};
	const listen = (m: BuiltModel) => (values: Map<string, number>) =>
		offer(evaluate(extract({ status: 'feasible', objective: 0, values, timeLimited: false }, m, prep, overMax)));

	const combo = prep.combo;
	const zeroTaylor: TaylorPoint = ZERO_TAYLOR;
	const hasMultipliers =
		!!combo && (['spellDmgPct', 'rangedDmgPct', 'meleeDmgPct', 'finalDmgPct'] as const).some((k) => prep.directions.has(k));

	// Phase 1: a fast model (no set bonuses, no Dracorunes, no trans runes) gives a first valid build and tells
	// whether the targets look reachable. If it fails, minimize the weighted shortfall on the
	// full model, warm-started from the closest fast build ("closest match").
	const exactSets = prep.candidates.length <= EXACT_SETS_MAX_CANDIDATES;
	let mode: ModelOptions['mode'] = 'hard';
	let penaltyCap: number | undefined;
	const first: CritLevel[] = [prep.levels[0]];
	const fast = { noSets: true };
	const prepFast =
		query.allowDracorunes || query.allowTrans || pctMax || resMax
			? prepare(data, { ...query, allowDracorunes: false, allowTrans: false, pctPerItem: 0, resPerItem: 0 }, element)
			: prep;
	/** The fast models leave trans runes and overs out too (like exos, they make the first build slower). */
	const queryFast: SolveQuery = { ...query, allowTrans: false, pctPerItem: 0, resPerItem: 0 };
	const listenFast = (m: BuiltModel) => (values: Map<string, number>) =>
		offer(evaluate(extract({ status: 'feasible', objective: 0, values, timeLimited: false }, m, prepFast)));
	onProgress({ key: 'first' });
	let seed: Evaluated | undefined;
	if (initial) {
		seed = evaluate({ variants: initial.variants, allocation: initial.allocation, counts: new Map() });
		offer(seed);
		if (depth === 'first') {
			// the same fast model in this element, from the build found in another one
			const m = buildModel(prepFast, queryFast, { levels: first, taylor: zeroTaylor, mode: 'hard', ...fast });
			const r = await run(m, startFor(seed, m, prepFast), budget, listenFast(m));
			if (ok(r)) offer((seed = evaluate(extract(r, m, prepFast))));
		}
	} else {
		const m = buildModel(prepFast, queryFast, { levels: first, taylor: zeroTaylor, mode: 'hard', ...fast });
		// The shortfall model often finds a build that meets the targets in a second where the
		// hard model finds none in minutes (e.g. "30 % rés. partout"): it starts the hard one.
		const mf = buildModel(prepFast, queryFast, { levels: first, taylor: zeroTaylor, mode: 'minPenalty', ...fast });
		const rf = await run(mf, undefined, budget / 6, listenFast(mf));
		const fastSeed = ok(rf) ? evaluate(extract(rf, mf, prepFast)) : undefined;
		const reached = !!fastSeed && fastSeed.evaluation.targets.every((t) => t.met);
		// With a valid start, a few seconds: the local search improves it much faster.
		const r = await run(
			m,
			fastSeed ? startFor(fastSeed, m, prepFast) : undefined,
			reached ? Math.min(3, budget / 6) : budget / 3,
			listenFast(m)
		);
		if (ok(r)) {
			seed = evaluate(extract(r, m, prepFast));
			offer(seed);
		} else {
			onProgress({ key: 'closest' });
			const mp = build(prep, query, {
				levels: first,
				taylor: zeroTaylor,
				mode: 'minPenalty',
				setIds: exactSets ? undefined : setsOf(fastSeed)
			});
			// the local search then reduces the shortfall further, in small models
			const rp = await run(mp, fastSeed ? startFor(fastSeed, mp, prep) : undefined, budget / 5, listen(mp));
			seed = ok(rp) ? evaluate(extract(rp, mp, prep, overMax)) : fastSeed;
			if (!seed) {
				const message: SolveMsg = { key: timeLimited ? 'noBuildTime' : 'noBuildLocked' };
				return { status: 'infeasible', builds: [], info: info(), message };
			}
			// Same penalty as the model, computed exactly (a killed solve has no objective value).
			const pen = penaltyOf(seed);
			if (pen > 1e-6) {
				mode = 'penaltyCapped';
				penaltyCap = pen * (1 + 1e-6) + 1e-6;
			}
			offer(seed);
		}
	}

	// Phase 2: improve the build (local search, exact swaps, kernel search).
	//
	// Measured on large queries (2 000 candidates with Dracorunes and all set bonuses), the full
	// model rarely improves on the first build within its time, while the local search (small
	// models, a few slot kinds free and the rest fixed) finds every gain in seconds. It is not
	// solved here at all any more; the search ends once the local search finds nothing better.
	type Best = { build: Evaluated; opts: ModelOptions };
	let best: Best | undefined;
	const taylorOf = (b: Evaluated): TaylorPoint => {
		if (!combo || !hasMultipliers) return zeroTaylor;
		const tot = b.evaluation.total;
		const at = (g: RangeKind) => {
			const pre = (cls: LineClass) =>
				comboPreMultiplier(comboAt(combo, g, query.range), tot, query.targetRes, g, cls, fixedCritOf(query.critMode));
			return { E0: pre('spell'), W0: pre('weapon'), D0: pre('poison'), P0: pre('flat'), m: tot[rangeStat(g)] ?? 0 };
		};
		return { m1: tot.spellDmgPct ?? 0, mw: tot.weaponDmgPct ?? 0, mf: tot.finalDmgPct ?? 0, ranged: at('ranged'), melee: at('melee') };
	};
	/**
	 * Critique valued around a build (local search, "expected" crit mode): each critting spell's
	 * expected damage per point of Critique at the build, up to where it always crits.
	 */
	const critTangentOf = (b: Evaluated): ModelOptions['critTangent'] => {
		if (!combo) return undefined;
		const tot = b.evaluation.total;
		const c0 = tot.crit ?? 0;
		// The model scales the gain by the % multipliers (spell %, and the % of the spell's range);
		// the target's fixed resistances (post) come off after them, so they are divided back here.
		const tay = taylorOf(b);
		const A = 1 + tay.m1 / 100;
		const Aw = 1 + tay.mw / 100;
		const F = 1 + tay.mf / 100;
		const spells = combo
			.filter(({ spell }) => canCrit(spell))
			.map(({ spell, casts, range = query.range }) => {
				const B = 1 + tay[range].m / 100;
				const at = (c: number) => {
					const f = expectedDamageLinear(spell, c, resFactors(query.targetRes, range), 'flat');
					const w = expectedDamageLinear(spell, c, resFactors(query.targetRes, range), spell.weapon ? 'weapon' : 'spell');
					const d = expectedDamageLinear(spell, c, resFactors(query.targetRes, range), 'poison');
					const mul = spell.weapon ? Aw : A;
					const hits = evalLinear(w, tot) * mul * B * F + (w.post ?? 0);
					const poison = evalLinear(d, tot) * A * F + (d.post ?? 0);
					return (evalLinear(f, tot) * F + (f.post ?? 0) + hits + poison) / (A * B || 1);
				};
				return { cap: 100 - spell.critChance, gain: (casts * (at(1) - at(0))) / 100, mult: B };
			});
		return { c0, spells };
	};
	/** The crit level a build reaches (the highest "Critique >= level" it meets). */
	const levelOf = (b: Evaluated): CritLevel => {
		const crit = b.evaluation.total.crit ?? 0;
		let l = prep.levels[0];
		for (const x of prep.levels) if ((x.critMin ?? 0) <= crit) l = x;
		return l;
	};
	/** Single-level options for the full models (and the alternatives) around a build. */
	const fullOpts = (b: Evaluated): ModelOptions => ({ levels: [levelOf(b)], taylor: taylorOf(b), mode, penaltyCap });
	const take = (b: Evaluated, opts: ModelOptions) => {
		if (b.evaluation.unmetConditions.length) return false;
		if (best && !better(b, best.build)) return false;
		best = { build: b, opts };
		return true;
	};
	const parallel = Math.max(1, Math.floor(opts.parallel ?? 1));

	/**
	 * One small model around `cur`: the `free` slot kinds re-optimized (without the items in
	 * `banned`; `short`: only the most promising ones, see shortlistOf), every other slot kept to
	 * the build's items (with all their variants).
	 */
	let shortlist: { of: Evaluated; pick: ReadonlySet<number> } | undefined;
	/**
	 * What came out of each of these models solved to the end (undefined: nothing fits). The checks
	 * after a climb, and the restarts that come back to a build already checked, ask for the same
	 * ones again: nearly half of the solving time on a small query.
	 */
	const solved = new Map<string, { build: Evaluated; opts: ModelOptions } | undefined>();
	const solveAround = async (
		cur: Evaluated,
		free: ReadonlySet<SlotKind>,
		lnsMode: ModelOptions['mode'],
		tangentCrit: boolean,
		cap: number,
		banned?: ReadonlySet<number>,
		short = false
	): Promise<{ build: Evaluated; opts: ModelOptions } | undefined> => {
		const key = JSON.stringify([
			cur.variants.map((v) => v.key).sort(),
			CHARACTERISTICS.map((c) => cur.allocation[c] ?? 0),
			[...free].sort(),
			[...(banned ?? [])].sort((a, b) => a - b),
			lnsMode,
			penaltyCap,
			tangentCrit,
			short
		]);
		if (solved.has(key)) return solved.get(key);
		const tangent = tangentCrit ? critTangentOf(cur) : undefined;
		const level: CritLevel = tangent ? { critMin: 0, assumed: tangent.c0 } : levelOf(cur);
		if (short && shortlist?.of !== cur) shortlist = { of: cur, pick: shortlistOf(cur).pick };
		const only = short ? shortlist?.pick : undefined;
		const keep = new Set(cur.variants.filter((v) => !free.has(v.item.slot)).map((v) => v.item.id));
		const sub: Prepared = {
			...prep,
			candidates: prep.candidates.filter((c, i) =>
				free.has(c.variant.item.slot) ? !banned?.has(c.variant.item.id) && (!only || only.has(i)) : keep.has(c.variant.item.id)
			)
		};
		const o: ModelOptions = { levels: [level], taylor: taylorOf(cur), mode: lnsMode, penaltyCap, critTangent: tangent };
		// a solution whose trans can't all be placed: solve again with that placement cut
		for (let attempt = 0; ; attempt++) {
			const m = build(sub, query, o);
			const r = await run(m, banned ? undefined : startFor(cur, m, sub), cap);
			if (!ok(r)) {
				if (r.status === 'infeasible') solved.set(key, undefined);
				return undefined;
			}
			const p = extract(r, m, sub, overMax);
			const settled = attempt >= MAX_HALL_RETRIES || !addHall(p.hall);
			if (!settled && remaining() >= 1) continue;
			const found = { build: evaluate(p), opts: o };
			// one cut short by the time could still find better: not kept
			if (settled && r.status === 'optimal') solved.set(key, found);
			return found;
		}
	};

	/**
	 * Re-optimizes a few slot kinds at a time, everything else kept to the build's items (with
	 * all their variants): small models that HiGHS solves exactly, set bonuses included, around
	 * the build's % multipliers and (crit builds) its Critique. Pairs of slot kinds until none
	 * improves, then triples (which include every pair) until none improves. (Quadruples were
	 * tried: slower, and they found nothing more in the benchmarks.) With `short`, the free slots
	 * only take the most promising items: models several times smaller, for a quick climb.
	 *
	 * The jobs are taken one after the other, each from the build left by the ones before it.
	 * Up to `parallel` of them are solved at once, ahead of time, from the current build; when a
	 * job improves the build, the ones already started from the old build start again at once. So
	 * the cores only make the search faster: the result is the one a single core would find, as
	 * long as no solve hits its cap and the search does not run out of time.
	 */
	const localSearch = async (lnsMode: ModelOptions['mode'] = mode, sizes = [2, 3], short = false) => {
		if (!best) return false;
		const current = () => (best as Best).build;
		onProgress({ key: 'local' });
		let improvedAny = false;
		let rnd = 12345;
		const next = () => (rnd = (rnd * 1103515245 + 12345) % 2147483648) / 2147483648;
		const groups = (size: number) => {
			const out: SlotKind[][] = [];
			const rec = (from: number, cur: SlotKind[]) => {
				if (cur.length === size) return void out.push([...cur]);
				for (let i = from; i < SLOT_KINDS.length; i++) rec(i + 1, [...cur, SLOT_KINDS[i]]);
			};
			rec(0, []);
			for (let i = out.length - 1; i > 0; i--) {
				const j = Math.floor(next() * (i + 1));
				[out[i], out[j]] = [out[j], out[i]];
			}
			return out;
		};
		const meetsTargets = () => current().evaluation.targets.every((t) => t.met);
		// Critique valued point by point around the build ("expected" crit mode): one model per
		// neighbourhood instead of one per crit level, and gains between two levels count.
		const tangentCrit = prep.levels.length > 1 && lnsMode !== 'minPenalty';
		for (const size of sizes) {
			const jobs = groups(size).map((g) => new Set(g));
			let since = 0;
			let k = 0;
			// A job takes the build current when it gets a solver, so one queued behind slow solves
			// is not stale; once taken, its result counts only if the build has not changed since.
			type Job = { from?: Evaluated; cancelled: boolean; result: ReturnType<typeof solveAround> };
			const started = new Map<number, Job>();
			let active = 0;
			const queue: Array<() => void> = [];
			/** Jobs replaced by a new start, maybe still being solved. */
			const replaced: Job[] = [];
			/** `first`: ahead of the jobs already queued. */
			const start = (j: number, first = false) => {
				const job = { cancelled: false } as Job;
				job.result = (async () => {
					while (active >= parallel) await new Promise<void>((r) => (first ? queue.unshift(r) : queue.push(r)));
					active++;
					try {
						if (job.cancelled) return undefined;
						job.from = current();
						return await solveAround(job.from, jobs[j % jobs.length], lnsMode, tangentCrit, Math.min(3, remaining()), undefined, short);
					} finally {
						active--;
						queue.shift()?.();
					}
				})();
				started.set(j, job);
			};
			while (since < jobs.length && remaining() > 1 && !(lnsMode === 'minPenalty' && meetsTargets())) {
				for (let j = k; j < k + LOOKAHEAD * parallel; j++) if (!started.has(j)) start(j);
				const job = started.get(k)!;
				const r = await job.result;
				if (job.from !== current()) {
					// solved from a build an earlier job has since improved: again, from the new one
					start(k, true);
					continue;
				}
				started.delete(k++);
				if (r) offer(r.build);
				if (r && take(r.build, r.opts)) {
					since = 0;
					improvedAny = true;
					// Those solved (or being solved) from the old build: again now, all at once. Left until
					// their turn comes, they would be solved one by one while the other workers wait.
					const stale = [...started].filter(([, o]) => o.from && o.from !== current()).sort(([x], [y]) => y - x);
					for (const [j, old] of stale) {
						old.cancelled = true;
						replaced.push(old);
						start(j, true);
					}
				} else since++;
			}
			// jobs started ahead and not needed: those still queued are dropped, the others end
			for (const job of started.values()) job.cancelled = true;
			await Promise.all([...started.values(), ...replaced].map((j) => j.result));
			if (remaining() <= 1) break;
		}
		return improvedAny;
	};

	/**
	 * Exact single swaps. The models rank items with a linearised objective, so a swap they did
	 * not take can still be better once set bonuses, multipliers and floors are counted exactly.
	 * With trans runes or overs on, also each worn item's trans or over changed (or added,
	 * or taken off).
	 * Takes the best such swap until none is left: the result then never shows a better item in
	 * its "À la place" list.
	 */
	const ctx: SwapContext = { data, query, sets: prep.sets, combo: prep.combo };
	const locked = new Set(query.lockedItems);
	const byKey = new Map(prep.candidates.map((c, i) => [c.variant.key, i]));
	const wantsTrans = (k: StatKey) => prep.directions.get(k) === 1;
	const addsRunes = query.allowTrans || overStats.length > 0 || resOverStats.length > 0;
	/** A worn item with another trans, another over, or none (nothing for an item that has an exo). */
	const runeOptions = (v: ItemVariant): ItemVariant[] => {
		if (!addsRunes || v.exo) return [];
		const bare = withoutTrans(withoutPct(v));
		const options = [bare];
		if (query.allowTrans) options.push(...bestTransRunes(bare, wantsTrans).map((r) => withTrans(bare, r)));
		if (overStats.length && !hasDmgOver(v)) options.push(withPct(bare, { [overStats[0]]: pctRoom(bare, pctMax) }));
		for (const k of resOverStats) options.push(withPct(bare, { [k]: resRoom(bare, resMax, k) }));
		return options.filter((w) => w.key !== v.key);
	};
	/**
	 * The same items with their best trans runes and overs: item after item, the best one scored
	 * exactly, until none helps. The builds the search met on the way can lack them (the first
	 * build is found without any).
	 */
	const finishRunes = (b: Evaluated): Evaluated => {
		let cur = b;
		for (let round = 0; addsRunes && round < 10; round++) {
			const before = cur;
			for (let i = 0; i < cur.variants.length; i++) {
				const from = cur;
				for (const w of runeOptions(from.variants[i])) {
					const x = evaluate({ ...from, variants: from.variants.map((v, j) => (j === i ? w : v)) });
					if (!x.evaluation.unmetConditions.length && better(x, cur)) cur = x;
				}
			}
			if (cur === before) break;
		}
		return cur;
	};
	const polish = () => {
		if (!best) return false;
		let improved = false;
		const polishEnd = Date.now() + 3000; // cheap (a few ms per round), but bounded
		for (let round = 0; round < 30 && Date.now() < polishEnd && !aborted(); round++) {
			const cur = (best as Best).build;
			const alloc = query.character.autoAllocate ? cur.allocation : query.character.allocation;
			let pick: Evaluated | undefined;
			// each worn item with another trans, another over, or none, scored exactly
			for (const v of cur.variants) {
				for (const w of runeOptions(v)) {
					const variants = cur.variants.map((x) => (x === v ? w : x));
					const b = evaluate({ variants, allocation: cur.allocation, counts: cur.counts });
					if (!b.evaluation.unmetConditions.length && better(b, pick ?? cur)) pick = b;
				}
			}
			for (const v of cur.variants) {
				if (locked.has(v.item.id)) continue;
				for (const sw of slotSwaps(ctx, cur.variants, alloc, v, cur.evaluation)) {
					if (sw.breaks || sw.evaluation.unmetConditions.length) continue;
					const counts = new Map<number, number>();
					for (const x of sw.variants) {
						const i = byKey.get(candidateKey(x));
						if (i !== undefined) counts.set(i, (counts.get(i) ?? 0) + 1);
					}
					const b: Evaluated = { variants: sw.variants, allocation: cur.allocation, counts, evaluation: sw.evaluation, score: sw.score };
					if (better(b, pick ?? cur)) pick = b;
				}
			}
			if (!pick) break;
			offer(pick);
			best = { build: pick, opts: fullOpts(pick) };
			improved = true;
		}
		return improved;
	};
	/** Local search and exact swaps, until neither finds anything better. */
	const settle = async (sizes = [2, 3]) => {
		const misses = () => !!best && best.build.evaluation.targets.some((t) => !t.met);
		if (misses()) {
			// Closest match: first reduce the shortfall (the targets may well be reachable, the
			// first model just did not find how in its time), then maximize under that shortfall.
			await localSearch('minPenalty');
			const pen = best ? penaltyOf((best as Best).build) : 0;
			if (misses() && pen > 1e-6) {
				mode = 'penaltyCapped';
				penaltyCap = pen * (1 + 1e-6) + 1e-6;
			} else {
				mode = 'hard';
				penaltyCap = undefined;
			}
			if (best) best = { ...best, opts: fullOpts(best.build) };
		}
		// climb on the pairs with the most promising items first, then with all of them
		await localSearch(mode, [2], true);
		polish();
		for (let i = 0; i < 10 && remaining() > 1; i++) {
			await localSearch(mode, sizes);
			if (!polish()) break;
		}
	};

	/**
	 * The most promising candidates around a build: the best per slot for the objective and for
	 * each target stat, the build's own items, and the other items of the sets those use.
	 */
	const shortlistOf = (cur: Evaluated) => {
		const tangent = prep.levels.length > 1 ? critTangentOf(cur) : undefined;
		const level: CritLevel = tangent ? { critMin: 0, assumed: tangent.c0 } : levelOf(cur);
		// objective per point of each stat, around the best build
		const dw = combo ? (query.damageWeight ?? 1) : 0;
		const value: Partial<Record<StatKey, number>> = {};
		const add = (k: StatKey, v: number) => (value[k] = (value[k] ?? 0) + v);
		for (const [k, w] of Object.entries(query.weights)) add(k as StatKey, w ?? 0);
		if (combo && dw) {
			for (const [k, v] of Object.entries(comboLinear(combo, level, query.targetRes, query.range).coef)) add(k as StatKey, dw * (v ?? 0));
			if (tangent) add('crit', dw * tangent.spells.reduce((a, x) => a + (tangent.c0 < x.cap ? x.gain : 0), 0));
			for (const g of RANGES) {
				const E0 = comboPreMultiplier(comboAt(combo, g, query.range), cur.evaluation.total, query.targetRes, g);
				add('spellDmgPct', (dw * E0) / 100);
				add(rangeStat(g), (dw * E0) / 100);
				if (query.maxPassives) add('finalDmgPct', (dw * E0) / 100);
			}
		}
		const score = (c: (typeof prep.candidates)[number], v: Partial<Record<StatKey, number>>) => {
			let x = 0;
			for (const [k, w] of Object.entries(v)) x += (w ?? 0) * (c.variant.stats[k as StatKey] ?? 0);
			return x;
		};
		const pick = new Set<number>();
		const worn = new Set(cur.variants.map(candidateKey));
		const bySlot = new Map<SlotKind, number[]>();
		prep.candidates.forEach((c, i) => {
			if (worn.has(c.variant.key) || locked.has(c.variant.item.id)) pick.add(i);
			const sl = c.variant.item.slot;
			if (!bySlot.has(sl)) bySlot.set(sl, []);
			bySlot.get(sl)!.push(i);
		});
		const top = (list: number[], v: Partial<Record<StatKey, number>>, n: number) =>
			[...list].sort((a, b) => score(prep.candidates[b], v) - score(prep.candidates[a], v)).slice(0, n);
		for (const [sl, list] of bySlot) {
			const k = sl === 'dofus' ? 16 : sl === 'ring' ? 12 : 8;
			for (const i of top(list, value, k)) pick.add(i);
			for (const t of prep.targets)
				if (t.op === '>=') for (const i of top(list, { [t.stat]: 1 }, 2)) if (score(prep.candidates[i], { [t.stat]: 1 }) > 0) pick.add(i);
		}
		const setIds = new Set<number>();
		for (const i of pick) {
			const sid = prep.candidates[i].variant.item.setId;
			if (sid !== undefined) setIds.add(sid);
		}
		prep.candidates.forEach((c, i) => {
			if (c.variant.item.setId !== undefined && setIds.has(c.variant.item.setId)) pick.add(i);
		});
		return { pick, tangent, level };
	};

	/**
	 * Kernel search: every slot free at once, but only among the most promising candidates (see
	 * shortlistOf). Switching two sets at once (e.g.
	 * Gein → Strigide + Cycloïde, 6 slots) is out of reach of the local search, and the full model
	 * is too big to find it in time; this small one does.
	 */
	const kernelSearch = async () => {
		if (!best) return false;
		const cur = (best as Best).build;
		const { pick, tangent, level } = shortlistOf(cur);
		const sub: Prepared = { ...prep, candidates: prep.candidates.filter((_, i) => pick.has(i)) };
		const o: ModelOptions = { levels: [level], taylor: taylorOf(cur), mode, penaltyCap, critTangent: tangent };
		let p: ReturnType<typeof extract>;
		for (let attempt = 0; ; attempt++) {
			const m = build(sub, query, o);
			const r = await run(m, startFor(cur, m, sub), Math.min(remaining() / 2, Math.max(3, budget / 10)));
			if (!ok(r)) return false;
			p = extract(r, m, sub, overMax);
			if (attempt >= MAX_HALL_RETRIES || !addHall(p.hall) || remaining() < 1) break;
		}
		const b = evaluate(p);
		offer(b);
		return take(b, o);
	};
	// Pairs, then triples, then the kernel (one cheap solve that can jump far, e.g. switch two
	// sets). When the pairs alone took a third of the time (slow machine, big query), the triples
	// would not finish: the kernel goes first then. (Always kernel-first ends in worse builds on
	// some queries: the order of the moves decides which build the search settles on.)
	const kernelRounds = async (sizes: number[]) => {
		for (let i = 0; i < 5 && remaining() > 2; i++) {
			if (!(await kernelSearch())) break;
			await settle(sizes);
		}
	};
	/**
	 * Restarts, with the time left once the search has settled: shake the best build (the items
	 * of three slot kinds forced out, a move bigger than the local search's), settle from there,
	 * and keep whichever ends best. Restarts from other builds the search met were tried: they
	 * mostly retraced its steps. The draws are fixed, so the result still depends only on the
	 * query when the search has the time to finish.
	 */
	/** Returns true when the time ran out before every restart was tried. */
	const restarts = async () => {
		if (!best || mode !== 'hard') return false;
		const starts: Evaluated[] = [(best as Best).build];
		const metAll = (b: Evaluated) => b.evaluation.targets.every((t) => t.met);
		let rnd = 2024;
		const next = () => (rnd = (rnd * 1103515245 + 12345) % 2147483648) / 2147483648;
		/** The best build with the items of three slot kinds forced out (a few draws: some are infeasible). */
		const shaken = async (home: Evaluated) => {
			const kinds = [...new Set(home.variants.filter((v) => !locked.has(v.item.id)).map((v) => v.item.slot))];
			for (let draw = 0; draw < 4 && remaining() > 5; draw++) {
				const free = new Set<SlotKind>();
				while (free.size < Math.min(3, kinds.length)) free.add(kinds[Math.floor(next() * kinds.length)]);
				// imposed items stay: a model without them has no lock to put them back
				const banned = new Set(home.variants.filter((v) => free.has(v.item.slot) && !locked.has(v.item.id)).map((v) => v.item.id));
				const r = await solveAround(home, free, mode, prep.levels.length > 1, Math.min(3, remaining()), banned);
				if (r && metAll(r.build) && !r.build.evaluation.unmetConditions.length) return r.build;
			}
			return undefined;
		};
		const max = opts.restarts ?? MAX_RESTARTS;
		let i = 0;
		for (; i < max && remaining() > Math.max(5, budget / 8); i++) {
			const home = best as Best;
			const from = await shaken(home.build);
			if (!from || !starts.every((x) => differs(from, x))) continue;
			starts.push(from);
			offer(from);
			best = { build: from, opts: fullOpts(from) };
			// pairs first; the triples only for a restart that comes close (within 1 %)
			await settle([2]);
			if ((best as Best).build.score >= home.build.score * 0.99) await settle();
			if (!better((best as Best).build, home.build)) best = home;
		}
		return i < max;
	};

	/**
	 * The same search without Dracorunes, once the one with them has settled. The local search climbs
	 * from build to build, so it can pass by the best build without Dracorunes even when that one beats
	 * the other builds it met: its builds are ranked with the others. The best of them is then a start
	 * like the restarts' (Dracorunes can improve it further). Returns true when its time ran out.
	 */
	const plainSearch = async () => {
		if (!best || mode !== 'hard' || !query.allowDracorunes) return false;
		if (remaining() <= 5) return true;
		const home = best as Best;
		const r = await search(
			data,
			{ ...query, allowDracorunes: false, alternatives: 0, timeLimit: remaining() },
			runner,
			() => {},
			() => {},
			{ ...opts, restarts: 0, exact: false },
			// a first build from another step of the search can have Dracorunes already
			{ element, initial: seed?.variants.some((v) => v.rune) ? undefined : seed, onMet: offer }
		);
		solves += r.info.solves;
		const found = r.builds[0];
		if (r.status === 'met' && differs({ ...found, counts: new Map() }, home.build)) {
			const from = evaluate({ variants: found.variants, allocation: found.allocation, counts: new Map() });
			best = { build: from, opts: fullOpts(from) };
			await settle([2]);
			if ((best as Best).build.score >= home.build.score * 0.99) await settle();
			if (!better((best as Best).build, home.build)) best = home;
		}
		return r.info.timeLimited;
	};

	/**
	 * The exact search: every build is gone through, not only those around the best one (see exact.ts). Goes
	 * on for that many seconds at most, from where it was. Returns true once none does better (by more than the
	 * last of EXACT_MARGINS with damage).
	 */
	const margins = combo && (query.damageWeight ?? 1) ? EXACT_MARGINS : [0];
	/** How many of the margins are done. */
	let checked = 0;
	let exact: ExactSearch[] | undefined;
	const checkAll = async (seconds: number) => {
		if (!best || mode !== 'hard' || opts.exact === false || remaining() <= 2) return false;
		if (bestSoFar && better(bestSoFar, (best as Best).build)) best = { build: bestSoFar, opts: fullOpts(bestSoFar) };
		onProgress({ key: 'exact' });
		const until = Date.now() + seconds * 1000;
		/** A climb from a better build, next to the exact search: it gets further sooner. */
		let climb: Promise<void> | undefined;
		const start = (e: MainElement | undefined) =>
			exactSearch(e === element ? prep : prepare(data, query, e), query, {
				run: async (lp, o) => {
					if (aborted()) return { status: 'none', objective: NaN, values: new Map(), timeLimited: true };
					solves++;
					return runner(lp, { ...o, timeLimit: Math.min(o.timeLimit, remaining()) });
				},
				parallel,
				remaining,
				goal: () => {
					const { score } = (best as Best).build;
					return score + Math.max(0.01, margins[checked] * Math.abs(score));
				},
				hallCuts,
				onSolution: (r, m, sub) => {
					const p = extract(r, m, sub, overMax);
					const b = evaluate(p);
					offer(b);
					if (b.evaluation.targets.every((t) => t.met) && take(b, fullOpts(b))) {
						polish();
						climb ??= settle([2]).finally(() => (climb = undefined));
					}
					return addHall(p.hall);
				},
				log: opts.log
			});
		// "best element" spells: the builds of each element
		const elements = bestElements(resolveCombo(data, query));
		const kinds = elements.length > 1 ? [element, ...elements.filter((e) => e !== element)] : [element];
		while (checked < margins.length) {
			exact ??= kinds.map(start);
			let done = true;
			for (const e of exact) {
				done = (await e.go((until - Date.now()) / 1000)) && done;
				await climb;
			}
			if (!done) return false;
			checked++;
			exact = undefined;
		}
		return true;
	};

	if (seed) take(seed, fullOpts(seed));
	if (!best && seed) {
		// The first model leaves set bonuses out: once they are counted, its build can break an item
		// condition (a third set item gives the 12th PA of a "PA < 12"). Search from it all the same,
		// or from the best valid build met, else the search would end here.
		best = { build: seed, opts: fullOpts(seed) };
		polish();
		if (bestSoFar && better(bestSoFar, best.build)) best = { build: bestSoFar, opts: fullOpts(bestSoFar) };
	}
	// The first build has no trans and no % Dommages over (the fast model leaves them out): an over
	// on every item it fits on, then the best trans, at once.
	if (best && overStats.length) {
		const cur = (best as Best).build;
		const b = evaluate({ ...cur, variants: fillPct(cur.variants, pctMax, overStats[0]) });
		if (take(b, fullOpts(b))) offer(b);
	}
	if (addsRunes) polish();
	if (depth !== 'full') {
		if (depth === 'pairs') await settle([2]);
		else polish();
		if (!best) return { status: 'infeasible', builds: [], info: info(), message: { key: 'noSolution' } };
		return snapshotOf((best as Best).build);
	}
	await settle([2]);
	if ((Date.now() - t0) / 1000 > budget / 3) await kernelRounds([2]);
	await settle();
	await kernelRounds([2, 3]);
	// The exact search ends soon on many queries (few items, or little to multiply), and the restarts are not
	// needed then: it goes first, for as long as the search took so far.
	const settled = (Date.now() - t0) / 1000;
	let proven = await checkAll(Math.min(settled, remaining() / 3));
	// The search without Dracorunes takes a bit over half the time the search with them took to settle, and is
	// worth little cut short: with less time left than that search took, the restarts go first.
	const plainFirst = remaining() >= settled;
	let plainCut = plainFirst && (await plainSearch());
	const restartsCut = !proven && (await restarts());
	if (!plainFirst) plainCut = await plainSearch();
	if (!proven) proven = await checkAll(remaining());

	// A build streamed by a solve that was not taken (a full model's or the first step's
	// incumbent) can still be the best one met.
	if (bestSoFar && best && better(bestSoFar, best.build)) {
		best = { build: bestSoFar, opts: fullOpts(bestSoFar) };
		polish();
	}
	// out of time also when restarts were left untried: more time could still find better
	// (nothing more than 0.5 % better is good enough not to ask for more time)
	outOfTime = !proven && !checked && (remaining() <= 1.5 || plainCut || restartsCut);
	if (seed && (!best || better(seed, best.build))) {
		// the set-less build is valid too (its set bonuses are counted by the exact evaluation)
		best = { build: seed, opts: fullOpts(seed) };
		polish();
	}
	if (!best) return { status: 'infeasible', builds: [], info: info(), message: { key: 'noSolution' } };
	// Only the best build got its best trans runes and overs so far. The next best ones get theirs
	// before they are ranked as alternatives, and one of them can then come first.
	if (addsRunes && pool.size > 1) {
		const top = [...pool.values()].sort((x, y) => (better(x, y) ? -1 : better(y, x) ? 1 : 0)).slice(0, FINISHED_BUILDS);
		for (const b of top) {
			const f = finishRunes(b);
			if (f !== b) offer(f);
		}
		if (bestSoFar && better(bestSoFar, (best as Best).build)) {
			best = { build: bestSoFar, opts: fullOpts(bestSoFar) };
			polish();
		}
	}
	const liked = preferOchre((best as Best).build);
	if (liked !== (best as Best).build) {
		// it can also leave more room (no PM malus): one more look at the single swaps
		best = { build: liked, opts: fullOpts(liked) };
		polish();
	}
	const won = best as Best;
	const winner = { ...won, model: build(prep, query, won.opts) };

	// Phase 3: alternatives. The best other builds the search met, each with a different set of
	// items (not only another Dracorune or exo placement). Only real alternatives: no more missed
	// targets, no unmet condition, and at least half the best score. If the pool is short, the
	// winning model with no-good cuts fills in, with whatever time is left.
	const builds: Evaluated[] = [winner.build];
	const missOf = (x: Evaluated) => x.evaluation.targets.filter((t) => !t.met).length;
	const real = (b: Evaluated) =>
		!b.evaluation.unmetConditions.length &&
		missOf(b) <= missOf(winner.build) &&
		!(winner.build.score > 0 && b.score < winner.build.score / 2);
	const seen = new Set([itemsKey(winner.build)]);
	// Stuff 1 with one item swapped, scored exactly: often the best second choices, and the pool
	// may not have them when Stuff 1 was found late.
	const twins: Evaluated[] = [];
	if (query.alternatives > 0) {
		const w = winner.build;
		const alloc = query.character.autoAllocate ? w.allocation : query.character.allocation;
		for (const v of w.variants) {
			if (locked.has(v.item.id)) continue;
			for (const sw of slotSwaps(ctx, w.variants, alloc, v, w.evaluation)) {
				if (sw.breaks || sw.evaluation.unmetConditions.length) continue;
				const b: Evaluated = {
					variants: sw.variants,
					allocation: w.allocation,
					counts: new Map(),
					evaluation: sw.evaluation,
					score: sw.score
				};
				const k = itemsKey(b);
				if (!pool.has(k)) twins.push(b);
			}
		}
	}
	const ranked = [...pool.values(), ...twins].map(preferOchre).filter((b) => !seen.has(itemsKey(b)) && real(b));
	ranked.sort((x, y) => (better(x, y) ? -1 : better(y, x) ? 1 : 0));
	// At least 2 items different from every build already shown (see differs): a twin that only
	// swaps one item for one with the same useful stats is not an alternative worth a tab.
	for (const b of ranked) {
		if (builds.length > query.alternatives) break;
		if (!builds.every((x) => differs(b, x))) continue;
		builds.push(finishRunes(b));
		seen.add(itemsKey(b));
	}
	const cuts: Array<Array<[string, number]>> = [];
	/** The build's variants as columns of the full model (builds from small models count by key). */
	const baseKey = candidateKey;
	const cutOf = (p: Picked, m: BuiltModel) => {
		const n = new Map<string, number>();
		for (const v of p.variants) n.set(baseKey(v), (n.get(baseKey(v)) ?? 0) + 1);
		// with Dofus Ocre, the same build with another PA trophy is cut too: it would be turned back into this one
		const twin = p.variants.some((v) => v.item.id === OCHRE_DOFUS);
		return m.xVars
			.map(({ name, cand }) => ({ name, v: prep.candidates[cand].variant }))
			.filter(({ v }) => n.has(v.key) || (twin && givesAp(v)))
			.map(({ name, v }) => [name, n.get(v.key) ?? 0] as [string, number]);
	};
	for (const b of builds) cuts.push(cutOf(b, winner.model));
	for (let a = builds.length - 1; a < query.alternatives; a++) {
		onProgress({ key: 'alternatives', args: [a + 1, query.alternatives] });
		if (remaining() <= 1.5) break;
		const m = build(prep, query, { ...winner.opts, cuts });
		const r = await run(m, undefined, remaining() / (query.alternatives - a));
		if (!ok(r)) break;
		const b = finishRunes(preferOchre(evaluate(extract(r, m, prep, overMax))));
		cuts.push(cutOf(b, m));
		const k = itemsKey(b);
		if (seen.has(k) || !real(b)) continue;
		seen.add(k);
		builds.push(b);
	}
	// Same order as the search: fewest missed targets, then smallest shortfall, then score (by
	// score alone, a closest-match alternative that misses the targets by more could come first).
	builds.sort((x, y) => (better(x, y) ? -1 : better(y, x) ? 1 : 0));

	const allMet = builds[0].evaluation.targets.every((t) => t.met);
	return {
		status: allMet && builds[0].evaluation.unmetConditions.length === 0 ? 'met' : 'closest',
		builds: builds.map((b) => ({
			variants: b.variants,
			allocation: b.evaluation.allocation,
			evaluation: b.evaluation,
			score: b.score
		})),
		info: info()
	};
}
