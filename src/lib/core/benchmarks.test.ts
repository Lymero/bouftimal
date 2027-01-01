/**
 * Solver regression tests on the real game data: each benchmark query (scripts/bench.ts) is
 * solved on BENCH_POOL, the items of the best builds known for all of them, and must find its
 * pinned score again. A few seconds per query, and deterministic: no solve comes near its time
 * limit on this pool, so the search takes the same path on any machine.
 *
 * A score below its pin means the search (or the model) got worse. A score above it means the
 * damage formulas or the data changed, or the search found a build no benchmark run had found:
 * check which, then update the pin in test-realdata.ts (and the build, from the printed keys).
 */
import highsLoader from 'highs';
import { describe, expect, it } from 'vitest';
import { localRunner, type HighsInstance } from './highsRunner';
import { resolveCombo } from './prepare';
import { solveQuery } from './solve';
import { evaluateVariants } from './swaps';
import { BENCH_POOL, PINNED, benchmarkQuery, gameData, variantFromKey, withItems } from './test-realdata';
import type { ItemSet } from './types';
import { withinLimit } from './weight';

const data = gameData();
const pool = withItems(data, BENCH_POOL);
const sets = new Map<number, ItemSet>(data.sets.map((s) => [s.id, s]));
const runner = localRunner(() => highsLoader() as unknown as Promise<HighsInstance>);

/** Relative gap allowed around a pinned score. */
const TOLERANCE = 0.002;

describe('solver on the benchmark queries (real data, small item pool)', () => {
	it.each(PINNED.map((c) => [c.label, c] as const))(
		'%s finds its pinned score',
		async (_, c) => {
			// a time limit far above what the search needs, so that it never cuts the search short
			const query = benchmarkQuery(c.benchmark, { ...c.over, timeLimit: 600 });
			// two restarts: enough to cover them, at a fraction of the time of all six
			const r = await solveQuery(pool, query, runner, undefined, undefined, { restarts: 2 });
			const best = r.builds[0];
			expect(r.status).toBe('met');
			expect(r.info.timeLimited).toBe(false);
			const keys = best.variants.map((v) => v.key);
			const found = `found ${best.score} with ${JSON.stringify(keys)} and ${JSON.stringify(best.allocation)}`;
			expect(Math.abs(best.score - c.score) / c.score, `${c.label}: pinned ${c.score}, ${found}`).toBeLessThanOrEqual(TOLERANCE);

			// The build is what it says: rebuilt from its keys, it meets everything and scores the same.
			const variants = keys.map((k) => variantFromKey(data, k, query.rollMode));
			const ev = evaluateVariants({ data, query, sets, combo: resolveCombo(data, query) }, variants, best.allocation);
			expect(ev.evaluation.unmetConditions).toEqual([]);
			expect(ev.evaluation.targets.filter((t) => !t.met)).toEqual([]);
			expect(ev.evaluation.pointsUsed).toBeLessThanOrEqual(ev.evaluation.pointsAvailable);
			expect(ev.score).toBeCloseTo(best.score, 6);
			for (const id of query.lockedItems) expect(keys.some((k) => k.split(/[:+]/)[0] === String(id))).toBe(true);
			// exos: at most what the query offers, one per item
			const exos = best.variants.filter((v) => v.exo);
			expect(best.variants.every(withinLimit)).toBe(true);
			for (const offer of query.exos ?? [])
				expect(exos.filter((v) => v.exo!.stat === offer.stat && v.exo!.value === offer.value).length).toBeLessThanOrEqual(offer.count);
			if (!query.allowDracorunes) expect(best.variants.filter((v) => v.rune)).toEqual([]);
		},
		120_000
	);
});

describe('Dracoruned builds and builds without Dracorunes', () => {
	it('shows no build worse than the best one without Dracorunes', async () => {
		// Huppermage crit combo, 90 % Critique: the items of the best builds with and without
		// Dracorunes. The search with them used to pass by the best build without (Strigide +
		// Cycloïde) and to show one that scores less as Stuff 3.
		const items = withItems(
			data,
			[
				739, 6980, 7043, 7754, 13465, 13641, 13642, 13643, 13825, 14091, 14092, 14093, 14094, 14095, 18700, 18718, 22205, 22209, 24029,
				30453, 30455, 32237, 32238, 32239
			]
		);
		const query = (allowDracorunes: boolean) =>
			benchmarkQuery('hupper', {
				allowDracorunes,
				targets: [
					{ stat: 'ap', op: '>=', value: 12 },
					{ stat: 'mp', op: '>=', value: 6 },
					{ stat: 'range', op: '>=', value: 6 },
					{ stat: 'crit', op: '>=', value: 90 }
				],
				combo: [13709, 13718, 13714, 13713, 14342, 13708, 13712, 13725].map((spellId) => ({ spellId, casts: 1 })),
				exos: [
					{ stat: 'ap', value: 1, count: 1 },
					{ stat: 'mp', value: 1, count: 1 }
				],
				pctPerItem: 1,
				allowTrans: true,
				maxPassives: true,
				passivesOff: [694, 7114, 31794],
				alternatives: allowDracorunes ? 2 : 0,
				timeLimit: 600
			});
		// no restarts: they could find it by luck
		const plain = await solveQuery(items, query(false), runner, undefined, undefined, { restarts: 0 });
		const runes = await solveQuery(items, query(true), runner, undefined, undefined, { restarts: 0 });
		expect(plain.status).toBe('met');
		expect(plain.builds[0].variants.some((v) => v.rune)).toBe(false);
		expect(runes.builds).toHaveLength(3);
		for (const b of runes.builds) expect(b.score).toBeGreaterThanOrEqual(plain.builds[0].score);
	}, 120_000);
});

describe('solves already done', () => {
	it('are not done again by the checks after a climb or the restarts', async () => {
		const times = new Map<string, number>();
		const counting: typeof runner = (lp, opts) => {
			times.set(lp, (times.get(lp) ?? 0) + 1);
			return runner(lp, opts);
		};
		await solveQuery(pool, benchmarkQuery('crit', { timeLimit: 600 }), counting, undefined, undefined, { restarts: 6 });
		// (a few stay: on so small a pool, the short list of items is often the whole one)
		const all = [...times.values()].reduce((a, b) => a + b, 0);
		expect(all / times.size).toBeLessThan(1.5);
	}, 120_000);
});
