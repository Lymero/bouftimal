<script lang="ts">
	import type { SolvedBuild } from '#lib/core/solve.ts';
	import { STAT_KEYS, type StatKey, type StatVec } from '#lib/core/stats.ts';
	import { SLOT_KINDS, type ItemVariant } from '#lib/core/types.ts';
	import { elementLabels, runeLabels, slotLabels, statLabels, t, tr } from '#lib/i18n/index.ts';
	import { statClass } from '#lib/statStyle.ts';

	let { build }: { build: SolvedBuild } = $props();

	const ev = $derived(build.evaluation);
	const sorted = $derived(
		[...build.variants].sort(
			(a, b) => SLOT_KINDS.indexOf(a.item.slot) - SLOT_KINDS.indexOf(b.item.slot) || a.item.id - b.item.id
		)
	);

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

<div class="build">
	{#if ev.damage}
		{@const dmg = ev.damage}
		{@const single = dmg.spells.length === 1}
		<section class="hero">
			<div class="big">
				<span class="label">{single ? `${t.expected}${dmg.spells[0].casts > 1 ? ` × ${dmg.spells[0].casts}` : ''}` : t.comboTotal}</span>
				<strong>{fmt(dmg.expected)}</strong>
				<span class="label">{t.damage}</span>
			</div>
			<div class="spells" role="table">
				<div class="srow shead" role="row">
					<span role="columnheader"></span>
					<span role="columnheader">{t.normalHit}</span>
					<span role="columnheader">{t.criticalHit}</span>
					<span role="columnheader">Crit.</span>
					<span role="columnheader">{t.expected}</span>
				</div>
				{#each dmg.spells as d, i (i)}
					<div class="srow" role="row">
						<span class="sname" role="cell">{tr(d.spell.name)}{#if d.casts > 1}<em> × {d.casts}</em>{/if}</span>
						<span role="cell" data-l="Normal">{fmt(d.result.normal.min)}–{fmt(d.result.normal.max)}</span>
						<span role="cell" data-l="Critique">{fmt(d.result.critical.min)}–{fmt(d.result.critical.max)}</span>
						<span role="cell" data-l="Crit.">{Math.round(d.result.critChance * 100)} %</span>
						<span role="cell" data-l="Moy." class="avg">{fmt(d.result.expected * d.casts)}</span>
					</div>
				{/each}
			</div>
		</section>
	{/if}

	{#if ev.targets.length}
		<section>
			<h3>{t.targets}</h3>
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
		</section>
	{/if}

	<section>
		<h3>{t.items}</h3>
		<ul class="items">
			{#each sorted as v, i (v.key + i)}
				<li class:unmet={unmet.has(v.item.id)} class:runed={!!v.rune || !!v.exo}>
					<div class="item-head">
						<span class="slot">{slotLabels[v.item.slot]}</span>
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
				</li>
			{/each}
		</ul>
	</section>

	{#if ev.setCounts.length}
		<section>
			<h3>{t.sets}</h3>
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
		</section>
	{/if}

	{#if Object.keys(ev.allocation).length}
		<section>
			<h3>{t.allocation} <span class="h-count">{ev.pointsUsed}/{ev.pointsAvailable}</span></h3>
			<div class="alloc">
				{#each statList(ev.allocation) as [k, val] (k)}
					<span class={statClass(k)}><b>{fmt(val)}</b> {statLabels[k]}</span>
				{/each}
			</div>
		</section>
	{/if}

	<section>
		<h3>{t.totals}</h3>
		<div class="totals">
			{#each statList(ev.total) as [k, val] (k)}
				<div class:neg={val < 0}><span class={statClass(k)}>{statLabels[k]}</span><strong>{fmt(val)}</strong></div>
			{/each}
		</div>
	</section>
</div>

<style>
	.build section {
		margin-bottom: 1.4rem;
	}
	h3 {
		display: flex;
		align-items: center;
		gap: 10px;
		font-family: var(--display);
		font-weight: 600;
		font-size: 1rem;
		color: var(--text);
		margin: 0 0 0.6rem;
	}
	h3::after {
		content: '';
		flex: 1;
		height: 1px;
		background: linear-gradient(90deg, var(--border), transparent);
	}
	.h-count {
		font-family: var(--body);
		font-size: 0.8rem;
		color: var(--muted);
		font-weight: 400;
	}
	b {
		font-weight: 700;
	}
	ul {
		list-style: none;
		padding: 0;
		margin: 0;
	}

	/* Damage: one big number, then the detail per spell. */
	.hero {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: 18px;
		align-items: center;
		padding: 16px 18px;
		background:
			linear-gradient(120deg, rgb(245 165 36 / 0.12), transparent 55%),
			var(--panel-2);
		border: 1px solid color-mix(in srgb, var(--accent) 30%, var(--border));
		border-radius: 12px;
	}
	.big {
		display: flex;
		flex-direction: column;
		padding-right: 18px;
		border-right: 1px solid var(--border);
	}
	.big strong {
		font-family: var(--display);
		font-size: 2.8rem;
		line-height: 1;
		font-weight: 700;
		color: var(--accent);
		letter-spacing: -0.02em;
		margin: 4px 0;
	}
	.label {
		font-size: 0.72rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	.spells {
		display: flex;
		flex-direction: column;
		font-size: 0.9rem;
	}
	.srow {
		display: grid;
		grid-template-columns: minmax(0, 1.5fr) 1fr 1fr 0.6fr 0.8fr;
		gap: 8px;
		padding: 5px 0;
		border-bottom: 1px solid var(--border);
		align-items: baseline;
	}
	.srow:last-child {
		border-bottom: none;
	}
	.srow > span:not(.sname) {
		text-align: right;
		white-space: nowrap;
	}
	.shead {
		font-size: 0.7rem;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--muted);
		padding-top: 0;
	}
	.sname {
		font-weight: 700;
	}
	.sname em {
		color: var(--muted);
		font-style: normal;
		font-weight: 400;
	}
	.avg {
		font-weight: 700;
		color: var(--accent);
	}

	/* Constraints: pills. */
	.targets {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.targets li {
		display: inline-flex;
		align-items: baseline;
		gap: 8px;
		padding: 5px 12px;
		border-radius: 999px;
		background: var(--panel-2);
		border: 1px solid color-mix(in srgb, currentColor 40%, transparent);
		font-size: 0.88rem;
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

	/* Items: cards. */
	.items {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
		gap: 8px;
	}
	.items li {
		position: relative;
		padding: 10px 12px 12px;
		background: var(--panel-2);
		border: 1px solid var(--border);
		border-radius: 10px;
	}
	.items li.runed {
		border-color: color-mix(in srgb, var(--accent) 45%, var(--border));
	}
	.items li.unmet {
		border-color: var(--ko);
		background: color-mix(in srgb, var(--ko) 8%, var(--panel-2));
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
		font-weight: 650;
		font-size: 1.05rem;
		margin: 1px 0 2px;
	}
	.rune {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		margin: 4px 0 2px;
		padding: 2px 8px 2px 6px;
		font-size: 0.78rem;
		font-weight: 700;
		color: var(--accent);
		background: color-mix(in srgb, var(--accent) 12%, transparent);
		border-radius: 4px;
	}
	.rune::before {
		content: '';
		width: 9px;
		height: 9px;
		background: var(--accent);
		clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%);
	}
	.rune.exo {
		color: var(--el-water);
		background: color-mix(in srgb, var(--el-water) 12%, transparent);
	}
	.rune.exo::before {
		background: var(--el-water);
	}
	.item-stats {
		display: flex;
		flex-wrap: wrap;
		gap: 2px 12px;
		font-size: 0.82rem;
		margin-top: 6px;
		color: var(--text);
	}
	.warn {
		color: var(--ko);
		font-size: 0.8rem;
		margin-top: 6px;
	}

	.sets {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
		gap: 8px;
	}
	.sets li {
		padding: 8px 12px 10px;
		border-left: 2px solid var(--border);
	}
	.set-name {
		font-size: 0.92rem;
	}
	.count {
		font-size: 0.75rem;
		color: var(--accent);
		background: color-mix(in srgb, var(--accent) 12%, transparent);
		border-radius: 4px;
		padding: 0 6px;
		margin-left: 4px;
	}
	.alloc {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		font-size: 0.88rem;
	}
	.alloc span {
		background: var(--panel-2);
		border-radius: 6px;
		padding: 4px 10px;
	}

	.totals {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
		gap: 0 18px;
		font-size: 0.86rem;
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

	@media (max-width: 640px) {
		.hero {
			grid-template-columns: minmax(0, 1fr);
			gap: 12px;
		}
		.big {
			border-right: none;
			padding-right: 0;
			border-bottom: 1px solid var(--border);
			padding-bottom: 12px;
		}
		.shead {
			display: none;
		}
		.srow {
			grid-template-columns: repeat(4, minmax(0, 1fr));
			gap: 2px 8px;
			padding: 8px 0;
		}
		.sname {
			grid-column: 1 / -1;
		}
		.srow > span:not(.sname) {
			text-align: left;
			display: flex;
			flex-direction: column;
			font-size: 0.85rem;
		}
		.srow > span[data-l]::before {
			content: attr(data-l);
			font-size: 0.62rem;
			text-transform: uppercase;
			letter-spacing: 0.04em;
			color: var(--muted);
			font-weight: 400;
			white-space: normal;
		}
		.items,
		.sets {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
