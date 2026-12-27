/**
 * Rebuilds the spell lines of static/data/game.json from a DofusDB spell dump with full effects
 * (every class spell at its highest grade, the spells they cast, and their descriptions), using
 * the same rules as fetch-data (see damageCandidates / resolveDamage in normalize.ts).
 *
 *   npx tsx scripts/apply-spell-details.ts path/to/spell-details.json
 *
 * The dump only has the highest grade. Lower grades keep the rolls stored in game.json for the
 * lines they already had, and lines that are new (poisons, sub-spells, best element…) are scaled
 * from the highest grade like the other lines. `npm run fetch-data` gives exact values for every
 * grade.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import {
	damageCandidates,
	resolveDamage,
	resolveOptions,
	subSpellLookups,
	DAMAGE_EFFECTS,
	type DamageCandidate,
	type RawSpellEffect,
	type SubSpellEffects
} from './normalize';
import type { SpellData, SpellGrade } from '../src/lib/core/spells';
import type { SpellDamageLine } from '../src/lib/core/types';

interface DetailSpell {
	id: number;
	name: string;
	description?: string;
	breedId: number;
	maxGrade: {
		grade: number;
		minPlayerLevel: number;
		apCost: number;
		criticalHitProbability: number;
		effects: RawSpellEffect[];
		criticalEffect: RawSpellEffect[];
	};
}
interface Details {
	classSpells: DetailSpell[];
	subSpells: Record<string, { level: { effects: RawSpellEffect[]; criticalEffect: RawSpellEffect[] } }>;
}

const GAME = 'static/data/game.json';
const details: Details = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const game = JSON.parse(readFileSync(GAME, 'utf8')) as { spells: SpellData[] };
const subs = subSpellLookups((id, grade) => details.subSpells[`${id}-${grade}`]?.level);

/** The lines the previous import kept: direct damage/steal, no duration, no sub-spells. */
function oldLine(e: RawSpellEffect): SpellDamageLine | null {
	const d = DAMAGE_EFFECTS[e.effectId];
	if (!d || e.effectId > 100) return null;
	if ((e.duration ?? 0) > 0 || (e.triggers && e.triggers !== 'I')) return null;
	const mask = (e.targetMask ?? '').split(',').map((t) => t.trim());
	if (!(mask.length === 0 || mask.includes('') || mask.includes('A') || mask.includes('*'))) return null;
	const max = e.diceSide > 0 ? e.diceSide : e.diceNum;
	return max > 0 ? { element: d.element, min: e.diceNum, max, kind: d.kind as 'damage' | 'steal' } : null;
}

const sig = (l: SpellDamageLine) => `${l.element}|${l.kind}`;
const avg = (l: SpellDamageLine) => (l.min + l.max) / 2;

/** Candidates of one effect list, each tagged with the position of its old line (if any). */
function tagged(effects: RawSpellEffect[], sub: SubSpellEffects) {
	const out: Array<{ cand: DamageCandidate; old?: number; direct: boolean }> = [];
	let pos = 0;
	effects.forEach((e, i) => {
		const old = oldLine(e);
		const cands = damageCandidates([e], sub).map((c) => {
			if (c.random && !c.random.startsWith('d0g')) c.random = `${i}:${c.random}`;
			return c;
		});
		const direct = e.effectId !== 1160;
		for (const cand of cands) out.push({ cand, old: direct && old ? pos : undefined, direct });
		if (old) pos++;
	});
	return { list: out, old: effects.map(oldLine).filter((l): l is SpellDamageLine => !!l) };
}

/** Lines for a lower grade: its own rolls where it had the line, else scaled from the top grade. */
function gradeLines(t: ReturnType<typeof tagged>, stored: SpellDamageLine[], opts: ReturnType<typeof resolveOptions>, isTop: boolean) {
	if (isTop)
		return resolveDamage(
			t.list.map((x) => x.cand),
			opts
		);
	const aligned = stored.length === t.old.length && stored.every((l, i) => sig(l) === sig(t.old[i]));
	const sumOld = t.old.reduce((s, l) => s + avg(l), 0);
	const sumStored = stored.reduce((s, l) => s + avg(l), 0);
	const ratio = sumOld > 0 && sumStored > 0 ? sumStored / sumOld : 1;
	const scale = (n: number) => Math.max(1, Math.round(n * ratio));
	const cands = t.list.map(({ cand, old }) => {
		const line =
			aligned && old !== undefined
				? { ...cand.line, min: stored[old].min, max: stored[old].max }
				: { ...cand.line, min: scale(cand.line.min), max: scale(cand.line.max) };
		return { ...cand, line };
	});
	return resolveDamage(cands, opts);
}

const byId = new Map(game.spells.map((s) => [s.id, s]));
const breeds = new Set((game as unknown as { breeds: Array<{ id: number }> }).breeds.map((b) => b.id));
let updated = 0;
let added = 0;
let removed = 0;
const stats: string[] = [];
for (const d of details.classSpells) {
	const opts = resolveOptions({ id: d.id, description: { fr: d.description ?? '' } }, d.breedId);
	const tn = tagged(d.maxGrade.effects, subs.normal);
	const tc = tagged(d.maxGrade.criticalEffect ?? [], subs.critical);
	const existing = byId.get(d.id);
	if (existing) {
		const top = existing.grades.length - 1;
		const topMatches = existing.grades[top].normal.map(sig).join() === tn.old.map(sig).join();
		if (!topMatches) stats.push(`top grade differs: ${d.name}`);
		existing.grades = existing.grades.map((g, i): SpellGrade => ({
			...g,
			normal: gradeLines(tn, g.normal, opts, i === top),
			critical: gradeLines(tc, g.critical, opts, i === top)
		}));
		if (!existing.grades.some((g) => g.normal.length)) {
			game.spells = game.spells.filter((s) => s !== existing);
			removed++;
		} else updated++;
		continue;
	}
	const normal = resolveDamage(
		tn.list.map((x) => x.cand),
		opts
	);
	if (!normal.length || !breeds.has(d.breedId)) continue;
	game.spells.push({
		id: d.id,
		name: { fr: d.name },
		breedId: d.breedId,
		grades: [
			{
				level: d.maxGrade.minPlayerLevel,
				apCost: d.maxGrade.apCost,
				critChance: d.maxGrade.criticalHitProbability,
				normal,
				critical: resolveDamage(
					tc.list.map((x) => x.cand),
					opts
				)
			}
		]
	} as SpellData);
	added++;
}
writeFileSync(GAME, JSON.stringify(game));
console.log(`${updated} sorts mis à jour, ${added} ajoutés, ${removed} retirés`);
for (const s of stats) console.log('  ' + s);
