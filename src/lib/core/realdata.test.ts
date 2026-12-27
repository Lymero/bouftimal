/**
 * Regression tests on the real game data (static/data/game.json): spell damage worked out by
 * hand, Dracorunes and exos on real items, and the exact evaluation of the best builds known for
 * the benchmark queries (scores pinned).
 *
 * Damage pins are worked by hand from the formula in damage.ts; build pins come from the
 * benchmark runs. If a change moves one on purpose (a formula fix, a data refresh), check the
 * new value and update the pin, with `npx vitest run -u` for the inline snapshots.
 */
import { describe, expect, it } from 'vitest';
import { critChance, elementOf, evalLinear, expectedDamageLinear, resFactors, spellDamage } from './damage';
import { dracoruneVariants } from './dracorune';
import { exoEligible } from './exo';
import { itemClass, resolveItemStats } from './items';
import { prepare, resolveCombo } from './prepare';
import { DEFAULT_SET_LEVEL_GAP, KEEP_LOW_SET_ITEMS, defaultQuery, minSetLevel, sanitizeQuery } from './query';
import { spellAtLevel } from './spells';
import { evaluateVariants } from './swaps';
import { BENCH_POOL, PINNED, RESISTANT_TARGET, benchmarkQuery, gameData, variantFromKey, type PinnedCase } from './test-realdata';
import type { StatKey, StatVec } from './stats';
import { plainVariant } from './passives';
import type { Item, ItemSet, Spell } from './types';

const data = gameData();
const spell = (id: number): Spell => {
	const s = data.spells.find((x) => x.id === id);
	if (!s) throw new Error(`no spell ${id}`);
	return spellAtLevel(s, 200)!;
};
const item = (id: number) => data.items.find((i) => i.id === id)!;
const sets = new Map<number, ItemSet>(data.sets.map((s) => [s.id, s]));

describe('classes of items', () => {
	it('every Dofus slot, shield, pet, mount and weapon item has one (a new DofusDB type must be added to items.ts)', () => {
		const slots = new Set(['dofus', 'shield', 'pet', 'weapon']);
		expect(data.items.filter((i) => slots.has(i.slot) !== (itemClass(i) !== undefined)).map((i) => i.name.fr)).toEqual([]);
		expect(data.items.filter((i) => !!i.prysmaradite !== (itemClass(i) === 'prysmaradite'))).toEqual([]);
		expect([7754, 16333].map((id) => itemClass(item(id)))).toEqual(['dofus', 'trophy']); // Ocre, Remueur
	});
});

describe('real spells, damage worked by hand', () => {
	it('poisons take fixed damage (Arsenic 16-18), except Chardons Ardents (8)', () => {
		const stats: StatVec = { agility: 1000, intelligence: 1000, power: 200, damage: 20, airDamage: 80, fireDamage: 80 };
		// 16 × 13 + 100 = 308, 18 × 13 + 100 = 334
		expect(spellDamage(spell(12907), stats, { range: 'ranged' }).normal).toEqual({ min: 308, max: 334, avg: 321 });
		expect(spellDamage(spell(13517), stats, { range: 'ranged' }).normal.avg).toBe(104);
	});

	it('poisons take % Dommages aux sorts and, on a crit, Dommages critiques, but no % distance (Arsenic, crit 19-22)', () => {
		const stats: StatVec = { agility: 1000, power: 200, damage: 20, airDamage: 80, rangedDmgPct: 30 };
		// floor(308 × 1.2) = 369, floor(334 × 1.2) = 400
		expect(spellDamage(spell(12907), { ...stats, spellDmgPct: 20 }, { range: 'ranged' }).normal).toMatchObject({ min: 369, max: 400 });
		// 19 × 13 + 100 + 100 = 447, 22 × 13 + 200 = 486
		expect(spellDamage(spell(12907), { ...stats, critDamage: 100 }, { range: 'ranged' }).critical).toMatchObject({ min: 447, max: 486 });
	});

	it('Concentration de Chakra (12 per trap, best element) is a life steal: fixed and % damage count', () => {
		const stats: StatVec = { agility: 1000, power: 200, damage: 20, airDamage: 80, spellDmgPct: 10 };
		// 12 × 13 + 100 = 256, × 1.1 = 281.6 -> 281
		expect(spellDamage(spell(12903), stats, { range: 'ranged' }).normal.avg).toBe(281);
	});

	it('Chœur Strident (fire 40-44, crit 48-53, 25 % crit): multipliers, crits, expected damage', () => {
		const s = spell(25861);
		expect([s.apCost, s.critChance, s.normal[0].min, s.normal[0].max, s.critical[0].min, s.critical[0].max]).toEqual([
			5, 25, 40, 44, 48, 53
		]);
		const stats: StatVec = {
			intelligence: 1000,
			power: 200,
			fireDamage: 100,
			damage: 20,
			critDamage: 50,
			spellDmgPct: 10,
			rangedDmgPct: 20,
			crit: 40
		};
		const r = spellDamage(s, stats, { range: 'ranged' });
		// normal 40: floor(40 × 13 + 120) = 640, × 1.1 = 704, × 1.2 = 844.8 -> 844
		// normal 44: floor(44 × 13 + 120) = 692, × 1.1 = 761.2 -> 761, × 1.2 = 913.2 -> 913
		expect(r.normal).toEqual({ min: 844, max: 913, avg: 878.5 });
		// crit 48: 624 + 120 + 50 = 794, × 1.1 = 873.4 -> 873, × 1.2 = 1047.6 -> 1047
		// crit 53: 689 + 170 = 859, × 1.1 = 944.9 -> 944, × 1.2 = 1132.8 -> 1132
		expect(r.critical).toEqual({ min: 1047, max: 1132, avg: 1089.5 });
		// 25 + 40 = 65 % crit: 0.35 × 878.5 + 0.65 × 1089.5
		expect(r.critChance).toBeCloseTo(0.65, 9);
		expect(r.expected).toBeCloseTo(1015.65, 6);
		// melee: % mêlée instead of % distance (none here): 704 / 761 and 873 / 944
		const m = spellDamage(s, stats, { range: 'melee' });
		expect([m.normal.min, m.normal.max, m.critical.min, m.critical.max]).toEqual([704, 761, 873, 944]);
		// Critique past 100 % is capped
		expect(critChance(s, { crit: 90 })).toBe(1);
	});

	it('Chœur Strident against a resistant target: Rés. distance, then fixed (crits: + Rés. critiques), then %', () => {
		const s = spell(25861);
		const stats: StatVec = {
			intelligence: 1000,
			power: 200,
			fireDamage: 100,
			damage: 20,
			critDamage: 50,
			spellDmgPct: 10,
			rangedDmgPct: 20,
			crit: 40
		};
		const r = spellDamage(s, stats, { range: 'ranged', res: RESISTANT_TARGET });
		// RESISTANT_TARGET: 20 % fire, 30 fixed fire, 25 Rés. critiques, 10 % Rés. distance
		// 844 × 0.9 = 759.6 -> 759, (759 - 30) × 0.8 = 583.2 -> 583
		// 913 × 0.9 = 821.7 -> 821, (821 - 30) × 0.8 = 632.8 -> 632
		expect([r.normal.min, r.normal.max]).toEqual([583, 632]);
		// 1047 × 0.9 = 942.3 -> 942, (942 - 30 - 25) × 0.8 = 709.6 -> 709
		// 1132 × 0.9 = 1018.8 -> 1018, (1018 - 55) × 0.8 = 770.4 -> 770
		expect([r.critical.min, r.critical.max]).toEqual([709, 770]);
		expect(r.expected).toBeCloseTo(0.35 * 607.5 + 0.65 * 739.5, 6);
		// melee hits ignore Rés. distance: (844 - 30) × 0.8 = 651.2 -> 651 (no % mêlée here: 704 -> 539)
		const m = spellDamage(s, stats, { range: 'melee', res: RESISTANT_TARGET });
		expect(m.normal.min).toBe(Math.floor((704 - 30) * 0.8));
	});

	it('Onde Céleste (two air lines 12-14, crit 15-17): every line counts, Dommages critiques on each', () => {
		const s = spell(13708);
		const stats: StatVec = { agility: 800, power: 100, damage: 10, airDamage: 40, critDamage: 30, crit: 15 };
		const r = spellDamage(s, stats, { range: 'ranged' });
		// 12 × 10 + 50 = 170 and 14 × 10 + 50 = 190, twice
		expect(r.normal).toEqual({ min: 340, max: 380, avg: 360 });
		// 15 × 10 + 80 = 230 and 17 × 10 + 80 = 250, twice
		expect(r.critical).toEqual({ min: 460, max: 500, avg: 480 });
		// 10 + 15 = 25 %: 0.75 × 360 + 0.25 × 480
		expect(r.expected).toBeCloseTo(390, 9);
	});

	it('Surcharge Runique (10, best element, cannot crit) hits with the highest characteristic', () => {
		const s = spell(13724);
		expect(s.critChance).toBe(0);
		const stats: StatVec = { intelligence: 500, agility: 600, chance: 100, fireDamage: 20, airDamage: 5, crit: 50, critDamage: 99 };
		expect(elementOf(s.normal[0], stats)).toBe('air');
		// air: 10 × 7 + 5 = 75, no crit whatever the Critique
		let r = spellDamage(s, stats, { range: 'ranged' });
		expect([r.normal.avg, r.critChance, r.expected]).toEqual([75, 0, 75]);
		// with more Intelligence it hits fire: 10 × 8 + 20 = 100
		r = spellDamage(s, { ...stats, intelligence: 700 }, { range: 'ranged' });
		expect(r.expected).toBe(100);
	});

	it('Volcan (fire steal 17-19, crit 20-23, 10 % crit) scales like damage', () => {
		const s = spell(13718);
		expect(s.normal[0].kind).toBe('steal');
		const r = spellDamage(s, { intelligence: 400 }, { range: 'ranged' });
		// 17 × 5 = 85, 19 × 5 = 95; crit 20 × 5 = 100, 23 × 5 = 115
		expect([r.normal.avg, r.critical.avg]).toEqual([90, 107.5]);
		expect(r.expected).toBeCloseTo(0.9 * 90 + 0.1 * 107.5, 9);
	});
});

describe('Dracorunes and exos on real items', () => {
	const variant = (id: number, key: string) => {
		const it_ = item(id);
		return dracoruneVariants(it_, resolveItemStats(it_, 'max')).find((v) => v.key === key)?.stats;
	};

	it('Pourpre on Cape Ovri (Force + Chance): Force and Terre damage become Intelligence and Feu damage', () => {
		const s = variant(14161, '14161:pourpre:earth:fire')!;
		expect([s.strength, s.earthDamage, s.intelligence, s.fireDamage]).toEqual([undefined, undefined, 60, 16]);
		// the other element, neutral damage and the rest stay
		expect([s.chance, s.waterDamage, s.neutralDamage, s.vitality, s.fireRes]).toEqual([60, 16, 16, 400, 20]);
	});

	it('Ébène on Cape Ovri: 70 % of the highest characteristic and of the highest damage', () => {
		const s = variant(14161, '14161:ebene::')!;
		// 0.7 × 60 = 42 Puissance, floor(0.7 × 16) = 11 Dommages
		expect([s.power, s.damage, s.strength, s.chance, s.earthDamage, s.waterDamage, s.neutralDamage]).toEqual([
			42,
			11,
			undefined,
			undefined,
			undefined,
			undefined,
			undefined
		]);
	});

	it('Pourpre on Bracelet du Piloztère moves its Terre damage only (no Force line)', () => {
		const s = variant(15190, '15190:pourpre:earth:fire')!;
		expect([s.earthDamage, s.fireDamage, s.waterDamage, s.neutralDamage, s.power]).toEqual([undefined, 10, 10, 10, 50]);
	});

	it('Ivoire on Collier Rophante moves the Feu % resistance into Terre', () => {
		const s = variant(19609, '19609:ivoire:fire:earth')!;
		expect([s.fireResPct, s.earthResPct, s.airResPct]).toEqual([undefined, 10, 10]);
	});

	it('exos go only on items without a line of that stat, never on a Dofus', () => {
		const padgref = item(13642); // has PO and Invocations lines
		const fits = (i: Item, stat: StatKey) => exoEligible(plainVariant(i, { rollMode: 'max' }), { stat, value: 1 });
		expect([fits(padgref, 'ap'), fits(padgref, 'mp'), fits(padgref, 'range')]).toEqual([true, true, false]);
		expect(fits(item(7754), 'ap')).toBe(false); // Dofus Ocre
		const v = variantFromKey(data, '15190:pourpre:earth:fire+exo:ap:1');
		expect([v.stats.ap, v.stats.fireDamage, v.exo]).toEqual([1, 10, { stat: 'ap', value: 1 }]);
	});
});

/** A pinned build, evaluated exactly for its query. */
function evaluatePinned(c: PinnedCase) {
	const query = benchmarkQuery(c.benchmark, c.over);
	const combo = resolveCombo(data, query);
	const variants = c.build.items.map((k) => variantFromKey(data, k, query.rollMode));
	return { query, combo, variants, ...evaluateVariants({ data, query, sets, combo }, variants, c.build.allocation) };
}

/** What a build's evaluation pins: key stats and, per spell, its hits and crit chance. */
function summary(c: PinnedCase) {
	const { evaluation: ev, score } = evaluatePinned(c);
	const t = ev.total;
	const pick = [
		'ap',
		'mp',
		'range',
		'crit',
		'critDamage',
		'power',
		'damage',
		'vitality',
		'intelligence',
		'agility',
		'fireDamage',
		'airDamage',
		'spellDmgPct',
		'rangedDmgPct'
	] as const;
	return {
		score: Math.round(score * 1000) / 1000,
		stats: Object.fromEntries(pick.filter((k) => t[k]).map((k) => [k, t[k]])),
		sets: ev.setCounts.map((s) => `${s.set.id}×${s.count}`).sort(),
		spells: ev.damage?.spells.map(
			({ spell: s, result: r }) =>
				`${s.id}: ${r.normal.min}-${r.normal.max} / crit ${r.critical.min}-${r.critical.max} @ ${Math.round(r.critChance * 100)} %`
		)
	};
}

describe('best known builds of the benchmarks, evaluated exactly', () => {
	it.each(PINNED.map((c) => [c.label, c] as const))('%s: valid, pinned score', (_, c) => {
		const { evaluation, score, variants } = evaluatePinned(c);
		expect(variants.every((v) => BENCH_POOL.includes(v.item.id))).toBe(true);
		expect(evaluation.unmetConditions).toEqual([]);
		expect(evaluation.targets.filter((t) => !t.met)).toEqual([]);
		expect(evaluation.pointsUsed).toBeLessThanOrEqual(evaluation.pointsAvailable);
		expect(score).toBeCloseTo(c.score, 6);
	});

	it('crit: crits, exos (PA, PM, Critique) and locked Dofus', () => {
		expect(summary(PINNED.find((c) => c.label === 'crit')!)).toMatchInlineSnapshot(`
			{
			  "score": 5629.5,
			  "sets": [
			    "1046×2",
			    "260×2",
			    "273×3",
			    "274×2",
			  ],
			  "spells": [
			    "13718: 292-316 / crit 584-620 @ 100 %",
			    "13709: 306-336 / crit 862-890 @ 100 %",
			    "13708: 400-436 / crit 964-1000 @ 100 %",
			    "13713: 316-341 / crit 620-643 @ 100 %",
			    "13712: 490-538 / crit 1072-1118 @ 100 %",
			    "14342: 356-356 / crit 1443-1443 @ 100 %",
			  ],
			  "stats": {
			    "agility": 530,
			    "airDamage": 82,
			    "ap": 12,
			    "crit": 90,
			    "critDamage": 227,
			    "fireDamage": 82,
			    "intelligence": 778,
			    "mp": 6,
			    "power": 180,
			    "range": 6,
			    "rangedDmgPct": 6,
			    "spellDmgPct": 6,
			    "vitality": 3000,
			  },
			}
		`);
	});
	it('hupper: Émeraude Dracorunes', () => {
		expect(summary(PINNED.find((c) => c.label === 'hupper')!)).toMatchInlineSnapshot(`
			{
			  "score": 1481.66,
			  "sets": [
			    "1077×3",
			    "240×3",
			    "243×2",
			  ],
			  "spells": [
			    "13708: 964-1032 / crit 1066-1134 @ 33 %",
			    "13724: 450-450 / crit 450-450 @ 0 %",
			  ],
			  "stats": {
			    "agility": 1193,
			    "airDamage": 253,
			    "ap": 12,
			    "crit": 23,
			    "fireDamage": 85,
			    "intelligence": 100,
			    "mp": 6,
			    "power": 190,
			    "range": 6,
			    "rangedDmgPct": 6,
			    "spellDmgPct": 6,
			    "vitality": 3350,
			  },
			}
		`);
	});
	it('eni: Pourpre Dracorunes and an exo on a draconized item', () => {
		expect(summary(PINNED.find((c) => c.label === 'eni')!)).toMatchInlineSnapshot(`
			{
			  "score": 3340.625,
			  "sets": [
			    "260×2",
			    "332×1",
			    "986×3",
			  ],
			  "spells": [
			    "25861: 940-1023 / crit 1235-1341 @ 100 %",
			    "25860: 855-961 / crit 1131-1256 @ 99 %",
			    "25856: 624-687 / crit 856-919 @ 89 %",
			  ],
			  "stats": {
			    "agility": 250,
			    "airDamage": 17,
			    "ap": 12,
			    "crit": 79,
			    "critDamage": 109,
			    "damage": 10,
			    "fireDamage": 74,
			    "intelligence": 1348,
			    "mp": 6,
			    "power": 360,
			    "range": 5,
			    "rangedDmgPct": 6,
			    "spellDmgPct": 10,
			    "vitality": 2200,
			  },
			}
		`);
	});
	it('tank: Ivoire and Pourpre Dracorunes, stats only', () => {
		expect(summary(PINNED.find((c) => c.label === 'tank')!)).toMatchInlineSnapshot(`
			{
			  "score": 7965,
			  "sets": [
			    "1014×1",
			    "1077×1",
			    "468×2",
			    "941×1",
			    "954×1",
			    "955×1",
			    "959×1",
			  ],
			  "spells": undefined,
			  "stats": {
			    "agility": 190,
			    "airDamage": 10,
			    "ap": 12,
			    "crit": 17,
			    "fireDamage": 78,
			    "intelligence": 1100,
			    "mp": 6,
			    "power": 50,
			    "range": 4,
			    "vitality": 5765,
			  },
			}
		`);
	});
	it('eni-res: against a resistant target', () => {
		expect(summary(PINNED.find((c) => c.label === 'eni-res')!)).toMatchInlineSnapshot(`
			{
			  "score": 2176.655,
			  "sets": [
			    "1119×3",
			    "260×2",
			    "273×1",
			    "357×2",
			  ],
			  "spells": [
			    "25861: 646-709 / crit 834-913 @ 92 %",
			    "25860: 582-662 / crit 755-850 @ 87 %",
			    "25856: 408-456 / crit 548-596 @ 77 %",
			  ],
			  "stats": {
			    "agility": 310,
			    "airDamage": 17,
			    "ap": 12,
			    "crit": 67,
			    "critDamage": 97,
			    "fireDamage": 45,
			    "intelligence": 1138,
			    "mp": 6,
			    "power": 650,
			    "range": 5,
			    "rangedDmgPct": 6,
			    "spellDmgPct": 10,
			    "vitality": 2450,
			  },
			}
		`);
	});

	it("the solver's linear damage matches the exact damage on every pinned build (within flooring)", () => {
		for (const c of PINNED) {
			const { query, combo, evaluation } = evaluatePinned(c);
			if (!combo?.length) continue;
			const t = evaluation.total;
			const res = resFactors(query.targetRes, query.range);
			const mult = (1 + (t.spellDmgPct ?? 0) / 100) * (1 + ((query.range === 'melee' ? t.meleeDmgPct : t.rangedDmgPct) ?? 0) / 100);
			let linear = 0;
			let floors = 0;
			for (const { spell: s, casts } of combo) {
				// "best element" lines are resolved before the model is built (prepare.ts)
				const resolved = (ls: Spell['normal']) =>
					ls.map((l) => (l.pick && l.pick !== 'random' ? { ...l, element: elementOf(l, t), pick: undefined } : l));
				const sp = { ...s, normal: resolved(s.normal), critical: resolved(s.critical) };
				const e = expectedDamageLinear(sp, critChance(s, t), res);
				linear += casts * (evalLinear(e, t) * mult + (e.post ?? 0));
				floors += casts * (s.normal.length + s.critical.length) * 6;
			}
			const exact = evaluation.damage!.expected;
			expect(Math.abs(linear - exact), c.label).toBeLessThan(floors);
			// and the rounding never adds damage
			expect(linear + 1e-6, c.label).toBeGreaterThanOrEqual(exact);
		}
	});
});

describe('low-level set items', () => {
	const setLevels = (over: Parameters<typeof benchmarkQuery>[1]) => {
		const prep = prepare(data, benchmarkQuery('hupper', over));
		return prep.candidates.filter((c) => c.variant.item.setId !== undefined).map((c) => [c.variant.item.id, c.variant.item.level]);
	};

	it('ignores set items more than setLevelGap levels below the character, except Gelano and locked ones', () => {
		const lowSetItem = data.items.find(
			(i) => i.setId !== undefined && i.level < 100 && !KEEP_LOW_SET_ITEMS.has(i.id) && i.slot === 'ring'
		)!;
		const kept = setLevels({ setLevelGap: 50, lockedItems: [lowSetItem.id] });
		expect(kept.filter(([id, level]) => level < 150 && id !== lowSetItem.id && !KEEP_LOW_SET_ITEMS.has(id))).toEqual([]);
		expect(kept.some(([id]) => id === 2469)).toBe(true);
		expect(kept.some(([id]) => id === lowSetItem.id)).toBe(true);
		expect(setLevels({ setLevelGap: 0 }).some(([, level]) => level < 150)).toBe(true);
	});

	it('defaults to a gap of 50, also for old links without the field', () => {
		expect(DEFAULT_SET_LEVEL_GAP).toBe(50);
		expect(sanitizeQuery({}).setLevelGap).toBe(50);
		expect(sanitizeQuery({ setLevelGap: 0 }).setLevelGap).toBe(0);
		expect(minSetLevel({ ...defaultQuery(), character: { ...defaultQuery().character, level: 120 } })).toBe(70);
	});
});
