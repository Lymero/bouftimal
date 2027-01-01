import type { LpRun, LpRunner } from '#lib/core/highsRunner.ts';
import type { LpRequest, LpResponse } from './lp.worker.ts';

/**
 * Runs each solve in a dedicated worker. HiGHS sometimes stays in one blocking step far past its
 * time limit; then the worker is killed and the last solution it streamed is used, so every
 * solve really ends within its limit (plus a short grace period).
 *
 * Up to `poolSize` solves run at the same time, each in its own worker (the local search sends
 * several small models at once); further calls wait for a free worker.
 */
export type AbortableRunner = LpRunner & {
	/**
	 * Ends every running solve now (its worker is killed; the solve returns the last solution it
	 * streamed). Idle workers, with HiGHS already loaded, are kept for the next search.
	 */
	abort: () => void;
};

export function lpWorkerRunner(makeWorker: () => Worker, graceMs = 1000, poolSize = 1): AbortableRunner {
	const idle: Worker[] = [];
	let busy = 0;
	const waiting: Array<() => void> = [];
	let nextId = 1;
	/** Ends a running solve with what it has so far. */
	const running = new Set<() => void>();
	const acquire = async (): Promise<Worker> => {
		while (busy >= poolSize) await new Promise<void>((r) => waiting.push(r));
		busy++;
		return idle.pop() ?? makeWorker();
	};
	const release = (w: Worker | undefined) => {
		if (w) idle.push(w);
		busy--;
		waiting.shift()?.();
	};
	/** Bumped by abort(): solves that were still waiting for a worker then don't start. */
	let epoch = 0;
	const run: LpRunner = async (lp, opts) => {
		const e = epoch;
		const w = await acquire();
		if (e !== epoch) {
			release(w);
			return { status: 'none', objective: NaN, values: new Map(), timeLimited: true };
		}
		return new Promise<LpRun>((resolve) => {
			const id = nextId++;
			let last: { values: Map<string, number>; objective: number } | undefined;
			let settled = false;
			const fromLast = (): LpRun =>
				last
					? { status: 'feasible', objective: last.objective, values: last.values, timeLimited: true }
					: { status: 'none', objective: NaN, values: new Map(), timeLimited: true };
			const kill = () => settle(fromLast(), false);
			running.add(kill);
			const settle = (r: LpRun, alive: boolean) => {
				if (settled) return;
				settled = true;
				running.delete(kill);
				clearTimeout(timer);
				w.removeEventListener('message', onMessage);
				w.removeEventListener('error', onError);
				if (!alive) w.terminate();
				release(alive ? w : undefined);
				resolve(r);
			};
			const timer = setTimeout(() => settle(fromLast(), false), opts.timeLimit * 1000 + graceMs);
			const onMessage = (ev: MessageEvent<LpResponse>) => {
				const m = ev.data;
				if (m.id !== id) return;
				if (m.type === 'incumbent') {
					last = { values: m.values, objective: m.objective };
					opts.onIncumbent?.(m.values, m.objective);
				} else if (m.type === 'result') settle(m.result, true);
				else settle(fromLast(), false);
			};
			const onError = () => settle(fromLast(), false);
			w.addEventListener('message', onMessage);
			w.addEventListener('error', onError);
			const req: LpRequest = { id, lp, timeLimit: opts.timeLimit, gap: opts.gap, reducedCosts: opts.reducedCosts, start: opts.start };
			w.postMessage(req);
		});
	};
	const abort = () => {
		epoch++;
		for (const kill of [...running]) kill();
	};
	return Object.assign(run, { abort });
}
