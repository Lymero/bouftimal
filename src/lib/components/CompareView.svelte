<script lang="ts">
	import { shownTotal } from '#lib/core/evaluate.ts';
	import type { SolvedBuild } from '#lib/core/solve.ts';
	import { STAT_KEYS, type StatKey } from '#lib/core/stats.ts';
	import { SLOT_KINDS, type ItemVariant, type SlotKind } from '#lib/core/types.ts';
	import { fmtNum, slotLabels, statLabels, t, tr } from '#lib/i18n/index.ts';
	import { statClass } from '#lib/statStyle.ts';
	import ItemImg from './ItemImg.svelte';
	import type { RangeKind } from '#lib/core/damage.ts';
	import { relevantStats } from '#lib/statImpact.ts';

	let { builds, range, onPick }: { builds: SolvedBuild[]; range: RangeKind; onPick: (i: number) => void } = $props();

	/** Stats the search cares about come first, the rest after, dimmed. */
	const relevant = $derived(relevantStats(builds[0].evaluation, range));

	const fmt = (n: number) => fmtNum(Math.round(n));

	/** Per slot, the items each build wears there; only slots where the builds differ. */
	const itemRows = $derived.by(() => {
		const rows: Array<{ slot: SlotKind; cols: ItemVariant[][] }> = [];
		for (const slot of SLOT_KINDS) {
			const cols = builds.map((b) => b.variants.filter((v) => v.item.slot === slot).sort((a, c) => a.item.id - c.item.id));
			const sig = (vs: ItemVariant[]) => vs.map((v) => v.key).join(',');
			if (cols.some((c) => sig(c) !== sig(cols[0]))) {
				// Drop the items every build shares, so only the swaps are left.
				const shared = cols[0].filter((v) => cols.every((c) => c.some((x) => x.key === v.key)));
				rows.push({ slot, cols: cols.map((c) => c.filter((v) => !shared.some((s) => s.key === v.key))) });
			}
		}
		return rows;
	});

	/** Totals that differ between builds, with the best value of each row. */
	const statRows = $derived.by(() => {
		const rows: Array<{ k: StatKey; vals: number[]; best: number }> = [];
		for (const k of STAT_KEYS) {
			const vals = builds.map((b) => shownTotal(b.evaluation, k));
			if (vals.some((v) => v !== vals[0])) rows.push({ k, vals, best: Math.max(...vals) });
		}
		return [...rows.filter((r) => relevant.has(r.k)), ...rows.filter((r) => !relevant.has(r.k))];
	});
	const damages = $derived(builds.map((b) => b.evaluation.damage?.expected));
</script>

<div class="cmp" style:--n={builds.length}>
	<div class="row head">
		<span></span>
		{#each builds as b, i (i)}
			<button type="button" class="col-head" onclick={() => onPick(i)}>
				<span class="muted">{t.build} {i + 1}</span>
				<strong>{fmt(damages[i] ?? b.score)}</strong>
			</button>
		{/each}
	</div>

	<h4>{t.compareItems}</h4>
	{#if itemRows.length}
		{#each itemRows as r (r.slot)}
			<div class="row">
				<span class="label">{slotLabels[r.slot]}</span>
				{#each r.cols as col, i (i)}
					<div class="items">
						{#each col as v (v.key)}
							<span class="it">
								<span class="pic"><ItemImg iconId={v.item.iconId} slot={v.item.slot} size={26} /></span>{tr(v.item.name)}
							</span>
						{:else}
							<span class="muted">—</span>
						{/each}
					</div>
				{/each}
			</div>
		{/each}
	{:else}
		<p class="muted">{t.compareSame}</p>
	{/if}

	{#if statRows.length}
		<h4>{t.compareStats}</h4>
		{#each statRows as r (r.k)}
			<div class="row stat" class:hot={relevant.has(r.k)} class:dim={relevant.size > 0 && !relevant.has(r.k)}>
				<span class="label {statClass(r.k)}">{statLabels[r.k]}</span>
				{#each r.vals as v, i (i)}
					<span class="num" class:best={v === r.best} class:neg={v < 0}>{fmt(v)}</span>
				{/each}
			</div>
		{/each}
	{/if}
</div>

<style>
	.cmp {
		padding: 14px 16px;
		border-radius: 14px;
		border: 1px solid var(--border);
		background: var(--panel-2);
		overflow-x: auto;
	}
	.row {
		display: grid;
		grid-template-columns: minmax(110px, 0.7fr) repeat(var(--n), minmax(150px, 1fr));
		gap: 12px;
		align-items: center;
		padding: 6px 0;
		border-bottom: 1px solid color-mix(in srgb, var(--border) 70%, transparent);
		font-size: 0.86rem;
	}
	.row.stat {
		padding: 3px 0;
	}
	.head {
		border-bottom: 1px solid var(--line);
		padding-bottom: 10px;
	}
	.col-head {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0;
		padding: 4px 8px;
		background: transparent;
		border: 1px solid transparent;
		text-align: left;
	}
	.col-head:hover {
		border-color: var(--line);
	}
	.col-head strong {
		font-family: var(--display);
		font-size: 1.3rem;
		font-weight: 600;
	}
	.col-head span {
		font-size: 0.75rem;
	}
	h4 {
		margin: 14px 0 2px;
		font-size: 0.7rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: var(--muted);
	}
	.label {
		color: var(--muted);
	}
	.items {
		display: flex;
		flex-direction: column;
		gap: 4px;
		min-width: 0;
	}
	.it {
		display: flex;
		align-items: center;
		gap: 8px;
		font-weight: 600;
		min-width: 0;
	}
	.pic {
		flex: none;
		width: 32px;
		height: 32px;
		display: grid;
		place-items: center;
		border-radius: 8px;
		border: 1px solid var(--line);
		background: radial-gradient(circle at 50% 30%, #2b2b29, #121211 75%);
	}
	.pic :global(img) {
		width: 80%;
		height: 80%;
	}
	.hot .label {
		color: var(--text);
		font-weight: 700;
	}
	.dim {
		opacity: 0.5;
	}
	.num {
		padding-left: 8px;
		color: var(--muted);
	}
	.num.best {
		color: var(--text);
		font-weight: 700;
	}
	.num.neg {
		color: var(--ko);
	}
	p {
		margin: 6px 0;
		font-size: 0.85rem;
	}
	/* Phones: every build fits across, no sideways scroll: pictures over the names, smaller text. */
	@media (max-width: 640px) {
		.cmp {
			padding: 12px 10px;
		}
		.row {
			grid-template-columns: minmax(64px, 0.8fr) repeat(var(--n), minmax(0, 1fr));
			gap: 6px;
			font-size: 0.78rem;
		}
		.col-head {
			padding: 2px 0;
		}
		.col-head strong {
			font-size: 1.05rem;
		}
		.it {
			flex-direction: column;
			align-items: flex-start;
			gap: 3px;
			font-size: 0.72rem;
			line-height: 1.2;
		}
		.label {
			overflow-wrap: anywhere;
		}
		.num {
			padding-left: 0;
		}
	}
</style>
