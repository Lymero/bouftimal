/**
 * Pure functions turning raw DofusDB documents into the compact app format.
 * Kept separate from fetch-data.ts so they can be unit-tested without network access.
 */
import { isDracoruneForbiddenSetName } from '../src/lib/core/dracorune';
import { CHARACTERISTIC_TO_STAT, type Element, type StatVec } from '../src/lib/core/stats';
import type { Breed, I18nText, Item, Lang, ItemSet, SlotKind, SpellDamageLine, StatLine, WeaponHit } from '../src/lib/core/types';
import type { SpellData, SpellGrade } from '../src/lib/core/spells';

export const LANGS = ['fr', 'en', 'es', 'pt'] as const;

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
	/** Third parameter (e.g. a spell id or a state id). */
	value?: number;
	/** DofusDB effect category (2 = weapon hit, 3 = class-spell bonus). */
	category?: number;
}

/** Text and display flag of an effect, from the DofusDB effects table. */
export interface EffectInfo {
	description?: RawText;
	showInTooltip?: boolean;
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
	description?: RawText;
	/** Effects as templates (dice): where the item's passive spell is named (effect 1175). */
	possibleEffects?: Array<{ effectId: number; diceNum: number; diceSide?: number }>;
	/** Weapons: the hit's AP cost, crit chance (%), crit bonus and range. */
	apCost?: number;
	criticalHitProbability?: number;
	criticalHitBonus?: number;
	minRange?: number;
	range?: number;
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
	/** Tooltip-only effect, never applied. */
	forClientOnly?: boolean;
	/** Effect parameter, e.g. the state id of "add state" effects. */
	value?: number;
	/** Chance (%) of a random effect; effects with the same group > 0 roll together. */
	random?: number;
	group?: number;
	/** Turns before the effect applies (0: right away). */
	delay?: number;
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
	description?: RawText;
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

/** Every language of a text, each passed through `f`. */
function mapText(raw: RawText, f: (s: string) => string): I18nText {
	const out: I18nText = { fr: f(raw.fr!) };
	for (const l of LANGS) if (l !== 'fr' && raw[l]) out[l] = f(raw[l]!);
	return out;
}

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

/**
 * Fills a DofusDB effect template: "#1{{~1~2 à }}#2 Force" -> "10 à 15 Force". #1/#2/#3 are the
 * effect's parameters; "{{~1~2 text}}" shows text only when the 2nd parameter is set; spell links
 * "{{spell,id,grade::name}}" keep their name; markup tags and other "{…}" switches are dropped.
 */
export function effectText(template: string, e: { from: number; to?: number; value?: number }): string {
	const p = [e.from, e.to ?? 0, e.value ?? 0];
	const has = (n: number) => !!p[n - 1];
	return (
		template
			.replace(/\{\{[a-z]+,[^:}]*::([^}]*)\}\}/g, '$1')
			// plural mark: "case{{~ps}}" is "cases" when #1 is above 1
			.replace(/\{\{?~p([a-z]*)\}\}?/g, (_, txt: string) => (Math.abs(p[0]) > 1 ? txt : ''))
			.replace(/\{\{?~(\d)(?:~(\d))?([^}]*)\}\}?/g, (_, a: string, b: string | undefined, txt: string) =>
				(b ? has(Number(a)) && has(Number(b)) : has(Number(a))) ? txt : ''
			)
			.replace(/\{[^}]*\}/g, '')
			.replace(/[{}]/g, '')
			.replace(/<[^>]+>/g, '')
			.replace(/#([123])/g, (_, n: string) => (n !== '1' && !p[Number(n) - 1] ? '' : String(Math.abs(p[Number(n) - 1]))))
			.replace(/\s+/g, ' ')
			.trim()
	);
}

/** Item effect categories: 2 = weapon hit, 3 = bonus to one class spell. */
const WEAPON_HIT = 2;
const SPELL_BONUS = 3;
/** "Effet spécial": the effect is told by the item's description (Dofus, legendary items). */
export const SPECIAL_EFFECT = 984;
/** Passive spell of the item (Dofus, legendary items): diceNum = spell id, diceSide = grade. */
export const PASSIVE_SPELL = 1175;

/** Spell ids of an item's passives. */
export const passiveSpellIds = (raw: RawItem) =>
	(raw.possibleEffects ?? []).filter((e) => e.effectId === PASSIVE_SPELL && e.diceNum > 0).map((e) => e.diceNum);
/** Shown as is although not a weapon hit or a spell bonus. */
const SHOWN_EFFECTS = new Set([4280]); // Dracorune impossible

/** Description text without markup. */
const plain = (s: string) =>
	s
		.replace(/\{\{[a-z]+,[^:}]*::([^}]*)\}\}/g, '$1')
		.replace(/<[^>]+>/g, '')
		.replace(/[ \t]+/g, ' ')
		.replace(/ *\n */g, '\n')
		.trim();

/**
 * Effects shown in game that are not stats the solver reads: weapon hits, class-spell bonuses
 * (with the spell's name), the special effect of Dofus and legendary items (their description),
 * "Dracorune impossible". Mount, cosmetic and bookkeeping effects are left out.
 */
export function otherEffects(
	raw: RawItem,
	infos?: Map<number, EffectInfo>,
	spellName?: (id: number) => RawText | undefined,
	/** Description of an item's passive spell (effect 1175). */
	passiveText?: (spellId: number) => RawText | undefined
): I18nText[] {
	if (!infos) return [];
	const out: I18nText[] = [];
	const push = (t: I18nText) => {
		if (t.fr && !out.some((o) => o.fr === t.fr)) out.push(t);
	};
	for (const id of passiveSpellIds(raw)) {
		const d = passiveText?.(id);
		if (d?.fr) push(mapText(d, plain));
	}
	for (const e of raw.effects) {
		if (CHARACTERISTIC_TO_STAT[e.characteristic]) continue;
		// The item's own effect (legendary passives and the like): its text is the item description.
		// 984 is the usual marker; any other tooltip effect with no text of its own means the same.
		const info = infos.get(e.effectId);
		if (e.effectId === SPECIAL_EFFECT || (info?.showInTooltip && !info.description?.fr?.trim())) {
			// with a passive spell, the description is lore: the spell already tells the effect
			if (raw.description?.fr && !passiveSpellIds(raw).length) push(mapText(raw.description, plain));
			continue;
		}
		if (e.category !== WEAPON_HIT && e.category !== SPELL_BONUS && !SHOWN_EFFECTS.has(e.effectId)) continue;
		const tpl = info?.description;
		if (!tpl?.fr) continue;
		const render = (lang: Lang) => {
			let t = tpl[lang] ?? tpl.fr!;
			if (e.category === SPELL_BONUS) {
				const name = spellName?.(e.from)?.[lang] ?? spellName?.(e.from)?.fr ?? `#${e.from}`;
				t = t.replace('#1', name);
				// The bonus amount (#3) is not in DofusDB's item data: name the bonus only.
				if (e.value === undefined) t = t.replace(/[+-]?#3\s*%?\s*/g, '');
			}
			return effectText(t, e);
		};
		const rendered: I18nText = { fr: render('fr') };
		for (const l of LANGS) if (l !== 'fr' && tpl[l]) rendered[l] = render(l);
		push(rendered);
	}
	return out;
}

/**
 * Item passives counted as plain stats, by item id (the owner's call). Dofus Tacheté: once the
 * bearer deals damage in a turn, +20 Dommages for 1 turn; counted as +20 Dommages all the time.
 */
export const PASSIVE_STATS: Record<number, StatLine[]> = {
	7112: [{ stat: 'damage', min: 20, max: 20 }]
};

export function normalizeItem(
	raw: RawItem,
	superTypeOf: Map<number, number>,
	setNames: Map<number, string>,
	ops: EffectOperators,
	infos?: Map<number, EffectInfo>
): Item | null {
	const superType = superTypeOf.get(raw.typeId);
	const slot = superType !== undefined ? SUPER_TYPE_SLOT[superType] : undefined;
	if (!slot || raw.etheral || isGameMasterItem(raw)) return null;
	const lines = raw.effects.map((e) => effectToLine(e, ops)).filter((l): l is StatLine => !!l);
	lines.push(...(PASSIVE_STATS[raw.id] ?? []));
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
	const others = otherEffects(raw, infos);
	if (others.length) item.others = others;
	if (slot === 'weapon') {
		const hit = normalizeWeaponHit(raw);
		if (hit) item.hit = hit;
	}
	if (item.setId && isDracoruneForbiddenSetName(setNames.get(item.setId))) item.noDracorune = true;
	return item;
}

/**
 * A weapon's hit: its damage and life-steal lines (category-2 effects; a steal counts as damage
 * for the target), AP cost, crit chance and bonus, range. Null when the hit deals no damage.
 * Other hit effects (AP or MP removal, healing, pushes) are left out.
 */
export function normalizeWeaponHit(raw: RawItem): WeaponHit | null {
	const lines: SpellDamageLine[] = [];
	for (const e of raw.effects) {
		if (e.category !== WEAPON_HIT) continue;
		const d = DAMAGE_EFFECTS[e.effectId];
		if (!d || d.kind === 'hp') continue;
		const min = e.from;
		const max = e.to > e.from ? e.to : e.from;
		if (max <= 0) continue;
		lines.push({ element: d.element, min, max, kind: d.kind, ...(d.pick ? { pick: d.pick } : {}) });
	}
	if (!lines.length || !raw.apCost) return null;
	return {
		apCost: raw.apCost,
		critChance: raw.criticalHitProbability ?? 0,
		critBonus: raw.criticalHitBonus ?? 0,
		minRange: raw.minRange ?? 1,
		range: raw.range ?? 1,
		lines
	};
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
 * One damage line of a spell before its conditions are resolved: the line, plus what the
 * target mask says about when it applies.
 */
export interface DamageCandidate {
	line: SpellDamageLine;
	/** Tooltip-only effect (forClientOnly): shown in game, never applied. */
	client: boolean;
	/**
	 * Conditions that need a state or a counter: "E#" target in state, "*E#" caster in state, "Ct…",
	 * "V#", "ICH{…}", "PB" target with a shield.
	 */
	pos: string[];
	/** Conditions that need a state to be absent ("e#", "*e#", "v#", "pb"). */
	neg: string[];
	/** Random outcome: lines with the same key are applied together, one key per cast. */
	random?: string;
	/** Applied some turns after the cast. */
	delayed?: boolean;
}

/** Splits a target mask on commas outside braces ("A,ICH{11,12},F5" -> A, ICH{11,12}, F5). */
export function maskTokens(mask: string | undefined): string[] {
	return (mask ?? '').match(/[^,{]+(\{[^}]*\})?/g)?.map((t) => t.trim()) ?? [];
}

const hitsEnemies = (tokens: string[]) => tokens.length === 0 || tokens.includes('A') || tokens.includes('*');
/** "R": cast through an Eliotrope portal. */
const POSITIVE = /^\*?(E\d+|Ct\d+|V\d+|ICH\{|R$|PB$)/;
/** Effect "add state" (value = state id). */
export const ADD_STATE_EFFECT = 950;
/** "r": not cast through a portal. */
const NEGATIVE = /^\*?(e\d+|v\d+|r|pb)$/;

function conditions(tokens: string[]) {
	return { pos: tokens.filter((t) => POSITIVE.test(t)), neg: tokens.filter((t) => NEGATIVE.test(t)) };
}

/**
 * Every damage line that can hit enemies, in effect order, with the effects of the spells cast
 * right away on enemies (effect 1160) added in, inheriting the cast's conditions. Lines cast on a
 * condition (critical hit, end of turn, …) are left out, but damage at the start or end of a turn
 * (triggers TB / TE) and damage with a duration count as poison.
 */
export function damageCandidates(
	effects: RawSpellEffect[],
	sub?: SubSpellEffects,
	inherited: Omit<DamageCandidate, 'line'> = { client: false, pos: [], neg: [] },
	depth = 0,
	applied: Set<number> = new Set()
): DamageCandidate[] {
	const out: DamageCandidate[] = [];
	applied = new Set(applied);
	effects.forEach((e, i) => {
		const tokens = maskTokens(e.targetMask);
		const c = conditions(tokens);
		const immediate = !e.triggers || e.triggers === 'I';
		if (e.effectId === ADD_STATE_EFFECT && immediate && hitsEnemies(tokens) && !e.forClientOnly && e.value) applied.add(e.value);
		const ctx = {
			client: inherited.client || !!e.forClientOnly,
			pos: [...inherited.pos, ...c.pos],
			neg: [...inherited.neg, ...c.neg],
			random: inherited.random ?? ((e.random ?? 0) > 0 ? (e.group ? `d${depth}g${e.group}` : `d${depth}i${i}`) : undefined)
		};
		if (e.effectId === CAST_SPELL_EFFECT) {
			if (!sub || depth > 2 || (e.triggers && e.triggers !== 'I') || !hitsEnemies(tokens)) return;
			const inner = sub(e.diceNum, e.diceSide || 1);
			if (inner) out.push(...damageCandidates(inner, sub, ctx, depth + 1, applied));
			return;
		}
		const d = DAMAGE_EFFECTS[e.effectId];
		if (!d) return;
		const duration = e.duration ?? 0;
		// Damage at the start or end of a turn (triggers TB / TE) is one tick of poison.
		const turnTrigger = /(^|\|)T[BE]/.test(e.triggers ?? '');
		const poison = duration > 0 || turnTrigger;
		if (duration < 0) return; // unlimited duration: no sensible total
		if (!poison && e.triggers && e.triggers !== 'I') return;
		if (!hitsEnemies(tokens)) return;
		// Needs the target without a state this spell has just put on it: the line hits other
		// entities (Harmattan rebounds), not the target.
		if (ctx.neg.some((t) => /^e\d+$/.test(t) && applied.has(Number(t.slice(1))))) return;
		const min = e.diceNum;
		const max = e.diceSide > 0 ? e.diceSide : e.diceNum;
		if (max <= 0) return;
		const line: SpellDamageLine =
			poison && d.kind !== 'hp'
				? { element: d.element, min, max, kind: 'poison', turns: Math.max(1, duration) }
				: { element: d.element, min, max, kind: d.kind };
		if (d.pick) line.pick = d.pick;
		const cand: DamageCandidate = { line, client: ctx.client, pos: ctx.pos, neg: ctx.neg };
		if (ctx.random) cand.random = ctx.random;
		if ((e.delay ?? 0) > 0) cand.delayed = true;
		out.push(cand);
	});
	return out;
}

/** How a spell's alternatives are chosen. */
export interface ResolveOptions {
	/** The outcome is random (Ecaflip, "aléatoire"): average over the outcomes instead of the best. */
	random?: boolean;
	/**
	 * Lines with the same roll in 3+ elements hit once, in one of them ("selon l'élément de la
	 * rune"): Huppermage runes. Without this, such lines all hit (Glas, Torrent Arcanique, Appui).
	 */
	oneElement?: boolean;
	/** What the effects alone do not tell, for a few spells (see SPELL_RULES). */
	rule?: SpellRule;
}

/**
 * - 'oneLine': the lines are alternatives, one of them hits: the highest counts;
 * - 'noDelayed': the delayed lines need a condition, so they are left out;
 * - 'noFixed': its poison takes no fixed damage;
 * - 'perTrap': an ordinary life steal each time a trap hits the target (the tooltip line it is read
 *   from has a duration, which is not a poison's).
 */
export type SpellRule = 'oneLine' | 'noDelayed' | 'perTrap' | 'noFixed';

/**
 * Spells whose condition is only told by their description: the effect data has nothing to tell
 * it from damage that always applies.
 */
export const SPELL_RULES: Readonly<Record<number, SpellRule>> = {
	23268: 'oneLine', // Jormun: up to the Lance, or weaker when cast on oneself
	33311: 'oneLine', // Pyrolyse: one line per size of the Bellaura
	// The same line once per zone (the thrown target, the cells around it…): a target takes one.
	12788: 'oneLine', // Propulsion
	12793: 'oneLine', // Pandikulation
	12808: 'oneLine', // Eau-de-vie
	12811: 'oneLine', // Brancard
	12823: 'oneLine', // Cascade
	23755: 'oneLine', // Moulin Rouge
	32433: 'noDelayed', // Flèche Persécutrice: the second hit needs a target out of sight
	13517: 'noFixed', // Chardons Ardents: damage per MP the target uses, fixed damage not confirmed
	12903: 'perTrap' // Concentration de Chakra
};

const avgRoll = (l: SpellDamageLine) => ((l.min + l.max) / 2) * (l.share ?? 1) * (l.kind === 'poison' ? (l.turns ?? 1) : 1);
const shape = (l: SpellDamageLine) => `${l.kind}|${l.min}|${l.max}|${l.turns ?? ''}|${l.pick ?? ''}`;

/**
 * Turns a spell's damage candidates into the lines one cast deals, reading the conditions in
 * the target masks:
 * - tooltip-only lines are dropped (kept only if the spell has no other line);
 * - lines that need a state or counter are bonuses for a set-up the solver can't assume
 *   (Flèche Dévorante stacks, Tempête de Puissance, Lance Azur in the Bellaura…), so they are
 *   dropped when the spell also has lines without such a condition: one fresh cast;
 * - when every line needs one, each condition is one outcome and one of them applies:
 *   the same lines in different elements become one line on the best element (Drain
 *   Élémentaire, Traversée), otherwise the best outcome is kept (Pandawa Saoul vs Sobre,
 *   Forgelance Bellaura size), or, if random, every outcome counts with its chance
 *   (Tromperie, Rekop);
 * - random lines (Topkaj, Boomerang Perfide) count with their chance.
 */
export function resolveDamage(cands: DamageCandidate[], opts: ResolveOptions = {}): SpellDamageLine[] {
	if (opts.rule === 'noDelayed') cands = cands.filter((c) => !c.delayed);
	const real = cands.filter((c) => !c.client);
	// No applied line (damage hidden in effects not read here): fall back to the tooltip lines,
	// once each.
	const use = real.length ? real : cands.filter((c, i) => cands.findIndex((o) => JSON.stringify(o) === JSON.stringify(c)) === i);
	const base = use.filter((c) => c.pos.length === 0);
	let lines: SpellDamageLine[];
	if (base.length) {
		lines = withRandomShares(base);
	} else {
		const groups = new Map<string, DamageCandidate[]>();
		for (const c of use) {
			const key = [...new Set(c.pos)].sort().join('&');
			if (!groups.has(key)) groups.set(key, []);
			groups.get(key)!.push(c);
		}
		const outcomes = [...groups.values()].map(withRandomShares);
		lines = combineOutcomes(outcomes, opts.random ?? false);
	}
	if (opts.oneElement) lines = oneOfElements(lines, opts.random ?? false);
	if (opts.rule === 'oneLine' && lines.length) lines = [lines.reduce((best, l) => (avgRoll(l) > avgRoll(best) ? l : best))];
	if (opts.rule === 'perTrap')
		lines = lines.map((l) => {
			const hit: SpellDamageLine = { ...l, kind: 'steal', perTrap: true };
			delete hit.turns;
			return hit;
		});
	if (opts.rule === 'noFixed') lines = lines.map((l) => (l.kind === 'poison' ? { ...l, noFixed: true } : l));
	return compact(lines);
}

/** Lines of random outcomes get the chance of their outcome (all outcomes equally likely). */
function withRandomShares(cands: DamageCandidate[]): SpellDamageLine[] {
	const keys = new Set(cands.filter((c) => c.random).map((c) => c.random));
	return cands.map((c) => (c.random && keys.size > 1 ? { ...c.line, share: (c.line.share ?? 1) / keys.size } : { ...c.line }));
}

function combineOutcomes(outcomes: SpellDamageLine[][], random: boolean): SpellDamageLine[] {
	if (outcomes.length <= 1) return outcomes[0] ?? [];
	// Same lines, only the element changes: one line with the element as an alternative.
	const [first] = outcomes;
	const sameShape = outcomes.every((o) => o.length === first.length && o.every((l, i) => shape(l) === shape(first[i]) && !l.pick));
	if (sameShape) {
		return first.map((l, i) => {
			const alts = [...new Set(outcomes.map((o) => o[i].element))];
			return alts.length > 1 ? { ...l, pick: random ? 'random' : 'best', alts } : l;
		});
	}
	if (random) {
		const share = 1 / outcomes.length;
		return outcomes.flatMap((o) => o.map((l) => ({ ...l, share: (l.share ?? 1) * share })));
	}
	const total = (o: SpellDamageLine[]) => o.reduce((s, l) => s + avgRoll(l), 0);
	return outcomes.reduce((best, o) => (total(o) > total(best) ? o : best));
}

/** Same-roll lines in 3+ elements: ceil(n / elements) hits on one of the elements. */
function oneOfElements(lines: SpellDamageLine[], random: boolean): SpellDamageLine[] {
	const groups = new Map<string, SpellDamageLine[]>();
	lines.forEach((l, i) => {
		const key = l.pick ? `#${i}` : `${shape(l)}|${l.share ?? 1}`;
		if (!groups.has(key)) groups.set(key, []);
		groups.get(key)!.push(l);
	});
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

/**
 * Shorter, equivalent lists for random outcomes: the same line in several elements with the same
 * chance becomes one random-element line, and identical lines add up their chances.
 */
function compact(lines: SpellDamageLine[]): SpellDamageLine[] {
	let out = lines;
	if (out.some((l) => (l.share ?? 1) < 1)) {
		const groups = new Map<string, SpellDamageLine[]>();
		out.forEach((l, i) => {
			const key = (l.share ?? 1) < 1 && !l.pick ? `${shape(l)}|${l.share}` : `#${i}`;
			if (!groups.has(key)) groups.set(key, []);
			groups.get(key)!.push(l);
		});
		out = [];
		for (const g of groups.values()) {
			const els = [...new Set(g.map((l) => l.element))];
			if (g.length > 1 && els.length === g.length) out.push({ ...g[0], pick: 'random', alts: els, share: g[0].share! * g.length });
			else out.push(...g);
		}
	}
	const merged: SpellDamageLine[] = [];
	for (const l of out) {
		const same =
			(l.share ?? 1) < 1 &&
			merged.find((m) => (m.share ?? 1) < 1 && JSON.stringify({ ...m, share: 0 }) === JSON.stringify({ ...l, share: 0 }));
		if (same) same.share = (same.share ?? 1) + (l.share ?? 1);
		else merged.push({ ...l });
	}
	for (const l of merged) {
		if (l.share !== undefined) l.share = Math.round(l.share * 1e6) / 1e6;
		if (l.share !== undefined && l.share >= 1 - 1e-9) delete l.share;
	}
	return merged;
}

/** Description phrases of spells that hit in one of their elements only. */
const ONE_ELEMENT = /élément (de la|des) runes?|selon l'élément|un ou plusieurs éléments|dommages selon son contenu/i;
const RANDOM_SPELL = /aléatoire/i;
/** Ecaflip: outcomes of its spells are random. */
const RANDOM_BREEDS = new Set([6]);

export function resolveOptions(raw: { id?: number; description?: RawText }, breedId: number): ResolveOptions {
	const desc = raw.description?.fr ?? '';
	const rule = raw.id !== undefined ? SPELL_RULES[raw.id] : undefined;
	return {
		random: RANDOM_BREEDS.has(breedId) || RANDOM_SPELL.test(desc),
		oneElement: ONE_ELEMENT.test(desc),
		...(rule ? { rule } : {})
	};
}

/** Damage lines one cast deals (see damageCandidates and resolveDamage). */
export function spellDamageLines(effects: RawSpellEffect[], sub?: SubSpellEffects, opts: ResolveOptions = {}): SpellDamageLine[] {
	return resolveDamage(damageCandidates(effects, sub), opts);
}

/** Effect "cast spell X at grade Y" (diceNum = spell id, diceSide = grade). */
export const CAST_SPELL_EFFECT = 1160;

/** Looks up the effects of a spell at a grade (for spells cast by other spells). */
export type SubSpellEffects = (spellId: number, grade: number) => RawSpellEffect[] | undefined;

/**
 * Lookups for a normal and for a critical cast: the spells a critical hit casts use their own
 * critical effects (Flèche Tyrannique's poison), or their normal ones when they have none.
 */
export function subSpellLookups(level: (spellId: number, grade: number) => Pick<RawSpellLevel, 'effects' | 'criticalEffect'> | undefined): {
	normal: SubSpellEffects;
	critical: SubSpellEffects;
} {
	return {
		normal: (id, grade) => level(id, grade)?.effects,
		critical: (id, grade) => {
			const l = level(id, grade);
			return l?.criticalEffect?.length ? l.criticalEffect : l?.effects;
		}
	};
}

export function normalizeSpell(
	raw: RawSpell,
	breedId: number,
	levels: RawSpellLevel[],
	sub?: ReturnType<typeof subSpellLookups>
): SpellData | null {
	const opts = resolveOptions(raw, breedId);
	const grades: SpellGrade[] = levels
		.slice()
		.sort((a, b) => a.grade - b.grade)
		.map((l) => ({
			level: l.minPlayerLevel,
			apCost: l.apCost,
			critChance: l.criticalHitProbability,
			normal: spellDamageLines(l.effects, sub?.normal, opts),
			critical: spellDamageLines(l.criticalEffect ?? [], sub?.critical, opts)
		}));
	if (!grades.some((g) => g.normal.length > 0)) return null; // not a damage spell
	const spell: SpellData = { id: raw.id, name: text(raw.name), breedId, grades };
	if (raw.iconId) spell.iconId = raw.iconId;
	return spell;
}

export function normalizeBreed(raw: { id: number; shortName?: RawText; name?: RawText }): Breed {
	return { id: raw.id, name: text(raw.shortName ?? raw.name) };
}
