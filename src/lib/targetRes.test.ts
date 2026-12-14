import { describe, expect, it } from 'vitest';
import { RES_PRESETS, resSummary, sameRes } from './targetRes';

const words = {
	elementLabels: { neutral: 'Neutre', earth: 'Terre', fire: 'Feu', water: 'Eau', air: 'Air' },
	pct: (n: number | string) => `${n} %`,
	resFixedN: (n: number) => `${n} fixes`,
	critResN: (n: number) => `${n} rés. crit.`,
	rangeResN: (n: number, r: string) => `${n} % ${r}`,
	sep: ' : '
};

describe('target resistance summary', () => {
	it('is empty without resistances and short for a uniform profile', () => {
		expect(resSummary(undefined, 'ranged', words)).toBe('');
		const pvp = RES_PRESETS.find((p) => p.id === 'pvp30')!.res;
		expect(resSummary(pvp, 'melee', words)).toBe('30 % · 40 fixes · 40 rés. crit. · 5 % melee');
	});
	it('names the elements that differ', () => {
		const res = { pct: { neutral: 30, earth: 30, fire: -10, water: 30, air: 30 } };
		expect(resSummary(res, 'ranged', words)).toBe('30 % (Feu -10 %)');
		expect(resSummary({ pct: { fire: 50 } }, 'ranged', words)).toBe('Feu 50 %');
	});
	it('compares with missing values as 0', () => {
		expect(sameRes(undefined, { pct: { fire: 0 } })).toBe(true);
		expect(sameRes(undefined, RES_PRESETS[1].res)).toBe(false);
	});
});
