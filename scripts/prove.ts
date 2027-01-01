/**
 * Checks that no build of a reference search (scripts/references.ts) scores more than the best one known.
 * Usage: npx tsx scripts/prove.ts <reference> [margin, default 0.005] [seconds, default 600]
 *   Runs the exact search alone (src/lib/core/exact.ts), with that score × (1 + margin) as the goal.
 *   START=0.97 starts from 97 % of that score instead: it must find the best build again.
 *   PAR=n solves n models at once (default 4); VERBOSE=1 logs every box.
 */
import { exactSearch } from '#lib/core/exact.ts';
import { bestElements, prepare, resolveCombo } from '#lib/core/prepare.ts';
import { extract } from '#lib/core/solve.ts';
import { evaluateVariants } from '#lib/core/swaps.ts';
import { gameData } from '#lib/core/test-realdata.ts';
import { REFERENCES, referenceQuery } from './references.ts';
import { threadRunner } from './threadRunner.ts';

const [, , name, marginArg = '0.005', secondsArg = '600'] = process.argv;
if (!REFERENCES[name]) throw new Error(`the reference must be one of ${Object.keys(REFERENCES).join(', ')}`);
const parallel = Number(process.env.PAR ?? 4);
const data = gameData();
const query = referenceQuery(name, 90);
let best = REFERENCES[name].score * Number(process.env.START ?? 1);
const goal = () => best * (1 + Number(marginArg)) + 0.01;
const t0 = Date.now();
const seconds = () => (Date.now() - t0) / 1000;
const log = (...x: unknown[]) => console.log(`${seconds().toFixed(1)}s`, ...x);

const elements = bestElements(resolveCombo(data, query));
let proven = true;
for (const element of elements.length > 1 ? elements : [undefined]) {
	const prep = prepare(data, query, element);
	const search = exactSearch(prep, query, {
		run: threadRunner(1000, parallel),
		parallel,
		remaining: () => Number(secondsArg) - seconds(),
		goal,
		hallCuts: [],
		onSolution: (r, model, sub) => {
			const b = extract(r, model, sub, { pct: query.pctPerItem ?? 0, res: query.resPerItem ?? 0 });
			if (b.hall) return false;
			const { evaluation, score } = evaluateVariants({ data, query, sets: prep.sets, combo: prep.combo }, b.variants, b.allocation);
			if (score > best + 1e-6 && evaluation.targets.every((t) => t.met) && !evaluation.unmetConditions.length) {
				best = score;
				log(`better: ${score}`);
			}
			return false;
		},
		log: process.env.VERBOSE ? log : undefined
	});
	proven = (await search.go(Number(secondsArg) - seconds())) && proven;
}
log(name, proven ? `PROVEN: nothing reaches ${goal().toFixed(1)}, best ${best}` : 'NOT PROVEN');
process.exit(0);
