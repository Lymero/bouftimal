/**
 * Proves that no build of a reference search (scripts/references.ts) scores much more than the best one known.
 * Usage: npx tsx scripts/prove.ts <reference> [margin, default 0.005] [seconds, default 600]
 *   PAR=n solves n models at once (default 4); VERBOSE=1 logs every solve.
 *
 * The score is not linear (Critique and the % Dommages multiply the rest), so the builds are cut into boxes: a
 * range of Critique and of each % multiplier. In a box, a model with all the items and sets, and with the
 * Critique and multipliers of the box's top corner, gives every build at least its real score (the model also
 * leaves out the rounding down of each hit). When no build of that model beats best × (1 + margin), no build of
 * the box does; otherwise the box is cut in two. All boxes closed: proven.
 *
 * Holds for the items the search itself keeps (see pruneDominated, and the default level gap for set items),
 * and for spells that hit at least as hard when they crit.
 */
import { RANGES, comboAt } from '#lib/core/damage.ts';
import { ZERO_TAYLOR, buildModel } from '#lib/core/model.ts';
import { bestElements, prepare, resolveCombo, type Prepared } from '#lib/core/prepare.ts';
import { solveQuery } from '#lib/core/solve.ts';
import { type StatKey } from '#lib/core/stats.ts';
import { gameData } from '#lib/core/test-realdata.ts';
import { REFERENCES, referenceQuery } from './references.ts';
import { threadRunner } from './threadRunner.ts';

const [, , name, marginArg = '0.005', secondsArg = '600'] = process.argv;
if (!REFERENCES[name]) throw new Error(`the reference must be one of ${Object.keys(REFERENCES).join(', ')}`);
const margin = Number(marginArg);
const parallel = Number(process.env.PAR ?? 4);
const data = gameData();
const query = referenceQuery(name, 90);
const run = threadRunner(1000, parallel);

const t0 = Date.now();
const seconds = () => (Date.now() - t0) / 1000;
const log = (...x: unknown[]) => console.log(`${seconds().toFixed(1)}s`, ...x);

type Box = Partial<Record<StatKey, [lo: number, hi: number]>>;
const MULTIPLIERS: StatKey[] = ['spellDmgPct', 'weaponDmgPct', 'rangedDmgPct', 'meleeDmgPct', 'finalDmgPct'];

/** The stats whose product with the rest makes the score non-linear. */
function boxStats(prep: Prepared): StatKey[] {
	const combo = prep.combo;
	if (!combo) return [];
	const used = new Set<StatKey>(['finalDmgPct']);
	for (const g of RANGES) if (comboAt(combo, g, query.range).length) used.add(g === 'melee' ? 'meleeDmgPct' : 'rangedDmgPct');
	if (combo.some(({ spell }) => spell.weapon)) used.add('weaponDmgPct');
	if (combo.some(({ spell }) => !spell.weapon)) used.add('spellDmgPct');
	const stats = MULTIPLIERS.filter((k) => used.has(k) && prep.directions.has(k));
	return query.critMode === 'expected' && prep.directions.has('crit') ? ['crit', ...stats] : stats;
}

/** The model of a box, as [objective, its constant, everything after "Subject To"]. */
function boxModel(prep: Prepared, box: Box) {
	const top = (k: StatKey) => box[k]?.[1] ?? 0;
	const m = buildModel(prep, query, {
		levels: [box.crit ? { critMin: 0, assumed: Math.max(0, box.crit[1]) } : prep.levels[0]],
		taylor: {
			m1: top('spellDmgPct'),
			mw: top('weaponDmgPct'),
			mf: top('finalDmgPct'),
			ranged: { ...ZERO_TAYLOR.ranged, m: top('rangedDmgPct') },
			melee: { ...ZERO_TAYLOR.melee, m: top('meleeDmgPct') }
		},
		mode: 'hard'
	});
	const at = m.lp.indexOf('\nSubject To');
	return {
		objective: m.lp.slice(m.lp.indexOf('obj:') + 4, at),
		constant: m.objectiveConstant,
		rest: m.lp.slice(at + '\nSubject To'.length)
	};
}

/** Is there a build in the box that the model scores at least `goal`? */
async function beats(prep: Prepared, box: Box, goal: number, timeLimit: number) {
	const { objective, constant, rest } = boxModel(prep, box);
	const rows = Object.entries(box).flatMap(([k, [lo, hi]]) => [` lo_${k}: s_${k} >= ${lo}`, ` hi_${k}: s_${k} <= ${hi}`]);
	rows.push(` goal:${objective} >= ${goal - constant}`);
	const r = await run(`Maximize\n obj:${objective}\nSubject To\n${rows.join('\n')}${rest}`, { timeLimit });
	return { answer: r.status === 'infeasible' ? 'no' : r.status === 'none' ? 'unknown' : 'yes', top: r.objective + constant };
}

/** The range of a stat over every build that meets the targets (whole numbers relaxed: a bit too wide). */
async function rangeOf(prep: Prepared, k: StatKey): Promise<[number, number]> {
	const { rest } = boxModel(prep, {});
	const binaries = /\nBinary\n([\s\S]*?)\nEnd/.exec(rest)?.[1].trim().split(/\s+/) ?? [];
	const relaxed = rest.slice(0, rest.search(/\n(General|Binary)\n/)) + binaries.map((x) => `\n 0 <= ${x} <= 1`).join('');
	const edge = async (sense: string) => {
		const r = await run(`${sense}\n obj: s_${k}\nSubject To${relaxed}\nEnd`, { timeLimit: 60 });
		if (r.status !== 'optimal') throw new Error(`no range for ${k}`);
		return r.objective;
	};
	return [Math.floor((await edge('Minimize')) + 1e-6), Math.ceil((await edge('Maximize')) - 1e-6)];
}

/** How much higher than a build's own score the box's corner can put it, along one stat. */
const slack = (box: Box, k: StatKey) => {
	const [lo, hi] = box[k]!;
	return k === 'crit' ? (Math.max(0, Math.min(100, hi)) - Math.max(0, Math.min(100, lo))) / 200 : (hi - lo) / (100 + lo);
};
/** Boxes wider than this are cut before any solve: their corner is too far off to close them. */
const WIDE = Number(process.env.WIDE ?? 0.04);

const found = await solveQuery(data, query, run, undefined, undefined, { parallel });
const best = found.builds[0];
if (found.status !== 'met') throw new Error('no valid build found');
const score = Math.max(best.score, REFERENCES[name].score);
const goal = Object.keys(query.combo ?? []).length ? score * (1 + margin) : score + Math.max(0.5, score * margin);
log(`best found ${best.score}, best known ${REFERENCES[name].score}; proving that nothing reaches ${goal.toFixed(1)}`);

// "best element" spells hit in one element: each in turn, as the search does
const elements = bestElements(resolveCombo(data, query));
let closed = 0;
let open = 0;
let left = 0;
for (const element of elements.length > 1 ? elements : [undefined]) {
	const prep = prepare(data, query, element);
	const stats = boxStats(prep);
	// The model must see the best build at its real score or more, or its "no" would mean nothing.
	const point: Box = Object.fromEntries(stats.map((k) => [k, [best.evaluation.total[k] ?? 0, best.evaluation.total[k] ?? 0]]));
	if (!element || element === elements[0]) {
		const check = await beats(prep, point, best.score, 60);
		log(`check: the model gives the best build's Critique and multipliers ${check.top.toFixed(1)}`);
		if (check.answer !== 'yes' && !element) throw new Error('the model misses the best build');
	}
	const whole: Box = {};
	for (const k of stats) whole[k] = await rangeOf(prep, k);
	log(element ?? '', `${prep.candidates.length} candidates`, JSON.stringify(whole));

	const queue = [whole];
	const cut = (box: Box, k: StatKey) => {
		const [lo, hi] = box[k]!;
		const mid = Math.floor((lo + hi) / 2);
		queue.push({ ...box, [k]: [lo, mid] }, { ...box, [k]: [mid + 1, hi] });
	};
	const work = async (box: Box) => {
		const widest = stats.filter((k) => box[k]![1] > box[k]![0]).sort((a, b) => slack(box, b) - slack(box, a))[0];
		if (widest && slack(box, widest) > WIDE) return cut(box, widest);
		const r = await beats(prep, box, goal, widest ? 30 : Math.max(60, Number(secondsArg) - seconds()));
		if (process.env.VERBOSE) log(JSON.stringify(box), r.answer, r.top.toFixed(1));
		if (r.answer === 'no') closed++;
		else if (widest) cut(box, widest);
		else {
			open++;
			log('open:', JSON.stringify(box), r.answer, r.top.toFixed(1));
		}
	};
	const worker = async () => {
		for (; seconds() < Number(secondsArg);) {
			const box = queue.pop();
			if (box) {
				busy++;
				await work(box).finally(() => busy--);
			} else if (busy) await new Promise((r) => setTimeout(r, 20));
			else return;
		}
	};
	let busy = 0;
	await Promise.all(Array.from({ length: parallel }, worker));
	left += queue.length;
}
log(
	name,
	left || open ? `NOT PROVEN (${left} boxes left, ${open} open)` : `PROVEN: nothing above ${goal.toFixed(1)}`,
	`${closed} boxes closed`
);
process.exit(0);
