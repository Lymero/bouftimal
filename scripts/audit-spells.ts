/**
 * Lists, for every class, the spell effects the damage model ignores, so we can see which special
 * rules matter. Run it where DofusDB is reachable and share the report:
 *
 *   npx tsx scripts/audit-spells.ts > spell-audit.md
 *
 * Env: DOFUSDB_API (default https://api.dofusdb.fr)
 */
import { DAMAGE_EFFECTS, spellDamageLines, type RawSpellEffect } from './normalize';

const API = (process.env.DOFUSDB_API ?? 'https://api.dofusdb.fr').replace(/\/$/, '');
const PAGE = 50;

type Params = Array<[string, string | number]>;
const enc = (s: string) => encodeURIComponent(s).replace(/%24/g, '$').replace(/%5B/g, '[').replace(/%5D/g, ']');
const url = (path: string, params: Params) =>
	`${API}/${path}?${params.map(([k, v]) => `${enc(k)}=${encodeURIComponent(String(v))}`).join('&')}`;
const select = (...f: string[]): Params => f.map((x) => ['$select[]', x]);
const inList = (field: string, values: number[]): Params => values.map((v) => [`${field}[$in][]`, v]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getJson<T>(u: string): Promise<T> {
	let last: unknown;
	for (let a = 0; a < 5; a++) {
		try {
			const res = await fetch(u, { headers: { accept: 'application/json' } });
			if (res.ok) return (await res.json()) as T;
			last = new Error(`HTTP ${res.status} for ${u}`);
		} catch (e) {
			last = e;
		}
		await sleep(500 * 2 ** a);
	}
	throw last;
}
async function fetchAll<T>(path: string, params: Params = []): Promise<T[]> {
	const out: T[] = [];
	for (let skip = 0; ; skip += PAGE) {
		const p = await getJson<{ total: number; data: T[] }>(url(path, [...params, ['$limit', PAGE], ['$skip', skip]]));
		out.push(...p.data);
		if (skip + PAGE >= p.total) return out;
	}
}
const chunks = <T>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

type Text = { fr?: string } | undefined;
type Effect = RawSpellEffect & { delay?: number; zoneDescr?: { shape?: number; param1?: number }; rawZone?: string };
interface Level {
	spellId: number;
	grade: number;
	apCost: number;
	criticalHitProbability: number;
	effects: Effect[];
	criticalEffect?: Effect[];
}

const fr = (t: Text) => t?.fr ?? '?';
const hitsEnemies = (e: Effect) => {
	const mask = (e.targetMask ?? '').split(',').map((t) => t.trim());
	return mask.length === 0 || mask.includes('') || mask.includes('A') || mask.includes('*');
};

async function main() {
	const breeds = await fetchAll<{ id: number; shortName?: Text }>('breeds', select('id', 'shortName'));
	const breedName = new Map(breeds.map((b) => [b.id, fr(b.shortName)]));
	const variants = await fetchAll<{ breedId: number; spellIds: number[] }>('spell-variants', select('breedId', 'spellIds'));
	const breedOf = new Map<number, number>();
	for (const v of variants) for (const id of v.spellIds) breedOf.set(id, v.breedId);
	const ids = [...breedOf.keys()];
	const spells = (
		await Promise.all(
			chunks(ids, 40).map((c) => fetchAll<{ id: number; name?: Text }>('spells', [...inList('id', c), ...select('id', 'name')]))
		)
	).flat();
	const spellName = new Map(spells.map((s) => [s.id, fr(s.name)]));
	const levels: Level[] = [];
	for (const c of chunks(ids, 20))
		levels.push(
			...(await fetchAll<Level>('spell-levels', [
				...inList('spellId', c),
				...select('spellId', 'grade', 'apCost', 'criticalHitProbability', 'effects', 'criticalEffect')
			]))
		);
	const effectDefs = await fetchAll<{ id: number; description?: Text }>('effects', select('id', 'description'));
	const effectText = new Map(effectDefs.map((e) => [e.id, fr(e.description).replace(/\s+/g, ' ')]));

	// Highest grade of each spell.
	const top = new Map<number, Level>();
	for (const l of levels) if (!top.has(l.spellId) || l.grade > top.get(l.spellId)!.grade) top.set(l.spellId, l);

	type Hit = { breed: string; spell: string; detail: string };
	const ignored = new Map<string, Hit[]>();
	const noCrit: Hit[] = [];
	const delayed: Hit[] = [];
	for (const [id, l] of top) {
		const breed = breedName.get(breedOf.get(id)!) ?? '?';
		const spell = spellName.get(id) ?? String(id);
		const counted = spellDamageLines(l.effects);
		if (counted.length && (l.criticalHitProbability <= 0 || !(l.criticalEffect ?? []).length))
			noCrit.push({ breed, spell, detail: `crit ${l.criticalHitProbability} %` });
		for (const e of l.effects) {
			const isDamage = !!DAMAGE_EFFECTS[e.effectId];
			const used = isDamage && spellDamageLines([e]).length > 0;
			if (used) {
				if ((e.delay ?? 0) > 0) delayed.push({ breed, spell, detail: `délai ${e.delay}` });
				continue;
			}
			if (!hitsEnemies(e)) continue;
			const key = `${e.effectId}`;
			if (!ignored.has(key)) ignored.set(key, []);
			ignored.get(key)!.push({
				breed,
				spell,
				detail: `${e.diceNum}${e.diceSide ? `–${e.diceSide}` : ''} · déclencheur ${e.triggers ?? 'I'} · durée ${e.duration ?? 0}${e.delay ? ` · délai ${e.delay}` : ''} · zone ${e.rawZone ?? '?'}`
			});
		}
	}

	const out: string[] = [
		'# Audit des sorts',
		'',
		'Effets sur les ennemis que le modèle de dommages ignore (plus haut grade de chaque sort).',
		''
	];
	const groups = [...ignored].sort((a, b) => b[1].length - a[1].length);
	for (const [key, hits] of groups) {
		out.push(`## Effet ${key} — ${effectText.get(Number(key)) ?? '?'} (${hits.length} sorts)`);
		for (const h of hits.slice(0, Number(process.env.AUDIT_CAP ?? 40))) out.push(`- ${h.breed} · ${h.spell} · ${h.detail}`);
		if (hits.length > Number(process.env.AUDIT_CAP ?? 40)) out.push(`- … ${hits.length - Number(process.env.AUDIT_CAP ?? 40)} autres`);
		out.push('');
	}
	out.push(`## Sorts de dommages sans critique (${noCrit.length})`, ...noCrit.map((h) => `- ${h.breed} · ${h.spell} · ${h.detail}`), '');
	out.push(
		`## Dommages à retardement comptés comme immédiats (${delayed.length})`,
		...delayed.map((h) => `- ${h.breed} · ${h.spell} · ${h.detail}`),
		''
	);
	console.log(out.join('\n'));
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
