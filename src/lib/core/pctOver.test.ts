/** % Dommages overs and passives at their maximum: the rules, and the solver against brute force. */
import highsLoader from 'highs';
import { describe, expect, it } from 'vitest';
import { spellDamage } from './damage';
import { exoEligible, type ExoOffer } from './exo';
import { localRunner, type HighsInstance } from './highsRunner';
import { maxCopies } from './items';
import { plainVariant } from './passives';
import { bestSpread, pctRoom, pctTotals, spreadPct, withPct, withoutPct } from './pctOver';
import { resolveCombo } from './prepare';
import { defaultQuery, sanitizeQuery, type SolveQuery } from './query';
import { solveQuery } from './solve';
import { evaluateVariants } from './swaps';
import { airSpell, fixtureData, item } from './test-fixtures';
import { bestTransRunes, transEligible, withTrans, TRANS_RUNES } from './trans';
import { SLOT_CAPACITY, type GameData, type ItemVariant } from './types';

const getHighs = localRunner(() => highsLoader() as unknown as Promise<HighsInstance>);
const L = (stat: 'spellDmgPct' | 'rangedDmgPct' | 'weaponDmgPct' | 'agility', n: number) => ({ stat, min: n, max: n });
const max = { rollMode: 'max' as const, maxPassives: true };
const V = (...a: Parameters<typeof item>) => plainVariant(item(...a), max);

/** The fixture items, an amulet with its own % Dommages, and items with a passive. */
const data: GameData = {
	...fixtureData,
	items: [
		...fixtureData.items.filter((i) => ![11, 12].includes(i.id)),
		item(3, 'amulet', [L('agility', 60), L('spellDmgPct', 2)]),
		item(739, 'dofus', [{ stat: 'crit', min: 10, max: 10 }]),
		item(20358, 'shield', [L('agility', 10)]),
		item(50, 'shield', [L('agility', 15)])
	]
};

const query = (over: Partial<SolveQuery>): SolveQuery => ({
	...defaultQuery(),
	character: { level: 200, breedId: 17, scrolls: true, allocation: {}, autoAllocate: false },
	targets: [],
	alternatives: 0,
	allowDracorunes: false,
	combo: [{ spellId: airSpell.id, casts: 10 }],
	...over
});

/** Best score over every legal build, exo placement and split of the overs. */
function bruteForce(q: SolveQuery): number {
	const ctx = { data, query: q, sets: new Map(data.sets.map((s) => [s.id, s])), combo: resolveCombo(data, q) };
	const bySlot = Map.groupBy(data.items, (i) => i.slot);
	const score = (vs: ItemVariant[]) => {
		const { evaluation: ev, score: s } = evaluateVariants(ctx, vs, {});
		return ev.unmetConditions.length || !ev.targets.every((t) => t.met) ? -Infinity : s;
	};
	let best = -Infinity;
	/** Overs everywhere they fit (more % never hurts), in every split between spell and ranged. */
	const leaf = (vs: ItemVariant[]) => {
		const filled = vs.map((v) => withPct(v, { spellDmgPct: pctRoom(v, q.pctPerItem ?? 0) }));
		const total = pctTotals(filled).spellDmgPct ?? 0;
		for (let n = 0; n <= total; n++) best = Math.max(best, score(spreadPct(filled, { spellDmgPct: total - n, rangedDmgPct: n })));
	};
	const exos = (vs: ItemVariant[], units: ExoOffer[]) => {
		if (!units.length) return leaf(vs);
		const [e, ...rest] = units;
		exos(vs, rest);
		vs.forEach((v, i) => {
			if (v.exo || !exoEligible(v.item, e.stat)) return;
			const w = { ...v, exo: { stat: e.stat, value: e.value }, stats: { ...v.stats, [e.stat]: (v.stats[e.stat] ?? 0) + e.value } };
			exos(vs.with(i, w), rest);
		});
	};
	const slots = [...bySlot];
	const rec = (s: number, vs: ItemVariant[]) => {
		if (s === slots.length)
			return exos(
				vs,
				(q.exos ?? []).flatMap((e) => Array<ExoOffer>(e.count).fill(e))
			);
		const [slot, items] = slots[s];
		const pick = (from: number, cur: ItemVariant[]) => {
			rec(s + 1, [...vs, ...cur]);
			if (cur.length === SLOT_CAPACITY[slot]) return;
			for (let i = from; i < items.length; i++)
				if (cur.filter((v) => v.item === items[i]).length < maxCopies(items[i])) pick(i, [...cur, plainVariant(items[i], q)]);
		};
		pick(0, []);
	};
	rec(0, []);
	return best;
}

describe('% Dommages overs', () => {
	it('fit under the total per item, its own lines included, on items an exo can go on and shields', () => {
		expect(pctRoom(V(1, 'hat', []), 3)).toBe(3);
		expect(pctRoom(V(1, 'hat', [L('spellDmgPct', 2)]), 3)).toBe(1);
		expect(pctRoom(V(1, 'hat', [L('weaponDmgPct', 10)]), 3)).toBe(0);
		expect(pctRoom(V(1, 'weapon', [L('rangedDmgPct', -10)]), 3)).toBe(3);
		expect(pctRoom(V(1, 'shield', []), 3)).toBe(3);
		for (const slot of ['dofus', 'pet'] as const) expect(pctRoom(V(1, slot, []), 3)).toBe(0);
		expect(pctRoom({ ...V(1, 'hat', []), exo: { stat: 'ap', value: 1 } }, 3)).toBe(0);
		// Jhessica's passive (+4 % sorts) is not a line of the item
		expect(pctRoom(V(20366, 'belt', []), 3)).toBe(3);
	});

	it('are never on an item with a trans', () => {
		const v = withPct(V(1, 'hat', []), { spellDmgPct: 2, rangedDmgPct: 1 });
		expect(v.key).toBe('1+pct:spellDmgPct:2:rangedDmgPct:1');
		expect(v.stats).toEqual({ spellDmgPct: 2, rangedDmgPct: 1 });
		expect(bestTransRunes(v)).toEqual([]);
		expect(pctRoom(withTrans(V(1, 'hat', []), TRANS_RUNES[0]), 3)).toBe(0);
		expect(withoutPct(v)).toEqual(V(1, 'hat', []));
	});

	it('are shared between the stats without changing any item total', () => {
		const vs = [1, 2, 3].map((id) => withPct(V(id, 'hat', []), { spellDmgPct: 3 }));
		const out = spreadPct(vs, { spellDmgPct: 5, rangedDmgPct: 4 });
		expect(pctTotals(out)).toEqual({ spellDmgPct: 5, rangedDmgPct: 4 });
		for (const v of out) expect(Object.values(v.pctOver!).reduce((a, b) => a + b, 0)).toBe(3);
		// (1 + a)(1 + b) is highest when a = b
		const score = (variants: ItemVariant[]) => {
			const { spellDmgPct: a = 0, rangedDmgPct: b = 0 } = pctTotals(variants);
			return { variants, s: (100 + a) * (100 + b) };
		};
		expect(bestSpread(score(vs), ['spellDmgPct', 'rangedDmgPct'], score, (a, b) => a.s > b.s).s).toBe(104 * 105);
	});

	for (const pctPerItem of [1, 3])
		it(`solver finds the best build at ${pctPerItem} % per item, with exos too (vs brute force)`, async () => {
			const q = query({
				pctPerItem,
				targets: [{ stat: 'ap', op: '>=', value: 10 }],
				exos: [{ stat: 'ap', value: 1, count: 1 }]
			});
			const res = await solveQuery(data, q, getHighs);
			const vs = res.builds[0].variants;
			expect(res.status).toBe('met');
			expect(res.builds[0].score).toBeCloseTo(bruteForce(q), 6);
			expect(vs.some((v) => v.pctOver)).toBe(true);
			expect(vs.find((v) => v.item.slot === 'shield')!.pctOver).toBeDefined();
			for (const v of vs) {
				expect(!!v.pctOver && !!(v.exo || v.trans)).toBe(false);
				const total = ['spellDmgPct', 'rangedDmgPct'].reduce((a, k) => a + (v.stats[k as 'spellDmgPct'] ?? 0), 0);
				if (v.pctOver) expect(total).toBeLessThanOrEqual(pctPerItem);
			}
		});
});

describe('passives at their maximum', () => {
	it('are only counted when asked, and never as a line of the item', () => {
		const jhessica = item(20366, 'belt', [L('spellDmgPct', 1)]);
		expect(plainVariant(jhessica, { rollMode: 'max' }).stats).toEqual({ spellDmgPct: 1 });
		const v = plainVariant(jhessica, max);
		expect(v.stats).toEqual({ spellDmgPct: 5 });
		const ta = TRANS_RUNES.find((r) => r.stat === 'spellDmgPct')!; // cap: 3 %
		expect(transEligible(v, ta)).toBe(true);
	});

	it('final damage multiplies the hit after the other %, and poisons', () => {
		const hit = { ...airSpell, critChance: 0, normal: [{ element: 'air' as const, min: 100, max: 100, kind: 'damage' as const }] };
		const stats = { spellDmgPct: 10, rangedDmgPct: 10, finalDmgPct: 20 };
		expect(spellDamage(hit, stats, { range: 'ranged' }).normal.avg).toBe(145); // 100 → 110 → 121 → 145.2
		const poison = { ...hit, normal: [{ ...hit.normal[0], kind: 'poison' as const, turns: 2 }] };
		expect(spellDamage(poison, stats, { range: 'ranged' }).normal.avg).toBe(240);
	});

	it('solver finds the best build with them (vs brute force)', async () => {
		for (const pctPerItem of [0, 2]) {
			const q = query({ maxPassives: true, pctPerItem });
			const res = await solveQuery(data, q, getHighs);
			expect(res.builds[0].score).toBeCloseTo(bruteForce(q), 6);
			expect(res.builds[0].evaluation.total.finalDmgPct).toBe(17); // Turquoise and Trompe-la-Mort
		}
		const off = await solveQuery(data, query({}), getHighs);
		expect(off.builds[0].evaluation.total.finalDmgPct).toBeUndefined();
	});
});

it('old links and odd values leave both options off or in range', () => {
	expect(sanitizeQuery({})).toMatchObject({ pctPerItem: 0, maxPassives: false });
	expect(defaultQuery().pctPerItem).toBe(1);
	expect(sanitizeQuery({ pctPerItem: 99 }).pctPerItem).toBe(10);
});
