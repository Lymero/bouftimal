import type { Breed, I18nText, Spell, SpellDamageLine } from './types';

/** One grade (rank) of a spell. */
export interface SpellGrade {
	level: number; // minimum character level
	apCost: number;
	critChance: number;
	normal: SpellDamageLine[];
	critical: SpellDamageLine[];
}

/** Spell as stored in static/data, with all its grades. */
export interface SpellData {
	id: number;
	name: I18nText;
	breedId: number;
	grades: SpellGrade[];
	weapon?: boolean;
	/** DofusDB picture id (see #lib/icons.ts). */
	iconId?: number;
}

/** Ecaflip: the element of its multi-element spells is random. */
const RANDOM_ELEMENT_BREEDS = new Set([6]);

/**
 * DofusDB lists some spells with the same damage once per element (Huppermage runes: Runification,
 * Manifestation, Surcharge Runique, Drain Élémentaire; Ecaflip spells; Zobal Appui…), but only one
 * of those lines hits: the element of the rune, state or random roll. Lines with the same roll and
 * kind in 3 or more elements become one line per hit, on the best element for the build (Ecaflip:
 * the average over the elements, since it is random).
 */
export function mergeAlternatives(lines: SpellDamageLine[], random = false): SpellDamageLine[] {
	const groups = new Map<string, SpellDamageLine[]>();
	for (const l of lines) {
		const key = l.pick ? `pick:${groups.size}` : `${l.kind}|${l.min}|${l.max}|${l.turns ?? ''}`;
		if (!groups.has(key)) groups.set(key, []);
		groups.get(key)!.push(l);
	}
	const out: SpellDamageLine[] = [];
	for (const group of groups.values()) {
		const els = [...new Set(group.map((l) => l.element))];
		if (els.length < 3) {
			out.push(...group);
			continue;
		}
		const hits = Math.ceil(group.length / els.length);
		for (let i = 0; i < hits; i++) out.push({ ...group[0], pick: random ? 'random' : 'best', alts: els });
	}
	return out;
}

/** Highest grade usable at `level`, flattened into a Spell. */
export function spellAtLevel(s: SpellData, level: number): Spell | undefined {
	const usable = s.grades.filter((g) => g.level <= level && g.normal.length > 0);
	const g = usable[usable.length - 1];
	if (!g) return undefined;
	const random = RANDOM_ELEMENT_BREEDS.has(s.breedId);
	const merged = { ...g, normal: mergeAlternatives(g.normal, random), critical: mergeAlternatives(g.critical, random) };
	return { id: s.id, name: s.name, breedId: s.breedId, ...merged, ...(s.weapon ? { weapon: true } : {}), ...(s.iconId ? { iconId: s.iconId } : {}) };
}

export function spellsForBreed(all: SpellData[], breedId: number, level: number): SpellData[] {
	return all.filter((s) => s.breedId === breedId && spellAtLevel(s, level));
}

export type { Breed };
