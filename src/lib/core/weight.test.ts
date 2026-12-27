/** The game's limit on exos and overs: a line weighs 101 at most. */
import { describe, expect, it } from 'vitest';
import { dracoruneVariants } from './dracorune';
import { exoEligible } from './exo';
import { plainVariant } from './passives';
import { sanitizeQuery } from './query';
import { STAT_KEYS, type StatKey } from './stats';
import { item } from './test-fixtures';
import type { ItemVariant, RollMode } from './types';
import { withPct } from './pctOver';
import { addedLines, lineRoom, maxLine, withinLimit } from './weight';

const hat = (lines: Array<[StatKey, number, number?]>, rollMode: RollMode = 'max') =>
	plainVariant(
		item(
			1,
			'hat',
			lines.map(([stat, min, max = min]) => ({ stat, min, max }))
		),
		{ rollMode }
	);
const withExo = (v: ItemVariant, stat: StatKey, value: number): ItemVariant => ({
	...v,
	exo: { stat, value },
	stats: { ...v.stats, [stat]: (v.stats[stat] ?? 0) + value }
});

describe("the game's limit on a line", () => {
	it('is 101 divided by the weight of a point', () => {
		const max = (['vitality', 'strength', 'wisdom', 'power', 'damage', 'fireDamage', 'crit', 'heals', 'initiative', 'pods'] as const).map(
			maxLine
		);
		expect(max).toEqual([505, 101, 33, 50, 5, 20, 10, 10, 1010, 404]);
		expect((['ap', 'mp', 'range', 'summons', 'lock', 'apParry', 'fireRes', 'fireResPct', 'spellDmgPct'] as const).map(maxLine)).toEqual([
			1, 1, 1, 3, 25, 14, 50, 16, 6
		]);
		for (const k of STAT_KEYS) expect(maxLine(k)).toBeGreaterThanOrEqual(1);
	});

	it('counts what the line already has', () => {
		const v = hat([['crit', 7]]);
		expect(lineRoom(v, 'crit')).toBe(3);
		expect(exoEligible(v, { stat: 'crit', value: 3 })).toBe(true);
		expect(exoEligible(v, { stat: 'crit', value: 4 })).toBe(false);
		expect(lineRoom(withExo(v, 'crit', 3), 'crit')).toBe(3);
		expect([3, 4].map((n) => withinLimit(withExo(v, 'crit', n)))).toEqual([true, false]);
	});

	it('is the natural maximum when that weighs more already', () => {
		expect(lineRoom(hat([['strength', 100, 120]]), 'strength')).toBe(0);
		expect(lineRoom(hat([['strength', 100, 120]], 'min'), 'strength')).toBe(20);
	});

	it('counts the line a Dracorune moved', () => {
		const v = hat([['strength', 90]]);
		const moved = dracoruneVariants(v.item, v.stats).find((x) => (x.stats.agility ?? 0) === 90)!;
		expect(exoEligible(v, { stat: 'agility', value: 20 })).toBe(true);
		expect(exoEligible(moved, { stat: 'agility', value: 20 })).toBe(false);
		expect(exoEligible(moved, { stat: 'agility', value: 11 })).toBe(true);
	});

	it('calls a new line an exo, and a raised one an over', () => {
		const v = hat([['spellDmgPct', 1]]);
		expect(addedLines(v)).toEqual([]);
		expect(addedLines(withPct(v, { spellDmgPct: 1, rangedDmgPct: 1 }))).toEqual([
			{ stat: 'spellDmgPct', value: 1, kind: 'over' },
			{ stat: 'rangedDmgPct', value: 1, kind: 'exo' }
		]);
		expect(addedLines(withExo(v, 'ap', 1))).toEqual([{ stat: 'ap', value: 1, kind: 'exo' }]);
		expect(addedLines(withExo(hat([['crit', 3]]), 'crit', 4))).toEqual([{ stat: 'crit', value: 4, kind: 'over' }]);
	});

	it('caps the values of the form and of links; a penalty has no limit', () => {
		const q = sanitizeQuery({
			exos: [
				{ stat: 'crit', value: 30, count: 1 },
				{ stat: 'vitality', value: 200, count: 1 },
				{ stat: 'power', value: -80, count: 1 }
			]
		});
		expect(q.exos!.map((e) => e.value)).toEqual([10, 200, -80]);
	});
});
