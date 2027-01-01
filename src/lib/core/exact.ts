/**
 * Exact search: goes through every build, not only those around the best one, and either meets a better
 * one or shows that there is none. Used once the local search has settled.
 *
 * The damage is not linear. It is a sum of parts (ranged spells, weapon hits, poisons…), each a linear damage L
 * times its % multipliers:
 *
 *   damage = Σ_j L_j × Π_i (1 + v_i / 100)
 *
 * Its logarithm makes sums of the products, and a logarithm lies under each of its tangents. So, with ζ_j the
 * share of part j in the goal G, a build reaches G only if for each part
 *
 *   log G + log ζ_j <= log L_j + Σ_i log(1 + v_i / 100)
 *
 * where a few tangents stand for each logarithm on the right, as linear rows. They let every build that reaches the
 * goal through, and next to nothing else. Two things are left to cut the builds into boxes for: the shares (log ζ_j
 * is taken on the chord of its range; a single part has nothing to share) and Critique, which multiplies the gap
 * between crits and normal hits: L_j is taken at the top of the box, less what each missing point of Critique is
 * worth at least, the optimum of a small linear problem. Both errors shrink as the square of the width.
 *
 * In each box a model with all the items and sets looks for a build that reaches the goal. A box without one is
 * closed, the others are cut in two until the builds found are worth what the model says.
 *
 * It leaves the rounding down of each hit out (the real damage is a little lower), and relies on crits hitting
 * at least as hard as normal hits.
 */
import { RANGES, canCrit, comboAt, comboLinear, rangeStat, type LineClass } from './damage';
import type { LpRun, LpRunner } from './highsRunner';
import { ZERO_TAYLOR, buildModel, type BuiltModel } from './model';
import type { Candidate, Prepared } from './prepare';
import type { SolveQuery } from './query';
import type { StatKey } from './stats';

type Range = [lo: number, hi: number];
/** A range per column: Critique (`s_crit`) and the share of each part (`zt_0`, `zt_1`…). */
type Box = Record<string, Range>;
interface Linear {
	constant: number;
	coef: Map<string, number>;
}

export interface ExactOptions {
	run: LpRunner;
	/** Boxes worked on at once. */
	parallel: number;
	/** Seconds left. */
	remaining: () => number;
	/** The score a build must reach to be worth finding; goes up as better ones are met. */
	goal: () => number;
	/** Placement cuts met so far (see buildModel). */
	hallCuts: readonly string[][];
	/** Gets every solution of a model, to be scored exactly. Returns true when it showed a new placement cut. */
	onSolution: (r: LpRun, model: BuiltModel, prep: Prepared) => boolean;
	log?: (...x: unknown[]) => void;
}

/** Boxes the model can rate this much above the real damage are cut in two before any search in them. */
const COARSE = 0.01;
/** Seconds for one box before it is cut in two; its halves get half as much again. */
const BOX_TIME = 20;
/** Solutions tried one by one in a box that can't be cut any more, when the model rates them above their real score. */
const MAX_CUTS = 50;
/** A part with a smaller share of the goal is not looked at, only counted in full. */
const SMALL = 0.001;
/** Steps between two tangents: in points of a %, and as a ratio for the damage. */
const PCT_STEP = 4;
const DAMAGE_STEP = 1.04;

export interface ExactSearch {
	/** Goes on for that many seconds at most. Returns true once no build reaches the goal. */
	go: (seconds: number) => Promise<boolean>;
}

export function exactSearch(prep: Prepared, query: SolveQuery, opts: ExactOptions): ExactSearch {
	const { run, remaining, goal, log } = opts;
	const dw = query.damageWeight ?? 1;
	const combo = dw ? prep.combo : undefined;
	const has = (k: StatKey) => prep.directions.has(k);
	const byCrit = !!combo && query.critMode === 'expected' && has('crit');
	const CRIT = 's_crit';
	/** Below it a spell never crits any more: its chance stops going down. */
	const critFloor = -Math.min(...(combo ?? []).filter(({ spell }) => canCrit(spell)).map(({ spell }) => spell.critChance), 1000);

	/** Where a spell starts to crit, and where it always does. */
	const critTurns = (combo ?? []).filter(({ spell }) => canCrit(spell)).flatMap(({ spell }) => [-spell.critChance, 100 - spell.critChance]);

	// --- the parts of the damage: the lines with the same % multipliers
	interface Part {
		mults: StatKey[];
		lines: Array<{ sub: NonNullable<typeof combo>; g: (typeof RANGES)[number]; cls: LineClass }>;
	}
	const parts: Part[] = [];
	const level = (crit: number) => (byCrit ? { critMin: Math.max(critFloor, crit) } : prep.levels[0]);
	for (const g of combo ? RANGES : []) {
		const sub = comboAt(combo!, g, query.range);
		if (!sub.length) continue;
		const by: Record<LineClass, StatKey[]> = {
			spell: ['spellDmgPct', rangeStat(g), 'finalDmgPct'],
			weapon: ['weaponDmgPct', rangeStat(g), 'finalDmgPct'],
			poison: ['spellDmgPct', 'finalDmgPct'],
			flat: ['finalDmgPct']
		};
		for (const [cls, all] of Object.entries(by) as Array<[LineClass, StatKey[]]>) {
			const e = comboLinear(sub, level(50), query.targetRes, g, cls);
			if (!e.constant && !e.post && !Object.values(e.coef).some((c) => c)) continue;
			const mults = all.filter(has);
			const same = parts.find((p) => p.mults.join() === mults.join());
			if (same) same.lines.push({ sub, g, cls });
			else parts.push({ mults, lines: [{ sub, g, cls }] });
		}
	}
	const mults = [...new Set(parts.flatMap((p) => p.mults))];
	const shares = parts.length > 1 || Object.values(query.weights).some((w) => w) ? parts.map((_, j) => `zt_${j}`) : [];

	/** The damage of a part before its multipliers, at one Critique. */
	const damageOf = (part: Part, crit: number): Linear => {
		const out: Linear = { constant: 0, coef: new Map() };
		for (const { sub, g, cls } of part.lines) {
			const e = comboLinear(sub, level(crit), query.targetRes, g, cls);
			out.constant += dw * e.constant;
			for (const [k, c] of Object.entries(e.coef)) if (c) out.coef.set(`s_${k}`, (out.coef.get(`s_${k}`) ?? 0) + dw * c);
		}
		return out;
	};
	/** What the target's fixed resistances take off after the multipliers (a negative number, or 0). */
	const postAt = (crit: number) =>
		parts.reduce(
			(s, p) => s + p.lines.reduce((t, { sub, g, cls }) => t + dw * (comboLinear(sub, level(crit), query.targetRes, g, cls).post ?? 0), 0),
			0
		);
	const minus = (a: Linear, b: Linear): Linear => {
		const coef = new Map(a.coef);
		for (const [k, c] of b.coef) coef.set(k, (coef.get(k) ?? 0) - c);
		return { constant: a.constant - b.constant, coef };
	};
	const valueOf = (e: Linear, x: ReadonlyMap<string, number>) => {
		let v = e.constant;
		for (const [k, c] of e.coef) v += c * (x.get(k) ?? 0);
		return v;
	};
	const num = (x: number) => Number(x.toPrecision(12));
	const text = (coef: Iterable<[string, number]>, scale = 1) => {
		let out = '';
		for (const [k, c] of coef) if (Math.abs(c * scale) > 1e-12) out += ` ${c * scale < 0 ? '-' : '+'} ${num(Math.abs(c * scale))} ${k}`;
		return out;
	};

	/** The items of a build already scored, as candidates: it is not to be found again. */
	type Worn = Map<Candidate, number>;
	const cutsOf = (p: Prepared, cuts: Worn[]) =>
		cuts
			.map((worn) => {
				const names = p.candidates.flatMap((c, i) => (worn.has(c) ? [[`x${i}`, worn.get(c)!] as [string, number]] : []));
				return names.length === worn.size ? names : [];
			})
			.filter((c) => c.length);

	// --- the model without its damage: the same for every box, whose rows are put in front
	const modelOf = (prep: Prepared, cuts: Worn[] = []) => {
		const model = buildModel(
			prep,
			{ ...query, damageWeight: 0 },
			{
				levels: [{ critMin: 0 }],
				taylor: ZERO_TAYLOR,
				mode: 'hard',
				hallCuts: opts.hallCuts,
				tightSets: 2,
				cuts: cutsOf(prep, cuts)
			}
		);
		const at = model.lp.indexOf('\nSubject To\n');
		const rest = model.lp.slice(at + '\nSubject To\n'.length);
		const ints = rest.search(/\n(General|Binary)\n/);
		const binaries = /\nBinary\n([\s\S]*?)\nEnd/.exec(rest)?.[1].trim().split(/\s+/) ?? [];
		return {
			prep,
			model,
			hall: opts.hallCuts.length,
			cuts,
			rows: rest.slice(0, ints),
			whole: rest.slice(ints),
			// whole numbers left out: a linear problem, solved in no time
			relaxed: `${binaries.map((x) => `\n 0 <= ${x} <= 1`).join('')}\nEnd`
		};
	};
	type Base = ReturnType<typeof modelOf>;
	const all = modelOf(prep);
	/** What the weights on stats are worth. */
	const weights: Linear = { constant: 0, coef: new Map() };
	if (Object.values(query.weights).some((w) => w)) {
		const objective = all.model.lp.slice(all.model.lp.indexOf('obj:') + 4, all.model.lp.indexOf('\nSubject To\n'));
		for (const [, sign, c, k] of objective.matchAll(/([+-]) (?:(\d\S*) )?([a-z]\w*)/gi)) weights.coef.set(k, Number(`${sign}${c ?? 1}`));
	}

	interface Open {
		box: Box;
		/** The model with the items a build of the box that reaches the goal can have. */
		base: Base;
		/** Per part, what a point of Critique is worth at least in the box. */
		slopes: number[];
		/** Seconds for it before it is cut in two. */
		time: number;
		/** How far above the goal the model goes without whole numbers: the most promising box first. */
		bound: number;
	}
	/** Each % multiplier over all the builds. */
	const pct = new Map<StatKey, Range>();

	/** Damage of a part in a box, for the builds that reach the goal: no lower than the real one. */
	const topOf = (j: number, { box, slopes }: Open): Linear => {
		const e = damageOf(parts[j], box[CRIT]?.[1] ?? 0);
		if (!byCrit || !slopes[j]) return e;
		e.coef.set(CRIT, (e.coef.get(CRIT) ?? 0) + slopes[j]);
		e.constant -= slopes[j] * box[CRIT][1];
		return e;
	};
	/** What the damage is compared with in a box: the goal, and what the fixed resistances take off at least. */
	const aimOf = (box: Box) => goal() - (byCrit ? Math.max(postAt(box[CRIT][0]), postAt(box[CRIT][1])) : postAt(0));
	const chord = ([a, b]: Range) => {
		const k = b - a > 1e-9 ? (Math.log(b) - Math.log(a)) / (b - a) : 1 / a;
		return { k, at0: Math.log(a) - k * a };
	};

	/** The rows of a box. `tau` is the logarithm of the damage over the goal. */
	const rowsOf = (open: Open): string => {
		const { box } = open;
		if (!parts.length) return ` goal:${text(weights.coef)} >= ${num(goal())}\n`;
		const out: string[] = [' goal: tau >= 0'];
		const aim = aimOf(box);
		for (const k of mults) {
			const [lo, hi] = pct.get(k)!;
			const n = Math.max(1, Math.ceil((hi - lo) / PCT_STEP));
			for (let i = 0; i <= n; i++) {
				const c = lo + ((hi - lo) * i) / n;
				out.push(` lg_${k}_${i}: lg_${k} - ${num(1 / (100 + c))} s_${k} <= ${num(Math.log(1 + c / 100) - c / (100 + c))}`);
			}
		}
		parts.forEach((p, j) => {
			const [a, b] = box[`zt_${j}`] ?? [1, 1];
			if (a < SMALL) return;
			let most = 1;
			let least = 1;
			for (const k of p.mults) {
				least *= 1 + pct.get(k)![0] / 100;
				most *= 1 + pct.get(k)![1] / 100;
			}
			const e = topOf(j, open);
			const end = (b * aim) / least;
			for (let at = (a * aim) / most, i = 0; ; at *= DAMAGE_STEP, i++) {
				out.push(` ll_${j}_${i}: ll_${j}${text(e.coef, -1 / at)} <= ${num(Math.log(at) - 1 + e.constant / at)}`);
				if (at >= end) break;
			}
			const line = chord([a, b]);
			const logs = p.mults.map((k) => ` + lg_${k}`).join('');
			out.push(
				shares.length
					? ` part_${j}: ll_${j}${logs} - tau - ${num(line.k)} zt_${j} >= ${num(Math.log(aim) + line.at0)}`
					: ` part_${j}: ll_${j}${logs} - tau >= ${num(Math.log(aim))}`
			);
		});
		if (shares.length) {
			out.push(` shares: ${shares.join(' + ')}${text(weights.coef, 1 / aim)} = 1`);
		}
		return out.join('\n') + '\n';
	};
	const objective = parts.length ? 'tau' : text(weights.coef).trim();
	const columns = (box: Box) =>
		[
			...Object.entries(box).map(([k, [lo, hi]]) => ` ${num(lo)} <= ${k} <= ${num(hi)}`),
			...(parts.length ? [' tau free'] : []),
			...mults.map((k) => ` lg_${k} free`),
			...parts.map((_, j) => ` ll_${j} free`)
		]
			.map((x) => `\n${x}`)
			.join('');
	const lpOf = (sense: string, e: string, open: Open, rows: string, whole = false) =>
		`${sense}\n obj: ${e}\nSubject To\n${rows}${open.base.rows}${columns(open.box)}${whole ? open.base.whole : open.base.relaxed}`;
	const linear = (sense: string, e: string, open: Open, rows: string) =>
		run(lpOf(sense, e, open, rows), { timeLimit: 20, reducedCosts: true });
	/** How far above the goal a value of the objective is, and what is left of it below a cost. */
	const above = (value: number) => (parts.length ? value : value - goal());
	const TINY = parts.length ? 1e-7 : 1e-6;

	/** What the last point of Critique of a box is worth to a part. */
	const lastPoint = (box: Box, j: number) => minus(damageOf(parts[j], box[CRIT][1]), damageOf(parts[j], box[CRIT][1] - 1));
	/** How far above its damage the model puts a solution (1 %: 0.01), and where the box is best cut for that. */
	const offAt = ({ box }: Open, x: ReadonlyMap<string, number>) => {
		let cut: { k: string; at: number } | undefined;
		let most = 0;
		const consider = (k: string, off: number) => {
			const [lo, hi] = box[k];
			if (hi - lo < (k === CRIT ? 1 : 1e-4)) return;
			// (the width breaks ties: a solution at an end of the box has no error at all)
			const gain = off + 1e-9 * (hi - lo);
			if (gain <= most) return;
			most = gain;
			const at = (Math.min(hi, Math.max(lo, x.get(k) ?? 0)) + (lo + hi) / 2) / 2;
			if (k !== CRIT) return void (cut = { k, at });
			// where a spell starts or stops gaining from Critique, if there is one in the box
			const turns = critTurns.filter((c) => c > lo && c < hi).sort((a, b) => Math.abs(a - at) - Math.abs(b - at));
			cut = { k, at: turns[0] ?? Math.min(hi - 1, Math.max(lo, Math.floor(at))) };
		};
		if (!parts.length) return { error: 0, cut };
		const crit = x.get(CRIT) ?? 0;
		const real = parts.reduce(
			(sum, p) => sum + valueOf(damageOf(p, crit), x) * p.mults.reduce((m, k) => m * (1 + (x.get(`s_${k}`) ?? 0) / 100), 1),
			0
		);
		const rest = goal() - postAt(crit) - valueOf(weights, x);
		const error = rest > 0 ? (real > 0 ? Math.max(0, (x.get('tau') ?? 0) - Math.log(real / rest)) : 1) : 0;
		let shared = 0;
		for (const k of shares) {
			const [lo, hi] = box[k];
			if (lo < SMALL) continue;
			const z = Math.min(hi, Math.max(lo, x.get(k) ?? 0));
			const line = chord([lo, hi]);
			const off = z * (Math.log(z) - line.k * z - line.at0);
			shared += off;
			consider(k, off);
		}
		if (byCrit) consider(CRIT, error - shared);
		return { error, cut };
	};

	/**
	 * The highest the model goes without whole numbers. What one of an item, or a step along the box, costs
	 * there also takes out the items and the ends of the box that leave it below the goal. Undefined when
	 * nothing reaches it.
	 */
	const reduce = async (from: Open): Promise<(Open & { x?: Map<string, number> }) | undefined> => {
		let open = from;
		for (let pass = 0; ; pass++) {
			const { box, base } = open;
			const r = await linear('Maximize', objective, open, rowsOf(open));
			if (r.status === 'infeasible') return undefined;
			if (r.status !== 'optimal' || !r.reducedCosts) return open;
			const bound = above(r.objective);
			const spare = bound + TINY * (parts.length ? 1 : Math.max(1, goal()));
			const cost = (name: string) => Math.abs(r.reducedCosts!.get(name) ?? 0);
			const next: Box = { ...box };
			let shrunk = false;
			for (const [k, [lo, hi]] of Object.entries(box)) {
				const c = cost(k);
				if (lo === hi || c < 1e-9) continue;
				const reach = k === CRIT ? Math.floor(spare / c + 1e-6) : spare / c;
				if (reach >= hi - lo) continue;
				next[k] = (r.values.get(k) ?? 0) > (lo + hi) / 2 ? [hi - reach, hi] : [lo, lo + reach];
				shrunk ||= reach < 0.7 * (hi - lo);
			}
			const { candidates } = base.prep;
			const stay = candidates.filter((_, i) => (r.values.get(`x${i}`) ?? 0) > 1e-7 || cost(`x${i}`) <= spare);
			const less =
				stay.length < candidates.length || base.hall < opts.hallCuts.length ? modelOf({ ...base.prep, candidates: stay }, base.cuts) : base;
			open = { ...open, box: next, base: less, bound };
			if ((!shrunk && stay.length > 0.8 * candidates.length) || pass >= 4) return { ...open, x: r.values };
		}
	};
	/** The same box with its slopes, and narrowed around its builds that reach the goal. Undefined when there is none. */
	const sharpen = async (open: Open): Promise<Open | undefined> => {
		const { box } = open;
		let none = false;
		const get = async (sense: string, e: string, rows: string) => {
			const r = await linear(sense, e, open, rows);
			if (r.status === 'infeasible') none = true;
			return r.status === 'optimal' ? r.objective : undefined;
		};
		const slopes = [...open.slopes];
		if (byCrit && box[CRIT][1] > box[CRIT][0] && box[CRIT][0] >= critFloor) {
			const rows = rowsOf(open);
			await Promise.all(
				parts.map(async (_, j) => {
					const e = lastPoint(box, j);
					const least = e.coef.size ? await get('Minimize', text(e.coef).trim(), rows) : 0;
					slopes[j] = Math.max(0, slopes[j] ?? 0, ((least ?? -Infinity) + e.constant) * (1 - 1e-9));
				})
			);
			if (none) return undefined;
		}
		const sharp = { ...open, slopes };
		const rows = rowsOf(sharp);
		const next: Box = { ...box };
		await Promise.all(
			Object.entries(box).map(async ([k, [lo, hi]]) => {
				if (lo === hi) return;
				const [a, b] = await Promise.all(['Minimize', 'Maximize'].map((sense) => linear(sense, k, sharp, rows)));
				if (a.status === 'infeasible' || b.status === 'infeasible') none = true;
				const whole = k === CRIT;
				const from = a.status === 'optimal' ? (whole ? Math.ceil(a.objective - 1e-5) : a.objective - 1e-6) : lo;
				const to = b.status === 'optimal' ? (whole ? Math.floor(b.objective + 1e-5) : b.objective + 1e-6) : hi;
				next[k] = [Math.max(lo, from), Math.min(hi, to)];
				if (next[k][0] > next[k][1]) none = true;
			})
		);
		return none ? undefined : { ...sharp, box: next };
	};

	const queue: Open[] = [];
	let begun = false;
	let busy = 0;
	let closed = 0;
	let complete = true;
	/** When to stop for now (ms). */
	let until = 0;
	const left = () => Math.min(remaining() - 1, (until - Date.now()) / 1000);

	/** The whole of it, as one box. */
	const begin = async () => {
		const bare: Open = { box: {}, base: all, slopes: [], time: BOX_TIME, bound: Infinity };
		const range = async (k: string): Promise<Range> => {
			const ends = await Promise.all(
				['Minimize', 'Maximize'].map((sense) => run(`${sense}\n obj: ${k}\nSubject To\n${all.rows}${all.relaxed}`, { timeLimit: 20 }))
			);
			const [lo, hi] = ends.map((r) => (r.status === 'optimal' ? r.objective : undefined));
			return [lo === undefined ? -1000 : Math.floor(lo + 1e-6), hi === undefined ? 1000 : Math.ceil(hi - 1e-6)];
		};
		await Promise.all([
			...mults.map(async (k) => {
				const [lo, hi] = await range(`s_${k}`);
				pct.set(k, [Math.max(-90, lo), hi]);
			}),
			byCrit && range(CRIT).then((r) => (bare.box[CRIT] = r))
		]);
		for (const k of shares) bare.box[k] = [0, 1];
		log?.(`${prep.candidates.length} candidates`, JSON.stringify(bare.box), JSON.stringify([...pct]));
		queue.push(bare);
	};
	const split = (open: Open, { k, at }: { k: string; at: number }) => {
		const [lo, hi] = open.box[k];
		for (const part of [
			[lo, at],
			[k === CRIT ? at + 1 : at, hi]
		] as Range[])
			queue.push({ ...open, box: { ...open.box, [k]: part } });
	};
	const work = async (open: Open) => {
		const t0 = Date.now();
		// a share from nothing has no chord: the part is either left out or has one
		const wide = shares.find((k) => open.box[k][0] < SMALL && open.box[k][1] > SMALL);
		if (wide) return split(open, { k: wide, at: SMALL });
		const first = await reduce(open);
		if (!first) return void closed++;
		const sharp = await sharpen(first);
		if (left() <= 0) return void queue.push(open);
		if (!sharp) return void closed++;
		const last = await reduce(sharp);
		if (!last) return void closed++;
		const { x, ...node } = last;
		const { base, box, bound } = node;
		const off = x && offAt(node, x);
		if (off?.cut && off.error > COARSE) return split(node, off.cut);

		const t1 = Date.now();
		const from = goal();
		const time = Math.max(0.5, left());
		const most = off?.cut ? node.time : Infinity;
		const r = await run(lpOf('Maximize', objective, node, rowsOf(node), true), {
			// any build that reaches the goal will do: no need for the best of the box
			gap: 1e3,
			timeLimit: Math.min(most, time),
			onIncumbent: (values) => void opts.onSolution({ status: 'feasible', objective: 0, values, timeLimited: false }, base.model, base.prep)
		});
		log?.(
			JSON.stringify(box),
			`${base.prep.candidates.length} of ${open.base.prep.candidates.length} bound ${bound.toFixed(3)} error ${((off?.error ?? 0) * 100).toFixed(2)} %`,
			`${r.status} tight ${t1 - t0} ms, solve ${Date.now() - t1} ms`
		);
		if (r.status === 'infeasible') return void closed++;
		if (r.status === 'none') {
			if (off?.cut && time >= most) split({ ...node, time: 1.5 * most }, off.cut);
			else queue.push(node);
			return;
		}
		const placement = opts.onSolution(r, base.model, base.prep);
		const { error, cut } = offAt(node, r.values);
		if (placement) queue.push({ ...node, base: modelOf(base.prep, base.cuts) });
		// a better build: the goal is higher now
		else if (goal() > from) queue.push(node);
		else if (cut && error > 1e-4) split(node, cut);
		else if (base.cuts.length < MAX_CUTS) {
			// the model rates these items above their real damage (hits are rounded down): their best exos, runes
			// and points are scored, then they are left out
			const worn: Worn = new Map();
			const names = new Map<string, number>();
			for (const { name, cand } of base.model.xVars) {
				const n = Math.round(r.values.get(name) ?? 0);
				if (!n) continue;
				worn.set(base.prep.candidates[cand], n);
				names.set(name, n);
			}
			const fixed = [...names].map(([name, n]) => ` is_${name}: ${name} = ${n}\n`).join('');
			const own = await run(lpOf('Maximize', objective, node, rowsOf(node) + fixed, true), { timeLimit: Math.max(1, left()) });
			if (own.status === 'optimal') opts.onSolution(own, base.model, base.prep);
			queue.push({ ...node, base: modelOf(base.prep, [...base.cuts, worn]) });
		} else complete = false;
	};
	const worker = async () => {
		while (left() > 0) {
			if (queue.length) {
				// the most promising box first
				queue.sort((a, b) => a.bound - b.bound);
				busy++;
				await work(queue.pop()!).finally(() => busy--);
			} else if (busy) await new Promise((r) => setTimeout(r, 20));
			else return;
		}
	};
	return {
		go: async (seconds) => {
			until = Date.now() + seconds * 1000;
			if (!begun) await begin();
			begun = true;
			await Promise.all(Array.from({ length: Math.max(1, opts.parallel) }, worker));
			log?.(`${closed} boxes closed, ${queue.length} left`);
			return complete && !queue.length;
		}
	};
}
