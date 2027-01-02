<script lang="ts">
	import { onMount, tick } from 'svelte';
	import ResultsPanel from '#lib/components/ResultsPanel.svelte';
	import ItemsBox from '#lib/components/ItemsBox.svelte';
	import BreedPicker from '#lib/components/BreedPicker.svelte';
	import Select from '#lib/components/Select.svelte';
	import StatPicker from '#lib/components/StatPicker.svelte';
	import AppMark from '#lib/components/AppMark.svelte';
	import SpellImg from '#lib/components/SpellImg.svelte';
	import ItemImg from '#lib/components/ItemImg.svelte';
	import { allocationTotalCost, statPoints } from '#lib/core/character.ts';
	import {
		DEFAULT_TIME_LIMIT,
		MAX_CASTS,
		defaultQuery,
		sanitizeQuery,
		type SolveQuery,
		type Target,
		type TargetStat
	} from '#lib/core/query.ts';
	import type { SolveResult, SolvedBuild } from '#lib/core/solve.ts';
	import { EXO_EVERYWHERE, MAX_EXO_KINDS, SINGLE_EXOS, type ExoOffer } from '#lib/core/exo.ts';
	import { DRACORUNES, RUNE_FOR_ELEMENT, RUNE_ICONS } from '#lib/core/dracorune.ts';
	import { MAX_PCT_PER_ITEM, MAX_RES_PER_ITEM, OVER_STATS } from '#lib/core/pctOver.ts';
	import { MAX_PASSIVES } from '#lib/core/passives.ts';
	import { maxLine, usualOver } from '#lib/core/weight.ts';
	import { buildToText } from '#lib/exportText.ts';
	import { canFm, spellAtLevel, spellsForBreed, weaponHitSpell, type SpellData } from '#lib/core/spells.ts';
	import { canCrit, hasRes, type RangeKind, type TargetRes } from '#lib/core/damage.ts';
	import {
		CHARACTERISTICS,
		ELEMENTS,
		ELEMENT_STAT,
		MAIN_ELEMENTS,
		STAT_KEYS,
		type Element,
		type MainElement,
		type StatKey
	} from '#lib/core/stats.ts';
	import { RES_PRESETS, resSummary, sameRes, type ResPreset } from '#lib/targetRes.ts';
	import type { DracoruneKind, GameData, SlotKind, SpellDamageLine } from '#lib/core/types.ts';
	import { loadGameData } from '#lib/data.ts';
	import { LANGS, elementLabels, fmtDate, getLang, langPath, setLang, statLabels, t, tr } from '#lib/i18n/index.ts';
	import type { SolveMsg } from '#lib/core/solve.ts';
	import type { Lang } from '#lib/core/types.ts';
	import { decodeQuery } from '#lib/share.ts';
	import { buildsFromLink, decodeBuilds, linkedBuilds } from '#lib/buildLink.ts';
	import { decodeLink, encodeLink } from '#lib/linkCodec.ts';
	import { cancelSolve, runSolve } from '#lib/solverClient.ts';

	let data = $state<GameData | null>(null);
	let loadError = $state('');
	let query = $state<SolveQuery>(defaultQuery());
	let weightRows = $state<Array<{ stat: StatKey; value: number }>>([]);
	let solving = $state(false);
	let progress = $state<SolveMsg | null>(null);
	let result = $state<SolveResult | null>(null);
	let solveError = $state('');
	let copied = $state(false);
	let stopped = $state(false);
	let elapsedMs = $state(0);

	/** % Dommages finaux only comes from passives: nothing to ask for or to weigh. */
	const PICKABLE_STATS = STAT_KEYS.filter((k) => k !== 'finalDmgPct');
	const targetStats: Array<{ value: TargetStat; label: string }> = $derived([
		{ value: 'resPctAll', label: t.resPctAll },
		{ value: 'resPctMain', label: t.resPctMain },
		{ value: 'resFixedAll', label: t.resFixedAll },
		...PICKABLE_STATS.map((k) => ({ value: k as TargetStat, label: statLabels[k] }))
	]);
	const statOptions = $derived(PICKABLE_STATS.map((k) => ({ value: k as string, label: statLabels[k] })));
	/** A stat menu without the stats other rows already use (`keep`: the row's own stat). */
	const unused = <T extends { value: string }>(options: T[], used: readonly string[], keep?: string) =>
		options.filter((o) => o.value === keep || !used.includes(o.value));

	/** "Effets d'objets au max": the items it is about, at the character's level, and which ones count. */
	const passiveItems = $derived(
		(data?.items ?? [])
			.filter((i) => i.id in MAX_PASSIVES && i.level <= query.character.level)
			.sort((a, b) => Number(b.slot === 'dofus') - Number(a.slot === 'dofus') || tr(a.name).localeCompare(tr(b.name)))
	);
	const passiveOn = (id: number) => !query.passivesOff?.includes(id);
	function setPassive(id: number, on: boolean) {
		listOpen.passives = true;
		const off = (query.passivesOff ?? []).filter((x) => x !== id);
		// in id order, as in a link: ticking an item back is no change of settings
		query.passivesOff = on ? off : [...off, id].sort((a, b) => a - b);
	}
	/** "+10 % distance, mêlée" */
	const passiveText = (id: number) => {
		const lines = Object.entries(MAX_PASSIVES[id]) as Array<[StatKey, number]>;
		return `+${t.pct(lines[0][1])} ${lines.map(([k]) => t.passiveOn[k] ?? statLabels[k]).join(', ')}`;
	};

	/** "Dracorunes": which ones the search may use. */
	const runeOn = (r: DracoruneKind) => !query.runesOff?.includes(r);
	function setRune(r: DracoruneKind, on: boolean) {
		listOpen.runes = true;
		// in list order, as in a link
		query.runesOff = DRACORUNES.filter((x) => (x === r ? !on : !runeOn(x)));
	}
	/**
	 * The lists under "Effets d'objets au max" and "Dracorunes" stay closed while every line is
	 * ticked, and show open once one is not. A click on the line under the name, or a tick (so that
	 * ticking the last one back does not close the list under the pointer), decides from then on.
	 */
	let listOpen = $state<{ passives?: boolean; runes?: boolean }>({});
	const passivesShown = $derived(listOpen.passives ?? passiveItems.some((i) => !passiveOn(i.id)));
	const runesShown = $derived(listOpen.runes ?? DRACORUNES.some((r) => !runeOn(r)));

	/** What a Dracorune converts lines to: "→ Agilité" */
	const runeEffect = (r: DracoruneKind) => {
		const el = MAIN_ELEMENTS.find((e) => RUNE_FOR_ELEMENT[e] === r);
		return `→ ${el ? statLabels[ELEMENT_STAT[el]] : r === 'ivoire' ? t.runeRes : statLabels.power}`;
	};

	const breeds = $derived(data ? [...data.breeds].sort((a, b) => tr(a.name).localeCompare(tr(b.name))) : []);
	/** Main element of a spell, for grouping the grid: Terre, Feu, Eau, Air, Neutre, then several. */
	const ELEMENT_ORDER = ['earth', 'fire', 'water', 'air', 'neutral', 'multi'];
	function mainElement(lines: SpellDamageLine[]): string {
		const els = new Set(lines.map((l) => (l.pick ? 'multi' : l.element)));
		return els.size === 1 ? [...els][0] : 'multi';
	}
	/** Hits of the imposed weapons, first in the grid (a weapon hit counts only with its weapon). */
	const weaponHits = $derived(
		data
			? (query.lockedItems
					.map((id) => data!.items.find((i) => i.id === id))
					.filter((i) => i?.slot === 'weapon')
					.map((i) => weaponHitSpell(i!))
					.filter((s) => !!s && spellAtLevel(s, query.character.level)) as SpellData[])
			: []
	);
	const spells = $derived(
		data
			? [
					...weaponHits,
					...spellsForBreed(data.spells, query.character.breedId, query.character.level)
						.map((s) => ({ s, g: spellAtLevel(s, query.character.level)! }))
						.map((x) => ({ ...x, el: ELEMENT_ORDER.indexOf(mainElement(x.g.normal)) }))
						.sort((a, b) => a.el - b.el || a.g.apCost - b.g.apCost || tr(a.s.name).localeCompare(tr(b.s.name)))
						.map((x) => x.s)
				]
			: []
	);
	/** Spells and weapon hits the combo can use, by id. */
	const spellById = $derived(new Map(spells.map((s) => [s.id, s])));
	/** A combo row's spell: a weapon hit with its forgemagie element. */
	const entrySpell = (e: { spellId: number; fm?: MainElement }) => {
		const sd = spellById.get(e.spellId);
		if (!sd?.itemId || !e.fm) return sd;
		const item = data?.items.find((i) => i.id === sd.itemId);
		return item ? weaponHitSpell(item, e.fm) : sd;
	};
	/** Weapon hits whose neutral damage elemental forgemagie can change. */
	const fmable = (sd: SpellData | undefined) => {
		const item = sd?.itemId ? data?.items.find((i) => i.id === sd.itemId) : undefined;
		return !!item && canFm(item);
	};
	function setFm(id: number, v: string) {
		const e = entryOf(id) ?? pickOnce(id);
		if ((MAIN_ELEMENTS as readonly string[]).includes(v)) e.fm = v as MainElement;
		else delete e.fm;
	}

	/**
	 * Spell grid card: name and short stats, shown at once next to the hovered/focused tile. It is
	 * read-only: settings are on the tiles and, for a weapon hit, on its own row under the grid. On a
	 * touch screen the tap that picks a spell also shows its card, pinned, with buttons to change
	 * its casts: one flat row right above the tile, so the spells beside and below it stay in reach.
	 */
	let spellTip = $state<{
		id: number;
		x: number;
		y: number;
		below: boolean;
		pinned?: boolean;
	} | null>(null);
	function hideTip() {
		if (!spellTip?.pinned) spellTip = null;
	}
	/** How the last tile press was made ('mouse', 'touch', 'pen'). */
	let tilePointer = 'mouse';
	/** Scroll position when the tooltip was placed. */
	let tipScrollY = 0;
	function showSpellTip(e: Event, id: number, pinned = false) {
		const el = e.currentTarget as HTMLElement;
		const r = el.getBoundingClientRect();
		// centred on the tile, kept inside the window (the card is at most 260 px wide, 300 pinned)
		const half = pinned ? 156 : 138;
		const x = Math.min(Math.max(r.left + r.width / 2, half), window.innerWidth - half);
		// First row: open below the tile, so the card's title stays visible.
		const gridTop = el.closest('.spell-grid')?.getBoundingClientRect().top ?? 0;
		// Kept on screen: it flips to the side with room (a card is at most about 160 px tall, 90 pinned).
		const room = pinned ? 90 : 160;
		const firstRow = !pinned && r.top - gridTop < r.height / 2;
		const below = r.top < room || (firstRow && r.bottom + room <= window.innerHeight);
		spellTip = { id, x, y: below ? r.bottom : r.top, below, pinned };
		tipScrollY = window.scrollY;
	}
	const hasCombo = $derived((query.combo ?? []).length > 0);

	const lineText = (l: SpellDamageLine) => {
		const roll = l.min === l.max ? `${l.min}` : `${l.min}–${l.max}`;
		if (l.kind === 'hp') return `${t.pct(roll)} ${t.casterLife}`;
		const el = l.pick ? { best: t.bestElement, worst: t.worstElement, random: t.randomElement }[l.pick] : elementLabels[l.element];
		const chance = l.share !== undefined && l.share < 1 ? ` (${t.pct(Math.round(l.share * 100))})` : '';
		const kind = l.kind === 'poison' ? ` ${t.poisonTurns(l.turns ?? 1)}` : l.kind === 'steal' ? ` ${t.steal}` : '';
		return `${roll} ${l.pick ? `(${el})` : el}${kind}${l.perTrap ? ` ${t.perTrap}` : ''}${chance}`;
	};
	/** Identical lines in a row (a spell that hits twice) shown once, as "12–14 Air ×2". */
	const groupedText = (lines: SpellDamageLine[]) => {
		const out: string[] = [];
		let prev = '',
			n = 0;
		for (const l of lines) {
			const s = lineText(l);
			if (s === prev) n++;
			else {
				if (prev) out.push(n > 1 ? `${prev} ×${n}` : prev);
				prev = s;
				n = 1;
			}
		}
		if (prev) out.push(n > 1 ? `${prev} ×${n}` : prev);
		return out;
	};
	const castsOf = (id: number) => (query.combo ?? []).filter((e) => e.spellId === id).reduce((n, e) => n + (Number(e.casts) || 0), 0);
	/** Spell tiles: a click picks a spell or removes one cast, the small + adds one. */
	function addCast(id: number) {
		const list = query.combo ?? [];
		const e = list.find((x) => x.spellId === id);
		if (e) e.casts = Math.min(MAX_CASTS, (Number(e.casts) || 0) + 1);
		else query.combo = [...list, { spellId: id, casts: 1 }];
	}
	function removeCast(id: number) {
		const list = query.combo ?? [];
		const i = list.findLastIndex((x) => x.spellId === id);
		if (i >= 0) setCasts(i, list[i].casts - 1);
	}
	/** A spell's entry in the combo (its settings), if picked. */
	const entryOf = (id: number) => (query.combo ?? []).find((e) => e.spellId === id);
	/** Adds a spell not picked yet, once, and returns its entry (a setting chosen picks it). */
	function pickOnce(id: number) {
		addCast(id);
		return entryOf(id)!;
	}
	/** A spell's or weapon hit's own range; kept only when it is not the default (the Distance / Mêlée switch). */
	function setRange(id: number, range: RangeKind) {
		const e = entryOf(id) ?? pickOnce(id);
		if (range === query.range) delete e.range;
		else e.range = range;
	}
	function setCasts(i: number, n: number) {
		const list = query.combo ?? [];
		if (n <= 0) query.combo = list.filter((_, j) => j !== i);
		else list[i].casts = Math.min(MAX_CASTS, n);
	}
	const pointsLeft = $derived(statPoints(query.character.level) - allocationTotalCost(query.character.allocation));

	onMount(() => {
		// a compact link (#s=), else an old one (#q= settings, &b= builds)
		const compact = /[#&]s=([^&]+)/.exec(location.hash);
		const fromLink = compact ? decodeLink(compact[1]) : null;
		const m = fromLink ? null : /[#&]q=([^&]+)/.exec(location.hash);
		const fromUrl = fromLink?.query ?? (m ? decodeQuery(m[1]) : null);
		if (fromUrl) query = fromUrl; // already sanitized (old links included)
		resOpen = hasRes(query.targetRes);
		weightRows = Object.entries(query.weights).map(([stat, value]) => ({ stat: stat as StatKey, value: value ?? 0 }));
		const oldBuilds = m ? /[#&]b=([^&]+)/.exec(location.hash)?.[1] : undefined;
		loadGameData()
			.then((d) => {
				data = d;
				if (fromLink?.builds.length) showLinkedBuilds(buildsFromLink(fromLink.builds, d, $state.snapshot(query)));
				else if (oldBuilds) showLinkedBuilds(decodeBuilds(oldBuilds, d, $state.snapshot(query)));
			})
			.catch((e) => {
				// developers: a missing static/data/game.json comes from `npm run fetch-data`
				console.error('game.json', e);
				loadError = t.dataMissing;
			});
	});

	/**
	 * A weight as its field shows it: rounded, as links made when the field was "N pts = 1 dmg" hold weights
	 * like 1/3. An empty or 0 field is left alone, or the "0" of "0.5" would go as it is typed.
	 */
	const shownWeight = (w: number) => Number(Number(w ?? 0).toFixed(4)) || w;
	function syncWeights() {
		const w: Partial<Record<StatKey, number>> = {};
		for (const r of weightRows) if (r.value) w[r.stat] = (w[r.stat] ?? 0) + Number(r.value);
		query.weights = w;
	}

	function addTarget(tg: Target) {
		if (query.targets.some((x) => x.stat === tg.stat)) return;
		query.targets = [...query.targets, tg];
	}

	/** Quick-add chips: only the ones whose stats have no row yet. */
	const TARGET_PRESETS: Array<{ label: string; targets: Target[] }> = $derived([
		{
			label: `12 ${statLabels.ap} 6 ${statLabels.mp}`,
			targets: [
				{ stat: 'ap', op: '>=', value: 12 },
				{ stat: 'mp', op: '>=', value: 6 }
			]
		},
		{ label: `6 ${t.rangeShort}`, targets: [{ stat: 'range', op: '>=', value: 6 }] }
	]);
	const targetPresets = $derived(TARGET_PRESETS.filter((p) => p.targets.some((tg) => !query.targets.some((x) => x.stat === tg.stat))));
	const exosFull = $derived((query.exos ?? []).length >= MAX_EXO_KINDS);
	/** Exos that only exist as +1: no value to type. */
	const fixedExo = (stat: StatKey) => stat === 'summons' || SINGLE_EXOS.includes(stat);

	/**
	 * One row per exo or over the search may use: % Dommages and % résistances, which it shares between
	 * their stats on any item, then the ones of `query.exos`.
	 */
	type PerItem = 'pctPerItem' | 'resPerItem';
	const PER_ITEM: Record<PerItem, number> = { pctPerItem: MAX_PCT_PER_ITEM, resPerItem: MAX_RES_PER_ITEM };
	interface ExoRow {
		stat: StatKey | PerItem;
		value: number;
		max: number;
		/** On how many items at most; none for the kinds that go on any item. */
		count?: number;
		ex?: ExoOffer;
	}
	const isPerItem = (k: string): k is PerItem => k in PER_ITEM;
	const exoRows = $derived<ExoRow[]>([
		...(Object.keys(PER_ITEM) as PerItem[]).flatMap((stat) => (query[stat] ? [{ stat, value: query[stat], max: PER_ITEM[stat] }] : [])),
		...(query.exos ?? []).map((ex) => ({ stat: ex.stat, value: ex.value, max: maxLine(ex.stat), count: ex.count, ex }))
	]);
	/** (the stats of % Dommages and % résistances are not offered one by one: the search picks them) */
	const exoOptions = $derived([
		{ value: 'pctPerItem', label: t.pctPerItem },
		{ value: 'resPerItem', label: t.resPerItem },
		...statOptions.filter((o) => !OVER_STATS.includes(o.value as StatKey) && Number.isFinite(maxLine(o.value as StatKey)))
	]);
	const exoLabel = (stat: ExoRow['stat']) => (isPerItem(stat) ? t[stat] : statLabels[stat]);
	/** What a row's stat menu offers: its own stat, and those without a row. */
	const exoChoices = (row?: ExoRow) => {
		const free = unused(
			exoOptions,
			exoRows.map((r) => r.stat),
			row?.stat
		).filter((o) => isPerItem(o.value) || !exosFull || !!row?.ex);
		// (an old link may list a stat the menu leaves out)
		return row && !free.some((o) => o.value === row.stat) ? [{ value: row.stat as string, label: exoLabel(row.stat) }, ...free] : free;
	};
	/** A new row starts with a usual value, on every item it helps. */
	const newExo = (stat: StatKey): ExoOffer => ({
		stat,
		value: fixedExo(stat) ? 1 : usualOver(stat),
		count: fixedExo(stat) ? 1 : EXO_EVERYWHERE
	});
	function addExo(stat: string) {
		if (isPerItem(stat)) query[stat] = defaultQuery()[stat] || 1;
		else query.exos = [...(query.exos ?? []), newExo(stat as StatKey)];
	}
	function removeExo({ stat, ex }: ExoRow) {
		if (isPerItem(stat)) query[stat] = 0;
		else query.exos = (query.exos ?? []).filter((x) => x !== ex);
	}
	/** Another stat for a row: it keeps its place when both are in `query.exos`. */
	function changeExo(row: ExoRow, stat: string) {
		if (stat === row.stat) return;
		if (row.ex && !isPerItem(stat)) query.exos = (query.exos ?? []).map((x) => (x === row.ex ? newExo(stat as StatKey) : x));
		else {
			removeExo(row);
			addExo(stat);
		}
	}
	/** Typed values count as soon as they make sense, and never go past the limit; the field shows the value kept once left. */
	function typeExo(row: ExoRow, el: HTMLInputElement) {
		const v = Math.min(Math.floor(Number(el.value)), row.max);
		if (!(v >= 1)) return;
		if (isPerItem(row.stat)) query[row.stat] = v;
		else if (row.ex) row.ex.value = v;
	}
	/** Empty, or as many as the items that can take one: all of them. */
	const countText = (n: number | undefined) => (n === undefined || n >= EXO_EVERYWHERE ? '' : String(n));
	function typeCount(ex: ExoOffer, text: string) {
		const n = Math.floor(Number(text));
		ex.count = n >= 1 ? Math.min(n, EXO_EVERYWHERE) : EXO_EVERYWHERE;
	}

	/**
	 * "+ Ajouter" pickers: the new row starts with the stat the user chose and an empty value,
	 * and the value field gets the focus. Rows left without a value are dropped by sanitizeQuery.
	 */
	const EMPTY = undefined as unknown as number;
	async function focusLast(kind: string) {
		await tick();
		const rows = document.querySelectorAll<HTMLInputElement>(`[data-row="${kind}"] input[type=number]`);
		rows[rows.length - (kind === 'weights' ? 1 : 2)]?.focus();
	}
	function pickTarget(stat: string) {
		query.targets = [...query.targets, { stat: stat as TargetStat, op: '>=', value: EMPTY }];
		focusLast('targets');
	}
	function pickWeight(stat: string) {
		weightRows = [...weightRows, { stat: stat as StatKey, value: EMPTY }];
		focusLast('weights');
	}

	// --- target resistances: none by default; the fields write into query.targetRes.
	type ResNum = number | undefined;
	function setRes(kind: 'pct' | 'fixed', el: Element, v: ResNum): void;
	function setRes(kind: 'crit' | 'ranged' | 'melee', el: null, v: ResNum): void;
	function setRes(kind: keyof TargetRes, el: Element | null, v: ResNum) {
		const r: TargetRes = query.targetRes ?? {};
		if (el && (kind === 'pct' || kind === 'fixed')) r[kind] = { ...(r[kind] ?? {}), [el]: v };
		else if (kind === 'crit' || kind === 'ranged' || kind === 'melee') r[kind] = v;
		query.targetRes = r;
	}
	/** Open when a link brings resistances; then it stays as the player leaves it ("Aucune" does not close it). */
	let resOpen = $state(false);
	const resRangeKey = $derived(query.range === 'melee' ? 'melee' : 'ranged');
	const resWords = $derived({
		elementLabels,
		pct: t.pct,
		resFixedN: t.resFixedN,
		critResN: t.critResN,
		rangeResN: t.rangeResN,
		sep: t.sep
	});
	const targetResText = $derived(resSummary(query.targetRes, query.range, resWords));
	const presetLabel = (p: ResPreset) => (p.res ? t.resPresetPvp(p.pct) : t.resPresetNone);
	const applyRes = (p: ResPreset) => (query.targetRes = p.res ? structuredClone(p.res) : undefined);

	// Spells of another class (after a class change) can't be cast: drop them right away.
	$effect(() => {
		const ids = new Set(spells.map((s) => s.id));
		if (data && (query.combo ?? []).some((e) => !ids.has(e.spellId))) query.combo = (query.combo ?? []).filter((e) => ids.has(e.spellId));
	});

	const opSign = (op: Target['op']) => (op === '>=' ? '≥' : op === '<=' ? '≤' : '=');
	/** The button flips between ≥ and ≤ ('=' only comes from old links and goes to ≥). */
	const nextOp = (op: Target['op']): Target['op'] => (op === '>=' ? '<=' : '>=');

	/** AP the combo costs per turn, against the AP the constraints ask for. */
	const comboAp = $derived(
		data
			? (query.combo ?? []).reduce((sum, e) => {
					const sd = spellById.get(e.spellId);
					const g = sd ? spellAtLevel(sd, query.character.level) : undefined;
					// "per trap" spells are cast once: their casts count the traps
					const casts = Number(e.casts) || 0;
					return sum + (g?.apCost ?? 0) * (g?.normal.some((l) => l.perTrap) ? Math.min(1, casts) : casts);
				}, 0)
			: 0
	);
	const apGoal = $derived(query.targets.find((tg) => tg.stat === 'ap' && tg.op !== '<=' && Number(tg.value))?.value);
	/** A combo can span several turns: how many, with the PA the constraints ask for (else 12). */
	const turns = $derived(comboAp > 0 ? Math.ceil(comboAp / (Number(apGoal) || 12)) : 0);

	/** The query of the last search: result items are evaluated against it. */
	let solvedQuery = $state<SolveQuery | null>(null);
	/** Result item tools: lock (impose) or exclude an item, toggling it off if already set. */
	function lockItem(id: number) {
		const on = query.lockedItems.includes(id);
		query.lockedItems = on ? query.lockedItems.filter((x) => x !== id) : [...query.lockedItems, id];
		query.excludedItems = query.excludedItems.filter((x) => x !== id);
	}
	function excludeItem(id: number) {
		const on = query.excludedItems.includes(id);
		query.excludedItems = on ? query.excludedItems.filter((x) => x !== id) : [...query.excludedItems, id];
		query.lockedItems = query.lockedItems.filter((x) => x !== id);
	}
	/** Settings of the last search, to flag changes made during or after it. */
	let searchedKey = $state('');
	const settingsKey = () => JSON.stringify([$state.snapshot(query), $state.snapshot(weightRows)]);
	const changedSinceSearch = $derived(searchedKey !== '' && (solving || !!result) && settingsKey() !== searchedKey);
	const noObjective = $derived(!hasCombo && !weightRows.some((w) => Number(w.value)));

	/**
	 * Same search without Dracorunes, run right after a search that used some, to show what they
	 * are worth. Shorter budget: without runes the model is much smaller.
	 */
	let noRune = $state<{ running: boolean; build?: SolvedBuild } | null>(null);
	let noRuneRun = 0;
	async function compareWithoutRunes(q: SolveQuery) {
		const run = ++noRuneRun;
		noRune = { running: true };
		const budget = Math.max(10, Math.round((q.timeLimit ?? DEFAULT_TIME_LIMIT) / 3));
		try {
			const r = await runSolve({ ...q, allowDracorunes: false, alternatives: 0, timeLimit: budget }, () => {});
			if (run !== noRuneRun) return;
			noRune = { running: false, build: r.builds[0] };
			// A build without Dracorunes is a valid answer with them too: when this second search
			// found a better one, it becomes Stuff 1 (both searches stop at a good build, not
			// always the best one).
			const top = result?.builds[0];
			const ok = (b: SolvedBuild) => b.evaluation.targets.every((x) => x.met) && !b.evaluation.unmetConditions.length;
			const sans = r.builds[0];
			if (result && top && sans && ok(sans) && ok(top) && sans.score > top.score + 1e-6) {
				result = { ...result, builds: [sans, ...result.builds].slice(0, Math.max(1, result.builds.length)) };
				history.replaceState(null, '', linkHash());
			}
		} catch {
			if (run === noRuneRun) noRune = null;
		}
	}
	function cancelNoRune() {
		if (!noRune?.running) return;
		noRuneRun++;
		noRune = null;
		cancelSolve();
	}

	async function solve() {
		if (!data || solving) return;
		cancelNoRune();
		noRune = null;
		syncWeights();
		query = sanitizeQuery($state.snapshot(query));
		history.replaceState(null, '', linkHash());
		await tick();
		searchedKey = settingsKey();
		solvedQuery = $state.snapshot(query);
		solving = true;
		stopped = false;
		solveError = '';
		progress = null;
		result = null;
		const t0 = Date.now();
		elapsedMs = 0;
		const timer = setInterval(() => (elapsedMs = Date.now() - t0), 250);
		try {
			result = await runSolve(
				$state.snapshot(query),
				(m) => (progress = m),
				(snapshot) => (result = snapshot)
			);
		} catch (e) {
			solveError = e instanceof Error ? e.message : String(e);
		} finally {
			clearInterval(timer);
			solving = false;
		}
		// the link now carries the builds found, so a reload or a copied address shows them
		if (result?.builds.length) history.replaceState(null, '', linkHash());
		const q = solvedQuery;
		if (!stopped && q?.allowDracorunes && result?.builds[0]?.variants.some((v) => v.rune)) await compareWithoutRunes(q);
	}

	/**
	 * Share-link hash: the settings, the builds found with them (while the settings are still the
	 * ones searched), and the language they were written in.
	 */
	const LANG_NAMES: Record<Lang, string> = { fr: 'Français', en: 'English', es: 'Español', pt: 'Português' };
	const linkHash = () => {
		const builds = !solving && !changedSinceSearch && result?.builds.length ? linkedBuilds($state.snapshot(result.builds)) : [];
		return `#s=${encodeLink($state.snapshot(query), builds)}&l=${getLang()}`;
	};

	/** A link with builds: show them at once, evaluated against the link's settings. */
	function showLinkedBuilds(r: SolveResult | null) {
		if (!r) return;
		solvedQuery = $state.snapshot(query);
		searchedKey = settingsKey();
		result = r;
	}

	let langOpen = $state(false);
	function pickLang(l: Lang) {
		setLang(l);
		// Go to the language's page (/en…), and keep an existing link in step with the language shown.
		const hash = /[#&][qs]=/.test(location.hash)
			? location.hash.replace(/([#&])l=[a-z]{2}/, `$1l=${l}`).replace(/^(?!.*[#&]l=)(.*)$/, `$1&l=${l}`)
			: location.hash;
		history.replaceState(null, '', langPath(l) + hash);
	}

	function stop() {
		stopped = true;
		cancelSolve();
	}

	async function exportBuild(b: SolvedBuild) {
		const breed = data?.breeds.find((x) => x.id === query.character.breedId);
		const link = `${location.origin}${location.pathname}${linkHash()}`;
		await navigator.clipboard?.writeText(buildToText(b, { title: t.exportTitle(tr(breed?.name), query.character.level), link }));
	}

	async function share() {
		syncWeights();
		const url = `${location.origin}${location.pathname}${linkHash()}`;
		history.replaceState(null, '', url);
		await navigator.clipboard?.writeText(url);
		copied = true;
		setTimeout(() => (copied = false), 1500);
	}

	/** Reset is undoable for a few seconds instead of asking for confirmation first. */
	let undo = $state<{ query: SolveQuery; weightRows: typeof weightRows; result: SolveResult | null; hash: string } | null>(null);
	let undoTimer: ReturnType<typeof setTimeout> | undefined;
	function reset() {
		if (solving) return;
		cancelNoRune();
		noRune = null;
		undo = { query: $state.snapshot(query), weightRows: $state.snapshot(weightRows), result, hash: location.hash };
		query = defaultQuery();
		listOpen = {};
		weightRows = [];
		result = null;
		solveError = '';
		history.replaceState(null, '', location.pathname);
		clearTimeout(undoTimer);
		undoTimer = setTimeout(() => (undo = null), 8000);
	}
	function undoReset() {
		if (!undo) return;
		query = undo.query;
		listOpen = {};
		weightRows = undo.weightRows;
		result = undo.result;
		history.replaceState(null, '', location.pathname + undo.hash);
		undo = null;
		clearTimeout(undoTimer);
	}
	const budgetS = $derived(query.timeLimit ?? DEFAULT_TIME_LIMIT);
	/** What Optimiser will run, as chips: Huppermage niv. 200, 8 sorts, 60 s max. */
	const runSummary = $derived.by(() => {
		const breed = data?.breeds.find((b) => b.id === query.character.breedId);
		const n = (query.combo ?? []).length;
		const w = weightRows.filter((r) => Number(r.value)).length;
		const goal = n ? t.spellCount(n) : t.weightCount(w);
		return [breed ? `${tr(breed.name)} ${t.lvl(query.character.level)}` : '', goal, `${budgetS} s max`].filter(Boolean);
	});
</script>

{#snippet addPicker(label: string, options: Array<{ value: string; label: string }>, onPick: (v: string) => void)}
	<StatPicker {options} add={label} {label} onpick={onPick} />
{/snippet}

{#snippet resetIcon(size: number)}
	<svg
		viewBox="0 0 16 16"
		width={size}
		height={size}
		aria-hidden="true"
		fill="none"
		stroke="currentColor"
		stroke-width="1.6"
		stroke-linecap="round"
		stroke-linejoin="round"
	>
		<path d="M2.5 8a5.5 5.5 0 1 0 1.7-4M2.5 2.5v3h3" />
	</svg>
{/snippet}
{#snippet chev()}
	<svg class="chev" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
		<path d="M2.5 4 6 7.5 9.5 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
	</svg>
{/snippet}
<!-- One line of a list opened by a switch: picture, name, what it does, and its tick. -->
{#snippet tickRow(pic: { iconId?: number; slot: SlotKind }, name: string, effect: string, on: boolean, set: (v: boolean) => void)}
	<label class:off={!on}>
		<ItemImg iconId={pic.iconId} slot={pic.slot} size={28} />
		<span class="p-text">
			<span class="p-name">{name}</span>
			<small>{effect}</small>
		</span>
		<input type="checkbox" bind:checked={() => on, set} />
	</label>
{/snippet}
<!-- The line under such a switch's name: how many are ticked; a click opens or closes the list. -->
{#snippet listToggle(name: string, text: string, open: boolean, toggle: () => void)}
	<button type="button" class="opt-sub list-toggle" aria-expanded={open} aria-label="{name}{t.sep}{text}" onclick={toggle}>
		{text}
		<span class="arrow" class:open>{@render chev()}</span>
	</button>
{/snippet}
<!-- Distance / Mêlée: the default of the spells, and a weapon hit's own. -->
{#snippet rangeSwitch(name: string, value: RangeKind, set: (v: RangeKind) => void)}
	<div class="seg mini" role="radiogroup" aria-label={t.range}>
		{#each [{ v: 'ranged', label: t.ranged }, { v: 'melee', label: t.melee }] as const as o (o.v)}
			<label class:on={value === o.v}>
				<input type="radio" {name} value={o.v} checked={value === o.v} onchange={() => set(o.v)} />{o.label}
			</label>
		{/each}
	</div>
{/snippet}
{#snippet title(label: string)}
	<legend>
		<span class="window-title">{label}</span>
	</legend>
{/snippet}

<svelte:window
	onscroll={() => {
		// a pinned card (touch) follows the page; it closes on a tap elsewhere
		if (spellTip?.pinned) {
			spellTip.y -= window.scrollY - tipScrollY;
			tipScrollY = window.scrollY;
		} else spellTip = null;
	}}
	onclick={(e) => {
		langOpen = false;
		// a spell card closes on a click or tap anywhere but its buttons, itself included
		// (the path, not the target: a button of the card may already be replaced by then)
		const inside = e.composedPath().some((n) => n instanceof HTMLElement && n.matches('.spell-tip .stepper, .spell-tile'));
		if (spellTip && !inside) spellTip = null;
	}}
	onkeydown={(e) => {
		// Ctrl (⌘) + Enter optimizes from anywhere in the page; Esc stops a search (or closes the
		// language menu first). A picker that handles Esc itself prevents the default.
		if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !solving && data) {
			e.preventDefault();
			solve();
		} else if (e.key === 'Escape') {
			if (langOpen) langOpen = false;
			// after the other handlers of this key (menus, tooltips), which may have used it
			else setTimeout(() => !e.defaultPrevented && solving && stop());
		}
	}}
/>

<svelte:head>
	<title>{t.seoTitle}</title>
</svelte:head>

<header>
	<div class="brand">
		<AppMark size={40} />
		<div>
			<h1>Bouft<span>imal</span></h1>
			<p>{t.appSubtitle}</p>
		</div>
	</div>
	<!-- Language menu: "FR ▾" opens a small styled list (Escape or a click outside closes it). -->
	<div class="langs">
		<button
			type="button"
			class="lang-btn"
			aria-haspopup="menu"
			aria-expanded={langOpen}
			aria-label={t.language}
			title={t.language}
			onclick={(e) => (e.stopPropagation(), (langOpen = !langOpen))}
		>
			{getLang().toUpperCase()}
			<svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true">
				<path d="M2 3.5l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.5" />
			</svg>
		</button>
		{#if langOpen}
			<ul class="lang-menu" role="menu">
				{#each LANGS as l (l)}
					<li role="none">
						<button
							type="button"
							role="menuitemradio"
							aria-checked={getLang() === l}
							class:on={getLang() === l}
							lang={l}
							onclick={() => ((langOpen = false), pickLang(l))}
						>
							<span class="code">{l.toUpperCase()}</span>
							<span>{LANG_NAMES[l]}</span>
							{#if getLang() === l}<svg class="check" width="12" height="12" viewBox="0 0 16 16" aria-hidden="true">
									<path
										d="M3.5 8.5l3 3 6-7"
										fill="none"
										stroke="currentColor"
										stroke-width="2"
										stroke-linecap="round"
										stroke-linejoin="round"
									/>
								</svg>{/if}
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
</header>

{#if loadError}
	<div class="error">{loadError}</div>
{:else if !data}
	<p class="muted center loading"><AppMark size={40} /><br />{t.loadingData}</p>
{:else}
	<main>
		<form class="setup" onsubmit={(e) => (e.preventDefault(), solve())}>
			<div class="grid">
				<div class="quad">
					<fieldset class="card a-perso">
						{@render title(t.character)}
						<div class="row">
							<div class="field grow-field">
								<span class="field-label">{t.breed}</span>
								<BreedPicker {breeds} bind:value={query.character.breedId} />
							</div>
							<label class="level">
								{t.level}
								<input type="number" min="1" max="200" bind:value={query.character.level} />
							</label>
						</div>
						<div class="opts">
							<label class="opt" title={t.scrollsHelp}>
								<span>{t.scrollsShort}</span>
								<input type="checkbox" class="switch" bind:checked={query.character.scrolls} />
							</label>
							<div class="opt">
								<span>{t.points}</span>
								<div class="seg mini" role="radiogroup" aria-label={t.points}>
									<label class:on={query.character.autoAllocate}>
										<input type="radio" name="alloc" value={true} bind:group={query.character.autoAllocate} />
										{t.autoAllocate}
									</label>
									<label class:on={!query.character.autoAllocate}>
										<input type="radio" name="alloc" value={false} bind:group={query.character.autoAllocate} />
										{t.manualAllocate}
									</label>
								</div>
							</div>
							{#if !query.character.autoAllocate}
								<div class="opt-body">
									<div class="alloc">
										{#each CHARACTERISTICS as c (c)}
											<label>
												{statLabels[c]}
												<input type="number" min="0" bind:value={query.character.allocation[c]} placeholder="0" />
											</label>
										{/each}
									</div>
									<small class:bad={pointsLeft < 0} class="muted">{pointsLeft} {t.pointsLeft}</small>
								</div>
							{/if}
							<details class="opt-adv">
								<summary class="opt">
									<span>{t.advanced}</span>
									{@render chev()}
								</summary>
								<div class="opt-body">
									<div class="adv-grid">
										<label>
											{t.rolls}
											<Select
												label={t.rolls}
												bind:value={query.rollMode}
												options={[
													{ value: 'max', label: t.rollMax },
													{ value: 'avg', label: t.rollAvg },
													{ value: 'min', label: t.rollMin }
												]}
											/>
										</label>
										<label title={t.setLevelGapHelp}>
											{t.setLevelGap}
											<Select
												label={t.setLevelGap}
												bind:value={() => query.setLevelGap ?? 0, (v) => (query.setLevelGap = v)}
												options={[
													{ value: 0, label: t.setLevelAll },
													...[80, 50, 30].map((gap) => ({
														value: gap,
														label: t.setLevelFrom(Math.max(1, query.character.level - gap), gap)
													}))
												]}
											/>
										</label>
										<label>
											{t.alternatives}
											<input type="number" min="0" max="5" bind:value={query.alternatives} />
										</label>
										<label>
											{t.timeLimit}
											<input type="number" min="3" max="600" bind:value={query.timeLimit} />
										</label>
									</div>
								</div>
							</details>
						</div>
					</fieldset>
					<fieldset class="card a-items">
						{@render title(t.itemsCard)}
						<ItemsBox
							items={data.items}
							bind:locked={query.lockedItems}
							bind:excluded={query.excludedItems}
							bind:excludedClasses={() => query.excludedClasses ?? [], (v) => (query.excludedClasses = v)}
						/>
						<!-- item effects (Turquoise, Vulbis…) counted at their maximum -->
						<div class="opts card-opts">
							<label class="opt" title={query.maxPassives ? undefined : t.maxPassivesHelp}>
								<span>
									{t.maxPassives}
									{#if query.maxPassives && passiveItems.length}
										{@const n = passiveItems.filter((i) => passiveOn(i.id)).length}
										{@render listToggle(
											t.maxPassives,
											n === passiveItems.length ? t.allItems : t.maxPassivesCount(n, passiveItems.length),
											passivesShown,
											() => (listOpen.passives = !passivesShown)
										)}
									{:else}
										<small class="opt-sub">{t.maxPassivesItems}</small>
									{/if}
								</span>
								<input
									type="checkbox"
									class="switch"
									aria-label={t.maxPassives}
									bind:checked={() => !!query.maxPassives, (v) => ((query.maxPassives = v), (listOpen.passives = undefined))}
								/>
							</label>
							{#if query.maxPassives && passiveItems.length && passivesShown}
								<div class="ticks" role="group" aria-label={t.maxPassives} title={t.maxPassivesOff}>
									{#each passiveItems as it (it.id)}
										{@render tickRow(it, tr(it.name), passiveText(it.id), passiveOn(it.id), (v) => setPassive(it.id, v))}
									{/each}
								</div>
							{/if}
						</div>
					</fieldset>

					<fieldset class="card a-cons">
						{@render title(t.constraints)}
						{#if query.targets.length}
							<div class="target head">
								<span class="grow"></span>
								<span class="num small-num head-prio" title={t.importanceHelp}>{t.importance}</span>
								<span class="icon-space"></span>
							</div>
						{/if}
						{#each query.targets as tg, i (i)}
							<div class="target" data-row="targets">
								<StatPicker
									options={unused(
										targetStats,
										query.targets.map((x) => x.stat),
										tg.stat
									)}
									bind:value={() => tg.stat, (v) => (tg.stat = v as TargetStat)}
									label={t.colStat}
								/>
								<button
									type="button"
									class="op"
									title={t.operatorHelp}
									aria-label="{t.operator}{t.sep}{opSign(tg.op)}"
									onclick={() => (tg.op = nextOp(tg.op))}
								>
									{opSign(tg.op)}
								</button>
								<input type="number" bind:value={tg.value} aria-label={t.colValue} placeholder="—" class="num" />
								<input
									type="number"
									min="0"
									step="0.5"
									bind:value={tg.weight}
									placeholder="1"
									title={t.importanceHelp}
									aria-label={t.importance}
									class="num small-num"
								/>
								<button
									type="button"
									class="icon"
									aria-label={t.remove}
									onclick={() => (query.targets = query.targets.filter((_, j) => j !== i))}
								>
									×
								</button>
							</div>
						{/each}
						<div class="add-line">
							{@render addPicker(
								t.addConstraint,
								unused(
									targetStats,
									query.targets.map((x) => x.stat)
								),
								pickTarget
							)}
							{#each targetPresets as p (p.label)}
								<button type="button" class="chip plus" onclick={() => p.targets.forEach(addTarget)}>{p.label}</button>
							{/each}
						</div>
					</fieldset>
					<fieldset class="card a-exos">
						{@render title(t.forgemagie)}
						<h3 class="sub fm-sub">{t.exos}</h3>
						{#if exoRows.length}
							<div class="target head">
								<span class="grow"></span>
								<span class="head-exo">{t.exoValue}</span>
								<span class="head-exo" title={t.exoCountHelp}>{t.exoCount}</span>
								<span class="icon-space"></span>
							</div>
						{/if}
						{#each exoRows as row, i (i)}
							{@const { stat, ex } = row}
							{@const fixed = !isPerItem(stat) && fixedExo(stat)}
							{@const single = !isPerItem(stat) && SINGLE_EXOS.includes(stat)}
							<div
								class="target"
								data-row="exos"
								title={stat === 'pctPerItem'
									? t.pctPerItemHelp
									: stat === 'resPerItem'
										? t.resPerItemHelp
										: single
											? t.hintExos
											: t.overHelp}
							>
								<StatPicker options={exoChoices(row)} bind:value={() => stat as string, (v) => changeExo(row, v)} label={t.colStat} />
								<!-- what can't be changed is plain text, not a field -->
								{#if fixed}
									<span class="fixed-val"><span class="sign">+</span>{row.value}</span>
								{:else}
									<label class="pre-input">
										<span aria-hidden="true">+</span>
										<input
											type="number"
											min="1"
											max={row.max}
											value={row.value}
											oninput={(e) => typeExo(row, e.currentTarget)}
											onchange={(e) => (e.currentTarget.value = String(row.value))}
											aria-label="{t.exoValue}{t.sep}{exoLabel(stat)}"
											title={t.exoValueHelp(row.max)}
										/>
									</label>
								{/if}
								{#if !ex || single}
									<span class="fixed-val">{countText(row.count) || t.exoAll}</span>
								{:else}
									<input
										type="number"
										min="1"
										class="num small-num"
										value={countText(row.count)}
										placeholder={t.exoAll}
										oninput={(e) => typeCount(ex, e.currentTarget.value)}
										onchange={(e) => (e.currentTarget.value = countText(row.count))}
										aria-label="{t.exoCount}{t.sep}{exoLabel(stat)}"
										title={t.exoCountHelp}
									/>
								{/if}
								<button type="button" class="icon" aria-label="{t.remove}{t.sep}{exoLabel(stat)}" onclick={() => removeExo(row)}>
									×
								</button>
							</div>
						{/each}
						<div class="add-line">
							{#if exoChoices().length}{@render addPicker(t.addExo, exoChoices(), addExo)}{/if}
							{#each exosFull ? [] : SINGLE_EXOS.filter((k) => !exoRows.some((r) => r.stat === k)) as stat (stat)}
								<button type="button" class="chip" title={t.hintExos} onclick={() => addExo(stat)}>
									+1 {stat === 'range' ? t.rangeShort : statLabels[stat]}
								</button>
							{/each}
						</div>
						<h3 class="sub fm-sub">{t.runes}</h3>
						<div class="opts">
							<label class="opt" title={t.allowTransHelp}>
								<span>{t.allowTrans}</span>
								<input type="checkbox" class="switch" bind:checked={() => !!query.allowTrans, (v) => (query.allowTrans = v)} />
							</label>
							<!-- Dracorunes, and which ones the search may use -->
							<label class="opt">
								<span>
									{t.dracorunesShort}
									{#if query.allowDracorunes}
										{@const n = DRACORUNES.filter(runeOn).length}
										{@render listToggle(
											t.dracorunesShort,
											n === DRACORUNES.length ? t.allRunes : t.dracorunesCount(n, DRACORUNES.length),
											runesShown,
											() => (listOpen.runes = !runesShown)
										)}
									{:else}
										<small class="opt-sub">{t.dracorunesItems}</small>
									{/if}
								</span>
								<input
									type="checkbox"
									class="switch"
									aria-label={t.dracorunesShort}
									bind:checked={() => query.allowDracorunes, (v) => ((query.allowDracorunes = v), (listOpen.runes = undefined))}
								/>
							</label>
							{#if query.allowDracorunes && runesShown}
								<div class="ticks" role="group" aria-label={t.dracorunesShort} title={t.dracorunesOff}>
									{#each DRACORUNES as r (r)}
										{@render tickRow({ iconId: RUNE_ICONS[r], slot: 'dofus' }, t.runeNames[r], runeEffect(r), runeOn(r), (v) =>
											setRune(r, v)
										)}
									{/each}
								</div>
							{/if}
						</div>
					</fieldset>
				</div>

				<fieldset class="card a-obj">
					{@render title(t.objective)}
					{#each weaponHits as w (w.id)}
						{@const n = castsOf(w.id)}
						{@const entry = entryOf(w.id)}
						{@const sd = entry ? entrySpell(entry) : w}
						{@const g = sd ? spellAtLevel(sd, query.character.level) : undefined}
						{@const r = entry?.range ?? query.range}
						<!-- the imposed weapon's hit: one row with its settings -->
						<div class="weapon-row" class:on={n > 0}>
							<ItemImg iconId={w.iconId} slot="weapon" size={30} />
							<b class="wr-name" title="{t.weaponHit}{t.sep}{tr(w.name)}">{tr(w.name)}</b>
							<!-- the whole hit, under the name and the buttons: every damage line, its cost, its crit chance -->
							{#if g}{@const lines = groupedText(g.normal)}
								<div class="wr-info">
									<span class="wr-lines">
										{#each lines as l, i (i)}<span>{l}{i < lines.length - 1 ? ',' : ''}</span>{/each}
									</span>
									<span>{g.apCost} {statLabels.ap}</span>
									<span>{canCrit(g) ? t.critPct(g.critChance) : t.noCrit}</span>
								</div>{/if}
							<div class="stepper" role="group" aria-label="{t.casts}{t.sep}{t.weaponHit}">
								<button type="button" aria-label={t.less} disabled={n === 0} onclick={() => removeCast(w.id)}>−</button>
								<span aria-live="polite">{n}</span>
								<button type="button" aria-label={t.more} onclick={() => addCast(w.id)}>+</button>
							</div>
							<div class="wr-settings">
								{@render rangeSwitch(`range${w.id}`, r, (v) => setRange(w.id, v))}
								{#if fmable(w)}
									<Select
										look="chip"
										align="end"
										on={!!entry?.fm}
										label={t.fmHelp}
										bind:value={() => entry?.fm ?? '', (v) => setFm(w.id, v)}
										options={[
											{ value: '', label: t.fmNone },
											...MAIN_ELEMENTS.map((el) => ({ value: el as string, label: elementLabels[el] }))
										]}
									/>
								{/if}
							</div>
						</div>
					{/each}
					<div class="sub-line" title={weaponHits.length ? undefined : t.hintObjective}>
						<span class="sub">{t.spellCombo}</span>
						{#if hasCombo}
							<span class="ap-cost parts" title={t.comboAp}>
								<span>{comboAp} {statLabels.ap}</span>{#if turns > 1}<span>{turns} {t.turns}</span>{/if}
							</span>
						{/if}
					</div>
					<!-- Spell picker: a click picks a spell or removes one cast, the small + adds one; the badge shows counts above 1. -->
					<div class="spell-grid" role="group" aria-label={t.spellCombo}>
						{#each spells.filter((s) => !s.itemId) as s (s.id)}
							{@const g = spellAtLevel(s, query.character.level)}
							{@const n = castsOf(s.id)}
							{@const tip = (e: Event, pinned = false) => g && showSpellTip(e, s.id, pinned)}
							{@const entry = entryOf(s.id)}
							{@const rangeTag = entry?.range ? (entry.range === 'melee' ? t.meleeShort : t.rangedShort) : ''}
							<div class="spell-cell">
								<button
									type="button"
									class="spell-tile"
									class:on={n > 0}
									aria-label="{tr(s.name)}{n > 0 ? ` × ${n}` : ''}"
									onpointerdown={(e) => (tilePointer = e.pointerType)}
									onclick={(e) => {
										const touch = tilePointer === 'touch' || tilePointer === 'pen';
										tilePointer = 'mouse';
										if (n > 0) removeCast(s.id);
										else addCast(s.id);
										// touch: the card comes with the pick, and goes when the spell is taken off
										if (touch) {
											if (castsOf(s.id)) tip(e, true);
											else spellTip = null;
										}
									}}
									onkeydown={(e) => {
										if (e.key === '+' && n > 0) {
											e.preventDefault();
											addCast(s.id);
										}
									}}
									onpointerenter={(e) => e.pointerType === 'mouse' && tip(e)}
									onfocus={(e) => !spellTip?.pinned && tip(e)}
									onpointerleave={(e) => e.pointerType === 'mouse' && hideTip()}
									onblur={hideTip}
								>
									{#if s.iconId}<SpellImg iconId={s.iconId} size={34} />{:else}<span class="initials">{tr(s.name).slice(0, 2)}</span>{/if}
									{#if n > 1}<span class="badge">{n}</span>{/if}
									{#if rangeTag}<span class="tile-tag">{rangeTag}</span>{/if}
								</button>
								{#if n > 0}
									<button type="button" class="plus-btn" aria-label="{t.addCastLabel}{t.sep}{tr(s.name)}" onclick={() => addCast(s.id)}>
										+
									</button>
								{/if}
							</div>
						{/each}
					</div>
					{#if spellTip}
						{@const id = spellTip.id}
						{@const n = castsOf(id)}
						{@const entry = entryOf(id)}
						{@const sd = entry ? entrySpell(entry) : spellById.get(id)}
						{@const g = sd ? spellAtLevel(sd, query.character.level) : undefined}
						{@const name = sd ? tr(sd.name) : ''}
						<div
							class="spell-tip"
							class:below={spellTip.below}
							class:pinned={spellTip.pinned}
							role={spellTip.pinned ? 'dialog' : 'tooltip'}
							aria-label={name}
							style="left: {spellTip.x}px; top: {spellTip.y}px"
						>
							<div class="tip-text">
								<b>
									{name}{#if n > 0 && !spellTip.pinned}<span class="tip-n">× {n}</span>{/if}
								</b>
								{#if g}
									<span><b class="tip-ap">{g.apCost} {statLabels.ap}</b> {groupedText(g.normal).slice(0, 3).join(', ')}</span>
									{#if n > 0 && query.critMode === 'expected'}<span>{canCrit(g) ? t.critPct(g.critChance) : t.noCrit}</span>{/if}
								{/if}
							</div>
							{#if spellTip.pinned}
								<!-- touch: the tap picked the spell; these buttons change its casts -->
								<div class="stepper" role="group" aria-label={t.casts}>
									<button type="button" aria-label={t.less} disabled={n === 0} onclick={() => removeCast(id)}>−</button>
									<span aria-live="polite">{n}</span>
									<button type="button" aria-label={t.more} onclick={() => addCast(id)}>+</button>
								</div>
							{:else if n > 0}
								<small>{t.spellTileHelp}</small>
							{/if}
						</div>
					{/if}
					{#if hasCombo}
						<div class="combo-sum">
							<span>{t.spellsPicked((query.combo ?? []).length)}</span>
							<button type="button" class="reset-mini" onclick={() => (query.combo = [])} aria-label={t.clearCombo} title={t.clearCombo}>
								{@render resetIcon(13)}
							</button>
						</div>
					{/if}
					<div class="opts">
						{#if hasCombo}
							<div class="opt">
								<span>{t.range}</span>
								{@render rangeSwitch('range', query.range, (v) => (query.range = v))}
							</div>
							<div class="opt">
								<span>{t.critMode}</span>
								<Select
									look="pill"
									align="end"
									label={t.critMode}
									bind:value={query.critMode}
									options={[
										{ value: 'expected', label: t.critExpectedShort },
										{ value: 'normal', label: t.critNormal },
										{ value: 'critical', label: t.critCritical }
									]}
								/>
							</div>
							<!-- Resistances of the target the damage is counted against (none by default). -->
							<details class="opt-adv" bind:open={resOpen}>
								<summary class="opt">
									<span>
										{t.targetRes}{#if targetResText}<span class="tres-sum">{targetResText}</span>{/if}
									</span>
									{@render chev()}
								</summary>
								<div class="opt-body">
									<div class="add-line tres-presets">
										{#each RES_PRESETS as p (p.id)}
											<button
												type="button"
												class="chip"
												class:on={sameRes(query.targetRes, p.res)}
												aria-pressed={sameRes(query.targetRes, p.res)}
												title={p.res ? t.resPresetHelp(p.pct, p.fixed, p.crit, p.range) : undefined}
												onclick={() => applyRes(p)}
											>
												{presetLabel(p)}
											</button>
										{/each}
									</div>
									<div class="tres-grid" role="group" aria-label={t.targetRes}>
										<span></span>
										{#each ELEMENTS as el (el)}<span class="tres-el">{elementLabels[el]}</span>{/each}
										<span class="tres-kind">%</span>
										{#each ELEMENTS as el (el)}
											<input
												type="number"
												min="-100"
												max="100"
												placeholder="0"
												aria-label={statLabels[`${el}ResPct`]}
												bind:value={() => query.targetRes?.pct?.[el], (v) => setRes('pct', el, v)}
											/>
										{/each}
										<span class="tres-kind">{t.resFixed}</span>
										{#each ELEMENTS as el (el)}
											<input
												type="number"
												placeholder="0"
												aria-label={statLabels[`${el}Res`]}
												bind:value={() => query.targetRes?.fixed?.[el], (v) => setRes('fixed', el, v)}
											/>
										{/each}
									</div>
									<div class="tres-extra">
										<label>
											<span>{statLabels.critRes}</span>
											<input type="number" placeholder="0" bind:value={() => query.targetRes?.crit, (v) => setRes('crit', null, v)} />
										</label>
										<label>
											<span>{statLabels[resRangeKey === 'melee' ? 'meleeResPct' : 'rangedResPct']}</span>
											<input
												type="number"
												min="-100"
												max="100"
												placeholder="0"
												bind:value={() => query.targetRes?.[resRangeKey], (v) => setRes(resRangeKey, null, v)}
											/>
										</label>
									</div>
								</div>
							</details>
						{/if}
						<!-- Stat weights: fine-tuning, most needs are covered by constraints. -->
						<details class="opt-adv" open={weightRows.length > 0}>
							<summary class="opt">
								<span>{t.advanced}</span>
								{@render chev()}
							</summary>
							<div class="opt-body">
								<div class="weights">
									<p class="adv-hint">{t.weightsHint}</p>
									{#each weightRows as w, i (i)}
										<div class="target" data-row="weights">
											<StatPicker
												options={unused(
													statOptions,
													weightRows.map((x) => x.stat),
													w.stat
												)}
												bind:value={() => w.stat, (v) => (w.stat = v as StatKey)}
												label={t.colStat}
											/>
											<!-- the unit sits inside the field: what one point is worth ("1 pt = N dmg") -->
											<label class="unit-input" class:per-point={hasCombo}>
												{#if hasCombo}<span class="pre" aria-hidden="true">{t.weightPoint}</span>{/if}
												<input
													type="number"
													step="any"
													bind:value={() => shownWeight(w.value), (v) => (w.value = v)}
													aria-label={t.weight}
													placeholder="0"
												/>
												<span aria-hidden="true">{hasCombo ? t.weightUnit : t.weightUnitPts}</span>
											</label>
											<button
												type="button"
												class="icon"
												aria-label={t.remove}
												onclick={() => (weightRows = weightRows.filter((_, j) => j !== i))}
											>
												×
											</button>
										</div>
									{/each}
									{@render addPicker(
										t.addWeight,
										unused(
											statOptions,
											weightRows.map((x) => x.stat)
										),
										pickWeight
									)}
								</div>
							</div>
						</details>
					</div>
				</fieldset>
			</div>

			<div class="actions" class:busy={solving}>
				<div class="status-line" aria-live="polite">
					{#if undo}
						<span>{t.resetDone}</span>
						<button type="button" class="link" onclick={undoReset}>{t.undo}</button>
					{:else if solving}
						<span class="spin" aria-hidden="true"></span>
						<span>{t.searching}</span><span class="num-time">{Math.floor(elapsedMs / 1000)} / {budgetS} s</span>
						{#if changedSinceSearch}<span class="changed">{t.changedDuring}</span>{/if}
					{:else if changedSinceSearch}
						<span class="changed">{t.changedAfter}</span>
					{:else if noObjective}
						<span class="hint">{t.noObjectiveShort}</span>
					{:else}
						<span class="summary parts">
							{#each runSummary as part (part)}<span>{part}</span>{/each}
						</span>
					{/if}
				</div>
				<button type="button" class="bar-btn" onclick={reset} disabled={solving} aria-label={t.reset} title={t.reset}>
					{@render resetIcon(15)}
					<span class="lbl">{t.reset}</span>
				</button>
				<button type="button" class="bar-btn" onclick={share} aria-label={t.share} title={t.share}>
					{#if copied}
						<svg
							viewBox="0 0 16 16"
							width="15"
							height="15"
							aria-hidden="true"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
						>
							<path d="M3.5 8.5l3 3 6-7" />
						</svg>
					{:else}
						<svg
							viewBox="0 0 16 16"
							width="15"
							height="15"
							aria-hidden="true"
							fill="none"
							stroke="currentColor"
							stroke-width="1.6"
							stroke-linecap="round"
							stroke-linejoin="round"
						>
							<path d="M6.5 9.5l3-3M7 4.5l1.2-1.2a2.8 2.8 0 0 1 4 4L11 8.5M9 11.5l-1.2 1.2a2.8 2.8 0 0 1-4-4L5 7.5" />
						</svg>
					{/if}
					<span class="lbl">{copied ? t.copied : t.share}</span>
				</button>
				{#if solving}
					<button type="button" class="go stop" onclick={stop} title={t.stopShortcut}>
						<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
							<rect x="3" y="3" width="10" height="10" rx="2" fill="currentColor" />
						</svg>
						{t.cancel}
					</button>
				{:else}
					<button type="submit" class="btn-primary go" title={t.solveShortcut}>{t.solve}</button>
				{/if}
			</div>
		</form>

		<ResultsPanel
			{result}
			{solving}
			{progress}
			{elapsedMs}
			budgetS={query.timeLimit ?? DEFAULT_TIME_LIMIT}
			{stopped}
			error={solveError}
			onStop={stop}
			onMoreTime={(s) => {
				query.timeLimit = s;
				solve();
			}}
			{noRune}
			onStopNoRune={cancelNoRune}
			onExport={exportBuild}
			level={query.character.level}
			rollMode={query.rollMode}
			scrolls={query.character.scrolls}
			range={query.range}
			tools={data && solvedQuery
				? {
						data,
						query: solvedQuery,
						locked: query.lockedItems,
						excluded: query.excludedItems,
						onLock: lockItem,
						onExclude: excludeItem,
						onRerun: solve
					}
				: undefined}
		/>
	</main>
{/if}

<footer>
	<!-- What the site does, in a sentence: search engines can show it under the page's title. -->
	<p class="about">{t.seoDescription}</p>
	{#if data?.fetchedAt}<span>{t.footerData(fmtDate(data.fetchedAt))}</span>{/if}
	<span>{t.footerFan}</span>
	<a href="https://github.com/Lymero/bouftimal" target="_blank" rel="noopener noreferrer">{t.footerSource} ↗</a>
</footer>

<style>
	header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 16px 24px 10px;
		gap: 12px;
		flex-wrap: wrap;
		max-width: 1400px;
		margin: 0 auto;
	}
	.brand {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	h1 {
		margin: 0;
		font-family: var(--display);
		font-weight: 600;
		font-size: 1.45rem;
		letter-spacing: 0.01em;
		line-height: 1.1;
	}
	h1 span {
		color: var(--muted);
		font-weight: 500;
	}
	/* Language menu */
	.langs {
		position: relative;
	}
	.lang-btn {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 5px 9px;
		border: 1px solid transparent;
		border-radius: 8px;
		background: transparent;
		color: var(--muted);
		font-size: 0.75rem;
		font-weight: 600;
		letter-spacing: 0.04em;
	}
	.lang-btn:hover,
	.lang-btn[aria-expanded='true'] {
		color: var(--text);
		background: var(--chip);
		border-color: var(--border);
	}
	.lang-menu {
		position: absolute;
		right: 0;
		top: calc(100% + 6px);
		z-index: 30;
		min-width: 168px;
		margin: 0;
		padding: 4px;
		list-style: none;
		background: var(--panel);
		border: 1px solid var(--line);
		border-radius: 10px;
		box-shadow: 0 12px 30px rgb(0 0 0 / 0.45);
	}
	.lang-menu button {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		padding: 7px 10px;
		border: none;
		border-radius: 7px;
		background: transparent;
		color: var(--text);
		font-size: 0.85rem;
		text-align: left;
	}
	.lang-menu button:hover,
	.lang-menu button:focus-visible {
		background: var(--chip);
	}
	.lang-menu .code {
		width: 20px;
		font-size: 0.7rem;
		font-weight: 700;
		letter-spacing: 0.04em;
		color: var(--muted);
	}
	.lang-menu .check {
		margin-left: auto;
		color: var(--ok);
	}
	header p {
		margin: 1px 0 0;
		color: var(--muted);
		font-size: 0.8rem;
	}
	footer {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 4px 16px;
		max-width: 1400px;
		margin: 0 auto;
		padding: 0 24px 28px;
		color: var(--muted);
		font-size: 0.78rem;
		text-align: center;
	}
	footer .about {
		flex-basis: 100%;
		margin: 0 0 4px;
		text-wrap: balance;
	}
	footer a {
		color: inherit;
	}
	footer a:hover {
		color: var(--text);
	}
	main {
		display: flex;
		flex-direction: column;
		gap: 14px;
		padding: 0 24px 32px;
		max-width: 1400px;
		margin: 0 auto;
	}
	.setup {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	/* Same-size cells: Personnage, Contraintes, Objets and Exos on a 2×2 grid, Objectif down the
	   right over both rows. Cards in a row share its height. */
	.grid {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		grid-template-areas:
			'perso cons obj'
			'items exos obj';
		gap: 10px;
		align-items: stretch;
	}
	.quad {
		display: contents;
	}
	.a-perso {
		grid-area: perso;
	}
	.a-cons {
		grid-area: cons;
	}
	.a-exos {
		grid-area: exos;
	}
	.a-obj {
		grid-area: obj;
	}
	.a-items {
		grid-area: items;
	}
	.card {
		min-width: 0;
	}
	/* Each section is a window; its legend is the title row. */
	.card {
		position: relative;
		background: var(--panel);
		border: 1px solid var(--border);
		border-radius: 14px;
		padding: 0 16px 16px;
	}
	legend {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
		padding: 13px 0 10px;
		margin-bottom: 6px;
		border-bottom: 1px solid var(--border);
		float: left; /* keeps the legend inside the fieldset's flex flow */
	}
	legend + * {
		clear: both;
	}

	/* The actions: a compact bar sized to its content, on the right under the settings, stuck to
	   the bottom while scrolling them. All buttons share one height. */
	.actions {
		position: sticky;
		bottom: 10px;
		z-index: 4;
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 7px 8px 7px 16px;
		background: color-mix(in srgb, var(--panel) 94%, transparent);
		backdrop-filter: blur(10px);
		border: 1px solid var(--border);
		border-radius: 14px;
		box-shadow: 0 10px 28px rgb(0 0 0 / 0.4);
	}
	.actions button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		height: 34px;
		box-sizing: border-box;
		font-size: 0.85rem;
		border-radius: 8px;
	}
	.go {
		min-width: 128px;
		padding: 0 18px;
	}
	.go.stop {
		background: transparent;
		border: 1px solid var(--ko);
		color: var(--ko);
		font-weight: 700;
	}
	.go.stop:hover {
		background: color-mix(in srgb, var(--ko) 12%, transparent);
	}
	.bar-btn {
		padding: 0 12px;
		border: 1px solid var(--line);
		background: var(--panel-2);
		color: var(--text);
		font-family: var(--display);
		font-weight: 600;
	}
	.bar-btn:hover:not(:disabled) {
		background: var(--chip);
	}
	.bar-btn:disabled {
		opacity: 0.4;
	}
	.status-line {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 0.82rem;
		color: var(--muted);
		padding: 0 8px;
		white-space: nowrap;
	}
	.summary {
		color: var(--muted);
	}
	/* Pieces of information side by side, separated by space rather than a symbol. */
	.parts {
		display: inline-flex;
		column-gap: 14px;
	}
	.summary.parts {
		column-gap: 6px;
	}
	.summary.parts > span {
		padding: 2px 10px;
		border-radius: 999px;
		background: var(--chip);
		font-size: 0.78rem;
	}
	.ap-cost.parts {
		column-gap: 10px;
	}
	.num-time {
		font-variant-numeric: tabular-nums;
	}
	.tip-ap {
		color: var(--text);
		font-size: 0.75rem;
		margin-right: 4px;
	}
	.status-line .hint {
		margin: 0;
		text-align: right;
	}
	.spin {
		width: 12px;
		height: 12px;
		border-radius: 50%;
		border: 2px solid var(--line);
		border-top-color: var(--text);
		animation: spin 0.8s linear infinite;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
	.hint {
		font-size: 0.8rem;
		color: var(--muted);
		margin-left: 6px;
	}

	fieldset {
		min-width: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 4px;
		font-size: 0.8rem;
		color: var(--muted);
		flex: 1;
		min-width: 0;
	}
	label > input {
		font-size: 0.92rem;
		color: var(--text);
	}
	/* Personnage: the class takes the room, the level (nearly always 200) stays narrow. */
	.field {
		display: flex;
		flex-direction: column;
		gap: 4px;
		min-width: 0;
	}
	.grow-field {
		flex: 1;
	}
	.field-label {
		font-size: 0.8rem;
		color: var(--muted);
	}
	label.level {
		flex: none;
		width: 76px;
	}
	label.level input {
		width: 100%;
	}
	.row {
		display: flex;
		gap: 10px;
		flex-wrap: wrap;
	}
	.seg {
		display: flex;
		background: var(--panel-2);
		border: 1px solid var(--border);
		border-radius: 8px;
		padding: 3px;
		gap: 3px;
	}
	.seg label {
		flex: 1;
		flex-direction: row;
		justify-content: center;
		text-align: center;
		padding: 6px 8px;
		border-radius: 6px;
		cursor: pointer;
		font-size: 0.85rem;
		color: var(--muted);
	}
	.seg label.on {
		background: var(--chip);
		color: var(--text);
		box-shadow: inset 0 0 0 1px var(--line);
	}
	.seg input {
		position: absolute;
		opacity: 0;
		pointer-events: none;
	}
	.seg label:has(input:focus-visible) {
		outline: 2px solid var(--accent);
	}
	.alloc {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 6px;
	}
	.alloc input {
		width: 100%;
	}
	.target {
		display: flex;
		gap: 6px;
		align-items: center;
	}
	.target .grow {
		flex: 1;
		min-width: 0;
	}
	.target.head {
		font-size: 0.72rem;
		color: var(--muted);
		margin-bottom: -4px;
		text-transform: uppercase;
		letter-spacing: 0.05em;
	}
	.target.head span {
		padding: 0 2px;
	}
	.icon-space {
		width: 32px;
		flex: none;
	}
	.target > * {
		min-width: 0;
	}
	.num {
		width: 72px;
	}
	.small-num {
		width: 52px;
	}
	.icon {
		width: 32px;
		padding: 6px 0;
		flex: none;
		color: var(--muted);
		background: transparent;
	}
	.icon:hover {
		color: var(--ko);
		border-color: var(--ko);
	}
	.add-line {
		flex-wrap: wrap;
		gap: 6px 8px;
	}
	.chip {
		white-space: nowrap;
		font-size: 0.8rem;
		font-weight: 700;
		border-radius: 999px;
		padding: 4px 11px;
		background: transparent;
		border: 1px solid var(--border);
		color: var(--muted);
	}
	.chip.plus::before {
		content: '+ ';
	}
	.chip:hover {
		color: var(--text);
		border-color: var(--muted);
	}
	.sub {
		font-size: 0.72rem;
		color: var(--muted);
		text-transform: uppercase;
		letter-spacing: 0.06em;
		margin-top: 4px;
	}
	.spell-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(42px, 1fr));
		gap: 5px;
	}
	.spell-cell {
		position: relative;
	}
	.spell-tile {
		position: relative;
		width: 100%;
		aspect-ratio: 1;
		display: grid;
		place-items: center;
		padding: 0;
		border-radius: 9px;
		background: var(--panel-2);
		border: 1px solid var(--border);
		opacity: 0.55;
		filter: grayscale(0.6);
		transition:
			opacity 0.12s,
			filter 0.12s;
	}
	.spell-tile:hover {
		opacity: 0.9;
		filter: none;
	}
	.spell-tile.on {
		opacity: 1;
		filter: none;
		border-color: var(--accent);
		box-shadow: 0 0 0 1px var(--accent);
	}
	/* Add one cast: shown on picked tiles, at the opposite corner from the count. */
	.plus-btn {
		position: absolute;
		top: -6px;
		left: -6px;
		width: 18px;
		height: 18px;
		padding: 0;
		display: grid;
		place-items: center;
		border-radius: 999px;
		background: #3a3936;
		border: 1px solid #55544f;
		color: var(--text);
		font-size: 0.8rem;
		font-weight: 800;
		line-height: 1;
		opacity: 0;
		transition: opacity 0.12s;
	}
	.spell-cell:hover .plus-btn,
	.spell-cell:has(:focus-visible) .plus-btn {
		opacity: 1;
	}
	.plus-btn:hover {
		background: var(--accent);
		color: var(--accent-ink);
		border-color: transparent;
	}
	/* Touch screens have no hover: keep it visible. */
	@media (hover: none) {
		.plus-btn {
			opacity: 1;
		}
	}
	/* a picked spell's own range, or a weapon's forgemagie, along the bottom of its tile */
	.tile-tag {
		position: absolute;
		left: 2px;
		right: 2px;
		bottom: 1px;
		padding: 0 2px;
		border-radius: 4px;
		background: rgb(0 0 0 / 0.72);
		color: var(--text);
		font-size: 0.55rem;
		font-weight: 700;
		line-height: 1.35;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		pointer-events: none;
	}
	.reset-mini {
		display: inline-grid;
		place-items: center;
		width: 26px;
		height: 26px;
		padding: 0;
		border-radius: 999px;
		border-color: var(--line);
		color: var(--muted);
	}
	.reset-mini:hover {
		color: var(--text);
	}
	.combo-sum {
		display: flex;
		justify-content: space-between;
		align-items: center;
		font-size: 0.82rem;
		color: var(--muted);
		padding: 2px 0;
	}
	.spell-tile :global(img) {
		width: 80%;
		height: 80%;
	}
	.initials {
		font-size: 0.75rem;
		font-weight: 700;
		color: var(--muted);
	}
	.badge {
		position: absolute;
		top: -6px;
		right: -6px;
		min-width: 18px;
		height: 18px;
		padding: 0 4px;
		border-radius: 999px;
		background: var(--accent);
		color: var(--accent-ink);
		font-size: 0.7rem;
		font-weight: 800;
		line-height: 18px;
	}
	.stepper {
		flex: none;
		display: inline-flex;
		align-items: center;
		border: 1px solid var(--border);
		border-radius: 7px;
		overflow: hidden;
	}
	.stepper button {
		width: 24px;
		padding: 2px 0;
		border: none;
		border-radius: 0;
		background: transparent;
		color: var(--muted);
		font-weight: 700;
	}
	.stepper button:hover {
		color: var(--text);
		background: var(--chip);
	}
	.stepper span {
		min-width: 18px;
		text-align: center;
		font-weight: 700;
		font-size: 0.84rem;
	}
	.spell-tip {
		position: fixed;
		z-index: 50;
		transform: translate(-50%, calc(-100% - 8px));
		max-width: 220px;
		padding: 6px 9px;
		border-radius: 8px;
		background: var(--panel-2);
		border: 1px solid var(--border);
		box-shadow: 0 6px 18px rgb(0 0 0 / 0.45);
		font-size: 0.75rem;
		color: var(--muted);
		text-align: center;
	}
	.tip-text {
		display: flex;
		flex-direction: column;
		gap: 1px;
	}
	/* the hover card is read-only: the pointer goes through it */
	.spell-tip:not([role='dialog']) {
		pointer-events: none;
	}
	.spell-tip.below {
		transform: translate(-50%, 8px);
	}
	.spell-tip b {
		color: var(--text);
		font-size: 0.82rem;
	}
	.spell-tip .tip-n {
		margin-left: 5px;
		color: var(--muted);
	}
	.spell-tip small {
		display: block;
		margin-top: 3px;
		font-size: 0.68rem;
		opacity: 0.8;
	}
	@media (hover: none) {
		.spell-tip small {
			display: none;
		}
	}
	/* Touch: the text and the casts side by side, about as tall as one row of tiles. */
	.spell-tip.pinned {
		width: max-content;
		max-width: 300px;
		padding: 5px 6px 5px 10px;
		display: flex;
		align-items: center;
		gap: 10px;
		text-align: left;
	}
	.pinned .tip-text {
		display: block;
		min-width: 0;
		line-height: 1.3;
	}
	.pinned .tip-text > b {
		display: block;
	}
	.pinned .tip-text > span + span::before {
		content: '· ';
	}
	.pinned .stepper button {
		width: 32px;
		min-height: 34px;
	}
	.weapon-row {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		grid-template-areas: 'img name casts' 'img info info' 'set set set';
		align-items: center;
		gap: 2px 8px;
		margin: 4px 0 10px;
		padding: 6px 8px;
		border: 1px solid var(--border);
		border-radius: 8px;
	}
	.weapon-row.on {
		border-color: var(--muted);
	}
	.weapon-row > :global(:first-child) {
		grid-area: img;
		align-self: start;
		margin-top: 2px;
	}
	.weapon-row :global(img) {
		width: 30px;
		height: 30px;
	}
	.wr-name {
		grid-area: name;
		min-width: 0;
		font-size: 0.8rem;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	/* wraps instead of cutting: a weapon can have four damage lines */
	.wr-info {
		grid-area: info;
		display: flex;
		flex-wrap: wrap;
		gap: 0 10px;
		color: var(--muted);
		font-size: 0.72rem;
	}
	.wr-lines {
		display: inline-flex;
		flex-wrap: wrap;
		column-gap: 4px;
	}
	.wr-info span {
		white-space: nowrap;
	}
	.wr-lines > span {
		color: var(--text);
	}
	.weapon-row .stepper {
		grid-area: casts;
		height: 28px;
	}
	.weapon-row .stepper button {
		align-self: stretch;
	}
	/* range and forgemagie, on a line of their own: the switch needs the room */
	.wr-settings {
		grid-area: set;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 6px;
		margin-top: 4px;
	}
	.stepper button:disabled {
		opacity: 0.35;
	}
	.changed {
		color: var(--warn, #e0b25a);
	}
	.sub-line {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		margin-top: 4px;
	}
	.sub-line .sub {
		margin-top: 0;
	}
	.ap-cost {
		font-size: 0.8rem;
		font-weight: 700;
	}
	/* Two-way pill switch: equal halves, a light thumb that slides under the chosen one. */
	.seg.mini {
		display: inline-grid;
		grid-auto-flow: column;
		grid-auto-columns: 1fr;
		position: relative;
		isolation: isolate;
		gap: 0;
		padding: 3px;
		border-radius: 999px;
		border-color: var(--line);
	}
	.seg.mini::before {
		content: '';
		position: absolute;
		z-index: -1;
		top: 3px;
		bottom: 3px;
		left: 3px;
		width: calc((100% - 6px) / 2);
		border-radius: 999px;
		background: var(--accent);
		box-shadow: 0 1px 3px rgb(0 0 0 / 0.35);
		transition: transform 0.2s cubic-bezier(0.3, 0.7, 0.4, 1);
	}
	.seg.mini:has(label:nth-of-type(2).on)::before {
		transform: translateX(100%);
	}
	.seg.mini label {
		flex: none;
		padding: 5px 14px 3px; /* the font sits high: this centres the text in the thumb */
		border-radius: 999px;
		font-size: 0.8rem;
		font-weight: 600;
		transition: color 0.2s;
	}
	.seg.mini label.on {
		background: none;
		box-shadow: none;
		color: var(--accent-ink);
	}
	.seg.mini label:not(.on):hover {
		color: var(--text);
	}
	.add-line {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.link {
		background: none;
		border: none;
		padding: 0;
		color: var(--muted);
		font-size: 0.8rem;
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	.link:hover {
		color: var(--text);
	}
	/* Click to flip ≥ / ≤: a raised square so it reads as a control. */
	button.op {
		flex: none;
		width: 34px;
		padding: 6px 0;
		font-weight: 700;
		background: #2a2a28;
		border-color: #4a4945;
		cursor: pointer;
	}
	/* Constraint rows: the stat takes the room, the numbers keep a fixed width. */
	.target > :global(.stat-picker) {
		flex: 1;
	}
	.target[data-row='targets'] > input.num {
		width: 72px;
	}
	.target[data-row='targets'] > input.small-num {
		width: 64px;
	}
	.head-prio {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		flex: none;
		width: 64px;
	}
	/* Exo and over rows: the same as the constraints, with the value and the number of items. */
	.target[data-row='exos'] > input.small-num,
	.target[data-row='exos'] > .pre-input,
	.fixed-val,
	.head-exo {
		flex: none;
		width: 64px;
	}
	/* A value of the row that can't be changed, lined up with the digits of the fields above and below. */
	.fixed-val {
		padding-left: 11px;
		font-size: 0.92rem;
		color: var(--muted);
	}
	.fixed-val .sign {
		display: inline-block;
		width: 12px;
		font-size: 0.8rem;
	}
	/* Number field with a sign before it ("+3"). */
	.pre-input {
		position: relative;
		flex: none;
		flex-direction: row;
		width: 58px;
	}
	.pre-input input {
		width: 100%;
		padding-left: 22px;
		padding-right: 4px;
		box-sizing: border-box;
	}
	.pre-input span {
		position: absolute;
		left: 9px;
		top: 50%;
		transform: translateY(-50%);
		font-size: 0.8rem;
		color: var(--muted);
		pointer-events: none;
	}
	.weights {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.adv-hint {
		margin: 0 0 2px;
		font-size: 0.78rem;
		color: var(--muted);
	}
	/* Number field with its unit inside, on the right. */
	.unit-input {
		position: relative;
		flex: none;
		flex-direction: row;
		width: 160px;
	}
	.unit-input input {
		width: 100%;
		padding-right: 44px;
		box-sizing: border-box;
	}
	.unit-input.per-point input {
		padding-left: 54px;
	}
	.unit-input span {
		position: absolute;
		right: 10px;
		top: 50%;
		transform: translateY(-50%);
		font-size: 0.75rem;
		color: var(--muted);
		pointer-events: none;
	}
	.unit-input .pre {
		right: auto;
		left: 10px;
	}
	/* Target resistances: a 5-element grid, % and fixed rows */
	.tres-sum {
		margin-left: 8px;
		font-size: 0.78rem;
		font-weight: 700;
		color: var(--text);
	}
	.tres-presets {
		margin-bottom: 8px;
		flex-wrap: wrap;
		gap: 6px;
	}
	.chip.on {
		color: var(--text);
		border-color: var(--accent);
		background: color-mix(in srgb, var(--accent) 14%, transparent);
	}
	.tres-grid {
		display: grid;
		grid-template-columns: auto repeat(5, minmax(0, 1fr));
		gap: 4px 6px;
		align-items: center;
	}
	.tres-grid input {
		width: 100%;
		min-width: 0;
		box-sizing: border-box;
		text-align: center;
		padding-left: 4px;
		padding-right: 4px;
	}
	.tres-el {
		font-size: 0.72rem;
		font-weight: 700;
		text-align: center;
		color: var(--muted);
	}
	.tres-kind {
		font-size: 0.75rem;
		color: var(--muted);
		padding-right: 2px;
	}
	.tres-extra {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 6px;
		margin-top: 8px;
	}
	.tres-extra label {
		display: flex;
		flex-direction: column;
		gap: 3px;
		font-size: 0.75rem;
		color: var(--muted);
	}
	.tres-extra input {
		width: 100%;
		box-sizing: border-box;
	}
	/* Personnage options: one recessed list, a name on the left and its control on the right. */
	.opts {
		display: flex;
		flex-direction: column;
		background: var(--panel-2);
		border: 1px solid var(--border);
		border-radius: 10px;
	}
	/* No overflow: hidden (drop-down menus must show past the list): round the hover backgrounds. */
	.opts > :first-child,
	.opts > :first-child > summary {
		border-radius: 9px 9px 0 0;
	}
	.opts > :last-child:not(details),
	.opts > details:last-child:not([open]) > summary {
		border-radius: 0 0 9px 9px;
	}
	.opts > :only-child:not(details),
	.opts > details:only-child:not([open]) > summary {
		border-radius: 9px;
	}
	.opts > * + * {
		border-top: 1px solid var(--border);
	}
	.opt {
		display: flex;
		flex-direction: row;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		min-height: 42px;
		padding: 6px 12px;
		font-size: 0.9rem;
		color: var(--text);
	}
	/* The focus ring of a row that opens stays inside the list, with round corners. */
	.opts > .opt-adv > summary.opt:focus-visible {
		outline-offset: -2px;
		border-radius: 9px;
	}
	label.opt,
	summary.opt {
		cursor: pointer;
	}
	label.opt:hover,
	summary.opt:hover {
		background: color-mix(in srgb, var(--chip) 45%, transparent);
	}
	.opt .seg.mini {
		background: var(--panel);
	}
	.opt-body {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 8px 12px 12px;
	}
	/* A second line under an option's name (which items it is about). */
	.opt-sub {
		display: block;
		font-size: 0.75rem;
		color: var(--muted);
	}
	/* The same line once the switch is on: a button that opens the list. The padding makes it easier to hit. */
	.list-toggle {
		white-space: nowrap;
		display: flex;
		align-items: center;
		gap: 6px;
		margin: -3px -8px -5px;
		padding: 3px 8px 5px;
		border: 0;
		border-radius: 6px;
		background: none;
		font-weight: inherit;
		cursor: pointer;
	}
	.list-toggle:hover {
		color: var(--text);
	}
	.list-toggle .arrow {
		display: inline-flex;
		transition: transform 0.15s;
	}
	/* Every arrow of the form points down when closed and up when open. */
	.list-toggle .arrow.open {
		transform: rotate(180deg);
	}
	/* The list a switch opens (items of "Effets d'objets au max", Dracorunes), each line with its tick. */
	.ticks {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
		gap: 2px 6px;
		padding: 6px;
	}
	.ticks label {
		display: flex;
		flex-direction: row;
		align-items: center;
		gap: 8px;
		min-width: 0;
		min-height: 40px;
		padding: 3px 8px 3px 6px;
		border-radius: 8px;
		cursor: pointer;
		color: var(--text);
	}
	.ticks label:hover {
		background: color-mix(in srgb, var(--chip) 45%, transparent);
	}
	.ticks .p-text {
		flex: 1;
		min-width: 0;
		line-height: 1.25;
	}
	.ticks .p-name {
		display: block;
		font-size: 0.84rem;
		overflow-wrap: anywhere;
	}
	.ticks small {
		font-size: 0.75rem;
		color: var(--muted);
	}
	.ticks input {
		flex: none;
		width: 16px;
		height: 16px;
		margin: 0;
		accent-color: var(--accent);
	}
	.ticks .off .p-name {
		color: var(--muted);
	}
	.ticks .off small {
		text-decoration: line-through;
	}
	.ticks .off :global(img) {
		opacity: 0.45;
		filter: grayscale(0.7);
	}
	.card-opts {
		margin-top: 0.6rem;
	}
	/* The two parts of the Forgemagie card. */
	.fm-sub {
		margin: 0;
		font-weight: inherit;
	}
	.add-line + .fm-sub {
		margin-top: 8px;
	}
	.opt .seg.mini {
		flex: none;
	}
	.opt-body input,
	.opt-body :global(:is(.select.field .trigger, .stat-picker .field)) {
		background: var(--panel);
	}
	.opt-adv summary {
		list-style: none;
		color: var(--muted);
	}
	.opt-adv summary::-webkit-details-marker {
		display: none;
	}
	.opt-adv .chev {
		transition: transform 0.15s;
	}
	.opt-adv[open] .chev {
		transform: rotate(180deg);
	}
	.opt-adv[open] summary {
		color: var(--text);
	}
	/* Avancé (Personnage): two columns, each field as wide as its column. */
	.adv-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 10px 12px;
	}
	.adv-grid input {
		width: 100%;
		box-sizing: border-box;
	}
	/* On/off switches instead of checkboxes */
	input.switch {
		appearance: none;
		flex: none;
		width: 34px;
		height: 20px;
		margin: 0;
		padding: 0;
		border-radius: 999px;
		background: var(--chip);
		border: 1px solid var(--line);
		position: relative;
		cursor: pointer;
		transition: background 0.15s;
	}
	input.switch::after {
		content: '';
		position: absolute;
		top: 2px;
		left: 2px;
		width: 14px;
		height: 14px;
		border-radius: 50%;
		background: var(--muted);
		transition: transform 0.15s;
	}
	input.switch:checked {
		background: var(--accent);
		border-color: var(--accent);
	}
	input.switch:checked::after {
		transform: translateX(14px);
		background: var(--accent-ink);
	}
	input.switch:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
	.center {
		text-align: center;
	}
	.loading {
		margin-top: 20vh;
	}
	.bad {
		color: var(--ko);
	}
	.error {
		margin: 24px;
		padding: 12px;
		border-radius: 8px;
		background: color-mix(in srgb, var(--ko) 20%, transparent);
	}

	@media (max-width: 1150px) {
		/* the card takes the whole width: the weapon's settings fit beside its name */
		.weapon-row {
			grid-template-columns: auto minmax(0, 1fr) auto auto;
			grid-template-areas: 'img name casts set' 'img info info info';
		}
		.wr-settings {
			margin-top: 0;
		}
		.grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			grid-template-areas: 'perso cons' 'obj obj' 'items exos';
		}
	}
	@media (max-width: 700px) {
		.weapon-row {
			grid-template-columns: auto minmax(0, 1fr) auto;
			grid-template-areas: 'img name casts' 'img info info' 'set set set';
		}
		.wr-settings {
			margin-top: 4px;
		}
		header {
			padding: 12px 12px 8px;
			flex-wrap: nowrap;
			align-items: flex-start;
		}
		.brand {
			min-width: 0;
		}
		main {
			padding: 0 10px 24px;
		}
		/* One column, in reading order. */
		.grid {
			grid-template-columns: minmax(0, 1fr);
			grid-template-areas: 'perso' 'cons' 'exos' 'obj' 'items';
		}
		.actions {
			width: auto;
			max-width: none;
			bottom: 0;
			margin: 0 -10px;
			border-radius: 0;
			border-width: 2px 0 0;
			padding: 10px 12px calc(10px + env(safe-area-inset-bottom));
		}
		.go {
			flex: 1;
			min-width: 0;
		}
		.hint {
			display: none;
		}
		.lbl {
			display: none;
		}
		.bar-btn {
			min-width: 0;
		}
		.status-line {
			display: none;
		}
		.status-line:has(.link) {
			display: flex;
			position: absolute;
			bottom: calc(100% + 8px);
			right: 12px;
			padding: 6px 12px;
			border-radius: 10px;
			background: var(--panel);
			border: 1px solid var(--line);
		}
	}
</style>
