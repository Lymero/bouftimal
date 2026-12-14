import { describe, expect, it } from 'vitest';
import { exactScore } from './swaps';
import { capped } from './stats';
import { defaultQuery } from './query';
import { prepare } from './prepare';
import { ZERO_TAYLOR, buildModel } from './model';
import { fixtureData } from './test-fixtures';
import type { BuildEvaluation } from './evaluate';

describe('stat caps', () => {
	it('counts % elemental resistances up to 50 % only', () => {
		expect(capped('fireResPct', 62)).toBe(50);
		expect(capped('fireResPct', 30)).toBe(30);
		expect(capped('fireRes', 120)).toBe(120); // fixed resistances have no cap
		const q = { ...defaultQuery(), weights: { fireResPct: 2, vitality: 1 } };
		const ev = { total: { fireResPct: 62, vitality: 100 } } as unknown as BuildEvaluation;
		expect(exactScore(q, ev)).toBe(2 * 50 + 100);
	});

	it('values a capped stat in the model through a bounded helper', () => {
		const q = { ...defaultQuery(), targets: [], weights: { earthResPct: 1 } };
		const lp = buildModel(prepare(fixtureData, q), q, { levels: [], taylor: ZERO_TAYLOR, mode: 'hard' }).lp;
		expect(lp).toMatch(/cap_earthResPct <= 50/);
		expect(lp).toMatch(/obj: \+ cap_earthResPct/);
	});
});
