/// <reference lib="webworker" />
import { solveQuery, type SolveMsg } from '#lib/core/solve.ts';
import { lpWorkerRunner } from './lpWorkerRunner.ts';
import type { SolveQuery } from '#lib/core/query.ts';
import type { GameData } from '#lib/core/types.ts';

export type WorkerRequest =
	| { type: 'solve'; id: number; query: SolveQuery; dataUrl: string }
	/** Ends the search: it answers with 'done' and the best build so far, within a second or so. */
	| { type: 'stop'; id: number };
export type WorkerResponse =
	| { type: 'progress'; id: number; message: SolveMsg }
	| { type: 'snapshot'; id: number; result: Awaited<ReturnType<typeof solveQuery>> }
	| { type: 'done'; id: number; result: Awaited<ReturnType<typeof solveQuery>> }
	| { type: 'error'; id: number; message: string };

let dataPromise: Promise<GameData> | undefined;
let dataPromiseUrl = '';

function loadData(url: string) {
	if (!dataPromise || dataPromiseUrl !== url) {
		dataPromiseUrl = url;
		dataPromise = fetch(url).then((r) => {
			if (!r.ok) throw new Error(`HTTP ${r.status}`);
			return r.json();
		});
	}
	return dataPromise;
}

/**
 * Local-search models solved at once, one HiGHS worker each: a core is left for the page, and
 * more than 4 gains little (each worker also holds its own HiGHS heap).
 */
const parallel = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
const runner = lpWorkerRunner(() => new Worker(new URL('./lp.worker.ts', import.meta.url), { type: 'module' }), 1000, parallel);

/** The running search, to stop it without killing this worker (data and HiGHS stay loaded). */
let current: { id: number; stop: AbortController } | undefined;

self.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
	const msg = ev.data;
	if (msg.type === 'stop') {
		if (current?.id === msg.id) {
			current.stop.abort();
			runner.abort();
		}
		return;
	}
	const stop = new AbortController();
	current = { id: msg.id, stop };
	const post = (r: WorkerResponse) => (self as unknown as Worker).postMessage(r);
	try {
		const data = await loadData(msg.dataUrl);
		const result = await solveQuery(
			data,
			msg.query,
			runner,
			(message) => post({ type: 'progress', id: msg.id, message }),
			(snapshot) => post({ type: 'snapshot', id: msg.id, result: snapshot }),
			{ parallel, signal: stop.signal }
		);
		post({ type: 'done', id: msg.id, result });
	} catch (e) {
		post({ type: 'error', id: msg.id, message: e instanceof Error ? e.message : String(e) });
	} finally {
		if (current?.id === msg.id) current = undefined;
	}
};
