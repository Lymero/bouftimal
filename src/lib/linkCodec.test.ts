import { describe, expect, it } from 'vitest';
import type { LinkedBuild } from './buildLink';
import { defaultQuery, sanitizeQuery, type SolveQuery } from './core/query';
import { STAT_KEYS } from './core/stats';
import { LINKED_QUERY_FIELDS, decodeLink, encodeLink } from './linkCodec';

/** A query with every field away from its default. */
const full = (): SolveQuery =>
	sanitizeQuery({
		character: {
			level: 187,
			breedId: 7,
			scrolls: false,
			autoAllocate: false,
			allocation: { vitality: 3, intelligence: 398, agility: 1500 }
		},
		targets: [
			{ stat: 'ap', op: '>=', value: 12 },
			{ stat: 'resPctAll', op: '<=', value: 33.5, weight: 2.25 },
			{ stat: 'resPctMain', op: '>=', value: 30 },
			{ stat: 'crit', op: '=', value: -7, weight: 0 }
		],
		weights: { vitality: 0.1, intelligence: 1 / 3, fireDamage: 12, reflect: -0.07 },
		combo: [
			{ spellId: 25861, casts: 1 },
			{ spellId: -32238, casts: 20, fm: 'water', range: 'melee' },
			{ spellId: 13718, casts: 3, range: 'ranged' }
		],
		damageWeight: -2,
		range: 'melee',
		targetRes: { pct: { neutral: -20, air: 50 }, fixed: { fire: 4999 }, crit: 30, ranged: -15, melee: 12 },
		critMode: 'critical',
		rollMode: 'avg',
		allowDracorunes: false,
		lockedItems: [7754, 739, 6980],
		excludedItems: [32121, 5, 30000],
		excludedClasses: ['trophy', 'mount', 'weapon'],
		alternatives: 5,
		minSetItemLevel: 0,
		setLevelGap: 0,
		exos: [
			{ stat: 'ap', value: 1, count: 1 },
			{ stat: 'crit', value: 4, count: 15 },
			{ stat: 'intelligence', value: 0.5, count: 2 }
		],
		allowTrans: true,
		pctPerItem: 3,
		resPerItem: 5,
		maxPassives: true,
		passivesOff: [6980, 739],
		runesOff: ['ebene', 'ocre'],
		critStep: 5,
		timeLimit: 3600
	});
const sorted = (q: SolveQuery) => ({
	...q,
	lockedItems: [...q.lockedItems].sort((a, b) => a - b),
	excludedItems: [...q.excludedItems].sort((a, b) => a - b)
});

describe('compact share links', () => {
	it('round-trip every query field (item lists come back in id order)', () => {
		const q = full();
		expect(decodeLink(encodeLink(q))!.query).toEqual(sorted(q));
		const d = sanitizeQuery(defaultQuery());
		expect(decodeLink(encodeLink(d))!.query).toEqual(d);
		expect(decodeLink(encodeLink(defaultQuery()))!.builds).toEqual([]);
	});

	it('write every field of the query (a new field must be added to linkCodec.ts)', () => {
		expect(Object.keys(sanitizeQuery(defaultQuery())).sort()).toEqual([...LINKED_QUERY_FIELDS].sort());
	});

	it('know every stat by its place (a name written out in full would take far more room)', () => {
		const weights = Object.fromEntries(STAT_KEYS.map((s) => [s, 1]));
		const text = encodeLink({ ...defaultQuery(), weights });
		expect(decodeLink(text)!.query.weights).toEqual(weights);
		expect(text.length).toBeLessThan(((2 * STAT_KEYS.length + 30) * 4) / 3);
		// a name the lists don't know still goes through, written whole
		const builds = [{ i: [['13642', 'someNewStat', 2]], a: {} }] as unknown as LinkedBuild[];
		const odd = encodeLink(defaultQuery(), builds);
		expect(new TextDecoder().decode(Buffer.from(odd, 'base64url'))).toContain('someNewStat');
		expect(decodeLink(odd)!.builds).toEqual(builds);
	});

	it('round-trip builds: Dracorunes, trans runes, exos, points, alternatives', () => {
		const first: LinkedBuild = {
			i: [
				['20356:pourpre:air:fire', 'mp', 1],
				['14169'],
				['13642', 'ap', 1],
				['15190:ebene::'],
				['32121'],
				['14162:ivoire:water:neutral+trans:critDamage:pata'],
				['32238+trans:rangedDmgPct:ta'],
				['14095:ivoire:water:neutral+pct:spellDmgPct:2:rangedDmgPct:1'],
				['14096+pct:weaponDmgPct:10'],
				['14097+pct:neutralResPct:1:airResPct:4'],
				['7754']
			],
			a: { intelligence: 398, vitality: 3 }
		};
		const alt: LinkedBuild = {
			i: [
				...first.i.filter((x) => x[0] !== '14169' && x[0] !== '32238+trans:rangedDmgPct:ta'),
				['14170+trans:vitality:rata'],
				['32239', 'crit', 4]
			],
			a: { intelligence: 400 }
		};
		const odd: LinkedBuild = { i: [['123:someNewRune:fire:air'], ['13642', 'ap', 2]], a: {} };
		const r = decodeLink(encodeLink(defaultQuery(), [first, alt, odd]))!;
		const set = (b: LinkedBuild) => ({ i: b.i.map((x) => JSON.stringify(x)).sort(), a: b.a });
		expect(r.builds.map(set)).toEqual([first, alt, odd].map(set));
	});

	it('keep a typical search with 3 builds short enough for a chat message', () => {
		const q = { ...defaultQuery(), character: { ...defaultQuery().character, breedId: 7 } };
		q.combo = [25861, 25860, 25856].map((spellId) => ({ spellId, casts: 1 }));
		q.exos = [
			{ stat: 'ap', value: 1, count: 1 },
			{ stat: 'mp', value: 1, count: 1 }
		];
		const items = [
			'694', '7711', '7754', '12719', '13641', '13642+exo:mp:1', '13762', '14161:pourpre:earth:fire',
			'14162:pourpre:water:fire', '14169', '15190:pourpre:earth:fire+exo:ap:1', '18700:pourpre:water:fire',
			'20356:pourpre:air:fire', '30453', '30455', '32121'
		].map((k) => {
			const [key, exo] = k.split('+exo:');
			const [stat, value] = exo?.split(':') ?? [];
			return (exo ? [key, stat, Number(value)] : [key]) as LinkedBuild['i'][number];
		}); // prettier-ignore
		const b0 = { i: items, a: { intelligence: 398 } };
		const b1 = { i: [...items.slice(2), ['8000'], ['9000']] as LinkedBuild['i'], a: { intelligence: 395, vitality: 3 } };
		const b2 = { i: [...items.slice(0, 14), ['10000:pourpre:air:fire']] as LinkedBuild['i'], a: { intelligence: 398 } };
		const link = `https://bouftimal.org/#s=${encodeLink(q, [b0, b1, b2])}&l=fr`;
		expect(link.length).toBeLessThan(260);
	});

	it('reject text that is not such a link', () => {
		const text = encodeLink(full(), [{ i: [['13642', 'ap', 1]], a: {} }]);
		expect(decodeLink('')).toBeNull();
		expect(decodeLink('%%%')).toBeNull();
		expect(decodeLink(text.slice(0, 20))).toBeNull();
		expect(decodeLink('B' + text.slice(1))).toBeNull(); // another format version
		// an old link's query part is not read as a new one
		expect(decodeLink(btoa(JSON.stringify(defaultQuery())).replace(/=+$/, ''))).toBeNull();
		// a count larger than what is left fails at once instead of looping
		expect(decodeLink(Buffer.from([1, 200, 1, 7, 0, 0, 255, 255, 255, 3]).toString('base64url'))).toBeNull();
	});
});
