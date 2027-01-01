/**
 * Downloads the item, spell and class pictures the data file uses, and the Dracorunes', from DofusDB, shrinks them to
 * twice their largest on-screen size and saves them as WebP in static/icons/, so the site serves
 * them itself (visitors never contact DofusDB, and the Content-Security-Policy can stay 'self').
 *
 * Usage: npm run fetch-icons             (only downloads pictures not saved yet)
 *        npm run fetch-icons -- --force  (downloads every picture again)
 *        npm run fetch-icons -- --prune  (also deletes pictures the data no longer uses)
 * Env:   DOFUSDB_API (default https://api.dofusdb.fr)
 * Run it after `npm run fetch-data`.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { RUNE_ICONS } from '../src/lib/core/dracorune';
import type { GameData } from '../src/lib/core/types';

const API = (process.env.DOFUSDB_API ?? 'https://api.dofusdb.fr').replace(/\/$/, '');
const DATA = resolve('static/data/game.json');
const OUT = resolve('static/icons');
const CONCURRENCY = 8;
const force = process.argv.includes('--force');
const prune = process.argv.includes('--prune');

/** Kind of picture: DofusDB path, saved size in px (2× the largest size shown), ids to fetch. */
interface Kind {
	dir: 'items' | 'spells' | 'breeds';
	source: (id: number) => string;
	size: number;
	ids: Set<number>;
}

const data = JSON.parse(readFileSync(DATA, 'utf8')) as GameData;
const ids = (list: Array<number | undefined>) => new Set(list.filter((x): x is number => typeof x === 'number' && x > 0));
const KINDS: Kind[] = [
	{
		dir: 'items',
		source: (id) => `${API}/img/items/${id}.png`,
		size: 92,
		ids: ids([...data.items.map((i) => i.iconId), ...Object.values(RUNE_ICONS)])
	},
	{ dir: 'spells', source: (id) => `${API}/img/spells/sort_${id}.png`, size: 68, ids: ids(data.spells.map((s) => s.iconId)) },
	{ dir: 'breeds', source: (id) => `${API}/img/breeds/symbol_${id}.png`, size: 52, ids: ids(data.breeds.map((b) => b.id)) }
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The picture's bytes, or null when DofusDB has none (404). */
async function download(u: string): Promise<Buffer | null> {
	let last: unknown;
	for (let attempt = 0; attempt < 5; attempt++) {
		try {
			const res = await fetch(u);
			if (res.ok) return Buffer.from(await res.arrayBuffer());
			if (res.status === 404) return null;
			last = new Error(`HTTP ${res.status} for ${u}`);
			if (res.status < 500 && res.status !== 429) break;
		} catch (e) {
			last = e;
		}
		await sleep(500 * 2 ** attempt);
	}
	throw last;
}

async function pool<T>(items: T[], n: number, f: (x: T) => Promise<void>) {
	let next = 0;
	await Promise.all(
		Array.from({ length: n }, async () => {
			while (next < items.length) await f(items[next++]);
		})
	);
}

for (const kind of KINDS) {
	const dir = join(OUT, kind.dir);
	mkdirSync(dir, { recursive: true });
	const todo = [...kind.ids].filter((id) => force || !existsSync(join(dir, `${id}.webp`)));
	let saved = 0;
	const missing: number[] = [];
	const failed: string[] = [];
	await pool(todo, CONCURRENCY, async (id) => {
		try {
			const png = await download(kind.source(id));
			if (!png) return void missing.push(id);
			const webp = await sharp(png)
				.resize(kind.size, kind.size, { fit: 'inside', withoutEnlargement: true })
				.webp({ quality: 82, alphaQuality: 90, effort: 6 })
				.toBuffer();
			writeFileSync(join(dir, `${id}.webp`), webp);
			saved++;
		} catch (e) {
			failed.push(`${id}: ${e instanceof Error ? e.message : String(e)}`);
		}
	});
	const files = readdirSync(dir).filter((f) => f.endsWith('.webp'));
	const unused = files.filter((f) => !kind.ids.has(Number(f.slice(0, -5))));
	if (prune) for (const f of unused) unlinkSync(join(dir, f));
	const kept = files.filter((f) => (prune ? kind.ids.has(Number(f.slice(0, -5))) : true));
	const bytes = kept.reduce((n, f) => n + statSync(join(dir, f)).size, 0);
	console.log(
		`${kind.dir}: ${kind.ids.size} used, ${saved} downloaded, ${missing.length} not on DofusDB, ${failed.length} failed, ` +
			`${unused.length} unused${prune ? ' (deleted)' : ''}; ${kept.length} files, ${(bytes / 1024 / 1024).toFixed(1)} MB`
	);
	if (missing.length) console.log(`  not on DofusDB: ${missing.slice(0, 20).join(', ')}${missing.length > 20 ? ' …' : ''}`);
	for (const f of failed.slice(0, 10)) console.log(`  failed ${f}`);
	if (failed.length) process.exitCode = 1;
}
