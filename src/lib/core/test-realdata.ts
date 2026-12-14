/**
 * Real game data for the regression tests and the benchmark script: the committed
 * static/data/game.json, the benchmark queries, and a way to rebuild a build from its item keys.
 *
 * After a data refresh (npm run fetch-data) items and spells can change, and the pinned values
 * in benchmarks.test.ts and realdata.test.ts with them: re-run the tests, check that the
 * differences come from the patch, and update the pins.
 */
import { readFileSync } from 'node:fs';
import { dracoruneVariants } from './dracorune';
import { resolveItemStats } from './items';
import { sanitizeQuery, type SolveQuery } from './query';
import type { TargetRes } from './damage';
import type { Characteristic, StatKey } from './stats';
import type { GameData, ItemVariant, RollMode } from './types';

let cached: GameData | undefined;
export function gameData(): GameData {
	cached ??= JSON.parse(readFileSync(new URL('../../../static/data/game.json', import.meta.url), 'utf8')) as GameData;
	return cached;
}

const lvl200 = (breedId: number) => ({ level: 200, breedId, scrolls: true, allocation: {}, autoAllocate: true });
const ap12mp6 = (range: number) =>
	[
		{ stat: 'ap', op: '>=', value: 12 },
		{ stat: 'mp', op: '>=', value: 6 },
		{ stat: 'range', op: '>=', value: range }
	] as SolveQuery['targets'];

/** The benchmark queries (scripts/bench.ts runs them on the full data). */
export const BENCHMARKS = {
	// Huppermage 200, Onde Céleste + Surcharge Runique, PA 12 / PM 6 / PO 6
	hupper: {
		character: lvl200(17),
		targets: ap12mp6(6),
		combo: [
			{ spellId: 13708, casts: 1 }, // Onde Céleste
			{ spellId: 13724, casts: 1 } // Surcharge Runique
		]
	},
	// Eniripsa 200, three fire spells, PA 12 / PM 6 / PO 5, one PA and one PM exo
	eni: {
		character: lvl200(7),
		targets: ap12mp6(5),
		combo: [
			{ spellId: 25861, casts: 1 }, // Chœur Strident
			{ spellId: 25860, casts: 1 }, // Mot Turbulent
			{ spellId: 25856, casts: 1 } // Vacarme
		],
		exos: [
			{ stat: 'ap', value: 1, count: 1 },
			{ stat: 'mp', value: 1, count: 1 }
		]
	},
	// Huppermage crit build: 6 spells, no Dracorunes, PA/PM/PO/crit exos, 3 Dofus locked
	crit: {
		character: lvl200(17),
		targets: ap12mp6(6),
		lockedItems: [7754, 6980, 739], // Dofus Ocre, Vulbis, Turquoise
		exos: [
			{ stat: 'ap', value: 1, count: 1 },
			{ stat: 'range', value: 1, count: 1 },
			{ stat: 'mp', value: 1, count: 1 },
			{ stat: 'crit', value: 4, count: 1 }
		],
		// Volcan, Lances Telluriques, Onde Céleste, Tribut, Tison, Torrent Arcanique
		combo: [13718, 13709, 13708, 13713, 13712, 14342].map((spellId) => ({ spellId, casts: 1 })),
		allowDracorunes: false
	},
	// Stats only: Huppermage PA 12 / PM 6, 30 % res everywhere, max Vitalité + 2 × Intelligence
	tank: {
		character: lvl200(17),
		targets: [
			{ stat: 'ap', op: '>=', value: 12 },
			{ stat: 'mp', op: '>=', value: 6 },
			{ stat: 'resPctAll', op: '>=', value: 30 }
		],
		weights: { vitality: 1, intelligence: 2 },
		combo: []
	}
} satisfies Record<string, Partial<SolveQuery>>;

export type BenchmarkName = keyof typeof BENCHMARKS;

/** A benchmark as a full query, with the bench defaults and any override. */
export function benchmarkQuery(name: BenchmarkName, over: Partial<SolveQuery> = {}): SolveQuery {
	const preset: Partial<SolveQuery> = BENCHMARKS[name];
	return sanitizeQuery({
		weights: {},
		range: 'ranged',
		critMode: 'expected',
		rollMode: 'max',
		allowDracorunes: true,
		alternatives: 0,
		...preset,
		...over
	});
}

/** The game data with only these items (sets, spells and classes unchanged). */
export function withItems(data: GameData, ids: Iterable<number>): GameData {
	const keep = new Set(ids);
	return { ...data, items: data.items.filter((i) => keep.has(i.id)) };
}

/**
 * Rebuilds a worn item from its key as the solver writes it: "id", "id:rune:from:to" or
 * "id:ebene", optionally followed by "+exo:stat:value".
 */
export function variantFromKey(data: GameData, key: string, roll: RollMode = 'max'): ItemVariant {
	const [base, exo] = key.split('+exo:');
	const item = data.items.find((i) => i.id === Number(base.split(':')[0]));
	if (!item) throw new Error(`no item ${base}`);
	const stats = resolveItemStats(item, roll);
	const v = base.includes(':') ? dracoruneVariants(item, stats).find((x) => x.key === base) : { item, key: base, stats };
	if (!v) throw new Error(`no Dracorune variant ${base}`);
	if (!exo) return v;
	const [stat, value] = exo.split(':') as [StatKey, string];
	return { ...v, key, exo: { stat, value: Number(value) }, stats: { ...v.stats, [stat]: (v.stats[stat] ?? 0) + Number(value) } };
}

/** A build as the tests pin it: its item keys and its characteristic points. */
export interface PinnedBuild {
	items: string[];
	allocation: Partial<Record<Characteristic, number>>;
}

/** A target with resistances in every form: %, fixed, Rés. critiques and Rés. distance. */
export const RESISTANT_TARGET: TargetRes = {
	pct: { fire: 20, air: 10, water: 15, earth: 5 },
	fixed: { fire: 30, air: 20 },
	crit: 25,
	ranged: 10
};

/**
 * The items of the best builds known for the benchmark queries: those of 90 s runs on the full
 * data, and of runs on the level 200 items alone (which beat them on two queries). On this pool
 * the solver finds every one of them again in a few seconds, each slot still a real choice
 * between items of the other builds.
 */
export const BENCH_POOL = [
	694, 739, 6980, 7043, 7711, 7754, 12113, 12719, 13114, 13115, 13116, 13123, 13124, 13465, 13641, 13642, 13762, 13786, 14001, 14050, 14052,
	14091, 14092, 14093, 14094, 14095, 14161, 14162, 14168, 14169, 15190, 15746, 15747, 16193, 16204, 16333, 17581, 17582, 18003, 18596,
	18599, 18700, 18715, 18718, 19609, 20286, 20356, 20924, 20925, 20926, 21996, 22020, 30453, 30455, 30858, 31799, 32121, 32234, 32235,
	32236, 32237, 32238, 33161, 33258, 33607, 33608, 34331, 34737, 34738, 34739, 34740
];

export interface PinnedCase {
	label: string;
	benchmark: BenchmarkName;
	over: Partial<SolveQuery>;
	/** Exact score of `build`, and what the solver must find on BENCH_POOL. */
	score: number;
	/** The best build known for this query. */
	build: PinnedBuild;
}

/** Benchmark queries with their best known build and score (see BENCH_POOL). */
export const PINNED: PinnedCase[] = [
	{
		label: 'crit',
		benchmark: 'crit',
		over: {},
		score: 5629.5,
		build: {
			items: [
				'739',
				'6980',
				'7043',
				'7754',
				'13465',
				'13641',
				'13642+exo:crit:4',
				'14092+exo:mp:1',
				'14093',
				'14094',
				'14095+exo:ap:1',
				'18718',
				'30453',
				'30455',
				'32237',
				'32238'
			],
			allocation: { strength: 100, intelligence: 348, agility: 100 }
		}
	},
	{
		label: 'hupper',
		benchmark: 'hupper',
		over: { allowDracorunes: true },
		score: 1481.66,
		build: {
			items: [
				'7043',
				'7754',
				'13114:emeraude:earth:air',
				'13115:emeraude:earth:air',
				'13116:emeraude:earth:air',
				'13123',
				'13124',
				'13786',
				'14168:emeraude:earth:air',
				'18715:emeraude:water:air',
				'21996',
				'30453',
				'30455',
				'33258',
				'33607',
				'33608:emeraude:fire:air'
			],
			allocation: { agility: 398 }
		}
	},
	{
		label: 'hupper-nodraco',
		benchmark: 'hupper',
		over: { allowDracorunes: false },
		score: 1395.64,
		build: {
			items: [
				'7043',
				'7754',
				'13786',
				'14050',
				'14052',
				'17581',
				'17582',
				'21996',
				'30453',
				'30455',
				'32121',
				'32234',
				'32235',
				'32236',
				'33258',
				'34740'
			],
			allocation: { agility: 398 }
		}
	},
	{
		label: 'eni',
		benchmark: 'eni',
		over: { allowDracorunes: true },
		score: 3340.625,
		build: {
			items: [
				'694',
				'7711',
				'7754',
				'12719',
				'13641',
				'13642+exo:mp:1',
				'13762',
				'14161:pourpre:earth:fire',
				'14162:pourpre:water:fire',
				'14169',
				'15190:pourpre:earth:fire+exo:ap:1',
				'18700:pourpre:water:fire',
				'20356:pourpre:air:fire',
				'30453',
				'30455',
				'32121'
			],
			allocation: { intelligence: 398 }
		}
	},
	{
		label: 'eni-nodraco',
		benchmark: 'eni',
		over: { allowDracorunes: false },
		score: 3198.53,
		build: {
			items: [
				'694',
				'7711',
				'12719',
				'13641',
				'13642+exo:ap:1',
				'13762',
				'15746',
				'15747',
				'18718',
				'22020',
				'30453',
				'30455',
				'32121',
				'34737',
				'34738+exo:mp:1',
				'34739'
			],
			allocation: { intelligence: 398 }
		}
	},
	{
		label: 'tank',
		benchmark: 'tank',
		over: {},
		score: 7965,
		build: {
			items: [
				'7754',
				'14168:pourpre:earth:fire',
				'16193',
				'16204',
				'16333',
				'18003',
				'18596:pourpre:air:fire',
				'18599:ivoire:water:air',
				'20286',
				'20924:pourpre:water:fire',
				'20925:ivoire:air:earth',
				'21996',
				'30858:pourpre:earth:fire',
				'31799:ivoire:fire:earth',
				'33161',
				'33607:pourpre:air:fire'
			],
			allocation: { vitality: 895, intelligence: 100 }
		}
	},
	{
		label: 'eni-res',
		benchmark: 'eni',
		over: { allowDracorunes: false, targetRes: RESISTANT_TARGET },
		score: 2176.655,
		build: {
			items: [
				'694',
				'7711',
				'12719',
				'13641',
				'13642+exo:ap:1',
				'13762',
				'15746',
				'15747',
				'18718',
				'22020',
				'30453',
				'30455',
				'32121',
				'34737',
				'34738+exo:mp:1',
				'34739'
			],
			allocation: { intelligence: 398 }
		}
	},
	{
		label: 'hupper-res',
		benchmark: 'hupper',
		over: { allowDracorunes: true, targetRes: RESISTANT_TARGET },
		score: 1128.54,
		build: {
			items: [
				'7043',
				'7754',
				'13114:emeraude:earth:air',
				'13115:emeraude:earth:air',
				'13116:emeraude:earth:air',
				'13123',
				'13124',
				'13786',
				'14168:emeraude:earth:air',
				'18715:emeraude:water:air',
				'21996',
				'30453',
				'30455',
				'33258',
				'33607',
				'33608:emeraude:fire:air'
			],
			allocation: { agility: 398 }
		}
	}
];
