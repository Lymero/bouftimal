import { DEFAULT_TIME_LIMIT, type SolveQuery } from '#lib/core/query.ts';
import type { SolveMsg, SolveResult } from '#lib/core/solve.ts';
import { t } from '#lib/i18n/index.ts';
import { dataUrl } from '#lib/data.ts';
import type { WorkerRequest, WorkerResponse } from '#lib/worker/solver.worker.ts';

let worker: Worker | undefined;
let nextId = 1;
let stopCurrent: (() => void) | undefined;

function getWorker(): Worker {
	worker ??= new Worker(new URL('./worker/solver.worker.ts', import.meta.url), { type: 'module' });
	return worker;
}

function killWorker() {
	worker?.terminate();
	worker = undefined;
}

/**
 * Stops the running solve. The best build found so far (if any) is returned by the pending
 * runSolve() promise.
 */
export function cancelSolve() {
	stopCurrent?.();
}

/**
 * Runs a solve in the Web Worker. HiGHS can occasionally spend a long time in one blocking
 * step, so the time budget is enforced here too: when it runs out, the search is told to stop
 * (and killed if it does not answer), and the best build so far is returned.
 */
export function runSolve(
	query: SolveQuery,
	onProgress: (m: SolveMsg) => void,
	onSnapshot: (r: SolveResult) => void = () => {}
): Promise<SolveResult> {
	const w = getWorker();
	const id = nextId++;
	return new Promise((resolve, reject) => {
		let snapshot: SolveResult | undefined;
		let done = false;
		let stopping = false;
		let killTimer: ReturnType<typeof setTimeout> | undefined;
		const finish = (r: SolveResult | Error) => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			clearTimeout(killTimer);
			w.removeEventListener('message', onMessage);
			w.removeEventListener('error', onError);
			stopCurrent = undefined;
			if (r instanceof Error) reject(r);
			else resolve(r);
		};
		/** Kills the worker (it did not answer): the best build it streamed is the result. */
		const kill = () => {
			killWorker();
			finish(snapshot ?? new Error(t.stoppedNone));
		};
		/**
		 * Asks the search to end: it answers with the best build so far, and the worker stays
		 * alive with the data and HiGHS loaded for the next search. Killed if it does not answer.
		 */
		const stop = () => {
			if (stopping || done) return;
			stopping = true;
			w.postMessage({ type: 'stop', id } satisfies WorkerRequest);
			killTimer = setTimeout(kill, 2500);
		};
		stopCurrent = stop;
		const budgetMs = ((query.timeLimit ?? DEFAULT_TIME_LIMIT) + 3) * 1000;
		const timer = setTimeout(stop, budgetMs);
		const onMessage = (ev: MessageEvent<WorkerResponse>) => {
			const m = ev.data;
			if (m.id !== id) return;
			if (m.type === 'progress') onProgress(m.message);
			else if (m.type === 'snapshot') {
				snapshot = m.result;
				onSnapshot(m.result);
			}
			else if (m.type === 'done') finish(stopping && !m.result.builds.length ? (snapshot ?? new Error(t.stoppedNone)) : m.result);
			else finish(new Error(m.message));
		};
		w.addEventListener('message', onMessage);
		const onError = (e: ErrorEvent) => {
			killWorker();
			finish(snapshot ?? new Error(e.message || t.workerError));
		};
		w.addEventListener('error', onError);
		const req: WorkerRequest = {
			type: 'solve',
			id,
			query: JSON.parse(JSON.stringify(query)),
			dataUrl: new URL(dataUrl(), location.href).href
		};
		w.postMessage(req);
	});
}
