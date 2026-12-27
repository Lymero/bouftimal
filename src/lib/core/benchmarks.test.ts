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
