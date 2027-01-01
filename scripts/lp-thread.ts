// Node worker thread for scripts/bench.ts: one HiGHS solve per message, like src/lib/worker/lp.worker.ts.
import { parentPort } from 'node:worker_threads';
import highsLoader from 'highs';
import { runLp, type HighsInstance } from '#lib/core/highsRunner.ts';

const highs = highsLoader() as unknown as Promise<HighsInstance>;
parentPort!.on('message', async ({ id, lp, timeLimit, gap, reducedCosts, start }) => {
	const post = (m: unknown) => parentPort!.postMessage(m);
	try {
		const result = runLp(await highs, lp, {
			timeLimit,
			gap,
			reducedCosts,
			start,
			onIncumbent: (values, objective) => post({ type: 'incumbent', id, values, objective })
		});
		post({ type: 'result', id, result });
	} catch (e) {
		post({ type: 'error', id, message: String(e) });
	}
});
