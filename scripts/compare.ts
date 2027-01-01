/**
 * What a change to the solver costs or gains on the reference searches (scripts/references.ts), in score and in time.
 * Usage: npx tsx scripts/compare.ts [git ref, default origin/main] [reference…, default all]
 *   Runs the working tree and that version at the same time, on the same machine. SECONDS=n is the time limit
 *   of each search (default 60), PAR=n how many models each side solves at once (default 2).
 *
 * "Good" is a score within 0.5 % of the best known. Times depend on the machine and vary by a few percent
 * between runs; scores too, for the searches that use up their time.
 */
import { execFile, execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { REFERENCES, referenceQuery } from './references.ts';

const [, , ref = 'origin/main', ...only] = process.argv;
const names = only.length ? only : Object.keys(REFERENCES);
for (const n of names) if (!REFERENCES[n]) throw new Error(`no reference ${n}: ${Object.keys(REFERENCES).join(', ')}`);
const limit = Number(process.env.SECONDS ?? 60);
const parallel = Number(process.env.PAR ?? 2);

interface Run {
	met: Array<[ms: number, score: number]>;
	ms: number;
	status: string;
	score?: number;
	limited: boolean;
}

const here = join(import.meta.dirname, '..');
const git = (...args: string[]) => execFileSync('git', args, { cwd: here, encoding: 'utf8' }).trim();
const there = mkdtempSync(join(tmpdir(), 'bouftimal-'));
git('worktree', 'add', '--detach', '--force', there, ref);
symlinkSync(join(here, 'node_modules'), join(there, 'node_modules'));
for (const f of ['ref-run.ts', 'threadRunner.ts', 'lp-thread.ts']) copyFileSync(join(here, 'scripts', f), join(there, 'scripts', f));

const search = (cwd: string, name: string) =>
	new Promise<Run>((resolve, reject) =>
		execFile(
			process.execPath,
			['--import', 'tsx', 'scripts/ref-run.ts', JSON.stringify(referenceQuery(name, limit)), String(parallel)],
			{ cwd, maxBuffer: 1e8 },
			(e, out) => (e ? reject(e) : resolve(JSON.parse(out) as Run))
		)
	);

const s = (ms: number | undefined) => (ms === undefined ? '–' : (ms / 1000).toFixed(1));
const gap = (score: number | undefined, best: number) => (score ? ((score / best - 1) * 100).toFixed(2).replace('-0.00', '0.00') : 'none');
const good = (r: Run, best: number) => r.met.find(([, x]) => x >= best * 0.995)?.[0];
const row = (c: string[]) => console.log(c.map((x, i) => (i ? x.padStart(11) : x.padEnd(16))).join(' '));

console.log(`old: ${git('log', '-1', '--format=%h %s', ref)}\nnew: working tree, on ${git('log', '-1', '--format=%h %s')}\n`);
row(['search', 'best known', 'old gap %', 'new gap %', 'old good s', 'new good s', 'old end s', 'new end s']);
try {
	const sum = { old: 0, new: 0, oldGood: 0, newGood: 0 };
	const worse: string[] = [];
	for (const name of names) {
		const { score: best, proven } = REFERENCES[name];
		const [a, b] = await Promise.all([search(there, name), search(here, name)]);
		const [ga, gb] = [good(a, best), good(b, best)];
		const end = (r: Run) => s(r.ms) + (r.limited ? '*' : '');
		row([name, `${best}${proven === undefined ? ' ?' : ''}`, gap(a.score, best), gap(b.score, best), s(ga), s(gb), end(a), end(b)]);
		sum.old += a.ms;
		sum.new += b.ms;
		sum.oldGood += ga ?? limit * 1000;
		sum.newGood += gb ?? limit * 1000;
		if ((b.score ?? 0) < (a.score ?? 0) * 0.9995 || (b.status !== 'met' && a.status === 'met')) worse.push(name);
		if ((b.score ?? 0) > best * 1.00001 || (a.score ?? 0) > best * 1.00001)
			console.log(`  better than the best known: ${Math.max(a.score ?? 0, b.score ?? 0)}`);
	}
	row(['total', '', '', '', s(sum.oldGood), s(sum.newGood), s(sum.old), s(sum.new)]);
	console.log('\n? best found so far, not proven · * ran out of time · never good counts as the whole time');
	console.log(worse.length ? `LOWER SCORE: ${worse.join(', ')}` : 'No lower score.');
	process.exitCode = worse.length ? 1 : 0;
} finally {
	rmSync(join(there, 'node_modules'));
	git('worktree', 'remove', '--force', there);
}
