import { describe, expect, it } from 'vitest';
import { expectedDamageLinear, evalLinear, lineHit, spellDamage } from './damage';
import { spellAtLevel, type SpellData } from './spells';
import type { SpellDamageLine } from './types';

const ALL4 = ['earth', 'fire', 'water', 'air'] as const;

describe('alternative and random lines', () => {
	it('hits once on the best of its elements (Runification)', () => {
		const line: SpellDamageLine = { element: 'earth', min: 15, max: 15, kind: 'steal', pick: 'best', alts: [...ALL4] };
		const sd: SpellData = {
			id: 1,
			name: { fr: 'Runification' },
			breedId: 17,
			grades: [{ level: 1, apCost: 2, critChance: 0, normal: [line], critical: [] }]
		};
		// 400 Intelligence: 15 fire (75), not 4 × 15
		const r = spellDamage(spellAtLevel(sd, 200)!, { intelligence: 400, strength: 100 }, { range: 'ranged' });
		expect(r.expected).toBe(75);
	});

	it('averages a random element', () => {
		const l: SpellDamageLine = { element: 'earth', min: 10, max: 10, kind: 'damage', pick: 'random', alts: [...ALL4] };
		// earth 20, fire 30, water 10, air 10 → average 17.5
		expect(lineHit(l, 10, { strength: 100, intelligence: 200 }, false, { range: 'ranged' })).toBe(17.5);
	});

	it('counts random outcomes with their chance, in the exact and the linear model', () => {
		const lines: SpellDamageLine[] = [
			{ element: 'fire', min: 16, max: 16, kind: 'damage', share: 1 / 3 },
			{ element: 'fire', min: 19, max: 19, kind: 'damage', share: 1 / 3 },
			{ element: 'fire', min: 22, max: 22, kind: 'damage', share: 1 / 3 }
		];
		const spell = { id: 1, name: { fr: 'Topkaj' }, breedId: 6, level: 1, apCost: 3, critChance: 0, normal: lines, critical: [] };
		const stats = { intelligence: 100, damage: 10 };
		// 2 × roll + 10 per outcome: (42 + 48 + 54) / 3 = 48
		expect(spellDamage(spell, stats, { range: 'ranged' }).expected).toBeCloseTo(48, 9);
		expect(evalLinear(expectedDamageLinear(spell, 0), stats)).toBeCloseTo(48, 9);
	});
});
