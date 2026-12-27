/**
 * Downloads items, sets, spells and classes from the DofusDB API and writes the compact data
 * file used by the website: static/data/game.json.
 *
 * Usage: npm run fetch-data            (writes static/data/game.json)
 *        npm run fetch-data -- --out somewhere.json
 * Env:   DOFUSDB_API (default https://api.dofusdb.fr)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { GameData } from '../src/lib/core/types';
import { CHARACTERISTIC_TO_STAT } from '../src/lib/core/stats';
import type { SpellData } from '../src/lib/core/spells';
import {
	SUPER_TYPE_SLOT,
	normalizeBreed,
	normalizeItem,
	otherEffects,
	passiveSpellIds,
	normalizeSet,
	normalizeSpell,
	subSpellLookups,
	CAST_SPELL_EFFECT,
	type EffectInfo,
	type EffectOperators,
	type RawItem,
	type RawItemSet,
	type RawSpell,
	type RawSpellLevel
} from './normalize';

const API = (process.env.DOFUSDB_API ?? 'https://api.dofusdb.fr').replace(/\/$/, '');
const PAGE = 50;
const CONCURRENCY = 4;

const outArg = process.argv.indexOf('--out');
const OUT = resolve(outArg > 0 ? process.argv[outArg + 1] : 'static/data/game.json');

type Params = Array<[string, string | number]>;

function url(path: string, params: Params): string {
	const q = params
		.map(
			([k, v]) => `${encodeURIComponent(k).replace(/%24/g, '$').replace(/%5B/g, '[').replace(/%5D/g, ']')}=${encodeURIComponent(String(v))}`
		)
		.join('&');
	return `${API}/${path}${q ? `?${q}` : ''}`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getJson<T>(u: string): Promise<T> {
	let last: unknown;
	for (let attempt = 0; attempt < 5; attempt++) {
		try {
			const res = await fetch(u, { headers: { accept: 'application/json' } });
			if (res.ok) return (await res.json()) as T;
			last = new Error(`HTTP ${res.status} for ${u}`);
			if (res.status < 500 && res.status !== 429) break;
		} catch (e) {
			last = e;
		}
		await sleep(500 * 2 ** attempt);
	}
	throw last;
}

interface Page<T> {
	total: number;
	limit: number;
	skip: number;
	data: T[];
}

async function pool<T, R>(inputs: T[], fn: (t: T) => Promise<R>): Promise<R[]> {
	const out: R[] = new Array(inputs.length);
	let i = 0;
	await Promise.all(
		Array.from({ length: Math.min(CONCURRENCY, inputs.length) }, async () => {
			while (i < inputs.length) {
				const idx = i++;
				out[idx] = await fn(inputs[idx]);
			}
		})
	);
	return out;
}

async function fetchAll<T>(path: string, params: Params = [], label = path): Promise<T[]> {
	const first = await getJson<Page<T>>(url(path, [...params, ['$limit', PAGE], ['$skip', 0]]));
	const skips: number[] = [];
	for (let s = PAGE; s < first.total; s += PAGE) skips.push(s);
	let done = 1;
	const pages = await pool(skips, async (skip) => {
		const p = await getJson<Page<T>>(url(path, [...params, ['$limit', PAGE], ['$skip', skip]]));
		done++;
		if (done % 10 === 0) process.stdout.write(`  ${label}: ${Math.min(done * PAGE, first.total)}/${first.total}\r`);
		return p.data;
	});
	const all = [first.data, ...pages].flat();
	console.log(`  ${label}: ${all.length}/${first.total}            `);
	return all;
}

const select = (...fields: string[]): Params => fields.map((f) => ['$select[]', f] as [string, string]);
const inList = (field: string, values: Array<number | string>): Params =>
	values.map((v) => [`${field}[$in][]`, v] as [string, number | string]);

function chunks<T>(arr: T[], n: number): T[][] {
	const out: T[][] = [];
	for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
	return out;
}

/**
 * data-cache/other-effects.json: every item effect that is not a stat the solver reads, grouped by
 * effect id with its template, its characteristic and a few items, to decide what to model next.
 */
function writeOtherEffectsReport(rawItems: RawItem[], infos: Map<number, EffectInfo>) {
	const groups = new Map<
		number,
		{ effectId: number; characteristic: number; template?: string; shown?: boolean; count: number; examples: unknown[] }
	>();
	for (const r of rawItems)
		for (const e of r.effects) {
			if (CHARACTERISTIC_TO_STAT[e.characteristic]) continue;
			const info = infos.get(e.effectId);
			const g = groups.get(e.effectId) ?? {
				effectId: e.effectId,
				characteristic: e.characteristic,
				template: info?.description?.fr,
				shown: info?.showInTooltip,
				count: 0,
				examples: []
			};
			g.count++;
			if (g.examples.length < 5) g.examples.push({ item: r.name?.fr, id: r.id, level: r.level, effect: e });
			groups.set(e.effectId, g);
		}
	// Items with a description but no effect shown: lore text, or a passive we fail to detect.
	const described = rawItems
		.filter((r) => r.description?.fr?.trim() && !passiveSpellIds(r).length && !otherEffects(r, infos).length)
		.map((r) => ({
			id: r.id,
			item: r.name?.fr,
			level: r.level,
			description: r.description?.fr,
			effects: r.effects.filter((e) => !CHARACTERISTIC_TO_STAT[e.characteristic])
		}));
	const out = resolve('data-cache/other-effects.json');
	mkdirSync(dirname(out), { recursive: true });
	writeFileSync(resolve('data-cache/described-items.json'), JSON.stringify(described, null, 1));
	writeFileSync(
		out,
		JSON.stringify(
			[...groups.values()].sort((a, b) => b.count - a.count),
			null,
			1
		)
	);
	console.log(`   effets hors stats : ${groups.size} types -> ${out}`);
}

async function main() {
	console.log(`DofusDB: ${API}`);
	const t0 = Date.now();

	console.log('1/6 Types d’objets');
	const superTypes = Object.keys(SUPER_TYPE_SLOT).map(Number);
	const types = await fetchAll<{ id: number; superTypeId: number }>(
		'item-types',
		[...inList('superTypeId', superTypes), ...select('id', 'superTypeId')],
		'types'
	);
	const superTypeOf = new Map(types.map((t) => [t.id, t.superTypeId]));

	console.log('2/6 Effets (signe des malus)');
	const effects = await fetchAll<{ id: number; characteristicOperator?: string } & EffectInfo>(
		'effects',
		select('id', 'characteristicOperator', 'description', 'showInTooltip'),
		'effects'
	);
	const ops: EffectOperators = new Map(effects.map((e) => [e.id, e.characteristicOperator ?? '']));
	const infos = new Map<number, EffectInfo>(effects.map((e) => [e.id, { description: e.description, showInTooltip: e.showInTooltip }]));

	console.log('3/6 Panoplies');
	const rawSets = await fetchAll<RawItemSet>('item-sets', select('id', 'name', 'items', 'effects', 'isCosmetic'), 'sets');
	const sets = rawSets.map((s) => normalizeSet(s, ops)).filter((s) => !!s);
	const setNames = new Map(sets.map((s) => [s.id, s.name.fr]));

	console.log('4/6 Objets');
	const typeIds = types.map((t) => t.id);
	const rawItems = await fetchAll<RawItem>(
		'items',
		[
			...inList('typeId', typeIds),
			...select(
				'id',
				'name',
				'level',
				'typeId',
				'itemSetId',
				'criterions',
				'effects',
				'iconId',
				'twoHanded',
				'etheral',
				'description',
				'possibleEffects',
				'apCost',
				'criticalHitProbability',
				'criticalHitBonus',
				'minRange',
				'range'
			)
		],
		'items'
	);
	if (sets.length === 0) throw new Error('aucune panoplie lue : le format de DofusDB a-t-il changé ?');
	const items = rawItems
		.map((r) => normalizeItem(r, superTypeOf, setNames, ops, infos))
		.filter((i) => !!i)
		.sort((a, b) => a.id - b.id);
	const itemIds = new Set(items.map((i) => i.id));
	writeOtherEffectsReport(
		rawItems.filter((r) => itemIds.has(r.id)),
		infos
	);
	const usedSets = sets
		.map((s) => ({ ...s, items: s.items.filter((id) => itemIds.has(id)) }))
		.filter((s) => s.items.length > 0)
		.sort((a, b) => a.id - b.id);

	console.log('5/6 Classes');
	const rawBreeds = await fetchAll<{ id: number; shortName?: { fr?: string } }>('breeds', select('id', 'shortName'), 'breeds');
	if (usedSets.length === 0) throw new Error('aucune panoplie liée aux objets : le format de DofusDB a-t-il changé ?');
	const breeds = rawBreeds.map(normalizeBreed).sort((a, b) => a.id - b.id);

	console.log('6/6 Sorts');
	const variants = await fetchAll<{ breedId: number; spellIds: number[] }>(
		'spell-variants',
		select('breedId', 'spellIds'),
		'spell-variants'
	);
	const breedOfSpell = new Map<number, number>();
	for (const v of variants) for (const id of v.spellIds) breedOfSpell.set(id, v.breedId);
	const spellIds = [...breedOfSpell.keys()];
	const rawSpells = (
		await pool(chunks(spellIds, 40), (c) =>
			fetchAll<RawSpell>('spells', [...inList('id', c), ...select('id', 'name', 'description', 'iconId')], 'spells')
		)
	).flat();
	const rawLevels = (
		await pool(chunks(spellIds, 20), (c) =>
			fetchAll<RawSpellLevel>(
				'spell-levels',
				[
					...inList('spellId', c),
					...select('id', 'spellId', 'grade', 'minPlayerLevel', 'apCost', 'criticalHitProbability', 'effects', 'criticalEffect')
				],
				'spell-levels'
			)
		)
	).flat();
	const levelsBySpell = new Map<number, RawSpellLevel[]>();
	for (const l of rawLevels) {
		if (!levelsBySpell.has(l.spellId)) levelsBySpell.set(l.spellId, []);
		levelsBySpell.get(l.spellId)!.push(l);
	}
	// Spells cast by other spells (effect 1160): fetch their levels too, a few rounds deep.
	const subLevels = new Map<string, RawSpellLevel>();
	for (const l of rawLevels) subLevels.set(`${l.spellId}:${l.grade}`, l);
	let frontier = rawLevels;
	for (let round = 0; round < 3; round++) {
		const missing = new Set<number>();
		for (const l of frontier)
			for (const e of [...l.effects, ...(l.criticalEffect ?? [])])
				if (e.effectId === CAST_SPELL_EFFECT && !subLevels.has(`${e.diceNum}:${e.diceSide || 1}`)) missing.add(e.diceNum);
		if (!missing.size) break;
		frontier = (
			await pool(chunks([...missing], 20), (c) =>
				fetchAll<RawSpellLevel>(
					'spell-levels',
					[
						...inList('spellId', c),
						...select('id', 'spellId', 'grade', 'minPlayerLevel', 'apCost', 'criticalHitProbability', 'effects', 'criticalEffect')
					],
					'sous-sorts'
				)
			)
		).flat();
		for (const l of frontier) subLevels.set(`${l.spellId}:${l.grade}`, l);
	}
	const sub = subSpellLookups((spellId, grade) => subLevels.get(`${spellId}:${grade}`));
	// Item effects that name a class spell need the spell names: fill them in now.
	const spellNames = new Map(rawSpells.map((sp) => [sp.id, sp.name]));
	const rawById = new Map(rawItems.map((r) => [r.id, r]));
	// Passives of Dofus and legendary items are spells: their description is the effect's text.
	const passiveIds = [...new Set(items.flatMap((i) => passiveSpellIds(rawById.get(i.id)!)))];
	const passiveSpells = (
		await pool(chunks(passiveIds, 40), (c) => fetchAll<RawSpell>('spells', [...inList('id', c), ...select('id', 'description')], 'passifs'))
	).flat();
	const passiveTexts = new Map(passiveSpells.map((sp) => [sp.id, sp.description]));
	for (const item of items) {
		const others = otherEffects(
			rawById.get(item.id)!,
			infos,
			(id) => spellNames.get(id),
			(id) => passiveTexts.get(id)
		);
		if (others.length) item.others = others;
		else delete item.others;
	}
	console.log(`   ${items.filter((i) => i.others?.length).length} objets avec effets spéciaux affichés`);
	const spells: SpellData[] = rawSpells
		.map((s) => normalizeSpell(s, breedOfSpell.get(s.id)!, levelsBySpell.get(s.id) ?? [], sub))
		.filter((s): s is SpellData => !!s)
		.sort((a, b) => a.breedId - b.breedId || a.id - b.id);

	const data: GameData = {
		version: '1',
		fetchedAt: new Date().toISOString(),
		items,
		sets: usedSets,
		spells,
		breeds
	};
	mkdirSync(dirname(OUT), { recursive: true });
	writeFileSync(OUT, JSON.stringify(data));
	const kb = Math.round(JSON.stringify(data).length / 1024);
	console.log(
		`\nOK: ${items.length} objets, ${usedSets.length} panoplies, ${spells.length} sorts, ${breeds.length} classes -> ${OUT} (${kb} Ko) en ${Math.round((Date.now() - t0) / 1000)} s`
	);
}

main().catch((e) => {
	console.error('\nÉchec du téléchargement :', e instanceof Error ? e.message : e);
	console.error('Vérifiez votre connexion ou réessayez plus tard (DofusDB peut limiter le débit).');
	process.exit(1);
});
