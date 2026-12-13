/**
 * Pure functions turning raw DofusDB documents into the compact app format.
 * Kept separate from fetch-data.ts so they can be unit-tested without network access.
 */
import { isDracoruneForbiddenSetName } from '../src/lib/core/dracorune';
import { CHARACTERISTIC_TO_STAT, type Element, type StatVec } from '../src/lib/core/stats';
import type {
	Breed,
	I18nText,
	Item,
	ItemSet,
	SlotKind,
	SpellDamageLine,
	StatLine
} from '../src/lib/core/types';
import type { SpellData, SpellGrade } from '../src/lib/core/spells';

export const LANGS = ['fr', 'en'] as const;

export interface RawText {
	fr?: string;
	en?: string;
	[k: string]: string | undefined;
}

export interface RawEffect {
	from: number;
	to: number;
	characteristic: number;
	effectId: number;
}

export interface RawItem {
	id: number;
	name: RawText;
	level: number;
	typeId: number;
	itemSetId?: number;
	criterions?: string;
	effects: RawEffect[];
	iconId?: number;
	twoHanded?: boolean;
	etheral?: boolean;
}

export interface RawItemSet {
	id: number;
	name: RawText;
	/** DofusDB returns full item documents here; plain ids are accepted too. */
	items: Array<number | { id: number }>;
	effects: Array<Array<{ from: number; to?: number; characteristic: number; effectId: number }>>;
	isCosmetic?: boolean;
}

export interface RawSpellEffect {
	effectId: number;
	diceNum: number;
	diceSide: number;
	targetMask?: string;
	triggers?: string;
	duration?: number;
}

export interface RawSpellLevel {
	id: number;
	spellId: number;
	grade: number;
	minPlayerLevel: number;
	apCost: number;
	criticalHitProbability: number;
	effects: RawSpellEffect[];
	criticalEffect: RawSpellEffect[];
}

export interface RawSpell {
	id: number;
	name: RawText;
	iconId?: number;
}

/** effectId -> characteristicOperator ('+' or '-') from the DofusDB effects table. */
export type EffectOperators = Map<number, string>;

/** DofusDB item superType -> slot. */
export const SUPER_TYPE_SLOT: Record<number, SlotKind> = {
	1: 'amulet',
	2: 'weapon',
	3: 'ring',
	4: 'belt',
	5: 'boots',
	7: 'shield',
	10: 'hat',
	11: 'cape',
	12: 'pet',
	13: 'dofus'
};

export const PRYSMARADITE_TYPE_ID = 217;

export function text(raw: RawText | undefined): I18nText {
	const out: I18nText = { fr: raw?.fr ?? raw?.en ?? '' };
	for (const l of LANGS) if (raw?.[l]) out[l] = raw[l]!;
	return out;
}

/** Signed value of an effect: maluses are stored as negative numbers. */
export function signedValue(v: number, effectId: number, ops: EffectOperators): number {
	return ops.get(effectId) === '-' ? -Math.abs(v) : v;
}

export function effectToLine(e: RawEffect, ops: EffectOperators): StatLine | null {
	const stat = CHARACTERISTIC_TO_STAT[e.characteristic];
	if (!stat) return null;
	const a = signedValue(e.from, e.effectId, ops);
	// to = 0 means a fixed value
	const b = e.to === 0 || e.to === undefined ? a : signedValue(e.to, e.effectId, ops);
	if (a === 0 && b === 0) return null;
	return { stat, min: Math.min(a, b), max: Math.max(a, b) };
}

/**
 * Items no player can use: game-master-only ones (admin-rights criterion, or tagged GM in the
 * English name) and items reserved to one named character or one map.
 */
export function isGameMasterItem(raw: { name?: { en?: string }; criterions?: string }): boolean {
	if (raw.criterions) {
		// unusable when every alternative needs admin rights, a character name or a map
		const alts = raw.criterions.split('|');
		if (alts.every((a) => /(^|[&(])(PX[=~]|PN[=~]|Pm=)/.test(a))) return true;
	}
	if (raw.criterions && /(^|[&|(])OS[=~]/.test(raw.criterions)) return true; // Ankarton card-game items
	return /\(GMs?( Only)?\)|^GM |\bGM$|Ankarton/i.test(raw.name?.en ?? '');
}

export function normalizeItem(
	raw: RawItem,
	superTypeOf: Map<number, number>,
	setNames: Map<number, string>,
	ops: EffectOperators
): Item | null {
	const superType = superTypeOf.get(raw.typeId);
	const slot = superType !== undefined ? SUPER_TYPE_SLOT[superType] : undefined;
	if (!slot || raw.etheral || isGameMasterItem(raw)) return null;
	const lines = raw.effects.map((e) => effectToLine(e, ops)).filter((l): l is StatLine => !!l);
	const item: Item = {
		id: raw.id,
		name: text(raw.name),
		level: raw.level,
		typeId: raw.typeId,
		slot,
		lines
	};
	if (raw.itemSetId && raw.itemSetId > 0) item.setId = raw.itemSetId;
	if (raw.criterions) item.criteria = raw.criterions;
	if (raw.twoHanded) item.twoHanded = true;
	if (raw.typeId === PRYSMARADITE_TYPE_ID) item.prysmaradite = true;
	if (raw.iconId) item.iconId = raw.iconId;
	if (item.setId && isDracoruneForbiddenSetName(setNames.get(item.setId))) item.noDracorune = true;
	return item;
}

export function normalizeSet(raw: RawItemSet, ops: EffectOperators): ItemSet | null {
	if (raw.isCosmetic) return null;
	// DofusDB: effects[i] is the bonus for i + 1 items worn (effects[0], for one item, is always
	// empty). Ours: bonuses[k] is the bonus for k items, so bonuses[0] = {} comes first.
	const perCount: StatVec[] = raw.effects.map((list) => {
		const v: StatVec = {};
		for (const e of list ?? []) {
			const stat = CHARACTERISTIC_TO_STAT[e.characteristic];
			if (!stat) continue;
			const val = signedValue(e.from, e.effectId, ops);
			v[stat] = (v[stat] ?? 0) + val;
		}
		return v;
	});
	const bonuses: StatVec[] = [{}, ...perCount];
	const items = raw.items.map((i) => (typeof i === 'number' ? i : i.id));
	// bonuses[k] must exist for k = 0..items.length
	while (bonuses.length < items.length + 1) bonuses.push(bonuses[bonuses.length - 1] ?? {});
	return { id: raw.id, name: text(raw.name), items, bonuses };
}

/** effectId -> element, for spell damage ("dommages") and life steal ("vol") effects. */
export const DAMAGE_EFFECTS: Record<number, { element: Element; kind: 'damage' | 'steal' | 'hp'; pick?: 'best' | 'worst' }> = {
	96: { element: 'water', kind: 'damage' },
	97: { element: 'earth', kind: 'damage' },
	98: { element: 'air', kind: 'damage' },
	99: { element: 'fire', kind: 'damage' },
	100: { element: 'neutral', kind: 'damage' },
	91: { element: 'water', kind: 'steal' },
	92: { element: 'earth', kind: 'steal' },
	93: { element: 'air', kind: 'steal' },
	94: { element: 'fire', kind: 'steal' },
	95: { element: 'neutral', kind: 'steal' },
	// element chosen from the caster's characteristics
	2822: { element: 'neutral', kind: 'damage', pick: 'best' },
	2828: { element: 'neutral', kind: 'steal', pick: 'best' },
	2832: { element: 'neutral', kind: 'damage', pick: 'worst' },
	// % of the caster's life (Transfusion, Châtiment, Mascarade, Épée Opaline, Piliers de la Terre)
	89: { element: 'neutral', kind: 'hp' },
	86: { element: 'earth', kind: 'hp' },
	// scaled by the caster's remaining MP (Zénith, Flèche du Jugement): counted with all MP left
	1013: { element: 'air', kind: 'damage' },
	1016: { element: 'earth', kind: 'damage' }
};

/**
 * Damage lines that hit enemies: immediate hits, and damage over time (poisons, infections) as
 * 'poison' lines with the number of turns they last. Lines that only target allies are skipped.
 */
export function spellDamageLines(effects: RawSpellEffect[]): SpellDamageLine[] {
	const out: SpellDamageLine[] = [];
	for (const e of effects) {
		const d = DAMAGE_EFFECTS[e.effectId];
		if (!d) continue;
		const duration = e.duration ?? 0;
		// Damage at the start or end of a turn (triggers TB / TE) is one tick of poison.
		const turnTrigger = /(^|\|)T[BE]/.test(e.triggers ?? '');
		const poison = duration > 0 || turnTrigger;
		if (duration < 0) continue; // unlimited duration: no sensible total
		if (!poison && e.triggers && e.triggers !== 'I') continue;
		const mask = (e.targetMask ?? '').split(',').map((t) => t.trim());
		const hitsEnemies = mask.length === 0 || mask.includes('') || mask.includes('A') || mask.includes('*');
		if (!hitsEnemies) continue;
		const min = e.diceNum;
		const max = e.diceSide > 0 ? e.diceSide : e.diceNum;
		if (max <= 0) continue;
		const line: SpellDamageLine =
			poison && d.kind !== 'hp'
				? { element: d.element, min, max, kind: 'poison', turns: Math.max(1, duration) }
				: { element: d.element, min, max, kind: d.kind };
		if (d.pick) line.pick = d.pick;
		out.push(line);
	}
	return out;
}

/** Effect "cast spell X at grade Y" (diceNum = spell id, diceSide = grade). */
export const CAST_SPELL_EFFECT = 1160;

/** Looks up the effects of a spell at a grade (for spells cast by other spells). */
export type SubSpellEffects = (spellId: number, grade: number) => RawSpellEffect[] | undefined;

/**
 * A spell's effects with the effects of the spells it casts right away on enemies added in
 * (e.g. Ecaflip and Eniripsa spells whose damage sits in a hidden sub-spell). Sub-spells cast on
 * a condition (critical hit, end of turn, …) are left out.
 */
export function withSubSpells(effects: RawSpellEffect[], sub?: SubSpellEffects, depth = 0): RawSpellEffect[] {
	if (!sub || depth > 2) return effects;
	const out: RawSpellEffect[] = [];
	for (const e of effects) {
		out.push(e);
		if (e.effectId !== CAST_SPELL_EFFECT) continue;
		if (e.triggers && e.triggers !== 'I') continue;
		const mask = (e.targetMask ?? '').split(',').map((t) => t.trim());
		if (!(mask.length === 0 || mask.includes('') || mask.includes('A') || mask.includes('*'))) continue;
		const inner = sub(e.diceNum, e.diceSide || 1);
		if (inner) out.push(...withSubSpells(inner, sub, depth + 1));
	}
	return out;
}

export function normalizeSpell(raw: RawSpell, breedId: number, levels: RawSpellLevel[], sub?: SubSpellEffects): SpellData | null {
	const grades: SpellGrade[] = levels
		.slice()
		.sort((a, b) => a.grade - b.grade)
		.map((l) => ({
			level: l.minPlayerLevel,
			apCost: l.apCost,
			critChance: l.criticalHitProbability,
			normal: spellDamageLines(withSubSpells(l.effects, sub)),
			critical: spellDamageLines(withSubSpells(l.criticalEffect ?? [], sub))
		}));
	if (!grades.some((g) => g.normal.length > 0)) return null; // not a damage spell
	const spell: SpellData = { id: raw.id, name: text(raw.name), breedId, grades };
	if (raw.iconId) spell.iconId = raw.iconId;
	return spell;
}

export function normalizeBreed(raw: { id: number; shortName?: RawText; name?: RawText }): Breed {
	return { id: raw.id, name: text(raw.shortName ?? raw.name) };
}
