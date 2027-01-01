/**
 * Solver benchmark: runs one realistic query in-process and prints when the best build improved.
 * Usage: npx tsx scripts/bench.ts [seconds] [label]
 *   QUERY=hupper|eni|crit|tank picks the query (see src/lib/core/test-realdata.ts), or LINK=<share link
 *   or its #s= part> runs a query from the site (its time limit is replaced by [seconds]); RUNES=0 disables
 *   Dracorunes; TRANS=1 allows trans runes; PCT=n allows % Dommages overs up to n % per item, RES=n % résistances ones
 *   per item; OVER=crit:3,power:15 lets any item take one of these overs; PASSIVES=1
 *   counts item passives at their maximum; ALT=n sets alternatives; PAR=n solves n local-search models at once; VERBOSE=1 logs every solve; INPROC=1 runs HiGHS
 *   in-process (overrunning solves are not stopped, unlike in the browser).
 */
import highsLoader from 'highs';
import { BENCHMARKS, benchmarkQuery, gameData, type BenchmarkName } from '#lib/core/test-realdata.ts';
import type { SolveQuery } from '#lib/core/query.ts';
import type { StatKey } from '#lib/core/stats.ts';
import { solveQuery } from '#lib/core/solve.ts';
import { threadRunner } from './threadRunner.ts';
import { localRunner, type HighsInstance } from '#lib/core/highsRunner.ts';
import { decodeQuery } from '#lib/share.ts';
import { decodeLink } from '#lib/linkCodec.ts';

const data = gameData();
const time = Number(process.argv[2] ?? 60);
const name = (process.env.QUERY ?? 'hupper') as BenchmarkName;
if (!(name in BENCHMARKS)) throw new Error(`QUERY must be one of ${Object.keys(BENCHMARKS).join(', ')}`);
const linkPart = (k: string) => new RegExp(`(?:^|[#&])${k}=([^&]+)`).exec(process.env.LINK ?? '')?.[1];
const link = process.env.LINK;
const s = linkPart('s'),
	oldQ = linkPart('q');
const shared = !link ? null : s ? decodeLink(s)?.query : oldQ ? decodeQuery(oldQ) : (decodeLink(link)?.query ?? decodeQuery(link));
if (process.env.LINK && !shared) throw new Error('LINK is not a share link or its #s= (or old #q=) part');
const q = shared
	? { ...shared, alternatives: Number(process.env.ALT ?? shared.alternatives), timeLimit: time }
	: benchmarkQuery(name, {
			...(process.env.RUNES ? { allowDracorunes: process.env.RUNES !== '0' } : {}),
			...(process.env.TRANS ? { allowTrans: process.env.TRANS !== '0' } : {}),
			...(process.env.PCT ? { pctPerItem: Number(process.env.PCT) } : {}),
			...(process.env.RES ? { resPerItem: Number(process.env.RES) } : {}),
			...(process.env.OVER
				? {
						exos: [
							...((BENCHMARKS[name] as Partial<SolveQuery>).exos ?? []),
							...process.env.OVER.split(',').map((x) => ({ stat: x.split(':')[0] as StatKey, value: Number(x.split(':')[1]), count: 15 }))
						]
					}
				: {}),
			...(process.env.PASSIVES ? { maxPassives: process.env.PASSIVES !== '0' } : {}),
			alternatives: Number(process.env.ALT ?? 0),
			timeLimit: time
		});
const inner = process.env.INPROC
	? localRunner(() => highsLoader() as unknown as Promise<HighsInstance>)
	: threadRunner(1000, Number(process.env.PAR ?? 1));
const runner: typeof inner = async (lp, opts) => {
	const ts = Date.now();
	const r = await inner(lp, opts);
	const cols = (lp.match(/\n(general|generals|binary|binaries)\n([\s\S]*?)(\n[a-z]+\n|\nend)/gi) ?? []).join(' ').split(/\s+/).length;
	if (process.env.VERBOSE)
		console.error(
			`    solve ${((ts - t0) / 1000).toFixed(1)}s cap ${opts.timeLimit.toFixed(1)}s took ${((Date.now() - ts) / 1000).toFixed(1)}s ${r.status} obj ${r.objective?.toFixed?.(1)} lp ${(lp.length / 1024).toFixed(0)}KB ints~${cols} start ${opts.start ? 'y' : 'n'}`
		);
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
console.log(
	JSON.stringify({
		label: process.argv[3] ?? '',
		time,
		status: r.status,
		score: b?.score,
		crit: b?.evaluation.total.crit,
		alts: r.builds
			.slice(1)
			.map((x) => [Math.round(x.score * 10) / 10, x.variants.filter((v) => !b.variants.some((w) => w.item.id === v.item.id)).length]),
		info: r.info,
		items: b?.variants.map((v) => v.key)
	})
);
process.exit(0);
