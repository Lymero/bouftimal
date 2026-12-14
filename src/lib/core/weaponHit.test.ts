import { describe, expect, it } from 'vitest';
import { spellDamage } from './damage';
import { resolveCombo } from './prepare';
import { defaultQuery } from './query';
import { spellAtLevel, weaponHitId, weaponHitSpell } from './spells';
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
});
