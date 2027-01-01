// One search for scripts/compare.ts: reads the query from argv, prints every better build met and the end
// as JSON lines. Only uses what every version of the solver has, as compare.ts copies it into older ones.
import { gameData } from '#lib/core/test-realdata.ts';
import { solveQuery } from '#lib/core/solve.ts';
import { threadRunner } from './threadRunner.ts';

const query = JSON.parse(process.argv[2]);
const parallel = Number(process.argv[3]);
const data = gameData();
const t0 = Date.now();
const met: Array<[ms: number, score: number]> = [];
const r = await solveQuery(
	data,
	query,
	threadRunner(1000, parallel),
	() => {},
	(s) => s.status === 'met' && met.push([Date.now() - t0, s.builds[0].score]),
	{ parallel }
);
const b = r.builds[0];
console.log(
	JSON.stringify({
		met,
		ms: Date.now() - t0,
		status: r.status,
		score: b?.score,
		limited: r.info.timeLimited,
		total: b?.evaluation.total,
		items: b?.variants.map((v) => v.key),
		allocation: b?.allocation
	})
);
process.exit(0);
