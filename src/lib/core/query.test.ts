import { describe, expect, it } from 'vitest';
import { DEFAULT_TIME_LIMIT, MAX_CASTS, defaultQuery, expandTargets, sanitizeQuery, type TargetStat } from './query';
import { decodeQuery, encodeQuery } from '../share';

describe('sanitizeQuery', () => {
	it('keeps target resistances clamped and without zeros, and none by default', () => {
		expect(defaultQuery().targetRes).toBeUndefined();
		expect(sanitizeQuery({}).targetRes).toBeUndefined();
		expect(sanitizeQuery({ targetRes: { pct: { fire: 0 }, crit: 0 } }).targetRes).toBeUndefined();
		const q = sanitizeQuery({ targetRes: { pct: { fire: 150, air: -20, water: null as never }, fixed: { earth: 30 }, melee: 12 } });
		expect(q.targetRes).toEqual({ pct: { fire: 100, air: -20 }, fixed: { earth: 30 }, melee: 12 });
		expect(decodeQuery(encodeQuery(q))?.targetRes).toEqual(q.targetRes);
	});

	it('fills missing fields and turns an old single-spell link into a combo', () => {
		const q = sanitizeQuery({ spellId: 14342, targets: [{ stat: 'ap', op: '>=', value: 12 }] } as never);
		expect(q.combo).toEqual([{ spellId: 14342, casts: 1 }]);
		expect(q.spellId).toBeUndefined();
		expect(q.exos).toEqual([]);
		expect(q.character).toEqual(defaultQuery().character);
	});

	it('turns an old link with a damage weight into the same objective with damage at 1', () => {
		const q = sanitizeQuery({ ...defaultQuery(), damageWeight: 4, weights: { vitality: 2, agility: 8 } });
		expect(q.damageWeight).toBe(1);
		expect(q.weights).toEqual({ vitality: 0.5, agility: 2 });
		// a negative weight (minimize damage) is left as it is
		expect(sanitizeQuery({ damageWeight: -1, weights: { vitality: 2 } }).weights).toEqual({ vitality: 2 });
	});

	it('keeps the known classes of items to leave out, once each, and none by default', () => {
		expect(sanitizeQuery({}).excludedClasses).toEqual([]);
		expect(sanitizeQuery({ excludedClasses: ['mount', 'dofus', 'mount', 'hat'] as never }).excludedClasses).toEqual(['dofus', 'mount']);
		expect(sanitizeQuery({ excludedClasses: 'dofus' as never }).excludedClasses).toEqual([]);
	});

	it('caps the casts of a spell as the page does', () => {
		expect(sanitizeQuery({ combo: [{ spellId: 1, casts: 99 }] }).combo).toEqual([{ spellId: 1, casts: MAX_CASTS }]);
	});

	it('clamps numbers and drops incomplete rows (emptied fields are null)', () => {
		const q = sanitizeQuery({
			...defaultQuery(),
			character: { ...defaultQuery().character, level: 999 },
			targets: [
				{ stat: 'ap', op: '>=', value: null as never },
				{ stat: 'mp', op: '>=', value: 6 }
			],
			combo: [{ spellId: 1, casts: 0 }],
			exos: [
				{ stat: 'ap', value: 1, count: null as never },
				{ stat: 'mp', value: 0, count: 1 }
			],
			timeLimit: null as never,
			alternatives: 99
		});
		expect(q.character.level).toBe(200);
		expect(q.targets).toEqual([{ stat: 'mp', op: '>=', value: 6, weight: undefined }]);
		expect(q.combo).toEqual([{ spellId: 1, casts: 1 }]);
		expect(q.exos).toEqual([{ stat: 'ap', value: 1, count: 1 }]);
		expect(q.timeLimit).toBe(DEFAULT_TIME_LIMIT);
		expect(q.alternatives).toBe(5);
	});

	it('keeps only known stats and options from a link (stat names become LP variable names)', () => {
		const q = sanitizeQuery({
			weights: { vitality: 1, 'agility\nsubject to\n bad: s_ap <= 1': 5 },
			targets: [
				{ stat: 'nope', op: '>=', value: 1 },
				{ stat: 'ap', op: 'x', value: 12 },
				{ stat: 'resPctAll', op: '>=', value: 30 }
			],
			exos: [{ stat: 'ap\nend', value: 1, count: 1 }],
			character: { level: 200, breedId: 17, scrolls: 'yes', autoAllocate: true, allocation: { vitality: 100, 'ap\n': 5 } },
			range: 'far',
			critMode: 'always',
			rollMode: 'lucky',
			allowDracorunes: 'no',
			runesOff: ['ebene', 'rubis', 'ocre'],
			minSetItemLevel: 999,
			lockedItems: ['12', 'x'],
			combo: Array.from({ length: 5000 }, (_, i) => ({ spellId: i, casts: 1 }))
		} as never);
		expect(q.weights).toEqual({ vitality: 1 });
		expect(q.targets.map((t) => [t.stat, t.op])).toEqual([
			['ap', '>='],
			['resPctAll', '>=']
		]);
		expect(q.exos).toEqual([]);
		expect(q.character.allocation).toEqual({ vitality: 100 });
		expect(q.character.scrolls).toBe(defaultQuery().character.scrolls);
		expect([q.range, q.critMode, q.rollMode, q.allowDracorunes]).toEqual(['ranged', 'expected', 'max', true]);
		expect(q.runesOff).toEqual(['ocre', 'ebene']);
		expect(q.minSetItemLevel).toBe(200);
		expect(q.lockedItems).toEqual([12]);
		expect(q.combo!.length).toBe(200);
	});

	it('expands the resistance rows: every element, or every element but Neutre', () => {
		const stats = (stat: TargetStat) => expandTargets([{ stat, op: '>=', value: 30, weight: 2 }]).map((t) => t.stat);
		expect(stats('resPctMain')).toEqual(['earthResPct', 'fireResPct', 'waterResPct', 'airResPct']);
		expect(stats('resPctAll')).toEqual(['neutralResPct', ...stats('resPctMain')]);
		expect(stats('resFixedAll')).toHaveLength(5);
		expect(stats('ap')).toEqual(['ap']);
		expect(expandTargets([{ stat: 'resPctMain', op: '>=', value: 30, weight: 2 }])[3]).toEqual({
			stat: 'airResPct',
			op: '>=',
			value: 30,
			weight: 2,
			source: 0
		});
	});

	it('keeps one PA, one PM and one PO exo at most (only one of each counts in the game)', () => {
		const exos = sanitizeQuery({
			exos: [
				{ stat: 'ap', value: 1, count: 2 },
				{ stat: 'crit', value: 3, count: 15 },
				{ stat: 'ap', value: 1, count: 1 }
			]
		}).exos;
		expect(exos).toEqual([
			{ stat: 'ap', value: 1, count: 1 },
			{ stat: 'crit', value: 3, count: 15 }
		]);
	});

	it('survives a round trip through a share link, and rejects garbage', () => {
		const q = sanitizeQuery({ ...defaultQuery(), combo: [{ spellId: 5, casts: 2 }] });
		expect(decodeQuery(encodeQuery(q))).toEqual(q);
		expect(decodeQuery('%%%')).toBeNull();
	});
});

describe('combo with the same spell twice', () => {
	it('merges the rows into one entry with the casts added (no duplicate rows in the results)', async () => {
		const { resolveCombo } = await import('./prepare');
		const { fixtureData } = await import('./test-fixtures');
		const q = {
			...defaultQuery(),
			combo: [
				{ spellId: 900, casts: 1 },
				{ spellId: 901, casts: 1 },
				{ spellId: 900, casts: 2 }
			]
		};
		const combo = resolveCombo(fixtureData, q)!;
		expect(combo.map((c) => [c.spell.id, c.casts])).toEqual([
			[900, 3],
			[901, 1]
		]);
	});

	it('gives old links (20 s, the former default) the current default time', () => {
		const old = btoa(JSON.stringify({ ...defaultQuery(), timeLimit: 20 })).replace(/=+$/, '');
		expect(decodeQuery(old)!.timeLimit).toBe(DEFAULT_TIME_LIMIT);
		expect(decodeQuery(encodeQuery({ ...defaultQuery(), timeLimit: 20 }))!.timeLimit).toBe(20);
	});
});
