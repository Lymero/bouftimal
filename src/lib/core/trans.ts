/**
 * Runes de transcendance ("trans"): a last forgemagie rune that adds one stat line (+2 % Critique,
 * +8 Dommages Critiques, +1 % Dommages aux sorts, …) and locks the item against any later
 * forgemagie. The solver may add one to any item it picks, when the option is on.
 *
 * Rules (Dofus forgemagie; runes, bonuses and caps from the Dofus wiki's "Transcendence Rune" table):
 * - One trans per item, and never on an item that has an exo or an over: an item gets either one
 *   exo/over from the "Exos et overs" list or one trans, not both.
 * - Not on Dofus, trophies, prysmaradites, pets or mounts. Shields can take one.
 * - Cap: each rune has a highest value the item's line of that stat may have before the rune
 *   ("max pre-transcended stat"): Ta Vi up to 301 Vitalité, Pata Vi up to 204, Rata Vi up to 105;
 *   Pata Cri up to 2 % Critique, Ta Cri up to 6 %. A stat the item does not have always fits.
 * - A Dracorune can still be applied to a transcended item, after the trans. Elemental lines
 *   (characteristics, damages, resistances, Puissance, Dommages) are what Dracorunes move or
 *   merge, so their trans runes are only placed on items without a Dracorune (whose result
 *   would depend on the order); other trans runes go on draconized items too.
 */
import { ELEMENT_DAMAGE, ELEMENT_RES_FIXED, ELEMENT_RES_PCT, ELEMENT_STAT, ELEMENTS, type StatKey } from './stats';
import { exoEligible, type ExoOffer } from './exo';
import { pctRoom, resClass, withPct } from './pctOver';
import type { Item, ItemVariant } from './types';

export type TransRank = 'ta' | 'pata' | 'rata';

export interface TransRune {
	stat: StatKey;
	rank: TransRank;
	value: number;
	/** Highest value the item's line of that stat may have before the rune. */
	cap: number;
}

/** "Ta", "Pata", "Rata": the rune's rank as the game names it. */
export const transRankLabel = (rank: TransRank) => rank[0].toUpperCase() + rank.slice(1);

/** [bonus, cap] per rank (Ta, Pata, Rata); undefined where the rank does not exist. */
type Tiers = [ta?: [number, number], pata?: [number, number], rata?: [number, number]];

const RANKS: readonly TransRank[] = ['ta', 'pata', 'rata'];
const runes = (stats: readonly StatKey[], tiers: Tiers): TransRune[] =>
	stats.flatMap((stat) => tiers.flatMap((t, i) => (t ? [{ stat, rank: RANKS[i], value: t[0], cap: t[1] }] : [])));

/** Every trans rune of the game, with its bonus and cap (Dofus wiki, "Transcendence Rune"). */
export const TRANS_RUNES: readonly TransRune[] = [
	...runes(
		['strength', 'intelligence', 'chance', 'agility'],
		[
			[10, 61],
			[15, 41],
			[20, 21]
		]
	),
	...runes(
		ELEMENTS.map((e) => ELEMENT_DAMAGE[e]),
		[
			[2, 12],
			[4, 8],
			[6, 4]
		]
	),
	...runes(
		['vitality'],
		[
			[50, 301],
			[75, 204],
			[100, 105]
		]
	),
	...runes(
		['initiative'],
		[
			[100, 610],
			[150, 410],
			[200, 210]
		]
	),
	...runes(
		['power'],
		[
			[6, 30],
			[9, 20],
			[12, 10]
		]
	),
	...runes(
		ELEMENTS.map((e) => ELEMENT_RES_PCT[e]),
		[[2, 3]]
	),
	...runes(
		['pushRes'],
		[
			[9, 20],
			[12, 10]
		]
	),
	...runes(
		['critRes'],
		[
			[9, 17],
			[12, 10]
		]
	),
	...runes(
		['apReduction', 'mpReduction'],
		[
			[2, 8],
			[3, 5],
			[4, 3]
		]
	),
	...runes(
		['apParry', 'mpParry'],
		[
			[2, 8],
			[4, 5],
			[6, 3]
		]
	),
	...runes(
		['pods'],
		[
			[100, 250],
			[200, 150],
			[400, 84]
		]
	),
	...runes(
		['dodge', 'lock'],
		[
			[4, 15],
			[6, 10],
			[8, 5]
		]
	),
	...runes(
		['critDamage', 'pushDamage'],
		[
			[6, 8],
			[8, 4]
		]
	),
	...runes(
		['heals'],
		[
			[4, 6],
			[7, 4],
			[10, 2]
		]
	),
	...runes(
		['crit'],
		[
			[1, 6],
			[2, 2]
		]
	),
	...runes(['rangedDmgPct', 'meleeDmgPct', 'spellDmgPct', 'weaponDmgPct', 'rangedResPct', 'meleeResPct'], [[1, 3]])
];
/** Stats a Dracorune can move or merge: their trans runes only go on items without one. */
export const DRACORUNE_STATS: ReadonlySet<StatKey> = new Set<StatKey>([
	...ELEMENTS.flatMap((e) => [ELEMENT_STAT[e], ELEMENT_DAMAGE[e], ELEMENT_RES_PCT[e], ELEMENT_RES_FIXED[e]]),
	'power',
	'damage'
]);

/** Whether the cap lets this rune go on an item with these stats. */
export function transFits(stats: ItemVariant['stats'], rune: TransRune): boolean {
	return (stats[rune.stat] ?? 0) <= rune.cap;
}

/**
 * Items a trans can go on: everything forgemageable, shields included (unlike exos), but not
 * Dofus, trophies, prysmaradites, pets or mounts.
 */
export function canTransItem(item: Item): boolean {
	return item.slot !== 'dofus' && item.slot !== 'pet' && !item.prysmaradite;
}

/** Whether a variant can still take a trans (forgemageable, no exo or trans yet). */
export function canTrans(v: ItemVariant): boolean {
	return canTransItem(v.item) && !v.exo && !v.trans && !v.pctOver;
}

/** Whether this rune can go on this variant (cap, no exo/trans, no elemental trans on a Dracorune). */
export function transEligible(v: ItemVariant, r: TransRune): boolean {
	if (!canTrans(v) || (v.rune && DRACORUNE_STATS.has(r.stat))) return false;
	// a passive counted in the stats is not a line of the item
	const passive = v.passive?.[r.stat];
	return transFits(passive ? { ...v.stats, [r.stat]: (v.stats[r.stat] ?? 0) - passive } : v.stats, r);
}

/** The best trans of each stat that fits on this variant (higher ranks first). */
export function bestTransRunes(v: ItemVariant, wanted: (k: StatKey) => boolean = () => true): TransRune[] {
	if (!canTrans(v)) return [];
	const best = new Map<StatKey, TransRune>();
	for (const r of TRANS_RUNES) {
		if (!wanted(r.stat) || !transEligible(v, r)) continue;
		const cur = best.get(r.stat);
		if (!cur || r.value > cur.value) best.set(r.stat, r);
	}
	return [...best.values()];
}

export function withTrans(v: ItemVariant, rune: TransRune): ItemVariant {
	return {
		...v,
		key: `${v.key}+trans:${rune.stat}:${rune.rank}`,
		trans: rune,
		stats: { ...v.stats, [rune.stat]: (v.stats[rune.stat] ?? 0) + rune.value }
	};
}

/** One variant per stat that matters: the variant with the best trans of that stat that fits. */
export function transVariants(v: ItemVariant, wanted: (k: StatKey) => boolean): ItemVariant[] {
	return bestTransRunes(v, wanted).map((r) => withTrans(v, r));
}

/** The same item without its trans. */
export function withoutTrans(v: ItemVariant): ItemVariant {
	if (!v.trans) return v;
	const { trans, ...rest } = v;
	const stats = { ...v.stats };
	const left = (stats[trans.stat] ?? 0) - trans.value;
	if (left) stats[trans.stat] = left;
	else delete stats[trans.stat];
	return { ...rest, key: v.key.replace(`+trans:${trans.stat}:${trans.rank}`, ''), stats };
}

/** Key of an exo or trans kind in a placement cut. */
export const exoKindKey = (e: { stat: StatKey; value: number }) => `e:${e.stat}:${e.value}`;
export const transKindKey = (r: TransRune) => `t:${r.stat}:${r.rank}`;
/** Key of the % Dommages overs on items with `room` left for one (see pctOver.ts). */
export const pctKindKey = (room: number) => `p:${room}`;
/** Key of the % résistances overs on items of one class (see resClass in pctOver.ts). */
export const resKindKey = (cls: string) => `r:${cls}`;

export interface Placement {
	variants: ItemVariant[];
	/**
	 * When some units could not be placed: kinds (exo and trans keys) whose units outnumber the
	 * worn items any of them fits on. "Units of these kinds <= worn items one of them fits" is
	 * then a valid constraint (Hall's condition) that this solution breaks.
	 */
	hall?: string[];
}

/**
 * Places the exos (exoCounts[j] of exos[j]) and the trans runes (runeCounts[j] of runes[j]) on the
 * worn items, at most one per item, by bipartite matching, exos first. Units that can't be placed
 * are left out, and `hall` says why. `pct`: % Dommages overs too, `counts` of them per room left on
 * the item, all in `stat` (the caller shares them between the stats, see spreadPct). `res`: %
 * résistances overs too, `counts` of them per class of item (shared out by spreadRes).
 */
export function placeFinalities(
	variants: ItemVariant[],
	exos: readonly ExoOffer[],
	exoCounts: number[],
	runes: readonly TransRune[],
	runeCounts: number[],
	pct?: { max: number; stat: StatKey; counts: Array<[room: number, count: number]> },
	res?: { max: number; stats: readonly StatKey[]; counts: Array<[cls: string, count: number]> }
): Placement {
	type Unit = { exo?: ExoOffer; rune?: TransRune; room?: number; res?: string; key: string };
	const units: Unit[] = [];
	exos.forEach((e, j) => {
		for (let k = 0; k < (exoCounts[j] ?? 0); k++) units.push({ exo: e, key: exoKindKey(e) });
	});
	for (const [room, count] of pct?.counts ?? []) for (let k = 0; k < count; k++) units.push({ room, key: pctKindKey(room) });
	for (const [cls, count] of res?.counts ?? []) for (let k = 0; k < count; k++) units.push({ res: cls, key: resKindKey(cls) });
	const transUnits: Unit[] = [];
	runes.forEach((r, j) => {
		for (let k = 0; k < (runeCounts[j] ?? 0); k++) transUnits.push({ rune: r, key: transKindKey(r) });
	});
	// tighter caps first: they have fewer items to go on
	transUnits.sort((a, b) => a.rune!.cap - b.rune!.cap);
	units.push(...transUnits);
	if (!units.length) return { variants };
	const fits = (u: Unit, v: ItemVariant) => {
		if (u.exo) return !v.exo && !v.trans && exoEligible(v.item, u.exo.stat);
		if (u.res) return resClass(v, res!.max, res!.stats) === u.res;
		return u.room !== undefined ? pctRoom(v, pct!.max) === u.room : transEligible(v, u.rune!);
	};
	const owner: Array<number | undefined> = variants.map(() => undefined);
	let visited: Set<number>;
	const tryUnit = (u: number, seen: Set<number>): boolean => {
		visited.add(u);
		for (let i = 0; i < variants.length; i++) {
			if (seen.has(i) || !fits(units[u], variants[i])) continue;
			seen.add(i);
			const prev = owner[i];
			if (prev === undefined || tryUnit(prev, seen)) {
				owner[i] = u;
				return true;
			}
		}
		return false;
	};
	let hall: string[] | undefined;
	units.forEach((_, u) => {
		visited = new Set();
		if (!tryUnit(u, new Set()) && !hall) hall = [...new Set([...visited].map((x) => units[x].key))].sort();
	});
	const out = variants.map((v, i) => {
		const u = owner[i] === undefined ? undefined : units[owner[i]!];
		if (!u) return v;
		if (u.rune) return withTrans(v, u.rune);
		// a mark only: spreadRes sets what goes in it
		if (u.res) return withPct(v, { [res!.stats[0]]: 1 });
		if (u.room !== undefined) return withPct(v, { [pct!.stat]: u.room });
		const e = u.exo!;
		return {
			...v,
			key: `${v.key}+exo:${e.stat}:${e.value}`,
			exo: { stat: e.stat, value: e.value },
			stats: { ...v.stats, [e.stat]: (v.stats[e.stat] ?? 0) + e.value }
		};
	});
	return { variants: out, hall };
}

/** Places trans runes only (see placeFinalities). */
export function assignTrans(variants: ItemVariant[], kinds: readonly TransRune[], counts: number[]): ItemVariant[] {
	return placeFinalities(variants, [], [], kinds, counts).variants;
}
