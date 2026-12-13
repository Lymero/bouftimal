// Browser-like LpRunner for Node scripts: each solve runs in a worker thread that is terminated
// when it overruns its time limit (src/lib/worker/lpWorkerRunner.ts does the same with Web Workers).
import { Worker as NodeThread } from 'node:worker_threads';
import { lpWorkerRunner } from '#lib/worker/lpWorkerRunner.ts';

class NodeWorker extends EventTarget {
	w: NodeThread;
	constructor() {
		super();
		this.w = new NodeThread(new URL('./lp-thread.ts', import.meta.url), { execArgv: ['--import', 'tsx'] });
		this.w.on('message', (data) => this.dispatchEvent(Object.assign(new Event('message'), { data })));
		this.w.on('error', () => this.dispatchEvent(new Event('error')));
	}
	postMessage(m: unknown) {
		this.w.postMessage(m);
	}
	terminate() {
		void this.w.terminate();
	}
}

export const threadRunner = (graceMs = 1000, pool = 1) => lpWorkerRunner(() => new NodeWorker() as unknown as Worker, graceMs, pool);
