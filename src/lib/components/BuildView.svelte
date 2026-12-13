<script lang="ts">
	import type { SolvedBuild } from '#lib/core/solve.ts';
	import { STAT_KEYS, type StatKey, type StatVec } from '#lib/core/stats.ts';
	import type { ItemVariant, SlotKind } from '#lib/core/types.ts';
	import { elementLabels, runeLabels, slotLabels, statLabels, t, tr } from '#lib/i18n/index.ts';
	import { statClass } from '#lib/statStyle.ts';
	import SlotIcon from './SlotIcon.svelte';

	let { build }: { build: SolvedBuild } = $props();

	const ev = $derived(build.evaluation);

	/** Character-sheet layout: gear on both sides of the summary, Dofus and trophies below. */
	const LEFT: SlotKind[] = ['hat', 'amulet', 'ring', 'ring', 'belt'];
	const RIGHT: SlotKind[] = ['cape', 'weapon', 'shield', 'boots', 'pet'];

	function fill(slots: SlotKind[], pool: ItemVariant[]): Array<{ slot: SlotKind; v?: ItemVariant }> {
		return slots.map((slot) => {
			const i = pool.findIndex((v) => v.item.slot === slot);
			return { slot, v: i >= 0 ? pool.splice(i, 1)[0] : undefined };
		});
	}
	const layout = $derived.by(() => {
		const pool = [...build.variants].sort((a, b) => a.item.id - b.item.id);
		const left = fill(LEFT, pool);
		const right = fill(RIGHT, pool);
		return { left, right, rest: pool }; // rest: Dofus, trophies, anything else
	});

	/** The numbers people check first, shown as tiles. */
	const KEY: StatKey[] = ['ap', 'mp', 'range', 'summons', 'vitality', 'crit', 'power', 'strength', 'intelligence', 'chance', 'agility'];
	const keyStats = $derived(KEY.filter((k) => (ev.total[k] ?? 0) !== 0).map((k) => [k, ev.total[k]!] as const));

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
</script>

{#snippet item(slot: SlotKind, v: ItemVariant | undefined)}
	{#if v}
		<li class="item" class:unmet={unmet.has(v.item.id)} class:runed={!!v.rune || !!v.exo}>
			<div class="slot-box" title={slotLabels[slot]}><SlotIcon {slot} /></div>
			<div class="item-body">
				<div class="item-head">
					<span class="slot">{slotLabels[slot]}</span>
					<span class="lvl">{v.item.level}</span>
				</div>
				<div class="name">{tr(v.item.name)}</div>
				{#if runeText(v)}
					<div class="rune">{runeText(v)}</div>
				{/if}
				{#if v.exo}
					<div class="rune exo">{t.exoTag} : {fmtSigned(v.exo.value)} {statLabels[v.exo.stat]}</div>
				{/if}
				<div class="item-stats">
					{#each statList(v.stats) as [k, val] (k)}
						<span class={statClass(k)} class:neg={val < 0}><b>{fmtSigned(val)}</b> {statLabels[k]}</span>
					{/each}
				</div>
				{#if unmet.has(v.item.id)}
					<div class="warn">{t.conditionsUnmet} : {v.item.criteria}</div>
				{/if}
			</div>
		</li>
	{:else}
		<li class="item empty">
			<div class="slot-box"><SlotIcon {slot} /></div>
			<span class="slot">{slotLabels[slot]}</span>
		</li>
	{/if}
{/snippet}

<div class="sheet">
	<ul class="col left">
		{#each layout.left as e, i (i)}{@render item(e.slot, e.v)}{/each}
	</ul>

	<div class="core">
		{#if ev.damage}
			{@const dmg = ev.damage}
			{@const single = dmg.spells.length === 1}
			<section class="hero">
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
			</section>
		{/if}

		<section class="keys">
			{#each keyStats as [k, val] (k)}
				<div class="key" class:neg={val < 0}>
					<strong>{fmt(val)}</strong>
					<span class={statClass(k)}>{statLabels[k]}</span>
				</div>
			{/each}
		</section>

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

		{#if Object.keys(ev.allocation).length}
			<p class="alloc">
				<span class="muted">{t.allocation} {ev.pointsUsed}/{ev.pointsAvailable}</span>
				{#each statList(ev.allocation) as [k, val] (k)}
					<span class={statClass(k)}><b>{fmt(val)}</b> {statLabels[k]}</span>
				{/each}
			</p>
		{/if}
	</div>

	<ul class="col right">
		{#each layout.right as e, i (i)}{@render item(e.slot, e.v)}{/each}
	</ul>
</div>

{#if layout.rest.length}
	<ul class="dofus">
		{#each layout.rest as v (v.key)}{@render item(v.item.slot, v)}{/each}
	</ul>
{/if}

<div class="more">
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
	<details>
		<summary>{t.totals}</summary>
		<div class="totals">
			{#each statList(ev.total) as [k, val] (k)}
				<div class:neg={val < 0}><span class={statClass(k)}>{statLabels[k]}</span><strong>{fmt(val)}</strong></div>
			{/each}
		</div>
	</details>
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
	.sheet {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(300px, 1.15fr) minmax(0, 1fr);
		gap: 10px;
		align-items: start;
	}
	.col {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	/* Gear: dark cards with a glowing inventory slot on the left. */
	.item {
		display: grid;
		grid-template-columns: 46px minmax(0, 1fr);
		gap: 11px;
		align-items: start;
		padding: 10px 12px 11px 10px;
		background: linear-gradient(180deg, #1e2733, #171e28);
		border: 1px solid var(--border);
		border-radius: 12px;
	}
	.item-body {
		min-width: 0;
	}
	.slot-box {
		width: 46px;
		height: 46px;
		display: grid;
		place-items: center;
		border-radius: 10px;
		color: #cdd7e3;
		background: radial-gradient(circle at 50% 30%, #2c3a4b, #10161e 75%);
		border: 1px solid var(--line);
		box-shadow:
			inset 0 0 0 1px rgb(0 0 0 / 0.5),
			inset 0 -6px 12px rgb(0 0 0 / 0.35);
	}
	.item.runed {
		border-color: color-mix(in srgb, var(--rune) 45%, var(--border));
	}
	.item.runed .slot-box {
		color: #e4d6ff;
		border-color: var(--rune);
		box-shadow:
			inset 0 0 14px rgb(176 140 255 / 0.45),
			0 0 12px rgb(176 140 255 / 0.25);
	}
	.item.unmet {
		border-color: var(--ko);
		background: linear-gradient(180deg, color-mix(in srgb, var(--ko) 10%, #1e2733), #171e28);
	}
	.item.empty {
		align-items: center;
		padding: 8px 10px;
		background: transparent;
		border-style: dashed;
	}
	.item.empty .slot-box {
		opacity: 0.4;
	}
	.item-head {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 8px;
	}
	.slot {
		font-size: 0.68rem;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: var(--muted);
	}
	.lvl {
		font-size: 0.72rem;
		color: var(--muted);
	}
	.lvl::before {
		content: 'niv. ';
	}
	.name {
		font-family: var(--display);
		font-weight: 600;
		font-size: 1.02rem;
		line-height: 1.2;
		margin: 1px 0 2px;
	}
	.rune {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		margin: 3px 0 1px;
		padding: 2px 8px 2px 6px;
		font-size: 0.76rem;
		font-weight: 600;
		color: var(--rune);
		background: rgb(176 140 255 / 0.12);
		border: 1px solid rgb(176 140 255 / 0.3);
		border-radius: 4px;
	}
	.rune::before {
		content: '';
		width: 8px;
		height: 8px;
		background: currentColor;
		clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%);
	}
	.rune.exo {
		color: var(--el-water);
		background: color-mix(in srgb, var(--el-water) 12%, transparent);
		border-color: color-mix(in srgb, var(--el-water) 35%, transparent);
	}
	.item-stats {
		display: flex;
		flex-wrap: wrap;
		gap: 1px 10px;
		font-size: 0.8rem;
		margin-top: 5px;
	}
	.warn {
		color: var(--ko);
		font-size: 0.8rem;
		margin-top: 6px;
	}

	/* Centre column: score, key stats, constraints. */
	.core {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.hero {
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		padding: 18px 16px 12px;
		border-radius: 10px;
		background:
			radial-gradient(120% 90% at 50% 0%, rgb(232 194 106 / 0.16), transparent 70%),
			linear-gradient(180deg, #1e2733, #141a22);
		border: 1px solid color-mix(in srgb, var(--gold) 35%, var(--border));
		box-shadow: 0 0 30px rgb(232 194 106 / 0.06);
	}
	.label {
		font-size: 0.7rem;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: var(--muted);
	}
	.big {
		font-family: var(--display);
		font-size: 3.4rem;
		line-height: 1;
		font-weight: 600;
		color: var(--gold);
		text-shadow: 0 0 28px rgb(232 194 106 / 0.4);
		margin: 6px 0 12px;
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
		padding: 7px 2px;
		border-bottom: 1px solid var(--border);
		text-align: left;
	}
	.srow:last-child {
		border-bottom: none;
	}
	.sname {
		font-weight: 600;
		font-size: 0.9rem;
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
		gap: 12px;
		font-size: 0.75rem;
		color: var(--muted);
	}
	.sdetail .crit {
		color: var(--text);
	}

	.keys {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(84px, 1fr));
		gap: 6px;
	}
	.key {
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: 8px 4px;
		background: var(--panel-2);
		border-radius: 8px;
		border: 1px solid var(--border);
	}
	.key strong {
		font-family: var(--display);
		font-size: 1.2rem;
		font-weight: 600;
		color: var(--text);
	}
	.key span {
		font-size: 0.68rem;
		color: var(--muted);
		text-align: center;
	}
	.key span[class*='el-'] {
		color: inherit;
	}
	.key .el-earth { color: var(--el-earth); }
	.key .el-fire { color: var(--el-fire); }
	.key .el-water { color: var(--el-water); }
	.key .el-air { color: var(--el-air); }
	.key .el-key { color: var(--text); }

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
		padding: 4px 11px;
		border-radius: 999px;
		background: var(--panel-2);
		border: 1px solid color-mix(in srgb, currentColor 40%, transparent);
		font-size: 0.84rem;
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
	.alloc {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 2px 10px;
		margin: 0;
		font-size: 0.8rem;
	}

	.dofus {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
		gap: 8px;
		margin-top: 10px;
	}

	/* The slot name is the row itself: no need to repeat it on every Dofus. */
	.dofus .item:not(.empty) .slot {
		display: none;
	}
	.dofus .item-head {
		justify-content: flex-end;
	}
	.more {
		margin-top: 16px;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	details {
		border-top: 1px solid var(--border);
		padding-top: 8px;
	}
	summary {
		cursor: pointer;
		font-weight: 600;
		font-size: 0.92rem;
		padding: 2px 0 6px;
	}
	summary::marker {
		color: var(--muted);
	}
	.count {
		font-size: 0.72rem;
		font-weight: 500;
		color: var(--muted);
		background: var(--chip);
		border-radius: 4px;
		padding: 0 6px;
		margin-left: 4px;
	}
	.sets {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
		gap: 8px;
		padding-bottom: 8px;
	}
	.sets li {
		padding: 4px 12px 6px;
		border-left: 2px solid var(--border);
	}
	.set-name {
		font-size: 0.9rem;
	}
	.totals {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
		gap: 0 18px;
		font-size: 0.85rem;
		padding-bottom: 8px;
	}
	.totals div {
		display: flex;
		justify-content: space-between;
		gap: 8px;
		border-bottom: 1px solid color-mix(in srgb, var(--border) 60%, transparent);
		padding: 4px 0;
	}
	.totals div span:not([class*='el-']) {
		color: var(--muted);
	}

	/* Medium screens: summary on top, gear in two columns. */
	@media (max-width: 1100px) {
		.sheet {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		}
		.core {
			grid-column: 1 / -1;
			grid-row: 1;
		}
	}
	@media (max-width: 640px) {
		.sheet {
			grid-template-columns: minmax(0, 1fr);
		}
		.big {
			font-size: 2.8rem;
		}
	}
</style>
