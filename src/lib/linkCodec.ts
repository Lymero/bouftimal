/**
 * Compact share links (`#s=…`): the settings and the builds found, written as bytes (variable
 * length numbers, list positions instead of names, item ids in order as gaps, alternatives as
 * changes from the first build), then base64url. A typical link is about 10× shorter than the
 * JSON links (`#q=…&b=…`), which still open (see share.ts and buildLink.ts).
 *
 * The first byte is the format version. A position in one of the lists below means the name at
 * that place, in every link already shared: only ever append to them. A name missing from a
 * list is written out in full, so a new stat still fits in a link before it is added here.
 */
import { sanitizeQuery, type ComboEntry, type SolveQuery, type Target } from './core/query';
import { ITEM_CLASSES } from './core/items';
import type { LinkedBuild, LinkedItem } from './buildLink';

const FORMAT = 1;

const STATS = [
	'vitality', 'wisdom', 'strength', 'intelligence', 'chance', 'agility', 'ap', 'mp', 'range', 'summons',
	'crit', 'power', 'damage', 'critDamage', 'neutralDamage', 'earthDamage', 'fireDamage', 'waterDamage',
	'airDamage', 'pushDamage', 'heals', 'initiative', 'prospecting', 'pods', 'lock', 'dodge', 'apReduction',
	'mpReduction', 'apParry', 'mpParry', 'neutralResPct', 'earthResPct', 'fireResPct', 'waterResPct',
	'airResPct', 'neutralRes', 'earthRes', 'fireRes', 'waterRes', 'airRes', 'critRes', 'pushRes', 'spellDmgPct',
	'weaponDmgPct', 'rangedDmgPct', 'meleeDmgPct', 'spellResPct', 'weaponResPct', 'rangedResPct', 'meleeResPct',
	'weaponPower', 'trapDamage', 'trapPower', 'reflect',
	// target-only pseudo-stats
	'resPctAll', 'resFixedAll',
	'finalDmgPct',
	'resPctMain'
]; // prettier-ignore
const CHARACTERISTICS = ['vitality', 'wisdom', 'strength', 'intelligence', 'chance', 'agility'];
/** '' first: no element (an Ébène has no from/to; a weapon hit without forgemagie). */
const ELEMENTS = ['', 'neutral', 'earth', 'fire', 'water', 'air'];
const MAIN_ELEMENTS = ['', 'earth', 'fire', 'water', 'air'];
const RES_ELEMENTS = ['neutral', 'earth', 'fire', 'water', 'air'];
const RUNES = ['ocre', 'pourpre', 'turquoise', 'emeraude', 'ivoire', 'ebene'];
const TRANS_RANKS = ['ta', 'pata', 'rata'];
const OPS = ['>=', '<=', '='];
const CRIT_MODES = ['expected', 'normal', 'critical'];
const ROLL_MODES = ['max', 'avg', 'min'];
const RANGES = ['', 'ranged', 'melee'];

/**
 * The query fields the link writes. A field added to SolveQuery must be written here too (and
 * added to this list), or links would silently drop it; a test checks the list.
 */
export const LINKED_QUERY_FIELDS = [
	'character', 'targets', 'weights', 'spellId', 'combo', 'damageWeight', 'range', 'targetRes', 'critMode',
	'rollMode', 'allowDracorunes', 'lockedItems', 'excludedItems', 'excludedClasses', 'alternatives', 'minSetItemLevel',
	'setLevelGap', 'exos', 'allowTrans', 'pctPerItem', 'resPerItem', 'maxPassives', 'passivesOff',
	'runesOff', 'critStep', 'timeLimit'
]; // prettier-ignore

class Writer {
	bytes: number[] = [];
	/** Unsigned integer, 7 bits a byte. */
	uint(n: number) {
		n = Math.max(0, Math.floor(n));
		while (n >= 128) {
			this.bytes.push((n % 128) | 128);
			n = Math.floor(n / 128);
		}
		this.bytes.push(n);
	}
	int(n: number) {
		this.uint(n < 0 ? -2 * n - 1 : 2 * n);
	}
	str(s: string) {
		const b = new TextEncoder().encode(s);
		this.uint(b.length);
		this.bytes.push(...b);
	}
	/** Any number: an integer or a short decimal fits a few bytes, anything else goes as text. */
	num(x: number) {
		for (let k = 0; k < 7; k++) {
			const m = Math.round(x * 10 ** k);
			if (Number.isSafeInteger(m * 8) && m / 10 ** k === x) return this.int(m * 8 + k);
		}
		this.int(7);
		this.str(String(x));
	}
	/** A name by its place in `list` (from 1), or 0 and the name itself. */
	name(list: readonly string[], s: string) {
		const i = list.indexOf(s);
		this.uint(i + 1);
		if (i < 0) this.str(s);
	}
	/** Ids in increasing order, each as the gap from the one before. */
	ids(list: number[]) {
		const sorted = [...new Set(list.map((x) => Math.floor(x)))].sort((a, b) => a - b);
		this.uint(sorted.length);
		let prev = 0;
		for (const id of sorted) {
			this.int(id - prev);
			prev = id;
		}
	}
	/** Characteristic points: which ones are set, then their values. */
	points(a: Partial<Record<string, number>>) {
		const set = CHARACTERISTICS.filter((c) => (a[c] ?? 0) > 0);
		this.uint(CHARACTERISTICS.reduce((m, c, i) => (set.includes(c) ? m | (1 << i) : m), 0));
		for (const c of set) this.uint(a[c]!);
	}
}

class Reader {
	private at = 0;
	constructor(private bytes: Uint8Array) {}
	get done() {
		return this.at >= this.bytes.length;
	}
	byte() {
		if (this.at >= this.bytes.length) throw new Error('link cut short');
		return this.bytes[this.at++];
	}
	uint() {
		let n = 0;
		for (let scale = 1; ; scale *= 128) {
			if (scale > 2 ** 49) throw new Error('number too long');
			const b = this.byte();
			n += (b & 127) * scale;
			if (b < 128) return n;
		}
	}
	int() {
		const n = this.uint();
		return n % 2 ? -(n + 1) / 2 : n / 2;
	}
	/** A count of things to read: each takes at least a byte, so no more than the bytes left. */
	count() {
		const n = this.uint();
		if (n > this.bytes.length - this.at) throw new Error('bad count');
		return n;
	}
	str() {
		const n = this.count();
		const s = new TextDecoder().decode(this.bytes.subarray(this.at, this.at + n));
		this.at += n;
		return s;
	}
	num() {
		const v = this.int();
		const k = ((v % 8) + 8) % 8;
		if (k === 7) return Number(this.str());
		return (v - k) / 8 / 10 ** k;
	}
	name(list: readonly string[]) {
		const i = this.uint();
		if (i === 0) return this.str();
		if (i > list.length) throw new Error('unknown name');
		return list[i - 1];
	}
	ids() {
		const out: number[] = [];
		let prev = 0;
		for (let n = this.count(); n > 0; n--) out.push((prev += this.int()));
		return out;
	}
	points() {
		const mask = this.uint();
		const out: Record<string, number> = {};
		CHARACTERISTICS.forEach((c, i) => {
			if (mask & (1 << i)) out[c] = this.uint();
		});
		return out;
	}
}

function writeQuery(w: Writer, q: SolveQuery) {
	const ch = q.character;
	w.uint(ch.level);
	w.uint(ch.breedId);
	w.uint(
		(ch.scrolls ? 1 : 0) |
			(ch.autoAllocate ? 2 : 0) |
			(q.allowDracorunes ? 4 : 0) |
			(q.allowTrans ? 8 : 0) |
			(q.range === 'melee' ? 16 : 0) |
			(Math.max(0, CRIT_MODES.indexOf(q.critMode)) << 5) |
			(Math.max(0, ROLL_MODES.indexOf(q.rollMode)) << 7) |
			// (links older than these options have 0 here: off)
			((q.pctPerItem ?? 0) << 9) |
			(q.maxPassives ? 1 << 13 : 0) |
			((q.resPerItem ?? 0) << 14) |
			// (the excluded classes, the passives list and the runes left out are at the end of the settings, only when there are some)
			(q.excludedClasses?.length ? 1 << 17 : 0) |
			(q.passivesOff?.length ? 1 << 18 : 0) |
			(q.runesOff?.length ? 1 << 19 : 0)
	);
	w.points(ch.allocation);
	w.uint(q.targets.length);
	for (const t of q.targets) {
		w.name(STATS, t.stat);
		w.uint(Math.max(0, OPS.indexOf(t.op)) * 2 + (t.weight === undefined ? 0 : 1));
		w.num(t.value);
		if (t.weight !== undefined) w.num(t.weight);
	}
	const weights = Object.entries(q.weights);
	w.uint(weights.length);
	for (const [stat, v] of weights) {
		w.name(STATS, stat);
		w.num(v ?? 0);
	}
	const combo = q.combo ?? [];
	w.uint(combo.length);
	for (const e of combo) {
		w.int(e.spellId);
		w.uint(((e.casts - 1) << 5) | (RANGES.indexOf(e.range ?? '') << 3) | Math.max(0, MAIN_ELEMENTS.indexOf(e.fm ?? '')));
	}
	w.num(q.damageWeight ?? 1);
	const r = q.targetRes ?? {};
	w.uint((r.pct ? 1 : 0) | (r.fixed ? 2 : 0) | (r.crit ? 4 : 0) | (r.ranged ? 8 : 0) | (r.melee ? 16 : 0));
	for (const per of [r.pct, r.fixed]) {
		if (!per) continue;
		const set = RES_ELEMENTS.filter((e) => per[e as keyof typeof per]);
		w.uint(RES_ELEMENTS.reduce((m, e, i) => (set.includes(e) ? m | (1 << i) : m), 0));
		for (const e of set) w.int(per[e as keyof typeof per]!);
	}
	for (const x of [r.crit, r.ranged, r.melee]) if (x) w.int(x);
	w.ids(q.lockedItems);
	w.ids(q.excludedItems);
	w.uint(q.alternatives);
	w.uint(q.minSetItemLevel === undefined ? 0 : q.minSetItemLevel + 1);
	w.uint(q.setLevelGap ?? 0);
	const exos = q.exos ?? [];
	w.uint(exos.length);
	for (const x of exos) {
		w.name(STATS, x.stat);
		w.num(x.value);
		w.uint(x.count);
	}
	w.uint(q.critStep === undefined ? 0 : q.critStep);
	w.uint(q.timeLimit ?? 0);
	if (q.excludedClasses?.length) w.uint(ITEM_CLASSES.reduce((m, c, i) => (q.excludedClasses!.includes(c) ? m | (1 << i) : m), 0));
	if (q.passivesOff?.length) w.ids(q.passivesOff);
	if (q.runesOff?.length) w.uint(RUNES.reduce((m, x, i) => ((q.runesOff as string[]).includes(x) ? m | (1 << i) : m), 0));
}

function readQuery(r: Reader): SolveQuery {
	const level = r.uint();
	const breedId = r.uint();
	const flags = r.uint();
	const allocation = r.points();
	const targets: Target[] = [];
	for (let n = r.count(); n > 0; n--) {
		const stat = r.name(STATS) as Target['stat'];
		const opw = r.uint();
		const value = r.num();
		targets.push({ stat, op: OPS[opw >> 1] as Target['op'], value, weight: opw & 1 ? r.num() : undefined });
	}
	const weights: Record<string, number> = {};
	for (let n = r.count(); n > 0; n--) {
		const stat = r.name(STATS);
		weights[stat] = r.num();
	}
	const combo: ComboEntry[] = [];
	for (let n = r.count(); n > 0; n--) {
		const spellId = r.int();
		const x = r.uint();
		const range = RANGES[(x >> 3) & 3];
		const fm = MAIN_ELEMENTS[x & 7];
		combo.push({ spellId, casts: (x >> 5) + 1, ...(range ? { range } : {}), ...(fm ? { fm } : {}) } as ComboEntry);
	}
	const damageWeight = r.num();
	const resMask = r.uint();
	const targetRes: Record<string, unknown> = {};
	for (const [bit, key] of [
		[1, 'pct'],
		[2, 'fixed']
	] as const) {
		if (!(resMask & bit)) continue;
		const mask = r.uint();
		const per: Record<string, number> = {};
		RES_ELEMENTS.forEach((e, i) => {
			if (mask & (1 << i)) per[e] = r.int();
		});
		targetRes[key] = per;
	}
	for (const [bit, key] of [
		[4, 'crit'],
		[8, 'ranged'],
		[16, 'melee']
	] as const)
		if (resMask & bit) targetRes[key] = r.int();
	const lockedItems = r.ids();
	const excludedItems = r.ids();
	const alternatives = r.uint();
	const minSet = r.uint();
	const setLevelGap = r.uint();
	const exos = [];
	for (let n = r.count(); n > 0; n--) exos.push({ stat: r.name(STATS), value: r.num(), count: r.uint() });
	const critStep = r.uint();
	const timeLimit = r.uint();
	const classMask = flags & (1 << 17) ? r.uint() : 0;
	const passivesOff = flags & (1 << 18) ? r.ids() : [];
	const runeMask = flags & (1 << 19) ? r.uint() : 0;
	return sanitizeQuery({
		character: { level, breedId, scrolls: !!(flags & 1), autoAllocate: !!(flags & 2), allocation },
		targets,
		weights,
		combo,
		damageWeight,
		range: flags & 16 ? 'melee' : 'ranged',
		targetRes,
		critMode: CRIT_MODES[(flags >> 5) & 3],
		rollMode: ROLL_MODES[(flags >> 7) & 3],
		allowDracorunes: !!(flags & 4),
		allowTrans: !!(flags & 8),
		pctPerItem: (flags >> 9) & 15,
		resPerItem: (flags >> 14) & 7,
		maxPassives: !!(flags & (1 << 13)),
		passivesOff,
		runesOff: RUNES.filter((_, i) => runeMask & (1 << i)),
		lockedItems,
		excludedItems,
		excludedClasses: ITEM_CLASSES.filter((_, i) => classMask & (1 << i)),
		alternatives,
		minSetItemLevel: minSet ? minSet - 1 : undefined,
		setLevelGap,
		exos,
		critStep: critStep || undefined,
		timeLimit
	} as Partial<SolveQuery>);
}

/**
 * Item flags: a Dracorune, a trans rune, an exo, or a key this format can't split (written whole).
 * A trans and an exo never share an item: the two flags together mean a % Dommages or % résistances over instead.
 */
const RUNE = 1,
	TRANS = 2,
	EXO = 4,
	RAW = 8,
	PCT = TRANS | EXO;
/** The stats of an over, each value one digit in base 16 (new ones go at the end). */
const RES_STATS = ['neutralResPct', 'earthResPct', 'fireResPct', 'waterResPct', 'airResPct'];
const PCT_STATS = ['spellDmgPct', 'rangedDmgPct', 'meleeDmgPct', 'weaponDmgPct', ...RES_STATS];
/** Their order in a variant's key (OVER_STATS of core/pctOver.ts). */
const PCT_KEY_ORDER = ['spellDmgPct', 'weaponDmgPct', 'rangedDmgPct', 'meleeDmgPct', ...RES_STATS];

/** "stat:value:stat:value" as one number; undefined when it doesn't fit. */
function pctDigits(text: string): number | undefined {
	const parts = text.split(':');
	let n = 0;
	for (let i = 0; i < parts.length; i += 2) {
		const s = PCT_STATS.indexOf(parts[i]);
		const x = Number(parts[i + 1]);
		if (s < 0 || !Number.isInteger(x) || x < 1 || x > 15) return undefined;
		n += x * 16 ** s;
	}
	return n;
}

/** One item: its id gap from the item before and its flags, then what the flags announce. */
function writeItem(w: Writer, [key, exoStat, exoValue]: LinkedItem, prevId: number) {
	const m = /^(\d+)(?::([a-z]+):([a-z]*):([a-z]*))?(?:\+trans:([A-Za-z]+):([a-z]+)|\+pct:([A-Za-z0-9:]+))?$/.exec(key);
	const rune = m?.[2] !== undefined ? [RUNES.indexOf(m[2]), ELEMENTS.indexOf(m[3]), ELEMENTS.indexOf(m[4])] : undefined;
	const trans = m?.[5] !== undefined ? [STATS.indexOf(m[5]), TRANS_RANKS.indexOf(m[6])] : undefined;
	const pct = m?.[7] !== undefined && exoStat === undefined ? pctDigits(m[7]) : undefined;
	// a trans and an exo on one item (no build has both) would read as an over: whole too
	const raw =
		!m ||
		rune?.some((i) => i < 0) ||
		trans?.some((i) => i < 0) ||
		(trans && exoStat !== undefined) ||
		(m[7] !== undefined && pct === undefined);
	const id = Number(m?.[1] ?? key.split(/\D/)[0]) || 0;
	const flags = raw ? RAW : (rune ? RUNE : 0) | (trans ? TRANS : 0) | (pct !== undefined ? PCT : 0);
	w.int(((id - prevId) * 16) + (flags | (exoStat !== undefined ? EXO : 0))); // prettier-ignore
	if (raw) w.str(key);
	else {
		if (rune) w.uint(rune[0] * 36 + rune[1] * 6 + rune[2]);
		if (trans) w.uint(trans[0] * 3 + trans[1]);
		if (pct !== undefined) w.uint(pct);
	}
	if (exoStat !== undefined) {
		w.name(STATS, exoStat);
		w.num(exoValue ?? 0);
	}
	return id;
}

function readItem(r: Reader, prevId: number): [LinkedItem, number] {
	const v = r.int();
	const flags = ((v % 16) + 16) % 16;
	const id = prevId + (v - flags) / 16;
	let key = String(id);
	if (flags & RAW) key = r.str();
	else {
		if (flags & RUNE) {
			const x = r.uint();
			const kind = RUNES[Math.floor(x / 36)];
			if (kind === undefined) throw new Error('unknown rune');
			key += `:${kind}:${ELEMENTS[Math.floor(x / 6) % 6]}:${ELEMENTS[x % 6]}`;
		}
		if ((flags & PCT) === PCT) {
			const x = r.uint();
			const lines = PCT_KEY_ORDER.map((s) => [s, Math.floor(x / 16 ** PCT_STATS.indexOf(s)) % 16] as const).filter(([, n]) => n);
			return [[`${key}+pct:${lines.flat().join(':')}`], id];
		}
		if (flags & TRANS) {
			const x = r.uint();
			const stat = STATS[Math.floor(x / 3)];
			if (stat === undefined) throw new Error('unknown trans');
			key += `+trans:${stat}:${TRANS_RANKS[x % 3]}`;
		}
	}
	if (!(flags & EXO)) return [[key], id];
	const stat = r.name(STATS);
	return [[key, stat as LinkedItem[1] & string, r.num()] as LinkedItem, id];
}

const itemId = (x: LinkedItem) => Number(/^\d+/.exec(x[0])?.[0] ?? 0);
const sameItem = (a: LinkedItem, b: LinkedItem) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

function writeItems(w: Writer, items: LinkedItem[]) {
	w.uint(items.length);
	let prev = 0;
	for (const x of [...items].sort((a, b) => itemId(a) - itemId(b))) prev = writeItem(w, x, prev);
}
function readItems(r: Reader) {
	const out: LinkedItem[] = [];
	let prev = 0;
	for (let n = r.count(); n > 0; n--) {
		const [x, id] = readItem(r, prev);
		out.push(x);
		prev = id;
	}
	return out;
}

/**
 * The builds: the first one whole; each other one as the first one's items it drops (one bit
 * per item) and the items it adds instead. All with their characteristic points.
 */
function writeBuilds(w: Writer, builds: LinkedBuild[]) {
	w.uint(builds.length);
	if (!builds.length) return;
	const first = [...builds[0].i].sort((a, b) => itemId(a) - itemId(b));
	writeItems(w, first);
	w.points(builds[0].a);
	for (const b of builds.slice(1)) {
		const dropped = first.map((x) => !b.i.some((y) => sameItem(x, y)));
		for (let i = 0; i < first.length; i += 8) w.bytes.push(dropped.slice(i, i + 8).reduce((m, d, j) => (d ? m | (1 << j) : m), 0));
		writeItems(
			w,
			b.i.filter((y) => !first.some((x) => sameItem(x, y)))
		);
		w.points(b.a);
	}
}

function readBuilds(r: Reader): LinkedBuild[] {
	const n = r.count();
	if (!n) return [];
	const first = readItems(r);
	const out: LinkedBuild[] = [{ i: first, a: r.points() }];
	for (let k = 1; k < n; k++) {
		const keep: LinkedItem[] = [];
		for (let i = 0; i < first.length; i += 8) {
			const mask = r.byte();
			first.slice(i, i + 8).forEach((x, j) => !(mask & (1 << j)) && keep.push(x));
		}
		out.push({ i: [...keep, ...readItems(r)], a: r.points() });
	}
	return out;
}

const toBase64Url = (bytes: number[]) =>
	btoa(String.fromCharCode(...bytes))
		.replace(/\+/g, '-')
		.replace(/\//g, '_')
		.replace(/=+$/, '');
const fromBase64Url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** The `s=` part of a share link: the settings and (optionally) the builds found with them. */
export function encodeLink(query: SolveQuery, builds: LinkedBuild[] = []): string {
	const w = new Writer();
	w.uint(FORMAT);
	writeQuery(w, sanitizeQuery(query));
	writeBuilds(w, builds);
	return toBase64Url(w.bytes);
}

/** Inverse of encodeLink; null for text that isn't such a link. The query comes back sanitized. */
export function decodeLink(text: string): { query: SolveQuery; builds: LinkedBuild[] } | null {
	try {
		const r = new Reader(fromBase64Url(text));
		if (r.uint() !== FORMAT) return null;
		const query = readQuery(r);
		const builds = r.done ? [] : readBuilds(r);
		return { query, builds };
	} catch {
		return null;
	}
}
