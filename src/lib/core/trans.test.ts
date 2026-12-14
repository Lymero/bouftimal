import { describe, expect, it } from 'vitest';
import { assignExos } from './exo';
import { item } from './test-fixtures';
import {
	TRANS_RUNES,
	assignTrans,
	placeFinalities,
	bestTransRunes,
	transFits,
	transVariants,
	withTrans,
	withoutTrans,
	type TransRune
} from './trans';
import type { ItemVariant } from './types';
import { pruneDominated, type Candidate } from './prepare';
import type { StatKey, StatVec } from './stats';

const rune = (stat: StatKey, rank: TransRune['rank']) => TRANS_RUNES.find((r) => r.stat === stat && r.rank === rank)!;
const variant = (stats: StatVec, slot: ItemVariant['item']['slot'] = 'hat', extra: Partial<ItemVariant> = {}): ItemVariant => ({
	item: item(1, slot, []),
	key: '1',
	stats,
	...extra
});

describe('runes de transcendance', () => {
	it('has the in-game values', () => {
		expect(rune('crit', 'pata').value).toBe(2);
		expect(rune('critDamage', 'pata').value).toBe(8);
		expect(rune('spellDmgPct', 'ta').value).toBe(1);
		expect(rune('vitality', 'rata').value).toBe(100);
		expect(rune('fireDamage', 'rata').value).toBe(6);
		expect(rune('power', 'pata').value).toBe(9);
	});

	it('has the wiki values for the runes left out before', () => {
		expect(rune('critRes', 'pata')).toMatchObject({ value: 12, cap: 10 });
		expect(rune('critRes', 'ta')).toMatchObject({ value: 9, cap: 17 });
		expect(rune('pods', 'rata')).toMatchObject({ value: 400, cap: 84 });
	});

	it('cap: the line before the rune may be at most the max pre-transcended stat', () => {
		expect(transFits({ vitality: 301 }, rune('vitality', 'ta'))).toBe(true);
		expect(transFits({ vitality: 302 }, rune('vitality', 'ta'))).toBe(false);
		expect(transFits({ vitality: 204 }, rune('vitality', 'pata'))).toBe(true);
		expect(transFits({ vitality: 205 }, rune('vitality', 'pata'))).toBe(false);
		expect(transFits({ vitality: 105 }, rune('vitality', 'rata'))).toBe(true);
		expect(transFits({ vitality: 106 }, rune('vitality', 'rata'))).toBe(false);
		// Pata Cri up to 2 % crit, Ta Cri up to 6 %
		expect(transFits({ crit: 2 }, rune('crit', 'pata'))).toBe(true);
		expect(transFits({ crit: 3 }, rune('crit', 'pata'))).toBe(false);
		expect(transFits({ crit: 6 }, rune('crit', 'ta'))).toBe(true);
		expect(transFits({ crit: 7 }, rune('crit', 'ta'))).toBe(false);
		// Ta Do Per So up to 3 %
		expect(transFits({ spellDmgPct: 3 }, rune('spellDmgPct', 'ta'))).toBe(true);
		expect(transFits({ spellDmgPct: 4 }, rune('spellDmgPct', 'ta'))).toBe(false);
		// a stat the item doesn't have (or has negative) always fits
		expect(transFits({}, rune('crit', 'pata'))).toBe(true);
		expect(transFits({ crit: -5 }, rune('crit', 'pata'))).toBe(true);
	});

	it('picks the best rank that fits, per stat', () => {
		const best = (stats: StatVec, stat: StatKey) => bestTransRunes(variant(stats)).find((r) => r.stat === stat);
		expect(best({ crit: 2 }, 'crit')?.rank).toBe('pata');
		expect(best({ crit: 5 }, 'crit')?.rank).toBe('ta');
		expect(best({ crit: 7 }, 'crit')).toBeUndefined();
		expect(best({ critDamage: 6 }, 'critDamage')?.rank).toBe('ta');
		expect(best({ critDamage: 10 }, 'critDamage')).toBeUndefined();
		expect(best({ strength: 30 }, 'strength')?.rank).toBe('pata');
		expect(best({ strength: 20 }, 'strength')?.rank).toBe('rata');
	});

	it('only on forgemageable items (shields too) without an exo or a trans', () => {
		expect(bestTransRunes(variant({}, 'dofus'))).toEqual([]);
		expect(bestTransRunes(variant({}, 'pet'))).toEqual([]);
		expect(bestTransRunes(variant({}, 'shield')).length).toBeGreaterThan(0); // shields can take one
		expect(bestTransRunes(variant({ ap: 1 }, 'hat', { exo: { stat: 'ap', value: 1 } }))).toEqual([]);
		expect(bestTransRunes(withTrans(variant({}), rune('crit', 'ta')))).toEqual([]);
	});

	it('elemental trans only on items without a Dracorune', () => {
		const draco = variant({ fireDamage: 5 }, 'hat', { rune: { rune: 'pourpre', from: 'earth', to: 'fire' } });
		const stats = bestTransRunes(draco).map((r) => r.stat);
		expect(stats).toContain('crit');
		expect(stats).toContain('spellDmgPct');
		expect(stats).not.toContain('fireDamage');
		expect(stats).not.toContain('intelligence');
		expect(stats).not.toContain('power');
	});

	it('adds the rune to the stats and the key', () => {
		const [v] = transVariants(variant({ crit: 2, vitality: 200 }), (k) => k === 'crit');
		expect(v.stats).toEqual({ crit: 4, vitality: 200 });
		expect(v.key).toBe('1+trans:crit:pata');
		expect(v.trans).toEqual(rune('crit', 'pata'));
	});

	it('takes the trans off again', () => {
		const v = variant({ crit: 2, vitality: 200 }, 'hat', { key: '1:ocre:fire:earth' });
		expect(withoutTrans(withTrans(v, rune('crit', 'pata')))).toEqual(v);
		expect(withoutTrans(withTrans(v, rune('critDamage', 'pata'))).stats).toEqual(v.stats);
	});

	it('places trans by matching, one per item, after the exos, within the caps', () => {
		const hat = variant({ crit: 5 }); // Ta Cri only
		const cape = { ...variant({}), key: '2', item: item(2, 'cape', []) }; // Pata or Ta Cri
		const boots = { ...variant({}), key: '3', item: item(3, 'boots', []), exo: { stat: 'ap' as StatKey, value: 1 } };
		const out = assignTrans([hat, cape, boots], [rune('crit', 'ta'), rune('crit', 'pata')], [1, 1]);
		expect(out[0].trans).toEqual(rune('crit', 'ta'));
		expect(out[1].trans).toEqual(rune('crit', 'pata'));
		expect(out[2].trans).toBeUndefined();
		// more runes than items that can take them: the rest is left out
		const two = assignTrans([hat, cape], [rune('crit', 'pata')], [2]);
		expect(two.filter((v) => v.trans).length).toBe(1);
	});

	it('says which kinds outnumber the items they fit on', () => {
		const hat = variant({}); // fits Pata Cri
		const cape = { ...variant({ crit: 5 }), key: '2', item: item(2, 'cape', []) }; // Ta Cri only
		// two Pata Cri but only the hat fits one: {Pata Cri} is the Hall set
		const p = placeFinalities([hat, cape], [], [], [rune('crit', 'pata')], [2]);
		expect(p.variants.filter((v) => v.trans).length).toBe(1);
		expect(p.hall).toEqual(['t:crit:pata']);
		// an exo and a trans on the same single item that fits both: the exo stays
		const q = placeFinalities([hat], [{ stat: 'ap', value: 1, count: 1 }], [1], [rune('crit', 'ta')], [1]);
		expect(q.variants[0].exo).toEqual({ stat: 'ap', value: 1 });
		expect(q.variants[0].trans).toBeUndefined();
		expect(q.hall).toEqual(['e:ap:1', 't:crit:ta']);
		// everything placed: no Hall set
		expect(placeFinalities([hat, cape], [], [], [rune('crit', 'ta'), rune('crit', 'pata')], [1, 1]).hall).toBeUndefined();
	});

	it('exos skip items with a trans', () => {
		const vs = [withTrans(variant({}), rune('crit', 'ta')), { ...variant({}), key: '2', item: item(2, 'cape', []) }];
		const out = assignExos(vs, [{ stat: 'ap', value: 1, count: 2 }], [2]);
		expect(out.filter((v) => v.exo).map((v) => v.item.id)).toEqual([2]);
	});

	it('pre-filter keeps an item that a bigger trans makes the better one', () => {
		// A has more Dommages Critiques, but only fits Ta Do Cri (+6, up to 8): 5 + 6 = 11.
		// B fits Pata Do Cri (+8, up to 4): 4 + 8 = 12.
		const a: Candidate = { variant: { item: item(1, 'hat', []), key: '1', stats: { critDamage: 5 } }, dnf: null, copies: 1 };
		const b: Candidate = { variant: { item: item(2, 'hat', []), key: '2', stats: { critDamage: 4 } }, dnf: null, copies: 1 };
		const spec = { objectives: [{ critDamage: 1 }], dims: new Map() };
		expect(pruneDominated([a, b], spec, new Set()).map((c) => c.variant.key)).toEqual(['1']);
		expect(pruneDominated([a, b], spec, new Set(), ['critDamage']).map((c) => c.variant.key)).toEqual(['1', '2']);
	});
});
