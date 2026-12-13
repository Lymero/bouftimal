import { describe, expect, it } from 'vitest';
import { lineHit, spellDamage } from './damage';
import { mergeAlternatives, spellAtLevel, type SpellData } from './spells';
import type { SpellDamageLine } from './types';

const four = (min: number, max: number): SpellDamageLine[] =>
	(['earth', 'fire', 'water', 'air'] as const).map((element) => ({ element, min, max, kind: 'damage' }));

describe('one-of-several-elements spells', () => {
	it('merge same-roll lines in 3+ elements into one hit on the best element', () => {
		const m = mergeAlternatives(four(15, 15));
		expect(m).toHaveLength(1);
		expect(m[0]).toMatchObject({ min: 15, max: 15, pick: 'best', alts: ['earth', 'fire', 'water', 'air'] });
		// Runification with 400 Intelligence: 15 fire, not 4 × 15
		const sd: SpellData = { id: 1, name: { fr: 'Runification' }, breedId: 17, grades: [{ level: 1, apCost: 2, critChance: 0, normal: four(15, 15), critical: [] }] };
		const r = spellDamage(spellAtLevel(sd, 200)!, { intelligence: 400, strength: 100 }, { range: 'ranged' });
		expect(r.expected).toBe(75);
	});

	it('keeps real two-element spells and repeated hits', () => {
		const two: SpellDamageLine[] = [
			{ element: 'fire', min: 10, max: 12, kind: 'damage' },
			{ element: 'air', min: 10, max: 12, kind: 'damage' }
		];
		expect(mergeAlternatives(two)).toEqual(two);
		expect(mergeAlternatives([...four(14, 14), ...four(14, 14)])).toHaveLength(2);
	});

	it('averages the elements when the element is random (Ecaflip)', () => {
		const [l] = mergeAlternatives(four(10, 10), true);
		expect(l.pick).toBe('random');
		// earth 20, fire 30, water 10, air 10 → average 17.5
		const stats = { strength: 100, intelligence: 200 };
		expect(lineHit(l, 10, stats, false, { range: 'ranged' })).toBe(17.5);
	});
});
