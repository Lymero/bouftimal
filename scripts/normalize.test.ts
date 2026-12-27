import { describe, expect, it } from 'vitest';
import {
	effectText,
	otherEffects,
	isGameMasterItem,
	normalizeItem,
	normalizeSet,
	normalizeSpell,
	subSpellLookups,
	spellDamageLines,
	resolveOptions,
	maskTokens,
	type RawItem,
	type RawSpellEffect
} from './normalize';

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

	it('counts the passives listed in PASSIVE_STATS as stats (Dofus Tacheté: +20 Dommages)', () => {
		const raw: RawItem = { ...harebourgRing, id: 7112, effects: [{ from: 30, to: 0, characteristic: 87, effectId: 420 }] };
		const it = normalizeItem(raw, new Map([[9, 3]]), new Map(), ops)!;
		expect(it.lines).toEqual([
			{ stat: 'critRes', min: 30, max: 30 },
			{ stat: 'damage', min: 20, max: 20 }
		]);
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

describe('weapon hits', () => {
	// Shape of a DofusDB weapon: hit effects are category 2, next to the weapon's stats.
	const weapon: RawItem = {
		id: 1,
		name: { fr: 'Arc test' },
		level: 100,
		typeId: 2,
		apCost: 4,
		criticalHitProbability: 25,
		criticalHitBonus: 5,
		minRange: 2,
		range: 6,
		effects: [
			{ from: 20, to: 0, characteristic: 10, effectId: 118 },
			{ from: 11, to: 15, characteristic: 0, effectId: 98, category: 2 },
			{ from: 5, to: 0, characteristic: 0, effectId: 91, category: 2 },
			{ from: 1, to: 0, characteristic: 0, effectId: 101, category: 2 }
		]
	};

	it('keeps the damage and steal lines, AP cost, crit and range', () => {
		const it = normalizeItem(weapon, new Map([[2, 2]]), new Map(), ops)!;
		expect(it.slot).toBe('weapon');
		expect(it.lines).toEqual([{ stat: 'strength', min: 20, max: 20 }]);
		expect(it.hit).toEqual({
			apCost: 4,
			critChance: 25,
			critBonus: 5,
			minRange: 2,
			range: 6,
			lines: [
				{ element: 'air', min: 11, max: 15, kind: 'damage' },
				{ element: 'water', min: 5, max: 5, kind: 'steal' }
			]
		});
	});

	it('has no hit when the weapon deals no damage', () => {
		const it = normalizeItem({ ...weapon, effects: weapon.effects.slice(3) }, new Map([[2, 2]]), new Map(), ops)!;
		expect(it.hit).toBeUndefined();
	});
});

describe('normalizeSet', () => {
	it('keeps per-threshold bonuses and pads to the item count', () => {
		const s = normalizeSet(
			{
				id: 270,
				name: { fr: 'Panoplie du Comte Harebourg' },
				items: [14076, 14077, 14078],
				effects: [
					[],
					[
						{ from: 300, characteristic: 11, effectId: 125 },
						{ from: 1, characteristic: 19, effectId: 117 }
					]
				]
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
		const s = normalizeSet({ id: 1, name: { fr: 'Panoplie' }, items: [{ id: 2411 }, { id: 2414 }], effects: [[], []] }, ops)!;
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
		const effects = [
			{ effectId: 1160, diceNum: 500, diceSide: 2, targetMask: 'A', triggers: 'I' },
			{ effectId: 1160, diceNum: 500, diceSide: 2, targetMask: 'A', triggers: 'CC' }
		];
		expect(spellDamageLines(effects, sub)).toEqual([{ element: 'fire', min: 20, max: 22, kind: 'damage' }]);
	});

	it('keeps grades ordered and drops non-damage spells', () => {
		const sd = normalizeSpell({ id: 13669, name: { fr: 'Éther' } }, 17, [
			{
				id: 2,
				spellId: 13669,
				grade: 2,
				minPlayerLevel: 66,
				apCost: 3,
				criticalHitProbability: 10,
				effects: [{ effectId: 98, diceNum: 20, diceSide: 22, targetMask: 'a,A' }],
				criticalEffect: []
			},
			{
				id: 1,
				spellId: 13669,
				grade: 1,
				minPlayerLevel: 1,
				apCost: 3,
				criticalHitProbability: 10,
				effects: [{ effectId: 98, diceNum: 15, diceSide: 17, targetMask: 'a,A' }],
				criticalEffect: []
			}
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

describe('spell conditions (target masks, random, tooltip-only lines)', () => {
	const fx = (effectId: number, roll: number, targetMask: string, more: Partial<RawSpellEffect> = {}): RawSpellEffect => ({
		effectId,
		diceNum: roll,
		diceSide: roll + 3,
		targetMask,
		triggers: 'I',
		...more
	});

	it('splits masks outside braces', () => {
		expect(maskTokens('A,ICH{11,12,13},*Ct33276=2')).toEqual(['A', 'ICH{11,12,13}', '*Ct33276=2']);
	});

	it('drops tooltip-only lines', () => {
		// Éboulement: the 12-15 line is the triggered damage, shown in the tooltip only
		expect(spellDamageLines([fx(97, 31, 'a,A'), fx(97, 12, 'A', { forClientOnly: true })])).toEqual([
			{ element: 'earth', min: 31, max: 34, kind: 'damage' }
		]);
	});

	it('one fresh cast: lines that need a state are dropped when others do not', () => {
		// Tempête de Puissance: bonus lines need the target to be in its state
		expect(spellDamageLines([fx(99, 27, 'g,A'), fx(99, 27, 'A,E590'), fx(99, 38, 'A,E591')])).toEqual([
			{ element: 'fire', min: 27, max: 30, kind: 'damage' }
		]);
	});

	it('same lines per target state: one hit on the best element (Drain Élémentaire)', () => {
		const lines = spellDamageLines([fx(92, 23, 'A,E292'), fx(94, 23, 'A,E290'), fx(91, 23, 'A,E291'), fx(93, 23, 'A,E293')]);
		expect(lines).toEqual([{ element: 'earth', min: 23, max: 26, kind: 'steal', pick: 'best', alts: ['earth', 'fire', 'water', 'air'] }]);
	});

	it('caster states with different damage: the best one (Pandawa Sobre / Saoul)', () => {
		expect(spellDamageLines([fx(98, 28, 'A,*E3531'), fx(98, 34, 'A,*E498')])).toEqual([
			{ element: 'air', min: 34, max: 37, kind: 'damage' }
		]);
	});

	it('random outcomes count with their chance (Tromperie tiers, Topkaj)', () => {
		const tiers = [19, 28].flatMap((roll, t) => [93, 91, 94, 92].map((id, i) => fx(id, roll, `A,*E${5538 + i * 4 + t}`)));
		const lines = spellDamageLines(tiers, undefined, resolveOptions({}, 6));
		expect(lines).toEqual([
			{ element: 'air', min: 19, max: 22, kind: 'steal', pick: 'random', alts: ['air', 'water', 'fire', 'earth'], share: 0.5 },
			{ element: 'air', min: 28, max: 31, kind: 'steal', pick: 'random', alts: ['air', 'water', 'fire', 'earth'], share: 0.5 }
		]);
		const topkaj = spellDamageLines([1, 2, 3].map((group) => fx(99, 13 + 3 * group, 'A', { random: 16.67, group })));
		expect(topkaj.map((l) => l.share)).toEqual([1 / 3, 1 / 3, 1 / 3].map((x) => Math.round(x * 1e6) / 1e6));
	});

	it('"selon l\'élément de la rune": one element; other 4-element spells hit in all', () => {
		const four = [92, 94, 91, 93].map((id) => fx(id, 15, 'A,*E296'));
		const rune = resolveOptions({ description: { fr: "Déclenche une rune [...] selon l'élément de la rune." } }, 17);
		expect(spellDamageLines(four, undefined, rune)).toHaveLength(1);
		const glas = resolveOptions({ description: { fr: 'Occasionne des dommages Feu, Eau, Air et Terre aux ennemis en zone.' } }, 5);
		expect(spellDamageLines(four, undefined, glas)).toHaveLength(4);
	});

	it('rebounds on entities without the state the spell just applied do not hit the target again', () => {
		const sub = (id: number) =>
			id === 2
				? [
						{ effectId: 950, diceNum: 0, diceSide: 0, value: 5309, targetMask: 'a,A', triggers: 'I' },
						fx(98, 31, 'A'),
						fx(1160, 3, 'a,A', { diceSide: 1 })
					]
				: id === 3
					? [fx(98, 31, 'A,e5309')]
					: undefined;
		expect(spellDamageLines([fx(1160, 2, 'a,A', { diceSide: 1 })], sub)).toEqual([{ element: 'air', min: 31, max: 34, kind: 'damage' }]);
	});

	it('a critical hit casts sub-spells with their own critical effects (Flèche Tyrannique, Harmattan)', () => {
		const level = (id: number) =>
			id === 2
				? { effects: [fx(99, 20, 'a,A', { triggers: 'TE' })], criticalEffect: [fx(99, 24, 'a,A', { triggers: 'TE' })] }
				: { effects: [fx(98, 31, 'A')], criticalEffect: [] };
		const cast = (id: number) => [fx(1160, id, 'a,A', { diceSide: 1 })];
		const subs = subSpellLookups(level);
		expect(spellDamageLines(cast(2), subs.normal)[0].min).toBe(20);
		expect(spellDamageLines(cast(2), subs.critical)[0].min).toBe(24);
		// no critical effects of its own: the normal ones
		expect(spellDamageLines(cast(3), subs.critical)[0].min).toBe(31);
	});

	it('the higher line on a shielded target is left out (Flèche Perforante)', () => {
		expect(spellDamageLines([fx(98, 38, 'A,pb'), fx(98, 44, 'A,PB')])).toEqual([{ element: 'air', min: 38, max: 41, kind: 'damage' }]);
	});

	it('rules for conditions only the description tells (SPELL_RULES)', () => {
		const lines = (id: number, effects: RawSpellEffect[]) => spellDamageLines(effects, undefined, resolveOptions({ id }, 1));
		// Pyrolyse: one line per size of the Bellaura, the highest counts
		expect(lines(33311, [fx(94, 18, 'A'), fx(94, 29, 'A'), fx(94, 23, 'A')])).toEqual([
			{ element: 'fire', min: 29, max: 32, kind: 'steal' }
		]);
		// Cascade: the same line in three zones, one hit per target
		expect(lines(12823, [fx(96, 24, 'A,K'), fx(96, 24, 'A'), fx(96, 24, 'A')])).toEqual([
			{ element: 'water', min: 24, max: 27, kind: 'damage' }
		]);
		// Flèche Persécutrice: the delayed hit needs a target out of sight
		expect(lines(32433, [fx(93, 34, 'a,A'), fx(98, 34, 'a,A', { delay: 1 })])).toEqual([
			{ element: 'air', min: 34, max: 37, kind: 'steal' }
		]);
		// Concentration de Chakra: a life steal per trap that hits, not a poison
		expect(lines(12903, [fx(2828, 12, 'A', { duration: 1 })])).toEqual([
			{ element: 'neutral', min: 12, max: 15, kind: 'steal', pick: 'best', perTrap: true }
		]);
		// Chardons Ardents: a poison without fixed damage
		expect(lines(13517, [fx(99, 8, 'A', { triggers: 'TE' })])).toEqual([
			{ element: 'fire', min: 8, max: 11, kind: 'poison', turns: 1, noFixed: true }
		]);
	});

	it('"selon son contenu": one element (Mot Alchimique)', () => {
		const opts = resolveOptions({ description: { fr: 'Elle occasionne des dommages selon son contenu aux ennemis.' } }, 7);
		expect(
			spellDamageLines(
				[97, 99, 96, 98].map((id) => fx(id, 20, 'A')),
				undefined,
				opts
			)
		).toEqual([{ element: 'earth', min: 20, max: 23, kind: 'damage', pick: 'best', alts: ['earth', 'fire', 'water', 'air'] }]);
	});
});

describe('other item effects', () => {
	it('fills effect templates', () => {
		expect(effectText('#1{{~1~2 à }}#2 Force', { from: 10, to: 15 })).toBe('10 à 15 Force');
		expect(effectText('#1{{~1~2 à }}#2 Force', { from: 10, to: 0 })).toBe('10 Force');
		expect(effectText('Repousse de #1 case{{~ps}}', { from: 2 })).toBe('Repousse de 2 cases');
		expect(effectText('Repousse de #1 case{{~ps}}', { from: 1 })).toBe('Repousse de 1 case');
		expect(effectText('Lance {{spell,24510,1::<color=#ebc304>Téléfrag</color>}} (#3 tours)', { from: 0, value: 2 })).toBe(
			'Lance Téléfrag (2 tours)'
		);
	});

	it('keeps weapon hits, class-spell bonuses, special effects; drops the rest', () => {
		const infos = new Map([
			[118, { description: { fr: '#1{{~1~2 à }}#2 Force' } }],
			[99, { description: { fr: '#1{{~1~2 à }}#2 dommages Feu' } }],
			[281, { description: { fr: '#1 : +#3 Portée maximale' } }],
			[981, { description: { fr: 'Lié au personnage' } }],
			[984, { description: {} }]
		]);
		const raw = {
			id: 1,
			name: { fr: 'X' },
			level: 200,
			typeId: 1,
			description: { fr: 'Au début du tour, <b>+10 %</b> dommages.' },
			effects: [
				{ effectId: 118, characteristic: 10, from: 50, to: 0 },
				{ effectId: 99, characteristic: -1, category: 2, from: 11, to: 15 },
				{ effectId: 99, characteristic: -1, category: 2, from: 11, to: 15 },
				{ effectId: 281, characteristic: 0, category: 3, from: 13139, to: 0 },
				{ effectId: 981, characteristic: 0, category: 0, from: 0, to: 0 },
				{ effectId: 984, characteristic: 0, category: 0, from: 0, to: 0 }
			]
		} as RawItem;
		expect(otherEffects(raw, infos, (id) => (id === 13139 ? { fr: 'Éther' } : undefined)).map((o) => o.fr)).toEqual([
			'11 à 15 dommages Feu',
			'Éther : Portée maximale',
			'Au début du tour, +10 % dommages.'
		]);
	});

	it('shows the passive spell of Dofus and legendary items, not their lore', () => {
		const raw = {
			id: 20360,
			name: { fr: 'Diadème de Ganymède' },
			level: 200,
			typeId: 16,
			description: { fr: '« Quand une jeune âme quitte le temple... »' },
			effects: [{ effectId: 984, characteristic: 0, category: 0, from: 0, to: 0 }],
			possibleEffects: [{ effectId: 1175, diceNum: 11361, diceSide: 1 }]
		} as RawItem;
		const passive = (id: number) =>
			id === 11361
				? {
						fr: '{{spell,11361,1::Sagesse de Ganymède}} :\n• Le porteur gagne 2 PA les tours pairs, mais perd 1 PA et 1 PM les tours impairs.'
					}
				: undefined;
		expect(otherEffects(raw, new Map([[984, { description: {} }]]), undefined, passive).map((o) => o.fr)).toEqual([
			'Sagesse de Ganymède :\n• Le porteur gagne 2 PA les tours pairs, mais perd 1 PA et 1 PM les tours impairs.'
		]);
	});

	it('shows the description for any tooltip effect without text of its own', () => {
		const infos = new Map([
			[2800, { description: { fr: '' }, showInTooltip: true }],
			[981, { description: { fr: 'Lié au personnage' }, showInTooltip: true }]
		]);
		const raw = {
			id: 1,
			name: { fr: 'X' },
			level: 200,
			typeId: 1,
			description: { fr: 'Passif : +1 PM au début du tour.' },
			effects: [{ effectId: 2800, characteristic: 0, category: 0, from: 0, to: 0 }]
		} as RawItem;
		expect(otherEffects(raw, infos).map((o) => o.fr)).toEqual(['Passif : +1 PM au début du tour.']);
		// lore text alone is not an effect
		expect(otherEffects({ ...raw, effects: [] }, infos)).toEqual([]);
	});
});
