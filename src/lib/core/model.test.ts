import { describe, expect, it } from 'vitest';
import { ZERO_TAYLOR, buildModel, type ModelOptions } from './model';
import { prepare } from './prepare';
import { BENCHMARKS, benchmarkQuery, gameData, type BenchmarkName } from './test-realdata';

const EXOS = [
	{ stat: 'ap' as const, value: 1, count: 1 },
	{ stat: 'mp' as const, value: 1, count: 1 },
	{ stat: 'crit' as const, value: 2, count: 2 }
];

/** Rows with a variable written twice: LpBuilder does not add them up, the row would be read wrong. */
function repeated(lp: string): string[] {
	const rows = lp.slice(lp.indexOf('\nSubject To'), lp.indexOf('\nBounds')).split(/\n(?= \w+: )/);
	return rows.filter((row) => {
		const names = row.slice(row.indexOf(':') + 1).match(/[a-z_]\w*/gi) ?? [];
		return new Set(names).size !== names.length;
	});
}

describe('buildModel', () => {
	it.each(Object.keys(BENCHMARKS) as BenchmarkName[])('writes each variable once per row (%s, every rune and over)', (name) => {
		const query = benchmarkQuery(name, { allowTrans: true, pctPerItem: 1, resPerItem: 3, maxPassives: true, exos: EXOS });
		const prep = prepare(gameData(), query);
		for (const mode of ['hard', 'minPenalty'] as ModelOptions['mode'][]) {
			const m = buildModel(prep, query, { levels: prep.levels, taylor: ZERO_TAYLOR, mode });
			expect(repeated(m.lp)).toEqual([]);
		}
	});
});
