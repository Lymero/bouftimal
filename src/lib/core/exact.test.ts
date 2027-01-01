/**
 * The exact search on the real data (the small item pool of benchmarks.test.ts): alone, from nothing, it must
 * get to the best build known, and only stop once nothing is left above it.
 */
import highsLoader from 'highs';
import { describe, expect, it } from 'vitest';
import { exactSearch } from './exact';
import { localRunner, type HighsInstance } from './highsRunner';
import { prepare } from './prepare';
import { extract } from './solve';
import { evaluateVariants } from './swaps';
import { BENCH_POOL, PINNED, benchmarkQuery, gameData, withItems } from './test-realdata';

const pool = withItems(gameData(), BENCH_POOL);
const runner = localRunner(() => highsLoader() as unknown as Promise<HighsInstance>);

describe('exact search', () => {
	it.each(PINNED.map((c) => [c.label, c] as const))(
		'%s: finds the best build by itself, and shows that there is no better one',
		async (_, c) => {
			const query = benchmarkQuery(c.benchmark, c.over);
			const prep = prepare(pool, query);
			const ctx = { data: pool, query, sets: prep.sets, combo: prep.combo };
			const margin = query.combo?.length ? 0.005 : 0;
			let best = 0;
			let met = 0;
			const from = (goal: () => number) =>
				exactSearch(prep, query, {
					run: runner,
					parallel: 1,
					remaining: () => 1000,
					goal,
					hallCuts: [],
					onSolution: (r, model, sub) => {
						met++;
						const b = extract(r, model, sub);
						const { evaluation, score } = evaluateVariants(ctx, b.variants, b.allocation);
						if (evaluation.targets.every((t) => t.met) && !evaluation.unmetConditions.length) best = Math.max(best, score);
						return false;
					}
				});
			const search = from(() => best * (1 + margin) + 0.01);
			expect(await search.go(500)).toBe(true);
			expect(best).toBeGreaterThanOrEqual(c.score * (1 - margin) - 0.01);
			// stopped and taken up again, it does not start over
			expect(await search.go(1)).toBe(true);
			// it does not say that nothing reaches a score the best build has
			met = 0;
			await from(() => c.score - 0.01).go(5);
			expect(met).toBeGreaterThan(0);
		},
		120_000
	);
});
