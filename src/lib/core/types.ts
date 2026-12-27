import type { Element, MainElement, StatKey, StatVec } from './stats';

export type Lang = 'fr' | 'en' | 'es' | 'pt';
export type I18nText = Partial<Record<Lang, string>> & { fr: string };

export const SLOT_KINDS = ['amulet', 'weapon', 'ring', 'belt', 'boots', 'shield', 'hat', 'cape', 'pet', 'dofus'] as const;
export type SlotKind = (typeof SLOT_KINDS)[number];

/** How many items of a slot kind can be worn at once. */
export const SLOT_CAPACITY: Record<SlotKind, number> = {
	amulet: 1,
	weapon: 1,
	ring: 2,
	belt: 1,
	boots: 1,
	shield: 1,
	hat: 1,
	cape: 1,
	pet: 1,
	dofus: 6
};

/** One effect line of an item, as a roll range. */
export interface StatLine {
	stat: StatKey;
	min: number;
	max: number;
}

/** Normalized item, as stored in static/data/items.json. */
export interface Item {
	id: number;
	name: I18nText;
	level: number;
	typeId: number;
	slot: SlotKind;
	setId?: number;
	/** Raw DofusDB criterion string, e.g. "CA>100&CP<12". */
	criteria?: string;
	twoHanded?: boolean;
	/** Prysmaradites: at most one can be worn. */
	prysmaradite?: boolean;
	/** Items of Volkorne/Boréale/Nocturlabe sets cannot be draconized. */
	noDracorune?: boolean;
	iconId?: number;
	lines: StatLine[];
	/** Weapons: their hit, which the combo can include (needs the weapon imposed). */
	hit?: WeaponHit;
	/**
	 * Effects shown in game that are not stats the solver counts (legendary items' passives,
	 * weapon hits, spells cast…), as display text.
	 */
	others?: I18nText[];
}

export interface ItemSet {
	id: number;
	name: I18nText;
	items: number[];
	/** bonuses[k] = total bonus when k items of the set are worn (not cumulative). */
	bonuses: StatVec[];
}

/** 'poison': damage over time (poisons, Sadida infections), counted over its whole duration. */
/** 'hp': min/max are a % of the caster's life (taken at full life: base life + Vitalité). */
export type DamageEffectKind = 'damage' | 'steal' | 'poison' | 'hp';

export interface SpellDamageLine {
	element: Element;
	min: number;
	max: number;
	kind: DamageEffectKind;
	/** Poison: number of turns it deals its damage. */
	turns?: number;
	/** Poison that takes no fixed damage (Dommages, Dommages of the element). */
	noFixed?: true;
	/** Dealt each time a trap hits the target: one cast in the combo is one trap. */
	perTrap?: true;
	/**
	 * "Best element" / "worst element" spells: the element is the caster's highest (lowest)
	 * characteristic among Force, Intelligence, Chance, Agilité. `element` is then only a guess
	 * used by the solver's linear model; the exact evaluation picks it from the build's stats.
	 */
	pick?: 'best' | 'worst' | 'random';
	/** Elements the line can take (default: the four main ones). 'random' averages over them. */
	alts?: Element[];
	/**
	 * Chance (0..1) that the line applies on a cast, when the spell picks one of several outcomes
	 * at random (Ecaflip Tromperie and Rekop, Topkaj). Default 1. Damage is counted as its expected
	 * value: hit × share.
	 */
	share?: number;
}

/**
 * A weapon's hit: AP cost, crit chance (%) and the bonus a critical hit adds to each line, range,
 * and its damage lines (life steals count as damage; other effects are left out).
 */
export interface WeaponHit {
	apCost: number;
	critChance: number;
	critBonus: number;
	minRange: number;
	range: number;
	lines: SpellDamageLine[];
}

/** A spell at one grade, ready for damage computations. */
export interface Spell {
	id: number;
	name: I18nText;
	breedId: number;
	level: number; // min player level for this grade
	apCost: number;
	critChance: number; // base crit probability (%), 0 = cannot crit
	normal: SpellDamageLine[];
	critical: SpellDamageLine[];
	/** A weapon hit: Puissance (armes) adds to Puissance, % dommages d'armes replaces % dommages sorts. */
	weapon?: boolean;
	/** DofusDB picture id (see #lib/icons.ts). */
	iconId?: number;
	/** A weapon hit: the weapon (its picture is an item picture). */
	itemId?: number;
	/** A weapon hit: element its neutral damage was turned into (elemental forgemagie). */
	fm?: MainElement;
}

export interface Breed {
	id: number;
	name: I18nText;
}

export interface GameData {
	version: string;
	fetchedAt: string;
	items: Item[];
	sets: ItemSet[];
	spells: import('./spells').SpellData[];
	breeds: Breed[];
}

export type RollMode = 'max' | 'avg' | 'min';

export type DracoruneKind = 'ocre' | 'pourpre' | 'turquoise' | 'emeraude' | 'ivoire' | 'ebene';

export interface RuneApplication {
	rune: DracoruneKind;
	from?: Element;
	to?: Element;
}

/** An item with rolls resolved and optionally a Dracorune applied. */
export interface ItemVariant {
	item: Item;
	key: string; // unique key "itemId" or "itemId:rune:from:to"
	rune?: RuneApplication;
	/** Exo/over placed on this item by the solver. */
	exo?: { stat: StatKey; value: number };
	/** Rune de transcendance on this item (see trans.ts). */
	trans?: import('./trans').TransRune;
	/** What the item's passive adds, already in `stats` (see passives.ts). */
	passive?: StatVec;
	/** % Dommages or % résistances over the solver put on this item, per stat (see pctOver.ts). */
	pctOver?: StatVec;
	stats: StatVec;
}
