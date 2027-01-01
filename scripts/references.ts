/**
 * Reference searches: varied classes, levels and settings, each with the best score known. Used by
 * scripts/compare.ts to see what a change to the solver costs or gains, in score and in time.
 */
import { sanitizeQuery, type SolveQuery } from '#lib/core/query.ts';
import { BENCHMARKS, RESISTANT_TARGET } from '#lib/core/test-realdata.ts';

export interface Reference {
	/** What it covers. */
	about: string;
	query: Partial<SolveQuery>;
	/** Best score known. */
	score: number;
	/**
	 * No build scores more than `score` × (1 + margin): shown by scripts/prove.ts (margin 0: nothing
	 * better at all). Unset: only the best score found so far.
	 */
	proven?: number;
}

const char = (breedId: number, level = 200) => ({ level, breedId, scrolls: true, allocation: {}, autoAllocate: true });
const min = (t: Partial<Record<SolveQuery['targets'][number]['stat'], number>>) =>
	Object.entries(t).map(([stat, value]) => ({ stat, op: '>=', value })) as SolveQuery['targets'];
const once = (...ids: number[]) => ids.map((spellId) => ({ spellId, casts: 1 }));
const AP_MP = [
	{ stat: 'ap' as const, value: 1, count: 1 },
	{ stat: 'mp' as const, value: 1, count: 1 }
];
const off = { allowDracorunes: false };

export const REFERENCES: Record<string, Reference> = {
	'hupper-draco': { about: 'Huppermage, 2 spells, Dracorunes', query: BENCHMARKS.hupper, score: 1481.66, proven: 0.001 },
	hupper: { about: 'Huppermage, 2 spells', query: { ...BENCHMARKS.hupper, ...off }, score: 1395.64, proven: 0.001 },
	'hupper-crit': { about: 'Huppermage, 6 spells, 4 exos, 3 Dofus imposed', query: BENCHMARKS.crit, score: 5629.5, proven: 0.001 },
	'hupper-res': {
		about: 'Huppermage: mêlée, 30 % résistances, Dracorunes, trans, overs',
		query: {
			character: char(17),
			targets: min({ ap: 12, mp: 5, vitality: 4100, earthResPct: 30, airResPct: 30, fireResPct: 30, waterResPct: 30 }),
			range: 'melee',
			allowTrans: true,
			lockedItems: [7115],
			exos: [...AP_MP, { stat: 'crit', value: 2, count: 2 }],
			pctPerItem: 1,
			resPerItem: 3,
			combo: once(13676, 13678, 13670, 13713, 13717, 13714),
			maxPassives: true,
			passivesOff: [6980, 31794]
		},
		score: 5454.025,
		proven: 0.005
	},
	'hupper-crit-res': {
		about: 'Huppermage: 90 % Critique, 30 % résistances, weapon hit, Dracorunes, trans, overs',
		query: {
			character: char(17),
			targets: min({ ap: 12, mp: 5, crit: 90, range: 4, fireResPct: 30, earthResPct: 30, airResPct: 30, waterResPct: 30, vitality: 4000 }),
			allowTrans: true,
			lockedItems: [32242],
			excludedClasses: ['prysmaradite'],
			exos: [...AP_MP, { stat: 'crit', value: 2, count: 2 }],
			pctPerItem: 1,
			resPerItem: 3,
			combo: [...once(13713, 14342, 13714, 13718), { spellId: -32242, casts: 2, range: 'melee', fm: 'air' }],
			maxPassives: true,
			passivesOff: [6980, 31794]
		},
		score: 9167.5,
		proven: 0.005
	},
	'eni-weapon': {
		about: 'Eniripsa: weapon hit, some Dracorunes, overs',
		query: {
			character: char(7),
			targets: min({ ap: 12, mp: 5, range: 4, vitality: 4000 }),
			lockedItems: [8698, 18043, 30949],
			exos: AP_MP,
			pctPerItem: 1,
			resPerItem: 3,
			combo: [...once(25802, 25873, 25876, 25872, 25875), { spellId: -30949, casts: 2, range: 'melee', fm: 'water' }],
			maxPassives: true,
			passivesOff: [6980, 20359, 31794],
			runesOff: ['ocre', 'pourpre', 'emeraude']
		},
		score: 9940.825,
		proven: 0.001
	},
	'eni-draco': { about: 'Eniripsa, 3 spells, PA and PM exos, Dracorunes', query: BENCHMARKS.eni, score: 3340.625, proven: 0.001 },
	eni: { about: 'Eniripsa, 3 spells, PA and PM exos', query: { ...BENCHMARKS.eni, ...off }, score: 3205.18, proven: 0.001 },
	iop: {
		about: 'Iop, mêlée, damage without crit',
		query: { character: char(8), targets: min({ ap: 12, mp: 6 }), range: 'melee', critMode: 'normal', combo: once(13124, 13125), ...off },
		score: 3332.5,
		proven: 0.001
	},
	cra: {
		about: 'Crâ, damage of crits only, trans runes, 8 PO',
		query: {
			character: char(9),
			targets: min({ ap: 11, mp: 5, range: 8 }),
			critMode: 'critical',
			allowTrans: true,
			combo: once(32429, 32433),
			...off
		},
		score: 2597.5,
		proven: 0.001
	},
	sacrieur: {
		about: 'Sacrieur, mêlée, life and résistances asked for, exos and overs',
		query: {
			character: char(11),
			targets: min({ ap: 12, mp: 6, vitality: 4500, resPctAll: 15 }),
			range: 'melee',
			exos: AP_MP,
			pctPerItem: 1,
			resPerItem: 3,
			combo: once(12751, 12746),
			...off
		},
		score: 2578.165,
		proven: 0.001
	},
	'sacrieur-best': {
		about: 'Sacrieur, one “best element” spell',
		query: { character: char(11), targets: min({ ap: 11, mp: 6 }), range: 'melee', combo: once(12741), ...off },
		score: 1073.125,
		proven: 0.001
	},
	sram: {
		about: 'Sram, poisons, Dracorunes and trans runes',
		query: { character: char(4), targets: min({ ap: 11, mp: 6 }), allowTrans: true, combo: once(12940, 12943) },
		score: 2089.26,
		proven: 0.001
	},
	feca: {
		about: 'Féca against a resistant target, average rolls',
		query: {
			character: char(1),
			targets: min({ ap: 12, mp: 5 }),
			rollMode: 'avg',
			targetRes: RESISTANT_TARGET,
			combo: once(13008, 13017),
			...off
		},
		score: 1765.425,
		proven: 0.001
	},
	'panda-150': {
		about: 'Pandawa level 150, Dracorunes',
		query: { character: char(12, 150), targets: min({ ap: 11, mp: 5 }), combo: once(12807, 12784) },
		score: 747.42,
		proven: 0.001
	},
	'sadida-100': {
		about: 'Sadida level 100',
		query: { character: char(10, 100), targets: min({ ap: 9, mp: 5 }), combo: once(13527, 13524), ...off },
		score: 427,
		proven: 0.001
	},
	'iop-60': {
		about: 'Iop level 60',
		query: { character: char(8, 60), targets: min({ ap: 8, mp: 4 }), range: 'melee', combo: once(13125, 13111), ...off },
		score: 332.92,
		proven: 0.001
	},
	'tank-draco': {
		about: 'Stats only: Vitalité and Intelligence, 30 % résistances, Dracorunes',
		query: BENCHMARKS.tank,
		score: 8225,
		proven: 0
	},
	tank: {
		about: 'Stats only: Vitalité, 20 % résistances',
		query: { character: char(17), targets: min({ ap: 11, mp: 5, resPctAll: 20 }), weights: { vitality: 1 }, ...off },
		score: 7205,
		proven: 0
	},
	prospection: {
		about: 'Stats only: Prospection and some Sagesse',
		query: { character: char(3), targets: min({ ap: 10, mp: 5 }), weights: { prospecting: 3, wisdom: 1 }, ...off },
		score: 2850,
		proven: 0
	}
};

/** A reference as a full query (no alternatives: they are not compared). */
export const referenceQuery = (name: string, timeLimit: number): SolveQuery =>
	sanitizeQuery({
		weights: {},
		range: 'ranged',
		critMode: 'expected',
		rollMode: 'max',
		allowDracorunes: true,
		combo: [],
		...REFERENCES[name].query,
		alternatives: 0,
		timeLimit
	});
