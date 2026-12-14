/**
 * Solver benchmark: runs one realistic query in-process and prints when the best build improved.
 * Usage: npx tsx scripts/bench.ts [seconds] [label]
 *   QUERY=hupper|eni|crit|tank picks the query; RUNES=0 disables Dracorunes; ALT=n sets alternatives;
 *   PAR=n solves n local-search models at once; VERBOSE=1 logs every solve; INPROC=1 runs HiGHS
 *   in-process (overrunning solves are not stopped, unlike in the browser).
 */
import { readFileSync } from 'node:fs';
import highsLoader from 'highs';
import { sanitizeQuery, type SolveQuery } from '#lib/core/query.ts';
import { solveQuery } from '#lib/core/solve.ts';
import { threadRunner } from './threadRunner.ts';
import { localRunner, type HighsInstance } from '#lib/core/highsRunner.ts';

const data = JSON.parse(readFileSync('static/data/game.json', 'utf8'));
const time = Number(process.argv[2] ?? 60);
const presets: Record<string, Partial<SolveQuery>> = {
	// Huppermage 200, Onde Céleste + Surcharge Runique, PA 12 / PM 6 / PO 6
	hupper: {
		character: { level: 200, breedId: 17, scrolls: true, allocation: {}, autoAllocate: true },
		targets: [
			{ stat: 'ap', op: '>=', value: 12 },
			{ stat: 'mp', op: '>=', value: 6 },
			{ stat: 'range', op: '>=', value: 6 }
		],
		combo: [
			{ spellId: 13708, casts: 1 }, // Onde Céleste
			{ spellId: 13724, casts: 1 } // Surcharge Runique
		]
	},
	// Eniripsa 200, three fire spells, PA 12 / PM 6 / PO 5, one PA and one PM exo
	eni: {
		character: { level: 200, breedId: 7, scrolls: true, allocation: {}, autoAllocate: true },
		targets: [
			{ stat: 'ap', op: '>=', value: 12 },
			{ stat: 'mp', op: '>=', value: 6 },
			{ stat: 'range', op: '>=', value: 5 }
		],
		combo: [
			{ spellId: 25861, casts: 1 },
			{ spellId: 25860, casts: 1 },
			{ spellId: 25856, casts: 1 }
		],
		exos: [
			{ stat: 'ap', value: 1, count: 1 },
			{ stat: 'mp', value: 1, count: 1 }
		]
	},
	// Huppermage crit build: 6 spells, no Dracorunes, PA/PM/PO/crit exos, 3 Dofus locked
	crit: {
		character: { level: 200, breedId: 17, scrolls: true, allocation: {}, autoAllocate: true },
		targets: [
			{ stat: 'ap', op: '>=', value: 12 },
			{ stat: 'mp', op: '>=', value: 6 },
			{ stat: 'range', op: '>=', value: 6 }
		],
		lockedItems: [7754, 6980, 739], // Dofus Ocre, Vulbis, Turquoise
		exos: [
			{ stat: 'ap', value: 1, count: 1 },
			{ stat: 'range', value: 1, count: 1 },
			{ stat: 'mp', value: 1, count: 1 },
			{ stat: 'crit', value: 4, count: 1 }
		],
		combo: [13718, 13709, 13708, 13713, 13712, 14342].map((spellId) => ({ spellId, casts: 1 })), // Volcan, Lances Telluriques, Onde Céleste, Tribut, Tison, Torrent Arcanique
		allowDracorunes: false
	},
	// Stats only: Huppermage PA 12 / PM 6, 30 % res everywhere, max Vitalité + 2 × Intelligence
	tank: {
		character: { level: 200, breedId: 17, scrolls: true, allocation: {}, autoAllocate: true },
		targets: [
			{ stat: 'ap', op: '>=', value: 12 },
			{ stat: 'mp', op: '>=', value: 6 },
			{ stat: 'resPctAll', op: '>=', value: 30 }
		],
		weights: { vitality: 1, intelligence: 2 },
		combo: []
	}
};
const preset = presets[process.env.QUERY ?? 'hupper'];
const q = sanitizeQuery({
	weights: {},
	range: 'ranged',
	critMode: 'expected',
	rollMode: 'max',
	...preset,
	allowDracorunes: process.env.RUNES ? process.env.RUNES !== '0' : (preset.allowDracorunes ?? true),
	alternatives: Number(process.env.ALT ?? 0),
	timeLimit: time
});
const inner = process.env.INPROC ? localRunner(() => highsLoader() as unknown as Promise<HighsInstance>) : threadRunner(1000, Number(process.env.PAR ?? 1));
const runner: typeof inner = async (lp, opts) => {
	const ts = Date.now();
	const r = await inner(lp, opts);
	const cols = (lp.match(/\n(general|generals|binary|binaries)\n([\s\S]*?)(\n[a-z]+\n|\nend)/gi) ?? []).join(' ').split(/\s+/).length;
	if (process.env.VERBOSE) console.error(`    solve ${((ts - t0) / 1000).toFixed(1)}s cap ${opts.timeLimit.toFixed(1)}s took ${((Date.now() - ts) / 1000).toFixed(1)}s ${r.status} obj ${r.objective?.toFixed?.(1)} lp ${(lp.length / 1024).toFixed(0)}KB ints~${cols} start ${opts.start ? 'y' : 'n'}`);
	return r;
};
const t0 = Date.now();
const timeline: Array<[number, number]> = [];
let lastKey = '';
const r = await solveQuery(
	data,
	q,
	runner,
	(m) => {
		const k = m.key + (m.args ?? []).join('/');
		if (k !== lastKey) console.error(`${((Date.now() - t0) / 1000).toFixed(1)}s · ${k}`);
		lastKey = k;
	},
	(s) => {
		const sc = s.builds[0]?.score ?? 0;
		timeline.push([(Date.now() - t0) / 1000, sc]);
		console.error(`${((Date.now() - t0) / 1000).toFixed(1)}s   best ${sc.toFixed(1)}`);
	},
	{ parallel: Number(process.env.PAR ?? 1) }
);
const b = r.builds[0];
console.log(JSON.stringify({ label: process.argv[3] ?? '', time, status: r.status, score: b?.score, crit: b?.evaluation.total.crit, alts: r.builds.slice(1).map((x) => [Math.round(x.score * 10) / 10, x.variants.filter((v) => !b.variants.some((w) => w.item.id === v.item.id)).length]), info: r.info, items: b?.variants.map((v) => v.key) }));
process.exit(0);
