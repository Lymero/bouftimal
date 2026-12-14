import type { MainElement } from './stats';
import type { Breed, I18nText, Item, Spell, SpellDamageLine } from './types';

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
	/** A weapon hit: the weapon. */
	itemId?: number;
	/** A weapon hit: element its neutral damage was turned into (elemental forgemagie). */
	fm?: MainElement;
}

/** Highest grade usable at `level`, flattened into a Spell. */
export function spellAtLevel(s: SpellData, level: number): Spell | undefined {
	const usable = s.grades.filter((g) => g.level <= level && g.normal.length > 0);
	const g = usable[usable.length - 1];
	if (!g) return undefined;
	return {
		id: s.id,
		name: s.name,
		breedId: s.breedId,
		...g,
		...(s.weapon ? { weapon: true } : {}),
		...(s.iconId ? { iconId: s.iconId } : {}),
		...(s.itemId ? { itemId: s.itemId } : {}),
		...(s.fm ? { fm: s.fm } : {})
	};
}

/** Combo id of a weapon's hit: minus the item id (spell ids are positive). */
export const weaponHitId = (itemId: number) => -itemId;

/** The hit has neutral damage (not life steal) that elemental forgemagie can change. */
export const canFm = (item: Item) => !!item.hit?.lines.some(isFmLine);
const isFmLine = (l: SpellDamageLine) => l.kind === 'damage' && l.element === 'neutral' && !l.pick;

/**
 * A weapon's hit as a spell for the combo: its lines, and on a critical hit each line plus the
 * weapon's crit bonus. Undefined for an item without a damaging hit.
 *
 * `fm`: elemental forgemagie (Potion d'Incendie, de Tsunami, de Séisme, d'Ouragan, level 80):
 * every neutral damage line becomes that element, at 100 % ("aucune diminution des dommages de
 * base"). Life steal lines keep their element.
 */
export function weaponHitSpell(item: Item, fm?: MainElement): SpellData | undefined {
	const h = item.hit;
	if (!h || !h.lines.length) return undefined;
	if (fm && !canFm(item)) fm = undefined;
	const lines = fm ? h.lines.map((l) => (isFmLine(l) ? { ...l, element: fm } : l)) : h.lines;
	const crit = h.critChance > 0;
	return {
		id: weaponHitId(item.id),
		name: item.name,
		breedId: 0,
		weapon: true,
		itemId: item.id,
		...(fm ? { fm } : {}),
		...(item.iconId ? { iconId: item.iconId } : {}),
		grades: [
			{
				level: item.level,
				apCost: h.apCost,
				critChance: crit ? h.critChance : 0,
				normal: lines,
				critical: crit ? lines.map((l) => ({ ...l, min: l.min + h.critBonus, max: l.max + h.critBonus })) : []
			}
		]
	};
}

export function spellsForBreed(all: SpellData[], breedId: number, level: number): SpellData[] {
	return all.filter((s) => s.breedId === breedId && spellAtLevel(s, level));
}

export type { Breed };
