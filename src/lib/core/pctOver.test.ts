/** % Dommages overs and passives at their maximum: the rules, and the solver against brute force. */
import highsLoader from 'highs';
import { describe, expect, it } from 'vitest';
import { spellDamage } from './damage';
import { exoEligible, type ExoOffer } from './exo';
import { localRunner, type HighsInstance } from './highsRunner';
import { maxCopies } from './items';
import { plainVariant } from './passives';
import {
	RES_STATS,
	bestSpread,
	hasResOver,
	pctRoom,
	pctTotals,
	resClass,
	resRoom,
	spreadPct,
	spreadRes,
	trimRes,
	withPct,
	withoutPct
} from './pctOver';
import { resolveCombo } from './prepare';
import { defaultQuery, sanitizeQuery, type SolveQuery } from './query';
import { solveQuery } from './solve';
import { evaluateVariants } from './swaps';
import { airSpell, fixtureData, item } from './test-fixtures';
import { bestTransRunes, transEligible, withTrans, TRANS_RUNES } from './trans';
import type { StatKey } from './stats';
import { SLOT_CAPACITY, type GameData, type ItemVariant } from './types';

const getHighs = localRunner(() => highsLoader() as unknown as Promise<HighsInstance>);
const L = (stat: 'spellDmgPct' | 'rangedDmgPct' | 'weaponDmgPct' | 'agility' | 'fireResPct', n: number) => ({ stat, min: n, max: n });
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
	allowTrans: false,
	resPerItem: 0,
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
		// the % résistances still missing, on as few items as possible: those with the least room for % Dommages
		const total0 = evaluateVariants(ctx, vs, {}).evaluation.total;
		const short = q.targets.reduce(
			(a, t) => a + (RES_STATS.includes(t.stat as StatKey) ? Math.max(0, t.value - (total0[t.stat as StatKey] ?? 0)) : 0),
			0
		);
		const res = q.resPerItem ?? 0;
		const hosts = vs
			.filter((v) => resRoom(v, res, 'fireResPct'))
			.sort((a, b) => pctRoom(a, q.pctPerItem ?? 0) - pctRoom(b, q.pctPerItem ?? 0));
		const need = short ? Math.ceil(short / (res || Infinity)) : 0;
		if (short && (!res || need > hosts.length)) return;
		const taken = new Set(hosts.slice(0, need));
		const goals = Object.fromEntries(
			q.targets
				.filter((t) => RES_STATS.includes(t.stat as StatKey))
				.map((t) => [t.stat, Math.max(0, t.value - (total0[t.stat as StatKey] ?? 0))])
		);
		const held = spreadRes(
			vs.map((v) => (taken.has(v) ? withPct(v, { fireResPct: res }) : v)),
			goals,
			res
		);
		const filled = held.map((v) => (hasResOver(v) ? v : withPct(v, { spellDmgPct: pctRoom(v, q.pctPerItem ?? 0) })));
		const total = pctTotals(filled).spellDmgPct ?? 0;
		for (let n = 0; n <= total; n++) best = Math.max(best, score(spreadPct(filled, { spellDmgPct: total - n, rangedDmgPct: n })));
	};
	const exos = (vs: ItemVariant[], units: ExoOffer[]) => {
		if (!units.length) return leaf(vs);
		const [e, ...rest] = units;
		exos(vs, rest);
		vs.forEach((v, i) => {
			if (v.exo || !exoEligible(v, e)) return;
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
	it('add up to the total per item, its own lines left out, on items an exo can go on and shields', () => {
		expect(pctRoom(V(1, 'hat', []), 3)).toBe(3);
		expect(pctRoom(V(1, 'hat', [L('spellDmgPct', 2)]), 3)).toBe(3);
		// never past the game's limit on a line (6 %), whichever stat the over goes to
		expect(pctRoom(V(1, 'hat', [L('spellDmgPct', 4)]), 3)).toBe(2);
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
				if (v.pctOver) expect(Object.values(v.pctOver).reduce((a, n) => a + n, 0)).toBeLessThanOrEqual(pctPerItem);
			}
		});
});

describe('% résistances overs', () => {
	it('fit on the same items, whatever lines these have, and never with a % Dommages over', () => {
		expect(resRoom(V(1, 'hat', [L('fireResPct', 9)]), 5, 'fireResPct')).toBe(5);
		expect(resRoom(V(1, 'shield', []), 5, 'fireResPct')).toBe(5);
		for (const slot of ['dofus', 'pet'] as const) expect(resRoom(V(1, slot, []), 5, 'fireResPct')).toBe(0);
		expect(resRoom({ ...V(1, 'hat', []), exo: { stat: 'ap', value: 1 } }, 5, 'fireResPct')).toBe(0);
		const dmg = withPct(V(1, 'hat', []), { spellDmgPct: 2 });
		const res = withPct(dmg, { airResPct: 2, fireResPct: 3 });
		expect(res.key).toBe('1+pct:fireResPct:3:airResPct:2');
		expect(res.stats).toEqual({ fireResPct: 3, airResPct: 2 });
		expect(bestTransRunes(res)).toEqual([]);
	});

	it('are laid out within the total per item, lowest own line first, and trimmed to what is needed', () => {
		const vs = [V(1, 'hat', [L('fireResPct', 12)]), V(2, 'cape', []), V(3, 'belt', [])].map((v) => withPct(v, { fireResPct: 5 }));
		const out = spreadRes(vs, { fireResPct: 7, airResPct: 5 }, 5);
		expect(pctTotals(out, RES_STATS)).toEqual({ fireResPct: 7, airResPct: 5 });
		for (const v of out) expect(Object.values(v.pctOver!).reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(5);
		expect(out[0].pctOver).toEqual({ airResPct: 5 }); // it has 12 % fire already
		// 12 % of its own and 15 % of overs for a goal of 20: 7 % of overs are too many
		const trimmed = trimRes(vs, { fireResPct: 27 }, { fireResPct: 20 }, 5);
		expect(pctTotals(trimmed, RES_STATS)).toEqual({ fireResPct: 8 });
		expect(trimmed[0].key).toBe('1');
		// the % Dommages overs of the other items stay as they are
		const mixed = [vs[0], withPct(V(4, 'boots', []), { spellDmgPct: 3 })];
		expect(spreadRes(mixed, { fireResPct: 5 }, 5)[1]).toBe(mixed[1]);
		expect(spreadPct(mixed, { rangedDmgPct: 3 })[0]).toBe(mixed[0]);
	});

	it("never take a line past the game's limit (16 %)", async () => {
		const hat = V(1, 'hat', [L('fireResPct', 15)]);
		expect(resRoom(hat, 5, 'fireResPct')).toBe(1);
		expect(resRoom(hat, 5, 'airResPct')).toBe(5);
		expect(resRoom(withPct(hat, { fireResPct: 1 }), 5, 'fireResPct')).toBe(1);
		expect(resClass(hat, 5, ['fireResPct', 'airResPct'])).toBe('1,5');
		expect(resClass(V(1, 'hat', [L('fireResPct', 16)]), 5, ['fireResPct'])).toBe('');
		// the air points fill the only item with room for fire: they move to the hat
		const two = [withPct(hat, { airResPct: 5 }), withPct(V(2, 'cape', []), { airResPct: 5 })];
		const out = spreadRes(two, { airResPct: 5, fireResPct: 5 }, 5);
		expect(pctTotals(out, RES_STATS)).toEqual({ fireResPct: 5, airResPct: 5 });
		for (const v of out) expect(v.stats.fireResPct ?? 0).toBeLessThanOrEqual(16);

		// worn: 15 + 13 % of their own, and room for 1 + 3 + 5
		const worn = [
			item(1, 'hat', [L('fireResPct', 15)]),
			item(2, 'boots', [L('fireResPct', 13)]),
			item(3, 'cape', [L('agility', 10)]),
			item(4, 'cape', [L('agility', 50)])
		];
		const small: GameData = { ...data, items: worn };
		const reach = (value: number) =>
			solveQuery(small, query({ resPerItem: 5, pctPerItem: 1, targets: [{ stat: 'fireResPct', op: '>=', value }] }), getHighs);
		const met = await reach(37);
		expect(met.status).toBe('met');
		expect(met.builds[0].variants.map((v) => v.key).sort()).toEqual(['1+pct:fireResPct:1', '2+pct:fireResPct:3', '4+pct:fireResPct:5']);
		const past = await reach(38);
		expect(past.status).toBe('closest');
		expect(past.builds[0].evaluation.total.fireResPct).toBe(37);
	});

	for (const [fire, air, resPerItem] of [
		[8, 4, 5],
		[13, 0, 3]
	])
		it(`solver finds the best build with ${fire} % fire and ${air} % air to reach (vs brute force)`, async () => {
			const q = query({
				pctPerItem: 2,
				resPerItem,
				targets: [
					{ stat: 'ap', op: '>=', value: 10 },
					{ stat: 'fireResPct', op: '>=', value: fire },
					{ stat: 'airResPct', op: '>=', value: air }
				],
				exos: [{ stat: 'ap', value: 1, count: 1 }]
			});
			const res = await solveQuery(data, q, getHighs);
			const vs = res.builds[0].variants;
			expect(res.status).toBe('met');
			expect(res.builds[0].score).toBeCloseTo(bruteForce(q), 6);
			// no more than asked for
			expect(res.builds[0].evaluation.total.fireResPct).toBe(fire);
			for (const v of vs) {
				const overs = Object.entries(v.pctOver ?? {});
				if (hasResOver(v)) expect(overs.reduce((a, [, n]) => a + n!, 0)).toBeLessThanOrEqual(resPerItem);
				expect(!!v.pctOver && !!(v.exo || v.trans)).toBe(false);
			}
		});

	it('out of reach without them', async () => {
		const res = await solveQuery(data, query({ targets: [{ stat: 'fireResPct', op: '>=', value: 8 }] }), getHighs);
		expect(res.status).toBe('closest');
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
		// no % distance: 100 → 110 → 132, twice
		expect(spellDamage(poison, stats, { range: 'ranged' }).normal.avg).toBe(264);
	});

	it('solver finds the best build with them (vs brute force)', async () => {
		for (const pctPerItem of [0, 2]) {
			const q = query({ maxPassives: true, pctPerItem });
			const res = await solveQuery(data, q, getHighs);
			expect(res.builds[0].score).toBeCloseTo(bruteForce(q), 6);
			expect(res.builds[0].evaluation.total.finalDmgPct).toBe(17); // Turquoise and Trompe-la-Mort
		}
		// an item left out: it may still be worn, without its bonus
		const part = query({ maxPassives: true, passivesOff: [739] });
		const res = await solveQuery(data, part, getHighs);
		expect(res.builds[0].score).toBeCloseTo(bruteForce(part), 6);
		expect(res.builds[0].evaluation.total.finalDmgPct).toBe(7);
		const off = await solveQuery(data, query({}), getHighs);
		expect(off.builds[0].evaluation.total.finalDmgPct).toBeUndefined();
	});
});

it('old links keep the options they were made with, and odd values stay in range', () => {
	expect(sanitizeQuery({})).toMatchObject({
		allowDracorunes: true,
		allowTrans: false,
		pctPerItem: 0,
		resPerItem: 0,
		maxPassives: false,
		passivesOff: []
	});
	expect(sanitizeQuery({ passivesOff: [6980, 1, 739, 739, 'x' as unknown as number] }).passivesOff).toEqual([739, 6980]);
	expect(sanitizeQuery({ resPerItem: 99 }).resPerItem).toBe(5);
	// a new search starts with other options
	expect(sanitizeQuery(defaultQuery())).toMatchObject({ allowDracorunes: false, allowTrans: true, pctPerItem: 1, resPerItem: 3 });
	expect(sanitizeQuery({ pctPerItem: 99 }).pctPerItem).toBe(3);
});
