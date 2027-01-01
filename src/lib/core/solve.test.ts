/**
 * End-to-end solver tests: the HiGHS result is compared with an exhaustive brute force over
 * every legal combination of the fixture items and all their Dracorune variants.
 */
import highsLoader from 'highs';
import { describe, expect, it } from 'vitest';
import { DRACORUNES, dracoruneVariants } from './dracorune';
import { assignExos, exoEligible, normalizeExos, type ExoOffer } from './exo';
import { evaluateBuild } from './evaluate';
import { maxCopies, resolveItemStats } from './items';
import { defaultQuery, type SolveQuery } from './query';
import { solveQuery } from './solve';
import { localRunner, type HighsInstance } from './highsRunner';
import { fixtureData, item } from './test-fixtures';
import { evaluateVariants, slotSwaps } from './swaps';
import { TRANS_RUNES, bestTransRunes, transFits, withTrans, withoutTrans } from './trans';
import { resolveCombo, variantFilterFor } from './prepare';
import { SLOT_CAPACITY, type DracoruneKind, type Item, type ItemVariant, type SlotKind } from './types';
import { plainVariant } from './passives';
import { withinLimit } from './weight';
import { STAT_KEYS, type StatKey } from './stats';

const getHighs = localRunner(() => highsLoader() as unknown as Promise<HighsInstance>);

/** With `trans`, also every variant with a trans rune of those stats that fits (all ranks). */
function allVariants(allow: boolean, excluded: number[] = [], trans?: StatKey[], runesOff: readonly string[] = []): ItemVariant[] {
	const out: ItemVariant[] = [];
	for (const item of fixtureData.items) {
		if (excluded.includes(item.id)) continue;
		const stats = resolveItemStats(item, 'max');
		const vs: ItemVariant[] = [{ item, key: String(item.id), stats }];
		if (allow) vs.push(...dracoruneVariants(item, stats).filter((v) => !runesOff.includes(v.rune!.rune)));
		out.push(...vs);
		for (const v of trans ? vs : [])
			for (const r of TRANS_RUNES)
				if (trans!.includes(r.stat) && bestTransRunes(v).some((b) => b.stat === r.stat) && transFits(v.stats, r)) out.push(withTrans(v, r));
	}
	return out;
}

/** Every legal way to fill one slot kind. */
function slotOptions(vs: ItemVariant[], slot: SlotKind): ItemVariant[][] {
	const list = vs.filter((v) => v.item.slot === slot);
	const cap = SLOT_CAPACITY[slot];
	const res: ItemVariant[][] = [];
	const rec = (start: number, cur: ItemVariant[]) => {
		res.push([...cur]);
		if (cur.length === cap) return;
		for (let i = start; i < list.length; i++) {
			const v = list[i];
			const sameItem = cur.filter((c) => c.item.id === v.item.id).length;
			if (sameItem >= maxCopies(v.item)) continue;
			cur.push(v);
			rec(i, cur); // i (not i+1): the same variant may be taken twice when copies allow
			cur.pop();
		}
	};
	rec(0, []);
	// remove duplicates where the same variant was picked twice but copies=1
	return res.filter((combo) => {
		const counts = new Map<number, number>();
		for (const v of combo) counts.set(v.item.id, (counts.get(v.item.id) ?? 0) + 1);
		return combo.every((v) => (counts.get(v.item.id) ?? 0) <= maxCopies(v.item));
	});
}

/** Every way to place the exos (each unit on a distinct eligible item, or not at all). */
function exoPlacements(build: ItemVariant[], exos: ExoOffer[]): ItemVariant[][] {
	const units = exos.flatMap((e) => Array.from({ length: e.count }, () => e));
	const out: ItemVariant[][] = [];
	const rec = (u: number, cur: ItemVariant[]) => {
		if (u === units.length) return void out.push(cur);
		rec(u + 1, cur);
		const e = units[u];
		cur.forEach((v, i) => {
			if (v.exo || v.trans || !exoEligible(v, e)) return;
			const next = [...cur];
			next[i] = { ...v, exo: { stat: e.stat, value: e.value }, stats: { ...v.stats, [e.stat]: (v.stats[e.stat] ?? 0) + e.value } };
			rec(u + 1, next);
		});
	};
	rec(0, build);
	return out;
}

function bruteForce(query: SolveQuery) {
	const transStats = query.allowTrans ? (Object.keys(query.weights) as StatKey[]) : undefined;
	const vs = allVariants(query.allowDracorunes, query.excludedItems, transStats, query.runesOff);
	const slots = [...new Set(vs.map((v) => v.item.slot))];
	const options = slots.map((s) => slotOptions(vs, s));
	const sets = new Map(fixtureData.sets.map((s) => [s.id, s]));
	const spell = resolveCombo(fixtureData, query);
	let best = -Infinity;
	let bestAp = -Infinity;
	const rec = (i: number, cur: ItemVariant[]) => {
		if (i === options.length) {
			for (const build of exoPlacements(cur, normalizeExos(query.exos))) leaf(build);
			return;
		}
		for (const o of options[i]) rec(i + 1, [...cur, ...o]);
	};
	const leaf = (cur: ItemVariant[]) => {
		{
			const ev = evaluateBuild(
				cur,
				sets,
				query.character,
				query.character.allocation,
				query.targets,
				spell,
				query.range,
				query.critMode,
				query.targetRes
			);
			if (ev.unmetConditions.length) return;
			bestAp = Math.max(bestAp, ev.total.ap ?? 0);
			if (!ev.targets.every((t) => t.met)) return;
			let s = 0;
			for (const [k, w] of Object.entries(query.weights)) s += (w ?? 0) * (ev.total[k as StatKey] ?? 0);
			if (ev.damage) s += (query.damageWeight ?? 1) * ev.damage.expected;
			best = Math.max(best, s);
		}
	};
	rec(0, []);
	return { best, bestAp };
}

function baseQuery(over: Partial<SolveQuery>): SolveQuery {
	const q = defaultQuery();
	return {
		...q,
		character: { level: 200, breedId: 17, scrolls: true, allocation: {}, autoAllocate: false },
		targets: [],
		alternatives: 0,
		allowDracorunes: true,
		allowTrans: false,
		// The brute force here knows no % Dommages or % résistances overs (pctOver.test.ts covers them)
		pctPerItem: 0,
		resPerItem: 0,
		...over
	};
}

describe('solver vs brute force', () => {
	it('maximizes weighted stats exactly, with set bonuses, conditions and Dracorunes', async () => {
		const q = baseQuery({
			weights: { agility: 1, vitality: 0.1, airDamage: 5 },
			targets: [
				{ stat: 'ap', op: '>=', value: 9 },
				{ stat: 'mp', op: '>=', value: 5 }
			]
		});
		const res = await solveQuery(fixtureData, q, getHighs);
		const bf = bruteForce(q);
		expect(res.status).toBe('met');
		expect(res.builds[0].evaluation.unmetConditions).toEqual([]);
		expect(res.builds[0].score).toBeCloseTo(bf.best, 6);
	});

	it('counts what characteristics add (Tacle per 10 Agilité, floored) like the evaluation', async () => {
		const q = baseQuery({
			weights: { lock: 1, prospecting: 0.5, airDamage: 0.1 },
			targets: [{ stat: 'ap', op: '>=', value: 9 }]
		});
		const res = await solveQuery(fixtureData, q, getHighs);
		const bf = bruteForce(q);
		const total = res.builds[0].evaluation.total;
		expect(total.lock).toBe(Math.floor((total.agility ?? 0) / 10));
		expect(res.builds[0].score).toBeCloseTo(bf.best, 6);
	});

	it('never uses a Dracorune left out, and still finds the best build with the others', async () => {
		// every stat wanted: all six runes are of use, but for the ones left out
		const dirs = new Map(STAT_KEYS.map((k) => [k, 1] as const));
		const kinds = (off: DracoruneKind[]) => {
			const filter = variantFilterFor(dirs, off);
			const used = new Set(
				fixtureData.items.flatMap((i) => dracoruneVariants(i, resolveItemStats(i, 'max'), filter)).map((v) => v.rune!.rune)
			);
			return DRACORUNES.filter((r) => used.has(r));
		};
		expect(kinds([])).toEqual(DRACORUNES);
		for (const off of DRACORUNES) expect(kinds([off])).toEqual(DRACORUNES.filter((r) => r !== off));
		expect(kinds([...DRACORUNES])).toEqual([]);

		const some = baseQuery({ weights: { agility: 1, airDamage: 5, power: 1 }, runesOff: ['emeraude'] });
		const best = (await solveQuery(fixtureData, some, getHighs)).builds[0];
		expect(best.variants.map((v) => v.rune?.rune)).not.toContain('emeraude');
		expect(best.score).toBeCloseTo(bruteForce(some).best, 6);
	});

	it('same without Dracorunes', async () => {
		const q = baseQuery({
			allowDracorunes: false,
			weights: { strength: 1, earthResPct: 3 },
			targets: [{ stat: 'mp', op: '>=', value: 5 }]
		});
		const res = await solveQuery(fixtureData, q, getHighs);
		const bf = bruteForce(q);
		expect(res.builds[0].score).toBeCloseTo(bf.best, 6);
	});

	it('maximizes a combo of spells with their casts (within flooring error)', async () => {
		const q = baseQuery({
			combo: [
				{ spellId: 900, casts: 2 },
				{ spellId: 901, casts: 1 }
			],
			targets: [{ stat: 'ap', op: '>=', value: 8 }],
			// Dofus 30 needs Agilité > 150: a known limit of the pruning (docs/limits.md) would show here
			excludedItems: [30]
		});
		const res = await solveQuery(fixtureData, q, getHighs);
		const bf = bruteForce(q);
		expect(res.status).toBe('met');
		const dmg = res.builds[0].evaluation.damage!;
		expect(dmg.spells.map((x) => [x.spell.id, x.casts])).toEqual([
			[900, 2],
			[901, 1]
		]);
		expect(dmg.expected).toBeCloseTo(2 * dmg.spells[0].result.expected + dmg.spells[1].result.expected, 9);
		// 2 casts x (1 line normal + 1 line crit) + 4 lines: a few points of flooring at most
		expect(res.builds[0].score).toBeGreaterThanOrEqual(bf.best - 8);
		expect(res.builds[0].score).toBeLessThanOrEqual(bf.best + 1e-9);
	});

	it('maximizes multi-element spell damage (within flooring error)', async () => {
		const q = baseQuery({
			spellId: 901,
			targets: [{ stat: 'ap', op: '>=', value: 8 }]
		});
		const res = await solveQuery(fixtureData, q, getHighs);
		const bf = bruteForce(q);
		expect(res.status).toBe('met');
		// 4 damage lines, each floored once: at most 4 points of difference
		expect(res.builds[0].score).toBeGreaterThanOrEqual(bf.best - 4);
		expect(res.builds[0].score).toBeLessThanOrEqual(bf.best + 1e-9);
	});

	it('scores damage against the target resistances (within flooring error)', async () => {
		const q = baseQuery({
			spellId: 901,
			targets: [{ stat: 'ap', op: '>=', value: 8 }],
			targetRes: { pct: { fire: 100, water: -50, air: 30 }, fixed: { earth: 20, air: 5 }, ranged: 10 }
		});
		const res = await solveQuery(fixtureData, q, getHighs);
		const bf = bruteForce(q);
		const plain = bruteForce({ ...q, targetRes: undefined });
		expect(res.status).toBe('met');
		expect(bf.best).not.toBeCloseTo(plain.best, 0);
		// 4 lines, each floored three times (multipliers, distance, resistances)
		expect(res.builds[0].score).toBeGreaterThanOrEqual(bf.best - 8);
		expect(res.builds[0].score).toBeLessThanOrEqual(bf.best + 1e-9);
		// the fire line does nothing against 100 % Feu
		const fire = res.builds[0].evaluation.damage!.spells[0].result;
		expect(res.builds[0].evaluation.damage!.res).toEqual(q.targetRes);
		expect(fire.expected).toBeGreaterThan(0);
	});

	it('values crits against Rés. critiques', async () => {
		const q = baseQuery({ spellId: 900, critMode: 'expected', targetRes: { crit: 40, pct: { air: 20 } } });
		const res = await solveQuery(fixtureData, q, getHighs);
		const bf = bruteForce(q);
		expect(res.builds[0].score).toBeGreaterThanOrEqual(bf.best * 0.97);
		expect(res.builds[0].score).toBeLessThanOrEqual(bf.best + 1e-9);
	});

	it('maximizes expected damage of a crit spell (crit grid)', async () => {
		const q = baseQuery({ spellId: 900, critMode: 'expected' });
		const res = await solveQuery(fixtureData, q, getHighs);
		const bf = bruteForce(q);
		expect(res.builds[0].score).toBeGreaterThanOrEqual(bf.best * 0.97);
	});

	it('leaves no better single swap than the solver build (what "À la place" shows)', async () => {
		for (const critMode of ['expected', 'normal'] as const) {
			const q = baseQuery({
				combo: [
					{ spellId: 900, casts: 2 },
					{ spellId: 901, casts: 1 }
				],
				critMode,
				targets: [{ stat: 'ap', op: '>=', value: 8 }]
			});
			const res = await solveQuery(fixtureData, q, getHighs);
			const b = res.builds[0];
			const ctx = {
				data: fixtureData,
				query: q,
				sets: new Map(fixtureData.sets.map((x) => [x.id, x])),
				combo: resolveCombo(fixtureData, q)
			};
			for (const v of b.variants)
				for (const sw of slotSwaps(ctx, b.variants, b.allocation, v)) if (!sw.breaks) expect(sw.score).toBeLessThanOrEqual(b.score + 1e-9);
		}
	});

	describe('Dofus Ocre and the other PA trophies', () => {
		const OCHRE = 7754;
		const ap = { stat: 'ap', min: 1, max: 1 } as const;
		const plain = item(40, 'dofus', [ap]); // like Remueur
		const malus = item(41, 'dofus', [ap, { stat: 'mp', min: -1, max: -1 }]); // like Turbulent
		const ochre = item(OCHRE, 'dofus', [ap]);
		// 13 (PA ring) and 30 (PA and Puissance) are left out, so that the PA target needs a trophy
		const solve = (dofus: Item[], over: Partial<SolveQuery> = {}) =>
			solveQuery(
				{ ...fixtureData, items: [...fixtureData.items, ...dofus] },
				baseQuery({ weights: { agility: 1 }, targets: [{ stat: 'ap', op: '=', value: 9 }], excludedItems: [13, 30], ...over }),
				getHighs,
				undefined,
				undefined,
				{ restarts: 0 }
			);
		const ids = (b: { variants: ItemVariant[] }) => b.variants.map((v) => v.item.id);

		it.each([
			['a plain one', [plain, ochre]],
			['one with a PM malus', [malus, ochre]],
			['both', [plain, malus, ochre]],
			['both, listed after it', [ochre, malus, plain]]
		])('takes Dofus Ocre over %s, at the same score', async (_, dofus) => {
			const b = (await solve(dofus)).builds[0];
			const without = (await solve(dofus.filter((i) => i !== ochre))).builds[0];
			expect(b.evaluation.targets.every((t) => t.met)).toBe(true);
			expect(ids(b)).toContain(OCHRE);
			expect(ids(b)).not.toContain(40);
			expect(ids(b)).not.toContain(41);
			expect(b.score).toBeCloseTo(without.score, 9);
		});

		it('keeps the other trophy when it is better, imposed, or Dofus Ocre is excluded', async () => {
			const strong = item(42, 'dofus', [ap, { stat: 'agility', min: 5, max: 5 }]);
			expect(ids((await solve([strong, ochre])).builds[0])).toContain(42);
			const imposed = ids((await solve([plain, ochre], { lockedItems: [40] })).builds[0]);
			expect(imposed).toContain(40);
			expect(imposed).not.toContain(OCHRE);
			expect(ids((await solve([plain, ochre], { excludedItems: [13, 30, OCHRE] })).builds[0])).toContain(40);
		});

		it('keeps a PM malus that a target needs', async () => {
			const targets = [
				{ stat: 'ap', op: '=', value: 9 },
				{ stat: 'mp', op: '=', value: 2 }
			] as SolveQuery['targets'];
			const r = await solve([malus, ochre], { targets });
			expect(r.status).toBe('met');
			expect(ids(r.builds[0])).toContain(41);
		});

		it('shows no alternative that only swaps Dofus Ocre for another PA trophy', async () => {
			const { builds } = await solve([plain, malus, ochre], { alternatives: 3 });
			expect(builds.length).toBeGreaterThan(1);
			const rest = builds.map((b) =>
				ids(b)
					.filter((id) => ![OCHRE, 40, 41].includes(id))
					.sort((x, y) => x - y)
					.join(',')
			);
			expect(new Set(rest).size).toBe(rest.length);
		});
	});

	it('crit mode "no crit" counts damage without crits, like the model', async () => {
		const q = baseQuery({ spellId: 900, critMode: 'normal' });
		const res = await solveQuery(fixtureData, q, getHighs);
		const sp = res.builds[0].evaluation.damage!.spells[0].result;
		expect(sp.critChance).toBe(0);
		expect(res.builds[0].score).toBeCloseTo(sp.normal.avg, 9);
	});

	it('falls back to the closest build when targets are impossible', async () => {
		const q = baseQuery({ targets: [{ stat: 'ap', op: '>=', value: 20 }], weights: { agility: 1 } });
		const res = await solveQuery(fixtureData, q, getHighs);
		const bf = bruteForce({ ...q, targets: [] });
		expect(res.status).toBe('closest');
		const ap = res.builds[0].evaluation.targets[0];
		expect(ap.met).toBe(false);
		expect(ap.actual).toBe(bf.bestAp);
	});

	it("reads a Vitalité target as the life shown, with the character's own", async () => {
		// Level 200 with scrolls and no Vitalité item: 1050 own life + 100 scroll = 1150.
		const reach = await solveQuery(
			fixtureData,
			baseQuery({ targets: [{ stat: 'vitality', op: '>=', value: 1150 }], weights: { agility: 1 } }),
			getHighs
		);
		expect(reach.status).toBe('met');
		expect(reach.builds[0].evaluation.targets[0].actual).toBe(1150);
		const miss = await solveQuery(
			fixtureData,
			baseQuery({ targets: [{ stat: 'vitality', op: '>=', value: 1151 }], weights: { agility: 1 } }),
			getHighs
		);
		expect(miss.status).toBe('closest');
	});

	it('returns distinct alternatives sorted by score', async () => {
		const q = baseQuery({ weights: { agility: 1 }, alternatives: 3 });
		const res = await solveQuery(fixtureData, q, getHighs);
		expect(res.builds.length).toBeGreaterThan(1);
		const sigs = res.builds.map((b) =>
			b.variants
				.map((v) => v.key)
				.sort()
				.join()
		);
		expect(new Set(sigs).size).toBe(sigs.length);
		for (let i = 1; i < res.builds.length; i++) expect(res.builds[i].score).toBeLessThanOrEqual(res.builds[i - 1].score + 1e-9);
	});

	it('honours locked and excluded items', async () => {
		const q = baseQuery({ weights: { agility: 1 }, lockedItems: [20], excludedItems: [1] });
		const res = await solveQuery(fixtureData, q, getHighs);
		const ids = res.builds[0].variants.map((v) => v.item.id);
		expect(ids).toContain(20);
		expect(ids).not.toContain(1);
	});

	it('leaves out excluded classes of items, but for the imposed ones', async () => {
		const typed = (id: number, typeId: number) => ({ ...fixtureData.items.find((i) => i.id === id)!, typeId });
		// 30 a trophy, 31 a Dofus
		const items = [...fixtureData.items.filter((i) => i.slot !== 'dofus'), typed(30, 151), typed(31, 23)];
		const data = { ...fixtureData, items };
		const dofus = async (over: Partial<SolveQuery>) => {
			const q = baseQuery({ weights: { agility: 1, power: 1, critDamage: 1 }, ...over });
			const b = (await solveQuery(data, q, getHighs)).builds[0];
			// "À la place" leaves them out too
			const sets = new Map(data.sets.map((s) => [s.id, s]));
			const swaps = b.variants
				.filter((v) => v.item.slot === 'dofus')
				.flatMap((v) => slotSwaps({ data, query: q, sets, combo: undefined }, b.variants, b.allocation, v));
			return { worn: b.variants.filter((v) => v.item.slot === 'dofus').map((v) => v.item.id), swaps: swaps.map((s) => s.item.id) };
		};
		expect((await dofus({})).worn.sort()).toEqual([30, 31]);
		expect(await dofus({ excludedClasses: ['trophy'] })).toEqual({ worn: [31], swaps: [] });
		expect((await dofus({ excludedClasses: ['trophy', 'dofus'] })).worn).toEqual([]);
		expect((await dofus({ excludedClasses: ['trophy', 'dofus'], lockedItems: [31] })).worn).toEqual([31]);
	});

	it('keeps a locked item through the restarts, even one that costs score', async () => {
		// ring 11 adds no Agilité: without it the build would be better, so a restart that shook
		// the rings out and forgot the lock would keep the build without it
		const q = baseQuery({ weights: { agility: 1 }, lockedItems: [11] });
		const res = await solveQuery(fixtureData, q, getHighs, undefined, undefined, { restarts: 6 });
		expect(res.builds[0].variants.map((v) => v.item.id)).toContain(11);
	});
});

describe('"best element" spells', () => {
	it('are searched in every element, not only the default one', async () => {
		// One Agilité item is worse than one Force item with the points in Force, so no single swap
		// leads from the Terre build (the default guess) to the better Air one.
		const line = { element: 'earth' as const, min: 50, max: 50, kind: 'damage' as const, pick: 'best' as const };
		const items = (['amulet', 'belt'] as const).flatMap((slot, i) => [
			item(700 + i, slot, [{ stat: 'strength', min: 100, max: 100 }]),
			item(710 + i, slot, [{ stat: 'agility', min: 120, max: 120 }])
		]);
		const spell = {
			id: 910,
			name: { fr: 'Meilleur élément test' },
			breedId: 17,
			grades: [{ level: 1, apCost: 3, critChance: 0, normal: [line], critical: [] }]
		};
		const data = { ...fixtureData, items, sets: [], spells: [spell] };
		const character = { level: 200, breedId: 17, scrolls: true, allocation: {}, autoAllocate: true };
		const res = await solveQuery(data, baseQuery({ spellId: 910, character, allowDracorunes: false }), getHighs);
		expect(res.builds[0].variants.map((v) => v.item.id).sort()).toEqual([710, 711]);
		// 100 scrolls + 398 points + 2 × 120
		expect(res.builds[0].evaluation.total.agility).toBe(738);
	});
});

describe('trophies with "Bonus de panoplies < 2"', () => {
	it('never wear a set with 3 items next to such a trophy', async () => {
		const trophy = {
			id: 32,
			name: { fr: 'Trophée test' },
			level: 150,
			typeId: 151,
			slot: 'dofus' as const,
			lines: [{ stat: 'strength' as const, min: 200, max: 200 }],
			criteria: 'pk<2'
		};
		const data = { ...fixtureData, items: [...fixtureData.items, trophy] };
		const free = await solveQuery(data, baseQuery({ weights: { strength: 1, mp: 100 }, excludedItems: [32] }), getHighs);
		// without the trophy, the best build wears the 3 set items
		expect(free.builds[0].evaluation.setCounts.find((c) => c.set.id === 100)?.count).toBe(3);
		const res = await solveQuery(data, baseQuery({ weights: { strength: 1, mp: 100 }, lockedItems: [32] }), getHighs);
		const b = res.builds[0];
		expect(b.variants.map((v) => v.item.id)).toContain(32);
		expect(b.evaluation.unmetConditions).toEqual([]);
		expect(b.evaluation.setCounts.find((c) => c.set.id === 100)?.count ?? 0).toBeLessThanOrEqual(2);
	});
});

describe('characteristic allocation', () => {
	it('spends points with increasing costs', async () => {
		const q = baseQuery({
			character: { level: 200, breedId: 17, scrolls: false, allocation: {}, autoAllocate: true },
			weights: { agility: 1 },
			excludedItems: fixtureData.items.map((i) => i.id)
		});
		const res = await solveQuery(fixtureData, q, getHighs);
		expect(res.builds[0].allocation.agility).toBe(398);
		expect(res.builds[0].evaluation.pointsUsed).toBeLessThanOrEqual(995);
	});
});

describe('exos and overs', () => {
	it('only on items without a line of that stat, never on Dofus', () => {
		const [amuAp, , , , , ringAp, bootsMp] = fixtureData.items;
		const fits = (i: Item, stat: StatKey, value = 1) => exoEligible(plainVariant(i, { rollMode: 'max' }), { stat, value });
		expect(fits(amuAp, 'ap')).toBe(false);
		expect(fits(amuAp, 'mp')).toBe(true);
		expect(fits(ringAp, 'crit')).toBe(true);
		expect(fits(bootsMp, 'mp')).toBe(false);
		expect(
			fits(
				fixtureData.items.find((i) => i.slot === 'dofus')!,
				'range'
			)
		).toBe(false);
	});

	it('assigns one exo per item by matching', () => {
		const vs = allVariants(false).filter((v) => [1, 10, 20].includes(v.item.id));
		// amulet 1 has PA and boots 20 have PM: the PA exo must go on the boots or the ring,
		// the PM exo on the amulet or the ring.
		const out = assignExos(
			vs,
			[
				{ stat: 'ap', value: 1, count: 1 },
				{ stat: 'mp', value: 1, count: 2 }
			],
			[1, 2]
		);
		expect(out.filter((v) => v.exo).length).toBe(3);
		for (const v of out) if (v.exo) expect(v.item.lines.some((l) => l.stat === v.exo!.stat)).toBe(false);
	});

	it('solver places exos optimally (vs brute force)', async () => {
		const q = baseQuery({
			allowDracorunes: false,
			weights: { agility: 1, airDamage: 5 },
			targets: [
				{ stat: 'ap', op: '>=', value: 10 },
				{ stat: 'mp', op: '>=', value: 6 }
			],
			exos: [
				{ stat: 'ap', value: 1, count: 1 },
				{ stat: 'mp', value: 1, count: 1 },
				{ stat: 'agility', value: 20, count: 1 }
			]
		});
		const res = await solveQuery(fixtureData, q, getHighs);
		const bf = bruteForce(q);
		expect(bf.best).toBeGreaterThan(-Infinity);
		expect(res.status).toBe('met');
		expect(res.builds[0].score).toBeCloseTo(bf.best, 6);
		const placed = res.builds[0].variants.filter((v) => v.exo);
		for (const v of placed) expect(withinLimit(v)).toBe(true);
		// at most what was offered (two copies of the same ring are two items, each may get one)
		for (const e of q.exos!) expect(placed.filter((v) => v.exo!.stat === e.stat).length).toBeLessThanOrEqual(e.count);
	});

	it("respects the game's limit on a line (vs brute force)", async () => {
		// +62 Agilité fits on boots 21 (40) and not on ring 10 (50); +8 Critique not on ring 10 (4 %)
		const q = baseQuery({
			allowDracorunes: false,
			weights: { agility: 1, crit: 4 },
			exos: [
				{ stat: 'agility', value: 62, count: 2 },
				{ stat: 'crit', value: 8, count: 1 }
			]
		});
		const res = await solveQuery(fixtureData, q, getHighs);
		expect(res.builds[0].score).toBeCloseTo(bruteForce(q).best, 6);
		const vs = res.builds[0].variants;
		expect(vs.some((v) => v.exo)).toBe(true);
		for (const v of vs) if (v.exo) expect(v.stats[v.exo.stat]).toBeLessThanOrEqual(v.exo.stat === 'crit' ? 10 : 101);
	});
});

describe('runes de transcendance', () => {
	const q = (over: Partial<SolveQuery> = {}) =>
		baseQuery({
			allowDracorunes: false,
			allowTrans: true,
			weights: { agility: 1, airDamage: 5 },
			targets: [
				{ stat: 'ap', op: '>=', value: 10 },
				{ stat: 'mp', op: '>=', value: 6 }
			],
			...over
		});

	it('solver adds the best trans runes (vs brute force)', async () => {
		const query = q();
		const res = await solveQuery(fixtureData, query, getHighs);
		const bf = bruteForce(query);
		expect(res.status).toBe('met');
		expect(res.builds[0].score).toBeCloseTo(bf.best, 6);
		const trans = res.builds[0].variants.filter((v) => v.trans);
		expect(trans.length).toBeGreaterThan(0);
		for (const v of trans) expect(v.item.slot).not.toBe('dofus');
	});

	it.each([
		['a target out of reach', { weights: {}, targets: [{ stat: 'pods', op: '>=', value: 999_999 }] }],
		['weights', { targets: [] }]
	] as Array<[string, Partial<SolveQuery>]>)('gives every build shown its best trans runes: %s', async (_, over) => {
		const query = q({ ...over, alternatives: 3 });
		const { builds } = await solveQuery(fixtureData, query, getHighs);
		expect(builds.length).toBeGreaterThan(1);
		const wanted = query.targets[0]?.stat as StatKey | undefined;
		const sets = new Map(fixtureData.sets.map((s) => [s.id, s]));
		const ctx = { data: fixtureData, query, sets, combo: resolveCombo(fixtureData, query) };
		const value = (vs: ItemVariant[]) => {
			const r = evaluateVariants(ctx, vs, {});
			return wanted ? (r.evaluation.total[wanted] ?? 0) : r.score;
		};
		for (const b of builds)
			for (const v of b.variants) {
				const bare = withoutTrans(v);
				for (const r of bestTransRunes(bare))
					expect(value(b.variants.map((x) => (x === v ? withTrans(bare, r) : x)))).toBeLessThanOrEqual(value(b.variants) + 1e-6);
			}
	});

	it('never puts a trans and an exo on the same item (vs brute force)', async () => {
		// +40 Agilité beats a Rata Do Air (+6 × 5): the best build has both exos and trans runes
		// (at +30 the two tie, and HiGHS may pick a build with no exo)
		const query = q({
			exos: [
				{ stat: 'ap', value: 1, count: 1 },
				{ stat: 'agility', value: 40, count: 2 }
			]
		});
		const res = await solveQuery(fixtureData, query, getHighs);
		const bf = bruteForce(query);
		expect(res.builds[0].score).toBeCloseTo(bf.best, 6);
		const vs = res.builds[0].variants;
		expect(vs.some((v) => v.exo)).toBe(true);
		expect(vs.some((v) => v.trans)).toBe(true);
		for (const v of vs) expect(!!v.exo && !!v.trans).toBe(false);
	});

	it('keeps searching when set bonuses break a condition of the first build (vs brute force)', async () => {
		// PA 11 with a "PA < 12" ring: the first model has no set bonuses, so its build can go over
		const query = q({
			targets: [
				{ stat: 'ap', op: '>=', value: 11 },
				{ stat: 'mp', op: '>=', value: 6 }
			],
			exos: [
				{ stat: 'ap', value: 1, count: 1 },
				{ stat: 'agility', value: 40, count: 2 }
			]
		});
		const res = await solveQuery(fixtureData, query, getHighs);
		expect(res.builds[0].score).toBeCloseTo(bruteForce(query).best, 6);
	});

	it('is off unless asked', async () => {
		const res = await solveQuery(fixtureData, q({ allowTrans: false }), getHighs);
		expect(res.builds[0].variants.some((v) => v.trans)).toBe(false);
	});
});
