<script lang="ts">
	import type { SolvedBuild } from '#lib/core/solve.ts';
	import { STAT_KEYS, type StatKey, type StatVec } from '#lib/core/stats.ts';
	import type { ItemVariant, SlotKind } from '#lib/core/types.ts';
	import { elementLabels, runeLabels, slotLabels, statLabels, t, tr } from '#lib/i18n/index.ts';
	import { STAT_GROUPS, TILE_STATS, statClass } from '#lib/statStyle.ts';
	import RuneMark from './RuneMark.svelte';
	import SlotIcon from './SlotIcon.svelte';

	let { build }: { build: SolvedBuild } = $props();

	const ev = $derived(build.evaluation);

	/**
	 * Equipment screen: slots where players expect them. Left column: hat, cape, (gap), weapon,
	 * shield, companion, pet/mount. Right column: amulet, rings, belt, boots. Dofus row below.
	 * `row` is the grid row (1–8) so the gap sits where it does in the game.
	 */
	type Cell = { slot: SlotKind | 'companion'; row: number; v?: ItemVariant };
	const LEFT: Array<[SlotKind | 'companion', number]> = [
		['hat', 1],
		['cape', 2],
		['weapon', 5],
		['shield', 6],
		['companion', 7],
		['pet', 8]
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

	/** The item shown in the detail card: hovered or tapped; the weapon (or first item) by default. */
	let picked = $state<string | null>(null);
	let detailEl: HTMLElement | undefined = $state();
	function pick(key: string, reveal: boolean) {
		picked = key;
		// On phones the detail card is below the slots: bring it into view on tap.
		if (reveal && window.matchMedia('(max-width: 640px)').matches) detailEl?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
	}
	const allItems = $derived(build.variants);
	const selected = $derived(
		allItems.find((v) => v.key === picked) ?? allItems.find((v) => v.item.slot === 'weapon') ?? allItems[0]
	);

	/** Every total: tiles for the main ones, then groups; anything left goes to "Divers". */
	const tiles = $derived(TILE_STATS.map((k) => [k, ev.total[k] ?? 0] as const));
	const groups = $derived.by(() => {
		const shown = new Set<StatKey>([...TILE_STATS, ...STAT_GROUPS.flatMap((g) => g.keys)]);
		const all = [...STAT_GROUPS, { label: 'Divers', keys: STAT_KEYS.filter((k) => !shown.has(k)) }];
		return all
			.map((g) => ({ label: g.label, rows: g.keys.filter((k) => (ev.total[k] ?? 0) !== 0).map((k) => [k, ev.total[k]!] as const) }))
			.filter((g) => g.rows.length);
	});

	function runeText(v: ItemVariant): string | null {
		if (!v.rune) return null;
		if (v.rune.rune === 'ebene') return t.ebeneDesc;
		return t.runeFromTo(runeLabels[v.rune.rune], elementLabels[v.rune.from!], elementLabels[v.rune.to!]);
	}

	function statList(s: StatVec): Array<[StatKey, number]> {
		return STAT_KEYS.filter((k) => (s[k] ?? 0) !== 0).map((k) => [k, s[k]!]);
	}

	const fmt = (n: number) => Math.round(n).toLocaleString('fr-FR');
	const fmtSigned = (n: number) => (n > 0 ? '+' : '') + fmt(n);
	const unmet = $derived(new Set(ev.unmetConditions));
	const slotName = (s: SlotKind | 'companion') => (s === 'companion' ? 'Compagnon' : slotLabels[s]);
</script>

{#snippet slotCell(c: Cell, side: 'left' | 'right' | 'bottom')}
	<li class="cell {side}" style:grid-row={side === 'bottom' ? undefined : c.row}>
		{#if c.v}
			{@const v = c.v}
			<button
				type="button"
				class="slot"
				class:on={selected?.key === v.key}
				class:unmet={unmet.has(v.item.id)}
				aria-label="{slotName(c.slot)} : {tr(v.item.name)}"
				onmouseenter={() => pick(v.key, false)}
				onfocus={() => pick(v.key, false)}
				onclick={() => pick(v.key, true)}
			>
				<SlotIcon slot={c.slot} size={side === 'bottom' ? 24 : 26} />
				{#if v.rune || v.exo}<span class="mark" title={v.rune ? 'Dracorune' : t.exoTag}></span>{/if}
			</button>
			<span class="cap">
				<span class="cap-name">{tr(v.item.name)}</span>
				{#if side !== 'bottom'}<span class="cap-lvl">{v.item.level}</span>{/if}
			</span>
		{:else}
			<span class="slot empty" title={slotName(c.slot)}><SlotIcon slot={c.slot} size={side === 'bottom' ? 24 : 26} /></span>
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
					<div class="hero">
						<span class="label">{single ? `${t.expected}${dmg.spells[0].casts > 1 ? ` × ${dmg.spells[0].casts}` : ''}` : t.comboTotal}</span>
						<strong class="big">{fmt(dmg.expected)}</strong>
						<div class="spells">
							{#each dmg.spells as d, i (i)}
								<div class="srow">
									<span class="sname">{tr(d.spell.name)}{#if d.casts > 1}<em> × {d.casts}</em>{/if}</span>
									<span class="savg">{fmt(d.result.expected * d.casts)}</span>
									<span class="sdetail">
										<span title={t.normalHit}>{fmt(d.result.normal.min)}–{fmt(d.result.normal.max)}</span>
										<span title={t.criticalHit} class="crit">{fmt(d.result.critical.min)}–{fmt(d.result.critical.max)}</span>
										<span title={t.critChance}>{Math.round(d.result.critChance * 100)} % crit.</span>
									</span>
								</div>
							{/each}
						</div>
					</div>
				{:else}
					<div class="hero plain"><RuneMark size={72} /></div>
				{/if}

				{#if ev.targets.length}
					<ul class="targets">
						{#each ev.targets as tg, i (i)}
							<li class:ok={tg.met} class:ko={!tg.met}>
								<span class="tname">{statLabels[tg.stat]} {tg.op === '>=' ? '≥' : tg.op === '<=' ? '≤' : '='} {tg.value}</span>
								<strong>{fmt(tg.actual)}</strong>
								{#if !tg.met}
									<small>{tg.actual < tg.value ? `${t.missing} ${fmt(tg.value - tg.actual)}` : `${fmt(tg.actual - tg.value)} ${t.excess}`}</small>
								{/if}
							</li>
						{/each}
					</ul>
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

		{#if selected}
			{@const v = selected}
			<div class="detail" class:unmet={unmet.has(v.item.id)} aria-live="polite" bind:this={detailEl}>
				<div class="detail-head">
					<span class="slot small"><SlotIcon slot={v.item.slot} size={22} /></span>
					<div>
						<div class="name">{tr(v.item.name)}</div>
						<div class="sub">{slotLabels[v.item.slot]} · niv. {v.item.level}</div>
					</div>
				</div>
				{#if runeText(v)}<div class="rune">{runeText(v)}</div>{/if}
				{#if v.exo}<div class="rune">{t.exoTag} : {fmtSigned(v.exo.value)} {statLabels[v.exo.stat]}</div>{/if}
				<div class="item-stats">
					{#each statList(v.stats) as [k, val] (k)}
						<span class={statClass(k)} class:neg={val < 0}><b>{fmtSigned(val)}</b> {statLabels[k]}</span>
					{/each}
				</div>
				{#if unmet.has(v.item.id)}
					<div class="warn">{t.conditionsUnmet} : {v.item.criteria}</div>
				{/if}
			</div>
		{/if}
	</section>

	<aside class="stats">
		<div class="keys">
			{#each tiles as [k, val] (k)}
				<div class="key" class:neg={val < 0}>
					<strong>{fmt(val)}</strong>
					<span>{statLabels[k]}</span>
				</div>
			{/each}
		</div>

		{#each groups as g (g.label)}
			<section class="group">
				<h4>{g.label}</h4>
				<div class="rows">
					{#each g.rows as [k, val] (k)}
						<div class:neg={val < 0}><span>{statLabels[k]}</span><strong>{fmt(val)}</strong></div>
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

<style>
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
		background:
			radial-gradient(60% 55% at 50% 38%, rgb(232 194 106 / 0.07), transparent 70%),
			linear-gradient(180deg, #19212b, #121820);
	}
	.doll {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(220px, 1.25fr) minmax(0, 1fr);
		gap: 0 14px;
	}
	.side {
		display: grid;
		grid-template-rows: repeat(8, 64px);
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
		color: #d5dde7;
		background: radial-gradient(circle at 50% 30%, #2c3a4b, #10161e 75%);
		border: 1px solid var(--line);
		box-shadow:
			inset 0 0 0 1px rgb(0 0 0 / 0.5),
			inset 0 -6px 12px rgb(0 0 0 / 0.35);
	}
	button.slot:hover {
		filter: none;
		border-color: var(--gold-dim);
	}
	.slot.on {
		border-color: var(--gold);
		box-shadow:
			inset 0 0 0 1px rgb(0 0 0 / 0.5),
			0 0 0 2px rgb(232 194 106 / 0.25);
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
	/* Dracorune or exo on the item: a small gold diamond in the corner. */
	.mark {
		position: absolute;
		top: 5px;
		right: 5px;
		width: 8px;
		height: 8px;
		background: var(--gold);
		transform: rotate(45deg);
		box-shadow: 0 0 6px rgb(232 194 106 / 0.7);
	}
	.cap {
		display: flex;
		flex-direction: column;
		min-width: 0;
		font-size: 0.82rem;
		line-height: 1.2;
	}
	.cap-name {
		font-weight: 700;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.cap-lvl {
		font-size: 0.72rem;
		color: var(--muted);
	}
	.cap-lvl::before {
		content: 'niv. ';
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
	}

	/* Damage summary in the middle, where the character stands in the game. */
	.hero {
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		padding: 16px 14px 10px;
		border-radius: 12px;
		background:
			radial-gradient(120% 90% at 50% 0%, rgb(232 194 106 / 0.14), transparent 70%),
			linear-gradient(180deg, #1e2733, #141a22);
		border: 1px solid color-mix(in srgb, var(--gold) 30%, var(--border));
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
		color: var(--gold);
		text-shadow: 0 0 28px rgb(232 194 106 / 0.4);
		margin: 6px 0 10px;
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
	.sname {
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
	.targets {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 6px;
	}
	.targets li {
		display: inline-flex;
		align-items: baseline;
		gap: 7px;
		padding: 3px 10px;
		border-radius: 999px;
		background: var(--panel-2);
		border: 1px solid color-mix(in srgb, currentColor 40%, transparent);
		font-size: 0.82rem;
	}
	.tname {
		color: var(--text);
	}
	.ok {
		color: var(--ok);
	}
	.ko {
		color: var(--ko);
	}

	/* Detail of the hovered / tapped item */
	.detail {
		margin-top: 14px;
		padding: 12px 14px 14px;
		border-radius: 12px;
		background: var(--panel-2);
		border: 1px solid var(--border);
		min-height: 120px;
	}
	.detail.unmet {
		border-color: var(--ko);
	}
	.detail-head {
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
	.rune {
		display: flex;
		align-items: baseline;
		gap: 6px;
		margin-top: 8px;
		font-size: 0.8rem;
		font-weight: 600;
		color: var(--muted);
	}
	.rune::before {
		content: '';
		flex: none;
		width: 7px;
		height: 7px;
		background: var(--gold);
		transform: translateY(-1px) rotate(45deg);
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
		background: linear-gradient(180deg, #19212b, #121820);
	}
	.keys {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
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
	.key strong {
		font-family: var(--display);
		font-size: 1.2rem;
		font-weight: 600;
	}
	.key span {
		font-size: 0.7rem;
		color: var(--muted);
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
			grid-template-rows: repeat(8, 54px);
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
