import { describe, expect, it } from 'vitest';
import { evaluateBuild } from '#lib/core/evaluate.ts';
import { airSpell } from '#lib/core/test-fixtures.ts';
import { relevantStats, statImpacts } from './statImpact.ts';

describe('statImpacts', () => {
	const character = { level: 200, breedId: 17, scrolls: true, allocation: {}, autoAllocate: true };
	const ev = evaluateBuild(
		[],
		new Map(),
		character,
		{ agility: 100 },
		[{ stat: 'ap', op: '>=', value: 10 }],
		[{ spell: airSpell, casts: 2 }],
		'ranged'
	);

	it('measures what more points of each damage stat add', () => {
		const m = statImpacts(ev, 'ranged');
		const agi = m.get('agility')!;
		expect(agi.step).toBe(10);
		expect(agi.gain).toBeGreaterThan(0);
		expect(agi.share).toBeCloseTo(agi.gain / ev.damage!.expected);
		expect(m.get('airDamage')!.step).toBe(1);
		expect(m.has('strength')).toBe(false);
	});

	it('marks damage and target stats as relevant', () => {
		const r = relevantStats(ev, 'ranged');
		expect(r.has('agility')).toBe(true);
		expect(r.has('ap')).toBe(true);
		expect(r.has('intelligence')).toBe(false);
	});
});
