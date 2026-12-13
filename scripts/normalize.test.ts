import { describe, expect, it } from 'vitest';
import { isGameMasterItem, normalizeItem, normalizeSet, normalizeSpell, spellDamageLines, withSubSpells, type RawItem } from './normalize';

// Trimmed copy of the DofusDB document for "Anneau du Comte Harebourg" (id 14077).
const harebourgRing: RawItem = {
	id: 14077,
	name: { fr: 'Anneau du Comte Harebourg', en: "Count Harebourg's Ring" },
	level: 200,
	typeId: 9,
	itemSetId: 270,
	criterions: '',
	iconId: 9270,
	effects: [
		{ from: 301, to: 350, characteristic: 11, effectId: 125 },
		{ from: 31, to: 50, characteristic: 10, effectId: 118 },
		{ from: 31, to: 50, characteristic: 12, effectId: 124 },
		{ from: 5, to: 7, characteristic: 18, effectId: 115 },
		{ from: 11, to: 15, characteristic: 92, effectId: 430 },
		{ from: 11, to: 15, characteristic: 88, effectId: 422 },
		{ from: -401, to: -500, characteristic: 44, effectId: 175 },
		{ from: 16, to: 25, characteristic: 87, effectId: 420 }
	]
};

const ops = new Map([
	[175, '-'],
	[157, '-'],
	[125, '+']
]);

describe('normalizeItem', () => {
	it('maps characteristics, ranges and maluses', () => {
		const it = normalizeItem(harebourgRing, new Map([[9, 3]]), new Map([[270, 'Panoplie du Comte Harebourg']]), ops)!;
		expect(it.slot).toBe('ring');
		expect(it.setId).toBe(270);
		expect(it.noDracorune).toBeUndefined();
		expect(it.criteria).toBeUndefined();
		expect(it.lines).toContainEqual({ stat: 'vitality', min: 301, max: 350 });
		expect(it.lines).toContainEqual({ stat: 'neutralDamage', min: 11, max: 15 });
		expect(it.lines).toContainEqual({ stat: 'initiative', min: -500, max: -401 });
		expect(it.lines).toContainEqual({ stat: 'critRes', min: 16, max: 25 });
	});

	it('signs maluses stored as positive numbers', () => {
		const raw: RawItem = { ...harebourgRing, effects: [{ from: 50, to: 0, characteristic: 10, effectId: 157 }] };
		const it = normalizeItem(raw, new Map([[9, 3]]), new Map(), ops)!;
		expect(it.lines).toEqual([{ stat: 'strength', min: -50, max: -50 }]);
	});

	it('flags Volkorne / Boréale / Nocturlabe items and skips non-equipment', () => {
		const it = normalizeItem(harebourgRing, new Map([[9, 3]]), new Map([[270, 'Panoplie Boréale']]), ops)!;
		expect(it.noDracorune).toBe(true);
		expect(normalizeItem({ ...harebourgRing, typeId: 999 }, new Map([[9, 3]]), new Map(), ops)).toBeNull();
	});
});

describe('normalizeSet', () => {
	it('keeps per-threshold bonuses and pads to the item count', () => {
		const s = normalizeSet(
			{
				id: 270,
				name: { fr: 'Panoplie du Comte Harebourg' },
				items: [14076, 14077, 14078],
				effects: [[], [{ from: 300, characteristic: 11, effectId: 125 }, { from: 1, characteristic: 19, effectId: 117 }]]
			},
			ops
		)!;
		// effects[0] is for 1 item, effects[1] for 2 items: no bonus with a single item
		expect(s.bonuses).toHaveLength(4);
		expect(s.bonuses[1]).toEqual({});
		expect(s.bonuses[2]).toEqual({ vitality: 300, range: 1 });
		expect(s.bonuses[3]).toEqual({ vitality: 300, range: 1 });
	});

	it('accepts item documents instead of ids (DofusDB format)', () => {
		const s = normalizeSet(
			{ id: 1, name: { fr: 'Panoplie' }, items: [{ id: 2411 }, { id: 2414 }], effects: [[], []] },
			ops
		)!;
		expect(s.items).toEqual([2411, 2414]);
	});
});

describe('spells', () => {
	it('extracts immediate enemy damage lines (Torrent Arcanique grade)', () => {
		const lines = spellDamageLines([
			{ effectId: 98, diceNum: 2, diceSide: 0, targetMask: 'A', triggers: 'I' },
			{ effectId: 97, diceNum: 2, diceSide: 0, targetMask: 'A', triggers: 'I' },
			{ effectId: 99, diceNum: 2, diceSide: 0, targetMask: 'A', triggers: 'I' },
			{ effectId: 96, diceNum: 2, diceSide: 0, targetMask: 'A', triggers: 'I' },
			{ effectId: 406, diceNum: 0, diceSide: 0, targetMask: 'C', triggers: 'I' }
		]);
		expect(lines.map((l) => l.element)).toEqual(['air', 'earth', 'fire', 'water']);
		expect(lines[0]).toMatchObject({ min: 2, max: 2 });
	});

	it('skips ally-only lines and keeps damage over time as poison lines', () => {
		expect(
			spellDamageLines([
				{ effectId: 98, diceNum: 25, diceSide: 28, targetMask: 'a,A', triggers: 'I' },
				{ effectId: 99, diceNum: 10, diceSide: 12, targetMask: 'a', triggers: 'I' },
				{ effectId: 99, diceNum: 10, diceSide: 12, targetMask: 'A', triggers: 'TB', duration: 2 },
				{ effectId: 96, diceNum: 5, diceSide: 0, targetMask: 'A', triggers: 'TB', duration: -1 }
			])
		).toEqual([
			{ element: 'air', min: 25, max: 28, kind: 'damage' },
			{ element: 'fire', min: 10, max: 12, kind: 'poison', turns: 2 }
		]);
	});

	it('reads best/worst element damage and start/end of turn damage', () => {
		expect(
			spellDamageLines([
				{ effectId: 2822, diceNum: 30, diceSide: 34, targetMask: 'A', triggers: 'I' },
				{ effectId: 2832, diceNum: 10, diceSide: 0, targetMask: 'A', triggers: 'I' },
				{ effectId: 97, diceNum: 15, diceSide: 18, targetMask: 'A', triggers: 'TE' }
			])
		).toEqual([
			{ element: 'neutral', min: 30, max: 34, kind: 'damage', pick: 'best' },
			{ element: 'neutral', min: 10, max: 10, kind: 'damage', pick: 'worst' },
			{ element: 'earth', min: 15, max: 18, kind: 'poison', turns: 1 }
		]);
	});

	it('adds the damage of sub-spells cast right away on enemies', () => {
		const sub = (id: number, grade: number) =>
			id === 500 && grade === 2 ? [{ effectId: 99, diceNum: 20, diceSide: 22, targetMask: 'A', triggers: 'I' }] : undefined;
		const effects = withSubSpells(
			[
				{ effectId: 1160, diceNum: 500, diceSide: 2, targetMask: 'A', triggers: 'I' },
				{ effectId: 1160, diceNum: 500, diceSide: 2, targetMask: 'A', triggers: 'CC' }
			],
			sub
		);
		expect(spellDamageLines(effects)).toEqual([{ element: 'fire', min: 20, max: 22, kind: 'damage' }]);
	});

	it('keeps grades ordered and drops non-damage spells', () => {
		const sd = normalizeSpell({ id: 13669, name: { fr: 'Éther' } }, 17, [
			{ id: 2, spellId: 13669, grade: 2, minPlayerLevel: 66, apCost: 3, criticalHitProbability: 10, effects: [{ effectId: 98, diceNum: 20, diceSide: 22, targetMask: 'a,A' }], criticalEffect: [] },
			{ id: 1, spellId: 13669, grade: 1, minPlayerLevel: 1, apCost: 3, criticalHitProbability: 10, effects: [{ effectId: 98, diceNum: 15, diceSide: 17, targetMask: 'a,A' }], criticalEffect: [] }
		])!;
		expect(sd.grades.map((g) => g.level)).toEqual([1, 66]);
		expect(normalizeSpell({ id: 1, name: { fr: 'Soin' } }, 7, [])).toBeNull();
	});
});

describe('game-master items', () => {
	it('drops admin-only items and keeps event items with an admin fallback', () => {
		expect(isGameMasterItem({ name: { en: "Gore Master's Ring (Gms Only)" }, criterions: 'PX=3|PX=5' })).toBe(true);
		expect(isGameMasterItem({ name: { en: 'Animagi (GM)' } })).toBe(true);
		expect(isGameMasterItem({ name: { en: 'Seal' }, criterions: 'PX=3|PX=5|PX=2' })).toBe(true);
		expect(isGameMasterItem({ name: { en: 'Hat' }, criterions: '(Sc=994&SG=03&Sd<9)|PX=A' })).toBe(false);
		expect(isGameMasterItem({ name: { en: 'Jiva Necklace' }, criterions: 'PN~Silaisie&BI=1' })).toBe(true);
		expect(isGameMasterItem({ name: { en: 'Ankarton Gelano' }, criterions: 'OS=505' })).toBe(true);
		expect(isGameMasterItem({ name: { en: 'Gelano' }, criterions: 'CA>200' })).toBe(false);
	});
});
