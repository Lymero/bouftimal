import { describe, expect, it } from 'vitest';
import { spellDamage } from './damage';
import { resolveCombo } from './prepare';
import { defaultQuery, sanitizeQuery } from './query';
import { spellAtLevel, weaponHitId, weaponHitSpell } from './spells';
import { benchmarkQuery, gameData } from './test-realdata';
import type { GameData, Item } from './types';

const bow: Item = {
	id: 500,
	name: { fr: 'Arc test' },
	level: 100,
	typeId: 2,
	slot: 'weapon',
	lines: [{ stat: 'agility', min: 20, max: 20 }],
	hit: { apCost: 4, critChance: 25, critBonus: 5, minRange: 2, range: 6, lines: [{ element: 'air', min: 10, max: 10, kind: 'damage' }] }
};
// neutral hit with a neutral life steal: forgemagie changes both
const sword: Item = {
	...bow,
	id: 501,
	hit: {
		...bow.hit!,
		lines: [
			{ element: 'neutral', min: 20, max: 30, kind: 'damage' },
			{ element: 'neutral', min: 5, max: 5, kind: 'steal' }
		]
	}
};
const data = { items: [bow], sets: [], spells: [], breeds: [] } as unknown as GameData;

describe('weapon hits', () => {
	it('are a spell whose critical lines add the crit bonus', () => {
		const s = spellAtLevel(weaponHitSpell(bow)!, 200)!;
		expect(s.id).toBe(weaponHitId(500));
		expect(s).toMatchObject({ weapon: true, itemId: 500, apCost: 4, critChance: 25 });
		expect(s.critical).toEqual([{ element: 'air', min: 15, max: 15, kind: 'damage' }]);
	});

	it('use weapon power and weapon damage %, not spell damage %', () => {
		const s = spellAtLevel(weaponHitSpell(bow)!, 200)!;
		const stats = { agility: 100, weaponPower: 100, weaponDmgPct: 10, spellDmgPct: 50 };
		// floor(10 * (100 + 100 + 100) / 100) = 30, then × 1.10 = 33
		expect(spellDamage(s, stats, { range: 'ranged', fixedCrit: 0 }).normal.min).toBe(33);
	});

	it('count in the combo only while the weapon is imposed', () => {
		const query = { ...defaultQuery(), combo: [{ spellId: weaponHitId(500), casts: 2 }] };
		expect(resolveCombo(data, query)).toBeUndefined();
		const combo = resolveCombo(data, { ...query, lockedItems: [500] })!;
		expect(combo).toHaveLength(1);
		expect(combo[0]).toMatchObject({ casts: 2, spell: { itemId: 500 } });
	});

	it('elemental forgemagie turns neutral damage and steal lines into the element, at 100 %', () => {
		const s = spellAtLevel(weaponHitSpell(sword, 'fire')!, 200)!;
		expect(s.fm).toBe('fire');
		expect(s.normal).toEqual([
			{ element: 'fire', min: 20, max: 30, kind: 'damage' },
			{ element: 'fire', min: 5, max: 5, kind: 'steal' }
		]);
		expect(s.critical[0]).toEqual({ element: 'fire', min: 25, max: 35, kind: 'damage' });
		// Intelligence and fire damage now count for the hit
		const stats = { intelligence: 100, fireDamage: 10 };
		expect(spellDamage(s, stats, { range: 'melee', fixedCrit: 0 }).normal.min).toBe(
			Math.floor((20 * 200) / 100 + 10) + Math.floor((5 * 200) / 100 + 10)
		);
		// a hit with no neutral damage has nothing to change
		expect(weaponHitSpell(bow, 'fire')!.fm).toBeUndefined();
	});

	it('keeps the forgemagie element in the combo and in links', () => {
		const q = sanitizeQuery({
			...defaultQuery(),
			lockedItems: [501],
			combo: [
				{ spellId: weaponHitId(501), casts: 1, fm: 'water' },
				{ spellId: 12, casts: 1, fm: 'water' },
				{ spellId: weaponHitId(500), casts: 1, fm: 'neutral' as never }
			]
		});
		expect(q.combo!.map((e) => e.fm)).toEqual(['water', undefined, undefined]);
		const combo = resolveCombo({ ...data, items: [bow, sword] } as GameData, q)!;
		expect(combo[0].spell.normal[0].element).toBe('water');
	});
});

describe('a range per spell', () => {
	it('is kept when another spell takes the best element', () => {
		const q = benchmarkQuery('hupper', {
			range: 'ranged',
			combo: [
				{ spellId: 13708, casts: 1, range: 'melee' }, // Onde Céleste
				{ spellId: 13724, casts: 1 } // Surcharge Runique, best element
			]
		});
		expect(resolveCombo(gameData(), q)!.map((e) => e.range)).toEqual(['melee', 'ranged']);
	});
});
