<script lang="ts" module>
	import type { SolveQuery } from '#lib/core/query.ts';
	import type { GameData } from '#lib/core/types.ts';
	/** Tools on result items: lock or exclude them for the next search, compare swaps. */
	export interface ItemTools {
		data: GameData;
		/** Query of the search that produced the build. */
		query: SolveQuery;
		/** Current locked / excluded items (next search). */
		locked: number[];
		excluded: number[];
		onLock: (itemId: number) => void;
		onExclude: (itemId: number) => void;
		onRerun: () => void;
	}
</script>

<script lang="ts">
	import { slotAlternatives } from '#lib/alternatives.ts';
	import { runeLines } from '#lib/core/dracorune.ts';
	import { shownTotal } from '#lib/core/evaluate.ts';
	import type { SolvedBuild } from '#lib/core/solve.ts';
	import { STAT_CAP, STAT_KEYS, type StatKey, type StatVec } from '#lib/core/stats.ts';
	import type { ItemVariant, SlotKind } from '#lib/core/types.ts';
	import { addedLines } from '#lib/core/weight.ts';
	import { transRankLabel } from '#lib/core/trans.ts';
	import {
		elementLabels,
		fmEffectText,
		fmtNum,
		groupLabels,
		runeLabels,
		slotLabels,
		spellTitle,
		statLabels,
		t,
		tr
	} from '#lib/i18n/index.ts';
	import { STAT_GROUPS, TILE_STATS, statClass } from '#lib/statStyle.ts';
	import AppMark from './AppMark.svelte';
	import ItemImg from './ItemImg.svelte';
	import SlotIcon from './SlotIcon.svelte';
	import SpellImg from './SpellImg.svelte';
	import { canCrit, type RangeKind } from '#lib/core/damage.ts';
	import { relevantStats, statImpacts } from '#lib/statImpact.ts';
	import { resSummary } from '#lib/targetRes.ts';

	let {
		build,
		range = 'ranged',
		tools,
		runeGains
	}: {
		build: SolvedBuild;
		range?: RangeKind;
		tools?: ItemTools;
		/** What each Dracorune adds to the build (by variant key), shown on its slot. */
		runeGains?: Map<string, { gain: number; needed: boolean }>;
	} = $props();
	const signed = (n: number) => `${n >= 0 ? '+' : '−'}${fmt(Math.abs(n))}`;

	const ev = $derived(build.evaluation);
	/** Forgemagie element of a weapon's hit in this build's combo: its tooltip says that element. */
	const fmOf = (itemId: number) => ev.damage?.spells.find((d) => d.spell.itemId === itemId)?.spell.fm;

	/**
	 * Equipment screen: slots where players expect them. Left column: hat, cape, weapon, shield,
	 * pet/mount. Right column: amulet, rings, belt, boots. Dofus row below.
	 */
	type Cell = { slot: SlotKind | 'companion'; row: number; v?: ItemVariant };
	const LEFT: Array<[SlotKind | 'companion', number]> = [
		['hat', 1],
		['cape', 2],
		['weapon', 3],
		['shield', 4],
		['pet', 5]
	];
	const RIGHT: Array<[SlotKind, number]> = [
		['amulet', 1],
		['ring', 2],
		['ring', 3],
		['belt', 4],
		['boots', 5]
	];

	function fill(slots: Array<[SlotKind | 'companion', number]>, pool: ItemVariant[]): Cell[] {
		return slots.map(([slot, row]) => {
			const i = pool.findIndex((v) => v.item.slot === slot);
			return { slot, row, v: i >= 0 ? pool.splice(i, 1)[0] : undefined };
		});
	}
	const layout = $derived.by(() => {
		const pool = [...build.variants].sort((a, b) => a.item.id - b.item.id);
		const left = fill(LEFT, pool);
		const right = fill(RIGHT, pool);
		const dofus = pool.filter((v) => v.item.slot === 'dofus');
		const extra = pool.filter((v) => v.item.slot !== 'dofus');
		const dofusRow: Cell[] = Array.from({ length: Math.max(6, dofus.length) }, (_, i) => ({ slot: 'dofus', row: 0, v: dofus[i] }));
		return { left, right, dofusRow, extra };
	});

	/**
	 * Item tooltip, as in the game: anchored to the hovered slot, opening towards the middle
	 * (left column → right, right column → left, Dofus row → above) and kept on screen.
	 * Mouse: hover. Keyboard: focus. Touch: tap to open, tap elsewhere to close.
	 */
	type Side = 'left' | 'right' | 'bottom';
	/** pinned: opened by a click, with the item tools; stays open until a click elsewhere. */
	let tip = $state<{ v: ItemVariant; anchor: HTMLElement; side: Side; pinned?: boolean } | null>(null);
	let changed = $state(false);
	let tipEl: HTMLElement | undefined = $state();
	let tipPos = $state({ left: 0, top: 0, ready: false });
	let lastPointer = 'mouse';
	function show(v: ItemVariant, anchor: HTMLElement, side: Side, pinned = false) {
		if (tip?.pinned && !pinned) return;
		if (tip?.v.key !== v.key || tip.pinned !== pinned) tipPos = { left: 0, top: 0, ready: false };
		if (tip?.v.key !== v.key) changed = false;
		tip = { v, anchor, side, pinned };
	}
	function hide(key: string) {
		if (tip?.v.key === key && !tip.pinned) tip = null;
	}
	function onSlotClick(v: ItemVariant, e: MouseEvent, side: Side) {
		if (lastPointer === 'mouse' && !tools) return;
		e.stopPropagation();
		if (tip?.v.key === v.key && (tip.pinned || lastPointer !== 'mouse')) tip = null;
		else show(v, e.currentTarget as HTMLElement, side, !!tools);
	}
	/** Top 5 swaps for the pinned slot (computed only when pinned). */
	const alternatives = $derived(tip?.pinned && tools ? slotAlternatives(tools.data, tools.query, build, tip.v) : []);
	function act(fn: (id: number) => void, id: number) {
		fn(id);
		changed = true;
	}
	$effect(() => {
		if (!tip || !tipEl) return;
		const a = tip.anchor.getBoundingClientRect();
		const w = tipEl.offsetWidth;
		const h = tipEl.offsetHeight;
		const vw = document.documentElement.clientWidth;
		const vh = window.innerHeight;
		const gap = 10;
		const pad = 8;
		let left: number;
		let top: number;
		if (tip.side === 'bottom') {
			left = a.left + a.width / 2 - w / 2;
			top = a.top - gap - h;
			if (top < pad) top = a.bottom + gap;
		} else {
			left = tip.side === 'left' ? a.right + gap : a.left - gap - w;
			// Not enough room on the preferred side: try the other one.
			if (left + w > vw - pad && tip.side === 'left') left = a.left - gap - w;
			if (left < pad && tip.side === 'right') left = a.right + gap;
			top = a.top;
		}
		left = Math.min(Math.max(pad, left), vw - pad - w);
		top = Math.min(Math.max(pad, top), vh - pad - h);
		tipPos = { left, top, ready: true };
	});
	/** Phones: a pinned item card is a sheet at the bottom of the screen, kept while the page scrolls. */
	const isSheet = () => window.matchMedia('(max-width: 640px)').matches;
	function closeOnOutside(e: MouseEvent) {
		if (tipEl?.contains(e.target as Node)) return;
		if (lastPointer !== 'mouse' || tip?.pinned) tip = null;
	}

	/** Stats this build cares about (damage and targets), and what more of each would add. */
	const relevant = $derived(relevantStats(ev, range));
	const impacts = $derived(statImpacts(ev, range));
	const dimOthers = $derived(relevant.size > 0);
	function impactText(k: StatKey): string | undefined {
		const m = impacts.get(k);
		if (!m) return undefined;
		const pct = fmtNum(m.share * 100, { maximumFractionDigits: 1 });
		return t.statImpact(m.step, statLabels[k], fmt(m.gain), pct);
	}
	const targetOf = (k: StatKey) => ev.targets.find((tg) => tg.stat === k);
	const opSign = (op: string) => (op === '>=' ? '≥' : op === '<=' ? '≤' : '=');
	/**
	 * Tiles: PA, PM, PO and Vitalité always; Invocations and Critique only when the build cares
	 * (a target on them, or Critique feeding the damage). Others fall back to their group.
	 */
	const ALWAYS_TILE = new Set<StatKey>(['ap', 'mp', 'range', 'vitality']);
	const tileKeys = $derived(TILE_STATS.filter((k) => ALWAYS_TILE.has(k) || relevant.has(k)));
	/** A stat's targets as one goal: met when all are, written "≥ 25" (or "≥ 20 ≤ 40"). */
	function goalOf(k: StatKey) {
		const tgs = ev.targets.filter((tg) => tg.stat === k);
		if (!tgs.length) return undefined;
		return { met: tgs.every((tg) => tg.met), text: tgs.map((tg) => `${opSign(tg.op)} ${fmt(tg.value)}`).join(' ') };
	}

	/** Every total: tiles for the main ones, then groups; anything left goes to "Divers". */
	const tiles = $derived(tileKeys.map((k) => [k, shownTotal(ev, k)] as const));
	/** Crit chance fixed by the search's crit mode (0: crits ignored, 1: every hit crits). */
	const fixedCrit = $derived(ev.damage?.fixedCrit);
	/** The target resistances the damage was counted against ("" for none). */
	const resText = $derived(
		resSummary(ev.damage?.res, range, {
			elementLabels,
			pct: t.pct,
			resFixedN: t.resFixedN,
			critResN: t.critResN,
			rangeResN: t.rangeResN,
			sep: t.sep
		})
	);
	/** Items the player imposed for this search. */
	const imposed = $derived(new Set(tools?.query.lockedItems ?? []));
	const groups = $derived.by(() => {
		const shown = new Set<StatKey>([...tileKeys, ...STAT_GROUPS.flatMap((g) => g.keys)]);
		const all = [...STAT_GROUPS, { group: 'misc' as const, keys: STAT_KEYS.filter((k) => !shown.has(k)) }];
		return all
			.map((g) => ({
				label: groupLabels[g.group],
				// a stat with a target is listed even at 0, so a missed target shows
				rows: g.keys.filter((k) => shownTotal(ev, k) !== 0 || targetOf(k)).map((k) => [k, shownTotal(ev, k)] as const)
			}))
			.filter((g) => g.rows.length);
	});

	/** "12–14", or one value when the damage is fixed. */
	const span = (r: { min: number; max: number }) => (fmt(r.min) === fmt(r.max) ? fmt(r.min) : `${fmt(r.min)}–${fmt(r.max)}`);

	/** Long combos: the spells sorted by damage, the top few shown, ranges on hover. */
	const SPELLS_MAX = 6;
	const SPELLS_TOP = 5;
	let showAllSpells = $state(false);
	type SpellLine = NonNullable<typeof ev.damage>['spells'][number];
	function detailText(d: SpellLine) {
		const r = fixedCrit === 1 && canCrit(d.spell) ? d.result.critical : d.result.normal;
		const parts = [`${fixedCrit === 1 && canCrit(d.spell) ? t.criticalHit : t.normalHit}${t.sep}${span(r)}`];
		if (fixedCrit === undefined)
			parts.push(
				canCrit(d.spell)
					? `${t.criticalHit}${t.sep}${span(d.result.critical)} (${t.critPct(Math.round(d.result.critChance * 100))})`
					: t.noCrit
			);
		return parts.join('\n');
	}

	function statList(s: StatVec): Array<[StatKey, number]> {
		return STAT_KEYS.filter((k) => (s[k] ?? 0) !== 0).map((k) => [k, s[k]!]);
	}

	const fmt = (n: number) => fmtNum(Math.round(n));
	const fmtSigned = (n: number) => (n > 0 ? '+' : '') + fmt(n);

	/** What a Dracorune is worth is in damage only when the search maximizes nothing else. */
	const gainUnit = $derived(
		tools && ev.damage && (tools.query.damageWeight ?? 1) === 1 && !Object.values(tools.query.weights).some(Boolean) ? ` ${t.dmgShort}` : ''
	);

	/** An item's lines for its tooltip: the ones to make (exo, over, trans) first, then the item's own. */
	function itemLines(v: ItemVariant) {
		const added = new Map(addedLines(v).map((l) => [l.stat, l]));
		const converted = runeLines(v);
		const lines = statList(v.stats).map(([stat, value]) => {
			const tags: string[] = [];
			/** The tag, with the amount when it is only a part of the line. */
			const tag = (label: string, part: number) => tags.push(part === value ? label : `${label} ${fmtSigned(part)}`);
			const add = added.get(stat);
			if (add) tag(add.kind === 'exo' ? t.lineExo : t.lineOver, add.value);
			if (v.trans?.stat === stat) tag(`${t.lineTrans} ${transRankLabel(v.trans.rank)}`, v.trans.value);
			const made = tags.length > 0;
			if (v.passive?.[stat]) tag(t.linePassive, v.passive[stat]);
			return { stat, value, tags, made, rune: converted.has(stat) };
		});
		return [...lines.filter((l) => l.made), ...lines.filter((l) => !l.made)];
	}
	const unmet = $derived(new Set(ev.unmetConditions));
	const slotName = (s: SlotKind | 'companion') => (s === 'companion' ? t.companion : slotLabels[s]);
</script>

{#snippet check(ok: boolean)}
	<svg
		class="chk"
		viewBox="0 0 16 16"
		width="13"
		height="13"
		aria-hidden="true"
		fill="none"
		stroke="currentColor"
		stroke-width="2.2"
		stroke-linecap="round"
		stroke-linejoin="round"
	>
		{#if ok}<path d="M3.5 8.5l3 3 6-7" />{:else}<path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />{/if}
	</svg>
{/snippet}

{#snippet lockBadge()}
	<span class="lock" title={t.imposedItem} aria-label={t.imposedItem}>
		<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
			<rect x="2" y="5.5" width="8" height="5.5" rx="1" fill="currentColor" /><path
				d="M4 5.5V4a2 2 0 0 1 4 0v1.5"
				fill="none"
				stroke="currentColor"
				stroke-width="1.4"
			/>
		</svg>
	</span>
{/snippet}

{#snippet slotCell(c: Cell, side: 'left' | 'right' | 'bottom')}
	<li class="cell {side}" style:grid-row={side === 'bottom' ? undefined : c.row}>
		{#if c.v}
			{@const v = c.v}
			{@const rg = runeGains?.get(v.key)}
			<button
				type="button"
				class="slot"
				class:on={tip?.v.key === v.key}
				class:unmet={unmet.has(v.item.id)}
				aria-label="{slotName(c.slot)}{t.sep}{tr(v.item.name)}"
				aria-describedby={tip?.v.key === v.key ? 'item-tip' : undefined}
				onpointerdown={(e) => (lastPointer = e.pointerType)}
				onpointerenter={(e) => e.pointerType === 'mouse' && show(v, e.currentTarget, side)}
				onpointerleave={(e) => e.pointerType === 'mouse' && hide(v.key)}
				onfocus={(e) => lastPointer === 'mouse' && show(v, e.currentTarget, side)}
				onblur={() => lastPointer === 'mouse' && hide(v.key)}
				onclick={(e) => onSlotClick(v, e, side)}
			>
				<ItemImg iconId={v.item.iconId} slot={c.slot} size={side === 'bottom' ? 40 : 46} />
				{#if rg}
					<span class="rgain" class:needed={rg.needed}>{signed(rg.gain)}</span>
				{:else if v.rune || v.exo || v.trans || v.pctOver}<span class="mark"></span>{/if}
				{#if imposed.has(v.item.id)}{@render lockBadge()}{/if}
			</button>
			<span class="cap">
				<span class="cap-name" title={tr(v.item.name)}>{tr(v.item.name)}</span>
				{#if side !== 'bottom'}<span class="cap-lvl">{t.lvl(v.item.level)}</span>{/if}
			</span>
		{:else}
			<span class="slot empty" title={side === 'bottom' ? slotName(c.slot) : undefined}>
				<SlotIcon slot={c.slot} size={side === 'bottom' ? 24 : 26} />
			</span>
			{#if side !== 'bottom'}<span class="cap muted">{slotName(c.slot)}</span>{/if}
		{/if}
	</li>
{/snippet}

<div class="layout">
	<section class="equip">
		<div class="doll">
			<ul class="side side-left">
				{#each layout.left as c, i (i)}{@render slotCell(c, 'left')}{/each}
			</ul>

			<div class="center">
				{#if ev.damage}
					{@const dmg = ev.damage}
					{@const single = dmg.spells.length === 1}
					{@const many = dmg.spells.length > SPELLS_MAX}
					{@const mixed = new Set(dmg.spells.map((x) => x.range)).size > 1}
					{@const sorted = many ? [...dmg.spells].sort((a, b) => b.result.expected * b.casts - a.result.expected * a.casts) : dmg.spells}
					<div class="hero">
						<span class="label">
							{single ? `${t.expected}${dmg.spells[0].casts > 1 ? ` × ${dmg.spells[0].casts}` : ''}` : t.comboTotal}
						</span>
						<strong class="big">{fmt(dmg.expected)}</strong>
						{#if resText}<span class="vs-res" title={t.targetRes}>{t.vsTarget} {resText}</span>{/if}
						<div class="spells">
							{#each many && !showAllSpells ? sorted.slice(0, SPELLS_TOP) : sorted as d, i (i)}
								{@const r = fixedCrit === 1 && canCrit(d.spell) ? d.result.critical : d.result.normal}
								<!-- a fixed value equal to the spell's total is not repeated under it -->
								{@const repeat = d.casts === 1 && span(r) === fmt(d.result.expected)}
								<div class="srow" class:compact={many} title={many ? detailText(d) : undefined}>
									<span class="sname">
										{#if d.spell.itemId}<ItemImg iconId={d.spell.iconId} slot="weapon" size={20} />{:else}<SpellImg
												iconId={d.spell.iconId}
												size={20}
											/>{/if}<span class="sn" title={spellTitle(d.spell)}>{tr(d.spell.name)}</span>{#if d.casts > 1}<em>
												× {d.casts}
											</em>{/if}{#if d.spell.fm}<small class="stag">{elementLabels[d.spell.fm]}</small>{/if}{#if mixed}<small class="stag">
												{d.range === 'melee' ? t.meleeShort : t.rangedShort}
											</small>{/if}
									</span>
									<span class="savg">{fmt(d.result.expected * d.casts)}</span>
									{#if !many && (!repeat || fixedCrit === undefined)}
										<span class="sdetail">
											{#if !repeat}
												<span title={fixedCrit === 1 && canCrit(d.spell) ? t.criticalHit : t.normalHit}>{span(r)}</span>
											{/if}
											{#if fixedCrit !== undefined}
												<!-- crit mode fixed: one range, no crit chance -->
											{:else if canCrit(d.spell)}
												<span title={t.criticalHit} class="crit">{span(d.result.critical)}</span>
												<span title={t.critChance}>{t.critPct(Math.round(d.result.critChance * 100))}</span>
											{:else}
												<span>{t.noCrit}</span>
											{/if}
										</span>
									{/if}
								</div>
							{/each}
							{#if many}
								<button type="button" class="more-spells" onclick={() => (showAllSpells = !showAllSpells)}>
									{showAllSpells ? t.showLessSpells : t.showMoreSpells(dmg.spells.length - SPELLS_TOP)}
								</button>
							{/if}
						</div>
					</div>
				{:else}
					<div class="hero plain"><AppMark size={72} /></div>
				{/if}
			</div>

			<ul class="side side-right">
				{#each layout.right as c, i (i)}{@render slotCell(c, 'right')}{/each}
			</ul>
		</div>

		<ul class="dofus-row">
			{#each layout.dofusRow as c, i (i)}{@render slotCell(c, 'bottom')}{/each}
			{#each layout.extra as v (v.key)}{@render slotCell({ slot: v.item.slot, row: 0, v }, 'bottom')}{/each}
		</ul>
	</section>

	<aside class="stats">
		<div class="keys" style:--cols={tiles.length <= 5 ? tiles.length : 3}>
			{#each tiles as [k, val] (k)}
				{@const tg = targetOf(k)}
				<div class="key" class:neg={val < 0} class:miss={tg && !tg.met} data-impact={impactText(k)}>
					<strong>{fmt(val)}</strong>
					<span>{statLabels[k]}</span>
					{#if tg}
						<em class="goal" class:ok={tg.met} class:ko={!tg.met}>
							{@render check(tg.met)}{opSign(tg.op)}
							{fmt(tg.value)}
						</em>
					{/if}
				</div>
			{/each}
		</div>

		{#each groups as g (g.label)}
			<section class="group">
				<h4>{g.label}</h4>
				<div class="rows">
					{#each g.rows as [k, val] (k)}
						{@const goal = goalOf(k)}
						<!-- a stat with a target: its value in green when met, red when not, the target after it -->
						<div
							class:neg={val < 0}
							class:hot={relevant.has(k) || goal}
							class:dim={dimOthers && !relevant.has(k) && !goal}
							class:met={goal?.met}
							class:missed={goal && !goal.met}
							data-impact={impactText(k)}
						>
							<span>{statLabels[k]}</span><strong>
								{#if goal}{@render check(goal.met)}{/if}{fmt(val)}{#if goal}<small class="row-goal">
										{goal.text}
									</small>{/if}{#if STAT_CAP[k] !== undefined && val > STAT_CAP[k]!}<small
										class="over-cap"
										title={t.overCapHelp(STAT_CAP[k]!)}
									>
										{t.overCap(STAT_CAP[k]!)}
									</small>{/if}
							</strong>
						</div>
					{/each}
				</div>
			</section>
		{/each}

		{#if Object.keys(ev.allocation).length}
			<section class="group">
				<h4>{t.allocation} <span class="count">{ev.pointsUsed}/{ev.pointsAvailable}</span></h4>
				<div class="rows">
					{#each statList(ev.allocation) as [k, val] (k)}
						<div><span>{statLabels[k]}</span><strong>{fmt(val)}</strong></div>
					{/each}
				</div>
			</section>
		{/if}

		{#if ev.setCounts.length}
			<details>
				<summary>{t.sets} <span class="count">{ev.setCounts.length}</span></summary>
				<ul class="sets">
					{#each ev.setCounts as s (s.set.id)}
						<li>
							<div class="set-name"><strong>{tr(s.set.name)}</strong> <span class="count">{s.count}/{s.set.items.length}</span></div>
							<div class="item-stats">
								{#each statList(s.bonus) as [k, val] (k)}
									<span class={statClass(k)} class:neg={val < 0}><b>{fmtSigned(val)}</b> {statLabels[k]}</span>
								{/each}
							</div>
						</li>
					{/each}
				</ul>
			</details>
		{/if}
	</aside>
</div>

<svelte:window
	onpointerdown={(e) => (lastPointer = e.pointerType)}
	onclick={closeOnOutside}
	onscroll={() => !(tip?.pinned && isSheet()) && (tip = null)}
	onresize={() => (tip = null)}
	onkeydown={(e) => {
		if (e.key === 'Escape' && tip) {
			e.preventDefault(); // Esc closes the tooltip, it does not stop the search
			tip = null;
		}
	}}
/>

{#if tip}
	{@const v = tip.v}
	<div
		id="item-tip"
		role="tooltip"
		class="tip"
		class:pinned={tip.pinned}
		class:unmet={unmet.has(v.item.id)}
		style:left="{tipPos.left}px"
		style:top="{tipPos.top}px"
		style:visibility={tipPos.ready ? 'visible' : 'hidden'}
		bind:this={tipEl}
	>
		<div class="tip-head">
			<span class="slot small"><ItemImg iconId={v.item.iconId} slot={v.item.slot} size={34} /></span>
			<div>
				<div class="name">{tr(v.item.name)}</div>
				<div class="sub parts"><span>{slotLabels[v.item.slot]}</span><span>{t.lvl(v.item.level)}</span></div>
			</div>
			{#if tip.pinned}
				<button type="button" class="tip-close" aria-label={t.close} onclick={() => (tip = null)}>×</button>
			{/if}
		</div>
		{#if v.rune}
			{@const rg = runeGains?.get(v.key)}
			<div class="rune">
				<span class="gem"></span>
				<div>
					<b>{runeLabels[v.rune.rune]}</b>
					{#if v.rune.from && v.rune.to}<span class="rune-from">{elementLabels[v.rune.from]} → {elementLabels[v.rune.to]}</span>{/if}
					{#if rg?.needed}<span class="rune-warn">⚠ {t.runeNeeded}</span>{/if}
				</div>
				{#if rg}<span class="rune-gain" class:needed={rg.needed}>{signed(rg.gain)}{gainUnit}</span>{/if}
			</div>
		{/if}
		<!-- Each line once: what forgemagie adds comes first, tagged; a diamond marks what the Dracorune converted. -->
		<ul class="tip-stats">
			{#each itemLines(v) as l (l.stat)}
				<li class={statClass(l.stat)} class:neg={l.value < 0} class:made={l.made}>
					<b>{fmtSigned(l.value)}</b>
					<span>
						{statLabels[l.stat]}{#if l.rune}<span class="gem" role="img" aria-label={runeLabels[v.rune!.rune]}></span>{/if}
					</span>
					<span class="tags">
						{#each l.tags as tag (tag)}<em>{tag}</em>{/each}
					</span>
				</li>
			{/each}
		</ul>
		{#if v.item.others?.length}
			<ul class="tip-others" aria-label={t.otherEffects}>
				{#each v.item.others as o, i (i)}
					<li>{fmEffectText(tr(o), fmOf(v.item.id))}</li>
				{/each}
			</ul>
		{/if}
		{#if unmet.has(v.item.id)}
			<div class="warn">{t.conditionsUnmet}{t.sep}{v.item.criteria}</div>
		{/if}
		{#if tools && !tip.pinned}
			<div class="tip-hint">{t.clickForTools}</div>
		{/if}
		{#if tools && tip.pinned}
			{@const locked = tools.locked.includes(v.item.id)}
			{@const excluded = tools.excluded.includes(v.item.id)}
			<div class="tools">
				<button type="button" class:on={locked} aria-pressed={locked} onclick={() => act(tools.onLock, v.item.id)}>
					{locked ? t.lockedItem : t.lockItem}
				</button>
				<button type="button" class:on={excluded} aria-pressed={excluded} onclick={() => act(tools.onExclude, v.item.id)}>
					{excluded ? t.excludedItem : t.excludeItem}
				</button>
				{#if changed}
					<button
						type="button"
						class="rerun"
						onclick={() => {
							tip = null;
							tools.onRerun();
						}}
					>
						{t.rerun}
					</button>
				{/if}
			</div>
			{#if alternatives.length}
				<div class="alts">
					<div class="alts-title">{t.swapTitle}</div>
					<ul>
						{#each alternatives as a (a.item.id)}
							{@const d = a.deltaDamage ?? a.deltaScore}
							<li class:breaks={a.breaks}>
								<ItemImg iconId={a.item.iconId} slot={a.item.slot} size={24} />
								<span class="alt-name" title={tr(a.item.name)}>{tr(a.item.name)}</span>
								<span class="alt-delta" class:up={d > 0.5} class:down={d < -0.5} title={a.breaks ? t.swapBreaks : undefined}>
									{a.breaks ? '⚠ ' : ''}{d > 0 ? '+' : ''}{fmt(d)}{a.deltaDamage !== undefined ? ` ${t.dmgShort}` : ''}
								</span>
								<button
									type="button"
									class="alt-lock"
									title={t.lockItem}
									aria-label="{t.lockItem}{t.sep}{tr(a.item.name)}"
									onclick={() => act(tools.onLock, a.item.id)}
								>
									{tools.locked.includes(a.item.id) ? '✓' : '+'}
								</button>
							</li>
						{/each}
					</ul>
					<div class="alts-note">{t.swapNote}</div>
				</div>
			{/if}
		{/if}
	</div>
{/if}

<style>
	.parts {
		display: flex;
		flex-wrap: wrap;
		column-gap: 10px;
	}
	ul {
		list-style: none;
		padding: 0;
		margin: 0;
	}
	b {
		font-weight: 700;
	}
	.layout {
		display: grid;
		grid-template-columns: minmax(0, 1.55fr) minmax(300px, 1fr);
		gap: 14px;
		align-items: start;
	}

	/* The equipment screen */
	.equip {
		padding: 16px;
		border-radius: 14px;
		border: 1px solid var(--border);
		background: var(--panel-2);
	}
	.doll {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(220px, 1.25fr) minmax(0, 1fr);
		gap: 0 14px;
	}
	.side {
		display: grid;
		grid-template-rows: repeat(5, 64px);
		gap: 6px;
		min-width: 0;
	}
	.cell {
		display: flex;
		align-items: center;
		gap: 10px;
		min-width: 0;
	}
	.cell.right {
		flex-direction: row-reverse;
		text-align: right;
	}
	.cell.right .cap {
		align-items: flex-end;
	}
	.center {
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: 12px;
	}

	/* A slot: square, recessed, with the line glyph. */
	.slot {
		position: relative;
		flex: none;
		width: 60px;
		height: 60px;
		display: grid;
		place-items: center;
		padding: 0;
		border-radius: 12px;
		color: #d9d6cf;
		background: radial-gradient(circle at 50% 30%, #2b2b29, #121211 75%);
		border: 1px solid var(--line);
		box-shadow:
			inset 0 0 0 1px rgb(0 0 0 / 0.5),
			inset 0 -6px 12px rgb(0 0 0 / 0.35);
	}
	.slot :global(img) {
		width: 78%;
		height: 78%;
	}
	button.slot:hover {
		filter: none;
		border-color: #6a6862;
		background: radial-gradient(circle at 50% 30%, #2b2b29, #121211 75%);
	}
	.slot.on {
		border-color: var(--accent);
		box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.5);
	}
	.slot.unmet {
		border-color: var(--ko);
	}
	.slot.empty {
		color: var(--muted);
		opacity: 0.4;
		background: transparent;
		border-style: dashed;
		box-shadow: none;
	}
	.slot.small {
		width: 40px;
		height: 40px;
		border-radius: 9px;
	}
	/* Dracorune or exo on the item: a small sand diamond in the corner. */
	.lock {
		position: absolute;
		top: 3px;
		left: 3px;
		display: grid;
		place-items: center;
		width: 16px;
		height: 16px;
		border-radius: 4px;
		background: rgb(0 0 0 / 0.6);
		color: var(--text);
	}
	/* What the Dracorune adds, on the slot's corner where its diamond would be. */
	.rgain {
		position: absolute;
		top: -7px;
		right: -8px;
		padding: 1px 5px;
		border-radius: 999px;
		background: var(--sand);
		color: #1a1a19;
		font-size: 0.66rem;
		font-weight: 700;
		line-height: 1.3;
		font-variant-numeric: tabular-nums;
	}
	.rgain.needed {
		background: var(--warn);
	}
	.mark {
		position: absolute;
		top: 5px;
		right: 5px;
		width: 8px;
		height: 8px;
		background: var(--sand);
		transform: rotate(45deg);
	}
	.cap {
		display: flex;
		flex-direction: column;
		min-width: 0;
		font-size: 0.82rem;
		line-height: 1.2;
	}
	/* One line per name, full name on hover: the slots stay even. */
	.cap-name {
		font-weight: 700;
		display: block;
		max-width: 100%;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.cap-lvl {
		font-size: 0.72rem;
		color: var(--muted);
	}
	.cap.muted {
		font-size: 0.75rem;
	}

	.dofus-row {
		display: grid;
		grid-template-columns: repeat(6, minmax(0, 1fr));
		gap: 8px;
		margin-top: 14px;
		padding-top: 14px;
		border-top: 1px solid var(--border);
	}
	.cell.bottom {
		flex-direction: column;
		gap: 5px;
		text-align: center;
	}
	.cell.bottom .slot {
		width: 52px;
		height: 52px;
	}
	.cell.bottom .cap {
		font-size: 0.74rem;
		align-items: center;
		max-width: 100%;
	}

	/* Damage summary in the middle, where the character stands in the game. */
	.hero {
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		padding: 16px 14px 10px;
		border-radius: 12px;
		background: var(--panel);
		border: 1px solid var(--border);
	}
	.hero.plain {
		padding: 40px 14px;
		opacity: 0.6;
	}
	.label {
		font-size: 0.7rem;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: var(--muted);
	}
	.big {
		font-family: var(--display);
		font-size: 3rem;
		line-height: 1;
		font-weight: 600;
		color: var(--text);
		margin: 6px 0 10px;
	}
	.vs-res {
		font-size: 0.75rem;
		color: var(--muted);
		margin: -4px 0 10px;
	}
	.spells {
		width: 100%;
		display: flex;
		flex-direction: column;
		border-top: 1px solid var(--border);
	}
	.srow {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: 0 10px;
		padding: 6px 2px;
		border-bottom: 1px solid var(--border);
		text-align: left;
	}
	.srow:last-child {
		border-bottom: none;
	}
	.srow.compact {
		padding: 4px 2px;
		cursor: help;
	}
	.more-spells {
		margin-top: 6px;
		align-self: center;
		padding: 4px 12px;
		font-size: 0.8rem;
		color: var(--muted);
		border-radius: 999px;
	}
	.more-spells:hover {
		color: var(--text);
	}
	.sname {
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 6px;
		font-weight: 600;
		font-size: 0.88rem;
	}
	.sname em {
		color: var(--muted);
		font-style: normal;
		font-weight: 400;
	}
	.savg {
		font-weight: 700;
		text-align: right;
	}
	.sdetail {
		grid-column: 1 / -1;
		display: flex;
		flex-wrap: wrap;
		gap: 0 10px;
		font-size: 0.74rem;
		color: var(--muted);
	}
	.sdetail .crit {
		color: var(--text);
	}
	.chk {
		flex: none;
	}

	/* Tooltip of the hovered / tapped item, next to its slot */
	.tip {
		position: fixed;
		z-index: 50;
		width: max-content;
		max-width: min(300px, calc(100vw - 16px));
		padding: 12px 14px 12px;
		border-radius: 12px;
		background: #1f1f1d;
		border: 1px solid var(--line);
		box-shadow: 0 12px 32px rgb(0 0 0 / 0.55);
		pointer-events: none;
	}
	.tip.unmet {
		border-color: var(--ko);
	}
	.tip-head {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.name {
		font-family: var(--display);
		font-weight: 600;
		font-size: 1.05rem;
		line-height: 1.2;
	}
	.sub {
		font-size: 0.75rem;
		color: var(--muted);
	}
	/* The Dracorune: its name, what it converts, and what it is worth on the right. */
	.rune {
		display: flex;
		align-items: baseline;
		gap: 8px;
		margin-top: 10px;
		padding: 7px 10px;
		border-radius: 8px;
		background: color-mix(in srgb, var(--sand) 10%, transparent);
		font-size: 0.84rem;
	}
	.rune > div {
		flex: 1;
		min-width: 0;
	}
	.rune b {
		font-weight: 600;
	}
	.rune-from,
	.rune-warn {
		display: block;
		font-size: 0.78rem;
		color: var(--muted);
	}
	.rune-gain {
		flex: none;
		color: var(--sand);
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}
	.rune-gain.needed {
		color: var(--warn);
	}
	.gem {
		display: inline-block;
		flex: none;
		width: 7px;
		height: 7px;
		background: var(--sand);
		transform: rotate(45deg);
	}
	.rune > .gem {
		align-self: flex-start;
		margin-top: 0.45em;
	}
	.rune-warn {
		color: var(--warn);
	}
	.item-stats {
		display: flex;
		flex-wrap: wrap;
		gap: 2px 12px;
		font-size: 0.85rem;
		margin-top: 8px;
	}
	.warn {
		color: var(--ko);
		font-size: 0.8rem;
		margin-top: 6px;
	}

	/* Stat totals, on the side */
	.stats {
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 14px 16px 16px;
		border-radius: 14px;
		border: 1px solid var(--border);
		background: var(--panel-2);
	}
	.keys {
		display: grid;
		grid-template-columns: repeat(var(--cols, 3), minmax(0, 1fr));
		gap: 6px;
	}
	.key {
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: 7px 4px;
		background: var(--panel-2);
		border-radius: 8px;
		border: 1px solid var(--border);
	}
	/* a long name (a weapon's) is cut, never wrapped: its tags stay on the same line */
	.sn {
		min-width: 0;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	.sname em,
	.stag {
		flex: none;
	}
	.stag {
		font-size: 0.68rem;
		font-weight: 500;
		color: var(--muted);
	}
	.over-cap {
		margin-left: 5px;
		font-size: 0.7rem;
		font-weight: 500;
		color: var(--warn, #e0b25a);
		cursor: help;
	}
	.key strong {
		font-family: var(--display);
		font-size: 1.2rem;
		font-weight: 600;
	}
	.key span {
		font-size: 0.7rem;
		color: var(--muted);
	}
	.key {
		position: relative;
	}
	.key.miss {
		border-color: var(--ko);
	}
	.goal {
		display: inline-flex;
		align-items: center;
		gap: 3px;
		margin-top: 2px;
		font-style: normal;
		font-size: 0.68rem;
		font-weight: 700;
	}
	.goal.ok {
		color: var(--ok);
	}
	.goal.ko {
		color: var(--ko);
	}
	/* Stats the build doesn't use step back; the ones it uses stand out. */
	.dim {
		opacity: 0.45;
	}
	.rows div.hot span {
		color: var(--text);
		font-weight: 700;
	}
	/* What a few more points would add to the combo: shown on hover or focus. */
	[data-impact] {
		position: relative;
		cursor: help;
	}
	[data-impact]:hover::after {
		content: attr(data-impact);
		position: absolute;
		z-index: 20;
		right: 0;
		bottom: calc(100% + 6px);
		width: max-content;
		max-width: 260px;
		padding: 6px 10px;
		border-radius: 8px;
		background: #1f1f1d;
		border: 1px solid var(--line);
		box-shadow: 0 8px 20px rgb(0 0 0 / 0.5);
		color: var(--text);
		font-size: 0.78rem;
		font-weight: 600;
		white-space: normal;
		text-align: left;
		pointer-events: none;
	}
	.group h4 {
		margin: 0 0 4px;
		font-size: 0.7rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: var(--muted);
	}
	.rows {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0 16px;
		font-size: 0.85rem;
	}
	.rows div {
		display: flex;
		justify-content: space-between;
		gap: 8px;
		padding: 3px 0;
		border-bottom: 1px solid color-mix(in srgb, var(--border) 70%, transparent);
	}
	.rows span {
		color: var(--muted);
	}
	.rows strong {
		flex: none;
		align-self: flex-start;
		display: inline-flex;
		align-items: baseline;
		gap: 4px;
		white-space: nowrap;
	}
	.rows strong .chk {
		align-self: center;
	}
	.rows .met strong {
		color: var(--ok);
	}
	.rows .missed strong {
		color: var(--ko);
	}
	.row-goal {
		font-size: 0.7rem;
		font-weight: 600;
		opacity: 0.8;
	}
	/* phones: no room for the target beside the value; the colour and the mark say it */
	@media (max-width: 640px) {
		.row-goal {
			display: none;
		}
	}
	details {
		border-top: 1px solid var(--border);
		padding-top: 8px;
	}
	summary {
		cursor: pointer;
		font-weight: 700;
		font-size: 0.9rem;
	}
	summary::marker {
		color: var(--muted);
	}
	.count {
		font-size: 0.72rem;
		font-weight: 600;
		color: var(--muted);
		background: var(--chip);
		border-radius: 4px;
		padding: 0 6px;
		margin-left: 4px;
		text-transform: none;
		letter-spacing: 0;
	}
	.sets {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding-top: 8px;
	}
	.sets li {
		padding: 2px 0 2px 10px;
		border-left: 2px solid var(--border);
	}
	.set-name {
		font-size: 0.88rem;
	}
	.tip-stats {
		list-style: none;
		margin: 10px 0 0;
		padding: 10px 0 0;
		border-top: 1px solid var(--border);
		display: grid;
		grid-template-columns: max-content 1fr max-content;
		gap: 3px 7px;
		font-size: 0.86rem;
	}
	.tip-stats li {
		display: contents;
	}
	.tip-stats b {
		text-align: right;
		font-variant-numeric: tabular-nums;
	}
	.tip-stats .gem {
		margin-left: 9px;
		vertical-align: 1px;
	}
	/* The Dracorune's box already sets the lines apart. */
	.rune + .tip-stats {
		border-top: none;
		padding-top: 0;
	}
	.tip-stats .made > * {
		color: var(--sand);
	}
	.tags {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 6px;
		padding-left: 5px;
	}
	.tags em {
		padding: 0 6px;
		border-radius: 999px;
		background: var(--chip);
		color: var(--muted);
		font-size: 0.7rem;
		font-style: normal;
		font-weight: 600;
		line-height: 1.5;
		white-space: nowrap;
	}
	.made .tags em {
		background: color-mix(in srgb, var(--sand) 18%, transparent);
		color: var(--sand);
	}
	.tip.pinned {
		pointer-events: auto;
		width: 300px;
		max-height: calc(100vh - 16px);
		overflow-y: auto;
		overscroll-behavior: contain;
	}
	.tip-close {
		margin-left: auto;
		align-self: flex-start;
		width: 30px;
		height: 30px;
		padding: 0;
		border-radius: 8px;
		font-size: 1.2rem;
		line-height: 1;
		flex: none;
	}
	/* Phones: the pinned card (item tools, "À la place") is a sheet along the bottom edge. */
	@media (max-width: 640px) {
		.tip.pinned {
			left: 0 !important;
			right: 0;
			top: auto !important;
			bottom: 0;
			width: auto;
			max-width: none;
			max-height: 75vh;
			padding: 14px 16px calc(14px + env(safe-area-inset-bottom));
			border-radius: 16px 16px 0 0;
			border-bottom: none;
			box-shadow: 0 -12px 32px rgb(0 0 0 / 0.6);
		}
	}
	.tip-hint {
		margin-top: 8px;
		font-size: 0.72rem;
		color: var(--muted);
	}
	.tools {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-top: 10px;
		padding-top: 10px;
		border-top: 1px solid var(--border);
	}
	.tools button {
		flex: 1;
		padding: 6px 10px;
		border: 1px solid var(--line);
		border-radius: 8px;
		background: var(--panel-2);
		color: var(--text);
		font-size: 0.8rem;
		font-weight: 600;
	}
	.tools button:hover {
		background: var(--chip);
	}
	.tools button.on {
		border-color: var(--accent);
		box-shadow: inset 0 0 0 1px var(--accent);
	}
	.tools .rerun {
		flex-basis: 100%;
		background: var(--accent);
		color: var(--accent-ink);
		border-color: var(--accent);
	}
	.tools .rerun:hover {
		background: #fffdf8;
	}
	.alts {
		margin-top: 10px;
	}
	.alts-title {
		font-size: 0.7rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--muted);
		margin-bottom: 4px;
	}
	.alts li {
		display: flex;
		align-items: center;
		gap: 7px;
		padding: 3px 0;
		font-size: 0.8rem;
	}
	.alts li.breaks {
		opacity: 0.6;
	}
	.alt-name {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.alt-delta {
		font-variant-numeric: tabular-nums;
		color: var(--muted);
		white-space: nowrap;
	}
	.alt-delta.up {
		color: var(--ok);
	}
	.alt-delta.down {
		color: var(--ko);
	}
	.alt-lock {
		width: 24px;
		height: 24px;
		padding: 0;
		border: 1px solid var(--line);
		border-radius: 6px;
		background: transparent;
		color: var(--muted);
		font-weight: 700;
	}
	.alt-lock:hover {
		color: var(--text);
		background: var(--chip);
	}
	.alts-note {
		margin-top: 4px;
		font-size: 0.7rem;
		color: var(--muted);
	}
	.tip-others {
		margin-top: 8px;
		padding-top: 7px;
		border-top: 1px solid var(--border);
		display: grid;
		gap: 3px;
		font-size: 0.78rem;
		color: var(--warn);
		/* passives come as several lines ("• ...") */
		white-space: pre-line;
	}
	.tip .warn {
		margin-top: 8px;
		font-size: 0.78rem;
	}
	.sets .item-stats {
		margin-top: 2px;
		font-size: 0.8rem;
	}

	@media (max-width: 1100px) {
		.layout {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	/* Phones: summary on top, then the two slot columns side by side. */
	@media (max-width: 640px) {
		/* two columns of slots side by side: names get two lines here */
		.cell:not(.bottom) .cap-name {
			display: -webkit-box;
			white-space: normal;
			-webkit-line-clamp: 2;
			line-clamp: 2;
			-webkit-box-orient: vertical;
		}
		.equip {
			padding: 12px;
		}
		.doll {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
			gap: 12px 10px;
		}
		.center {
			grid-column: 1 / -1;
			grid-row: 1;
		}
		.side {
			grid-template-rows: repeat(5, 54px);
			gap: 4px;
		}
		.slot {
			width: 50px;
			height: 50px;
		}
		.cell {
			gap: 8px;
		}
		.cap {
			font-size: 0.76rem;
		}
		.dofus-row {
			grid-template-columns: repeat(3, minmax(0, 1fr));
			gap: 10px 8px;
		}
	}
</style>
