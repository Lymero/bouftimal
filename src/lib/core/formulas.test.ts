import { describe, expect, it } from 'vitest';
import { allocationCost, derivedStats, nakedStats, statPoints, valueForPoints } from './character';
import { checkDnf, parseCriteria, setBonusCount, setBonusLimit, toStatDnf } from './conditions';
import {
	comboDamage,
	comboDamageStats,
	comboLinear,
	critAt,
	elementOf,
	critLevels,
	evalLinear,
	expectedDamageLinear,
	hasRes,
	lineHit,
	resFactors,
	spellDamage
} from './damage';
import { evaluateBuild, shownTotal } from './evaluate';
import { resolveItemStats, rollLine, setBonus } from './items';
import { airSpell, fixtureItems, fixtureSets, multiSpell } from './test-fixtures';
import type { StatVec } from './stats';

describe('best / worst element', () => {
	const line = { element: 'earth' as const, min: 10, max: 10, kind: 'damage' as const, pick: 'best' as const };
	it("uses the build's highest (lowest) characteristic", () => {
		const stats: StatVec = { strength: 100, intelligence: 300, chance: 50, agility: 200, fireDamage: 7 };
		expect(elementOf(line, stats)).toBe('fire');
		expect(elementOf({ ...line, pick: 'worst' }, stats)).toBe('water');
		// fire: floor(10 * (100 + 300) / 100 + 7) = 47
		expect(lineHit(line, 10, stats, false, { range: 'ranged' })).toBe(47);
	});
});

describe('target resistances', () => {
	const line = { element: 'fire' as const, min: 30, max: 30, kind: 'damage' as const };
	const stats: StatVec = { intelligence: 400, damage: 50, critDamage: 40, spellDmgPct: 10, rangedDmgPct: 20 };
	// before resistances: floor(30 * 5 + 50) = 200, * 1.1 = 220, * 1.2 = 264 (crit: 240 -> 264 -> 316)
	it('takes fixed resistances off first, then the % ones', () => {
		expect(lineHit(line, 30, stats, false, { range: 'ranged' })).toBe(264);
		const res = { pct: { fire: 25 }, fixed: { fire: 24 } };
		// (264 - 24) * 0.75 = 180
		expect(lineHit(line, 30, stats, false, { range: 'ranged', res })).toBe(180);
		// another element's resistances do nothing
		expect(lineHit(line, 30, stats, false, { range: 'ranged', res: { pct: { air: 50 } } })).toBe(264);
		// a weakness adds damage, 100 % leaves none, more fixed resistance than damage leaves 0
		expect(lineHit(line, 30, stats, false, { range: 'ranged', res: { pct: { fire: -50 } } })).toBe(396);
		expect(lineHit(line, 30, stats, false, { range: 'ranged', res: { pct: { fire: 100 } } })).toBe(0);
		expect(lineHit(line, 30, stats, false, { range: 'ranged', res: { fixed: { fire: 999 } } })).toBe(0);
	});
	it('applies Rés. critiques on crits only, and the resistance of the range', () => {
		const res = { crit: 16, melee: 50, ranged: 25 };
		// 264 * 0.75 = 198
		expect(lineHit(line, 30, stats, false, { range: 'ranged', res })).toBe(198);
		// crit: 316 * 0.75 = 237 - 16 = 221
		expect(lineHit(line, 30, stats, true, { range: 'ranged', res })).toBe(221);
		// melee: floor(200 * 1.1) = 220, no % mêlée, * 0.5 = 110
		expect(lineHit(line, 30, stats, false, { range: 'melee', res })).toBe(110);
	});
	it('reduces poisons and life-based lines by the element only', () => {
		const poison = { element: 'fire' as const, min: 20, max: 20, kind: 'poison' as const, turns: 2 };
		// tick floor(20 * 5) + 50 = 150, × 1.1 = 165, floor((165 - 10) * 0.5) = 77, twice
		const res = { pct: { fire: 50 }, fixed: { fire: 10 }, ranged: 50 };
		expect(lineHit(poison, 20, stats, false, { range: 'ranged', res })).toBe(154);
		const hp = { element: 'fire' as const, min: 10, max: 10, kind: 'hp' as const };
		// 10 % of 1050 = 105, (105 - 10) * 0.5 = 47
		expect(lineHit(hp, 10, {}, false, { range: 'ranged', res })).toBe(47);
	});
	it('stay linear for the solver: % as a factor, fixed ones after the multipliers', () => {
		const sp = {
			...airSpell,
			normal: [{ ...line, element: 'air' as const }],
			critical: [{ ...line, element: 'air' as const, min: 36, max: 36 }]
		};
		const st: StatVec = { agility: 400, damage: 50, critDamage: 40 };
		const res = { pct: { air: 20 }, fixed: { air: 10 }, crit: 5, ranged: 10 };
		const f = resFactors(res, 'ranged');
		const c = 0.4;
		const e = expectedDamageLinear(sp, c, f);
		const exact = spellDamage(sp, st, { range: 'ranged', res, fixedCrit: c }).expected;
		// one floor per step at most
		expect(Math.abs(evalLinear(e, st) + (e.post ?? 0) - exact)).toBeLessThan(3);
		expect(e.post).toBeCloseTo(-(0.8 * 10 + 0.4 * 0.8 * 5));
		expect(hasRes(res)).toBe(true);
		expect(hasRes({ pct: { air: 0 } })).toBe(false);
		expect(resFactors(undefined, 'melee').factor.fire).toBe(1);
	});
});

describe('life-based damage', () => {
	it('is a % of base life + Vitalité, with no other bonus', () => {
		const line = { element: 'neutral' as const, min: 15, max: 15, kind: 'hp' as const };
		const stats: StatVec = { vitality: 2950, strength: 500, damage: 100 };
		// 15 % of (1050 + 2950) = 600
		expect(lineHit(line, 15, stats, false, { range: 'ranged', level: 200 })).toBe(600);
		const sp = { ...airSpell, critChance: 0, normal: [line], critical: [] };
		expect(evalLinear(expectedDamageLinear(sp, 0), stats)).toBeCloseTo(600);
		expect(comboDamageStats([{ spell: sp, casts: 1 }], 'ranged')).toContain('vitality');
	});
});

describe('poisons', () => {
	const poison = {
		...airSpell,
		critChance: 0,
		normal: [{ element: 'air' as const, min: 20, max: 20, kind: 'poison' as const, turns: 3 }],
		critical: []
	};
	const stats: StatVec = { agility: 100, power: 50, damage: 30, airDamage: 20, spellDmgPct: 15, critDamage: 40 };
	it('take characteristic, Puissance, fixed damage and spell % on every tick, crit damage on a crit, no range %', () => {
		// tick = floor(20 * (100 + 100 + 50) / 100) + 30 + 20 = 100, × 1.15 = 115, over 3 turns
		const more = { ...stats, rangedDmgPct: 30, meleeDmgPct: 30 };
		expect(spellDamage(poison, more, { range: 'ranged' }).expected).toBe(345);
		// crit: 100 + 40 = 140, × 1.15 = 161
		expect(lineHit(poison.normal[0], 20, more, true, { range: 'melee' })).toBe(483);
		// Rés. critiques on the crit, no Rés. distance: 161 - 11 = 150
		expect(lineHit(poison.normal[0], 20, more, true, { range: 'ranged', res: { crit: 11, ranged: 50 } })).toBe(450);
		// before the % multipliers
		expect(evalLinear(expectedDamageLinear(poison, 0, undefined, 'poison'), stats)).toBeCloseTo(300);
		expect(expectedDamageLinear(poison, 0, undefined, 'flat').coef).toEqual({});
		expect(evalLinear(expectedDamageLinear(poison, 0), stats)).toBeCloseTo(300);
		const st = comboDamageStats([{ spell: poison, casts: 1 }], 'ranged');
		expect(st).toContain('agility');
		expect(st).toContain('airDamage');
	});
	it('marked noFixed take no fixed damage, but spell % (Chardons Ardents)', () => {
		const sp = { ...poison, normal: [{ ...poison.normal[0], noFixed: true as const }] };
		// 50 × 1.15 = 57.5 -> 57, over 3 turns
		expect(spellDamage(sp, stats, { range: 'ranged' }).expected).toBe(171);
		expect(evalLinear(expectedDamageLinear(sp, 0), stats)).toBeCloseTo(150);
		expect(comboDamageStats([{ spell: sp, casts: 1 }], 'ranged')).not.toContain('airDamage');
	});
});

describe('spells that cannot crit', () => {
	const noCrit = { ...airSpell, critChance: 0 };
	const noCritLine = { ...airSpell, critical: [] };
	it('never use crit chance, crit damage or the crit modes', () => {
		const stats: StatVec = { crit: 50, critDamage: 100, agility: 100 };
		for (const sp of [noCrit, noCritLine]) {
			const r = spellDamage(sp, stats, { range: 'ranged' });
			expect(r.critChance).toBe(0);
			expect(r.expected).toBe(r.normal.avg);
			expect(critAt(sp, { critMin: 0, fixed: 1 })).toBe(0);
			const stat = comboDamageStats([{ spell: sp, casts: 1 }], 'ranged');
			expect(stat).not.toContain('crit');
			expect(stat).not.toContain('critDamage');
		}
	});
});

describe('crit modes', () => {
	const critting = { ...airSpell, critChance: 10 };
	it('drop Critique when the mode fixes the crit chance, and crit damage when crits are ignored', () => {
		const combo = [{ spell: critting, casts: 1 }];
		expect(comboDamageStats(combo, 'ranged')).toEqual(expect.arrayContaining(['crit', 'critDamage']));
		expect(comboDamageStats(combo, 'ranged', 1)).not.toContain('crit');
		expect(comboDamageStats(combo, 'ranged', 1)).toContain('critDamage');
		expect(comboDamageStats(combo, 'ranged', 0)).not.toContain('crit');
		expect(comboDamageStats(combo, 'ranged', 0)).not.toContain('critDamage');
	});
});

describe('best element lines', () => {
	it('count only the element they resolve to once the stats are known', () => {
		const best = { ...airSpell, normal: [{ element: 'air' as const, min: 10, max: 10, kind: 'damage' as const, pick: 'best' as const }] };
		const combo = [{ spell: best, casts: 1 }];
		expect(comboDamageStats(combo, 'ranged')).toEqual(expect.arrayContaining(['strength', 'intelligence', 'chance', 'agility']));
		const st = comboDamageStats(combo, 'ranged', undefined, { agility: 900, strength: 100 });
		expect(st).toContain('agility');
		expect(st).toContain('airDamage');
		expect(st).not.toContain('strength');
		expect(st).not.toContain('fireDamage');
	});
});

describe('damage formula', () => {
	const line = { element: 'air' as const, min: 20, max: 24, kind: 'damage' as const };

	it('base x (100 + carac + puissance) / 100 + dommages + dommages élément', () => {
		const stats: StatVec = { agility: 900, power: 100, damage: 20, airDamage: 30 };
		// 20 * 1100 / 100 = 220, + 50 flat
		expect(lineHit(line, 20, stats, false, { range: 'ranged' })).toBe(270);
	});

	it('adds Dommages critiques only on crit', () => {
		const stats: StatVec = { agility: 900, power: 100, damage: 20, airDamage: 30, critDamage: 40 };
		expect(lineHit(line, 20, stats, false, { range: 'ranged' })).toBe(270);
		expect(lineHit(line, 20, stats, true, { range: 'ranged' })).toBe(310);
	});

	it('uses the right characteristic per element (Force for neutral and earth)', () => {
		const stats: StatVec = { strength: 100, agility: 500 };
		expect(lineHit({ ...line, element: 'neutral' }, 10, stats, false, { range: 'ranged' })).toBe(20);
		expect(lineHit({ ...line, element: 'earth' }, 10, stats, false, { range: 'ranged' })).toBe(20);
		expect(lineHit({ ...line, element: 'air' }, 10, stats, false, { range: 'ranged' })).toBe(60);
	});

	it('applies % sorts and % distance/mêlée as multipliers', () => {
		const stats: StatVec = { agility: 100, spellDmgPct: 10, rangedDmgPct: 20, meleeDmgPct: 50 };
		// 20 * 200 / 100 = 40 -> *1.1 = 44 -> *1.2 = 52.8 -> 52
		expect(lineHit(line, 20, stats, false, { range: 'ranged' })).toBe(52);
		// 44 * 1.5 = 66
		expect(lineHit(line, 20, stats, false, { range: 'melee' })).toBe(66);
	});

	it('floors negative scaling at zero', () => {
		expect(lineHit(line, 20, { agility: -300 }, false, { range: 'ranged' })).toBe(0);
	});

	it('expected damage mixes normal and crit with capped crit chance', () => {
		const stats: StatVec = { agility: 100, crit: 95 };
		const r = spellDamage(airSpell, stats, { range: 'ranged' });
		expect(r.critChance).toBe(1);
		expect(r.expected).toBe(r.critical.avg);
		const r2 = spellDamage(airSpell, { agility: 100, crit: 35 }, { range: 'ranged' });
		expect(r2.critChance).toBeCloseTo(0.5);
		expect(r2.expected).toBeCloseTo((r2.normal.avg + r2.critical.avg) / 2);
	});

	it('the linear model matches the exact formula when nothing is floored', () => {
		const stats: StatVec = { agility: 900, power: 100, damage: 20, airDamage: 30, critDamage: 40, crit: 35 };
		const exact = spellDamage(airSpell, stats, { range: 'ranged' });
		const lin = evalLinear(expectedDamageLinear(airSpell, exact.critChance), stats);
		expect(lin).toBeCloseTo(exact.expected, 6);
	});

	it('multi-element spells sum every element line', () => {
		const stats: StatVec = { agility: 100, strength: 200, intelligence: 300, chance: 400, damage: 5 };
		const r = spellDamage(multiSpell, stats, { range: 'ranged' });
		// 10*2 + 10*3 + 10*4 + 10*5 + 4*5 = 160
		expect(r.normal.avg).toBe(160);
		expect(evalLinear(expectedDamageLinear(multiSpell, 0), stats)).toBe(160);
	});
});

describe('characteristic points', () => {
	it('costs 1/2/3/4 points per 100 for elemental characteristics', () => {
		expect(allocationCost('agility', 100)).toBe(100);
		expect(allocationCost('agility', 200)).toBe(300);
		expect(allocationCost('agility', 300)).toBe(600);
		expect(allocationCost('agility', 398)).toBe(992);
		expect(allocationCost('vitality', 995)).toBe(995);
		expect(allocationCost('wisdom', 100)).toBe(300);
	});
	it('inverts the cost', () => {
		expect(statPoints(200)).toBe(995);
		expect(valueForPoints('agility', 995)).toBe(398);
		expect(valueForPoints('vitality', 995)).toBe(995);
		expect(valueForPoints('wisdom', 995)).toBe(331);
	});
	it('naked character', () => {
		expect(nakedStats(200, true)).toMatchObject({ ap: 7, mp: 3, agility: 100, vitality: 100 });
		expect(nakedStats(50, false).ap).toBe(6);
	});
});

describe('conditions', () => {
	const ctx = { level: 200, breedId: 8 };
	it('parses AND/OR with stat atoms', () => {
		const d = toStatDnf(parseCriteria('CA>100&CP<12'), ctx)!;
		expect(d).toHaveLength(1);
		expect(d[0].map((a) => [a.stat, a.op, a.value])).toEqual([
			['agility', '>', 100],
			['ap', '<', 12]
		]);
	});
	it('evaluates class and level atoms', () => {
		expect(toStatDnf(parseCriteria('PG=8'), ctx)).toBeNull();
		expect(toStatDnf(parseCriteria('PG=9'), ctx)).toEqual([]);
		expect(toStatDnf(parseCriteria('(PG=9|PG=8)&CS>50'), ctx)).toHaveLength(1);
		expect(toStatDnf(parseCriteria('PL>250'), ctx)).toEqual([]);
	});
	it('ignores unknown atoms', () => {
		expect(toStatDnf(parseCriteria('Qa=1234'), ctx)).toBeNull();
	});
	it('distinguishes base (lowercase) from total characteristics', () => {
		const d = toStatDnf(parseCriteria('Ca>100'), ctx)!;
		expect(d[0][0].base).toBe(true);
		expect(checkDnf(d, (s, base) => (base ? 50 : 500))).toBe(false);
	});
});

describe('items and sets', () => {
	it('rolls favourable values in max mode, incl. maluses', () => {
		expect(rollLine({ stat: 'initiative', min: -401, max: -500 }, 'max')).toBe(-401);
		expect(rollLine({ stat: 'vitality', min: 301, max: 350 }, 'max')).toBe(350);
		expect(rollLine({ stat: 'vitality', min: 301, max: 350 }, 'min')).toBe(301);
		expect(rollLine({ stat: 'vitality', min: 301, max: 350 }, 'avg')).toBe(325);
	});

	it('set bonuses are per threshold, not cumulative', () => {
		const s = fixtureSets[0];
		expect(setBonus(s, 1)).toEqual({});
		expect(setBonus(s, 2)).toEqual({ ap: 1, strength: 30 });
		expect(setBonus(s, 3)).toEqual({ ap: 1, mp: 1, strength: 60, airDamage: 10 });
	});

	it('evaluates totals with set bonuses and conditions', () => {
		const pick = (id: number) => {
			const it = fixtureItems.find((i) => i.id === id)!;
			return { item: it, key: String(id), stats: resolveItemStats(it, 'max') };
		};
		const ev = evaluateBuild(
			[pick(2), pick(12), pick(21), pick(30)],
			new Map(fixtureSets.map((s) => [s.id, s])),
			{ level: 200, breedId: 17, scrolls: true, allocation: { agility: 0 }, autoAllocate: false },
			{},
			[{ stat: 'ap', op: '>=', value: 9 }],
			undefined,
			'ranged'
		);
		// 7 base + 1 (dofus 30) + 1 (set 3 items)
		expect(ev.total.ap).toBe(9);
		expect(ev.total.mp).toBe(3 + 1 + 1 + 1);
		expect(ev.total.strength).toBe(100 + 100 + 60 + 60);
		// Dofus 30 needs CA>150: 100 (scroll) + 40 (boots) = 140 -> unmet
		expect(ev.unmetConditions).toEqual([30]);
		expect(ev.targets[0].met).toBe(true);
	});

	it("shows Vitalité with the character's own life", () => {
		const character = { level: 150, breedId: 17, scrolls: true, allocation: { vitality: 200 }, autoAllocate: false };
		const ev = evaluateBuild(
			[],
			new Map(),
			character,
			character.allocation,
			[{ stat: 'vitality', op: '>=', value: 1100 }],
			undefined,
			'ranged'
		);
		expect(ev.total.vitality).toBe(300); // the characteristic: scroll + points
		expect(shownTotal(ev, 'vitality')).toBe(55 + 5 * 149 + 300);
		expect(ev.targets[0].actual).toBe(1100);
		expect(ev.targets[0].met).toBe(true);
	});
});

describe('crit levels', () => {
	const combo = [{ spell: airSpell, casts: 1 }]; // base crit 15 %
	it('tries a grid of Critique thresholds', () => {
		expect(critLevels(combo, 'expected').map((l) => l.critMin)).toEqual([0, 10, 35, 60, 85]);
	});
	it('uses a Critique target as the floor of the assumed crit chance', () => {
		const levels = critLevels(combo, 'expected', 50);
		expect(levels).toEqual([{ critMin: 0, assumed: 50 }, { critMin: 60 }, { critMin: 85 }]);
		expect(critAt(airSpell, levels[0])).toBeCloseTo(0.65, 9);
		// 15 + 85 >= 100: one level is enough
		expect(critLevels(combo, 'expected', 85)).toEqual([{ critMin: 0, assumed: 85 }]);
	});
});

describe('set-bonus condition (pk)', () => {
	it('reads "Bonus de panoplies < 2" as at most 1 set bonus, and keeps it out of the stat DNF', () => {
		expect(setBonusLimit(parseCriteria('pk<2'))).toBe(1);
		expect(setBonusLimit(parseCriteria('pk<2&CA>100'))).toBe(1);
		expect(setBonusLimit(parseCriteria('pk<2|CA>100'))).toBeUndefined();
		expect(setBonusLimit(parseCriteria('PK>49999'))).toBeUndefined();
		expect(toStatDnf(parseCriteria('pk<2'), { level: 200, breedId: 1 })).toBeNull();
	});
	it('counts n - 1 bonuses per set', () => {
		expect(setBonusCount([1, 1, 1])).toBe(0);
		expect(setBonusCount([2])).toBe(1);
		expect(setBonusCount([3])).toBe(2);
		expect(setBonusCount([2, 2])).toBe(2);
	});
});

describe('stats from characteristics', () => {
	it('match DofusBook: 460 Agilité -> 46 Tacle/Fuite, 150 Sagesse -> 15 Esquive/Retrait, 100 Force -> 500 Pods', () => {
		const d = derivedStats({ agility: 460, wisdom: 150, strength: 100, chance: 105, intelligence: 10 });
		expect(d.lock).toBe(46);
		expect(d.dodge).toBe(46);
		expect(d.apParry).toBe(15);
		expect(d.mpReduction).toBe(15);
		expect(d.prospecting).toBe(10);
		expect(d.pods).toBe(500);
		expect(d.initiative).toBe(460 + 100 + 105 + 10);
	});
});

describe('spells cast at range and in melee in one combo', () => {
	const stats: StatVec = { agility: 100, rangedDmgPct: 20, meleeDmgPct: 50 };
	const res = { ranged: 10, melee: 30 };
	it('takes each spell with its own range: its % damage and the target % resistance of that range', () => {
		const at = (range: 'ranged' | 'melee') => spellDamage(airSpell, stats, { range, res }).expected;
		const d = comboDamage(
			[
				{ spell: airSpell, casts: 2 },
				{ spell: airSpell, casts: 1, range: 'melee' }
			],
			stats,
			{ range: 'ranged', res }
		);
		expect(d.spells.map((s) => s.range)).toEqual(['ranged', 'melee']);
		expect(d.expected).toBeCloseTo(2 * at('ranged') + at('melee'), 9);
		expect(at('melee')).not.toBeCloseTo(at('ranged'), 3);
	});
	it('splits the linear form by range (each with its target resistance)', () => {
		const lvl = { critMin: 0 };
		const mixed = comboLinear([{ spell: airSpell, casts: 1, range: 'melee' }], lvl, res, 'ranged');
		const melee = comboLinear([{ spell: airSpell, casts: 1 }], lvl, res, 'melee');
		expect(mixed).toEqual(melee);
		expect(comboDamageStats([{ spell: airSpell, casts: 1, range: 'melee' }], 'ranged')).toContain('meleeDmgPct');
	});
});
