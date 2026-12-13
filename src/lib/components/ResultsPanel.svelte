<script lang="ts">
	import type { SolveMsg, SolveResult, SolvedBuild } from '#lib/core/solve.ts';
	import type { SlotKind } from '#lib/core/types.ts';
	import { dofusbookMissing, dofusbookUrl } from '#lib/dofusbook.ts';
	import type { RollMode } from '#lib/core/types.ts';
import { elementLabels, fmtNum, runeLabels, slotLabels, solveMsgText, statLabels, t, tr } from '#lib/i18n/index.ts';
	import { runeValue } from '#lib/runeValue.ts';
	import type { ItemVariant } from '#lib/core/types.ts';
	import BuildView, { type ItemTools } from './BuildView.svelte';
	import CompareView from './CompareView.svelte';
	import type { RangeKind } from '#lib/core/damage.ts';
	import RuneMark from './RuneMark.svelte';
	import Hint from './Hint.svelte';

	let {
		result,
		solving,
		progress,
		elapsedMs,
		budgetS,
		stopped,
		error,
		onStop,
		noRune,
		onStopNoRune,
		onExport,
		level,
		rollMode,
		scrolls,
		range,
		tools
	}: {
		/** Final result, or the best build so far while solving. */
		result: SolveResult | null;
		solving: boolean;
		progress: SolveMsg | null;
		elapsedMs: number;
		budgetS: number;
		/** The user stopped the search early. */
		stopped: boolean;
		error: string;
		onStop: () => void;
		/** Same search without Dracorunes (running, or its best score). */
		noRune?: { running: boolean; score?: number } | null;
		onStopNoRune?: () => void;
		onExport: (buildIndex: number) => Promise<void>;
		/** Character level, for the DofusBook import. */
		level: number;
		rollMode: RollMode;
		/** Lock / exclude / swap tools on result items (see BuildView). */
		tools?: ItemTools;
		scrolls: boolean;
		range: RangeKind;
	} = $props();

	let active = $state(0);
	let comparing = $state(false);
	let exported = $state(false);
	const missing = $derived(result?.builds[active] ? dofusbookMissing(result.builds[active], rollMode) : []);
	let panel: HTMLElement | undefined = $state();

	// A new search starts on the first build, and on phones the panel is below the form.
	$effect(() => {
		if (solving) {
			active = 0;
			comparing = false;
			if (panel && window.matchMedia('(max-width: 900px)').matches) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
		}
	});
	$effect(() => {
		if (result && active >= result.builds.length) active = 0;
	});

	/** For each build after the first: the slots where it differs from Stuff 1 ("Bottes, Anneau"). */
	const slotsOf = (b: SolvedBuild) => {
		const m = new Map<SlotKind, string[]>();
		for (const v of b.variants) m.set(v.item.slot, [...(m.get(v.item.slot) ?? []), v.key]);
		return m;
	};
	const diffs = $derived.by(() => {
		const builds = result?.builds ?? [];
		if (builds.length < 2) return [];
		const first = slotsOf(builds[0]);
		return builds.map((b, i) => {
			if (i === 0) return undefined;
			const own = slotsOf(b);
			const slots = [...new Set([...first.keys(), ...own.keys()])].filter(
				(s) => (first.get(s) ?? []).sort().join() !== (own.get(s) ?? []).sort().join()
			);
			if (!slots.length) return { short: t.sameItems, full: t.sameItems };
			const names = slots.map((s) => (s === 'dofus' ? 'Dofus' : s === 'pet' ? slotLabels.pet.split(' / ')[0] : slotLabels[s]));
			return { short: names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(', '), full: names.join(', ') };
		});
	});

	/** Still improving near the end of the time budget: more time may find better. */
	const lateGain = $derived(!!result && result.info.timeLimited && result.info.lastImprovementMs > result.info.ms * 0.7);

	/** What the active build's Dracorunes are worth (each alone), and the gap to no Dracorune. */
	const runes = $derived.by(() => {
		const b = result?.builds[active];
		if (solving || !b || !tools || !b.variants.some((v) => v.rune)) return null;
		const value = runeValue(tools.data, tools.query, b);
		const best = Math.max(noRune?.score ?? -Infinity, value.stripped.valid ? value.stripped.score : -Infinity);
		const gap = Number.isFinite(best) && !noRune?.running ? { abs: b.score - best, pct: best > 0 ? (b.score - best) / best : 0, best } : null;
		return { ...value, gap };
	});
	const nf = (n: number) => fmtNum(Math.round(n));
	const runeTitle = (v: ItemVariant) =>
		!v.rune
			? ''
			: v.rune.rune === 'ebene'
				? runeLabels.ebene
				: t.runeFromTo(runeLabels[v.rune.rune], elementLabels[v.rune.from!], elementLabels[v.rune.to!]);

	const pct = $derived(Math.min(100, (elapsedMs / 1000 / Math.max(1, budgetS)) * 100));
	const fmtS = (ms: number) => `${Math.floor(ms / 1000)} s`;

	async function exportBuild() {
		await onExport(active);
		exported = true;
		setTimeout(() => (exported = false), 1500);
	}
</script>

<section class="panel results" bind:this={panel} aria-busy={solving}>
	<div class="top">
		<h2 class="window-title">{t.results}</h2>
		{#if result && !solving}
			<small class="muted info"
				>{t.searchTime(result.info.ms)}
				<Hint text={t.searchDetails(result.info.candidates, result.info.variants, result.info.solves)} align="end" /></small
			>
		{/if}
	</div>

	{#if solving}
		<div class="progress" role="status">
			<div class="bar" style:width="{pct}%"></div>
			<div class="progress-text">
				<span>{progress ? solveMsgText(progress) : t.solving}</span>
				<span class="muted">{fmtS(elapsedMs)} / {budgetS} s</span>
			</div>
		</div>
		{#if result}
			<div class="live">
				<span class="muted"><span class="pulse"></span>{t.liveBest}</span>
				<button type="button" onclick={onStop}>{t.stopKeep}</button>
			</div>
		{/if}
	{/if}

	{#if error}
		<div class="status bad">{error}</div>
	{:else if !result}
		{#if !solving}
			<div class="empty">
				<RuneMark size={56} />
				<p>{t.noResults}</p>
			</div>
		{/if}
	{:else}
		<!-- All constraints met: the ✓ on each target already says it, so no line for it. -->
		{#if !solving && (result.status !== 'optimal' || stopped || lateGain)}
			<div class="statuses">
				{#if result.status !== 'optimal'}
					<div class="status" class:warn={result.status === 'closest'} class:bad={result.status === 'infeasible' || result.status === 'error'}>
						{result.status === 'closest' ? t.statusClosest : (result.message ? solveMsgText(result.message) : t.statusInfeasible)}
					</div>
				{/if}
				{#if stopped}
					<div class="status warn">{t.stoppedEarly}</div>
				{:else if lateGain}
					<div class="status warn">{t.timeLimited}</div>
				{/if}
			</div>
		{/if}
		{#if result.builds.length > 1}
			<div class="tabs" role="tablist">
				{#each result.builds as b, i (i)}
					<button type="button" role="tab" aria-selected={!comparing && i === active} class:active={!comparing && i === active} onclick={() => ((active = i), (comparing = false))}>
						<span>{t.build} {i + 1}</span>
						<strong>{fmtNum(Math.round(b.score))}</strong>
						{#if diffs[i]}<small class="diff" title="{t.differsBy}{t.sep}{diffs[i]?.full}">{diffs[i]?.short}</small>{/if}
					</button>
				{/each}
				{#if !solving}
					<button type="button" role="tab" aria-selected={comparing} class:active={comparing} class="cmp-tab" onclick={() => (comparing = true)}>
						<span>{t.compare}</span>
					</button>
				{/if}
			</div>
		{/if}
		{#if comparing && !solving && result.builds.length > 1}
			<CompareView builds={result.builds} {range} onPick={(i) => ((active = i), (comparing = false))} />
		{:else if result.builds[active]}
			{#if !solving}
				<div class="export">
					<a class="btn" href={dofusbookUrl(result.builds[active], level, rollMode, scrolls)} target="_blank" rel="noopener noreferrer"
						>{t.openDofusbook} ↗</a
					>
					<button type="button" onclick={exportBuild}>{exported ? t.exportCopied : t.exportDofusbook}</button>
					<Hint text={t.hintExport} align="start" />
				</div>
				{#if runes}
					<div class="runes">
						<span class="rlabel">{t.runesTitle}</span>
						{#if runes.gap && runes.gap.abs <= 0}
							<span class="warn-text">{t.runesNoGain(nf(runes.gap.best))}</span>
						{:else if runes.gap}
							<strong class:pos={runes.gap.abs > 0}>{runes.gap.abs >= 0 ? '+' : '−'}{nf(Math.abs(runes.gap.abs))}</strong>
							<span class="muted"
								>({runes.gap.abs >= 0 ? '+' : '−'}{t.pct(fmtNum(Math.abs(runes.gap.pct * 100), { maximumFractionDigits: 1 }))}) {t.runesVs(nf(runes.gap.best))}</span
							>
						{:else if noRune?.running}
							<span class="muted">{t.runesComputing}</span>
							<button type="button" class="link" onclick={onStopNoRune}>{t.runesSkip}</button>
						{/if}
						<ul>
							{#each runes.runes as r (r.variant.key)}
								<li title="{tr(r.variant.item.name)}, {runeTitle(r.variant)}{r.needed ? `, ${t.runeNeeded}` : ''}">
									<span>{tr(r.variant.item.name)}</span>
									<b>{r.gain >= 0 ? '+' : '−'}{nf(Math.abs(r.gain))}</b>{#if r.needed}<em>⚠</em>{/if}
								</li>
							{/each}
						</ul>
						<Hint text={t.runesHint} align="end" />
					</div>
				{/if}
				{#if missing.length}<p class="help warn-text">{t.exportMissing(missing.map((k) => statLabels[k]).join(', '))}</p>{/if}
			{/if}
			<div class:dim={solving}>
				<BuildView build={result.builds[active]} {range} tools={solving ? undefined : tools} />
			</div>
		{/if}
	{/if}
</section>

<style>
	/* Title row, like the settings windows. */
	.top {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 12px;
		flex-wrap: wrap;
		margin: -3px 0 14px;
		padding-bottom: 10px;
		border-bottom: 1px solid var(--border);
	}
	h2 {
		margin: 0;
		font-size: 1.2rem;
	}
	.info {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		font-size: 0.75rem;
	}
	.progress {
		position: relative;
		overflow: hidden;
		border-radius: 8px;
		background: var(--panel-2);
		border: 1px solid var(--border);
		margin-bottom: 10px;
	}
	.bar {
		position: absolute;
		inset: auto auto 0 0;
		height: 3px;
		background: var(--accent);
		transition: width 0.4s linear;
	}
	.progress-text {
		position: relative;
		display: flex;
		justify-content: space-between;
		gap: 12px;
		padding: 10px 12px 12px;
	}
	.live {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 12px;
		margin-bottom: 14px;
		font-size: 0.88rem;
	}
	.pulse {
		display: inline-block;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--accent);
		margin-right: 8px;
		animation: pulse 1.2s ease-in-out infinite;
	}
	@keyframes pulse {
		50% {
			opacity: 0.25;
		}
	}
	/* Provisional build while searching: dim the build, not its (fixed) item tooltip. */
	.dim :global(.layout) {
		opacity: 0.8;
	}
	.empty {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 10px;
		padding: 48px 16px;
		color: var(--muted);
		text-align: center;
	}
	.empty :global(svg) {
		opacity: 0.35;
		filter: grayscale(0.4);
	}
	.empty p {
		margin: 0;
	}
	.statuses {
		display: flex;
		flex-direction: column;
		gap: 6px;
		margin-bottom: 12px;
	}
	/* Status: a plain line; only the small icon carries the meaning. */
	.status {
		display: flex;
		align-items: baseline;
		gap: 8px;
		font-size: 0.88rem;
		color: var(--text);
	}
	.status::before {
		font-weight: 800;
		width: 1em;
		text-align: center;
	}
	.status.warn::before {
		content: '!';
		color: var(--warn);
	}
	.status.bad::before {
		content: '✗';
		color: var(--ko);
	}
	/* Build picker: plain text, the chosen one in full white. */
	.tabs .cmp-tab {
		margin-left: auto;
	}
	.tabs {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 22px;
		margin: 2px 0 14px;
		padding-bottom: 10px;
		border-bottom: 1px solid var(--border);
	}
	.tabs button {
		display: flex;
		align-items: baseline;
		gap: 8px;
		border: none;
		background: transparent;
		color: var(--muted);
		padding: 2px 0;
		font-size: 0.9rem;
	}
	.tabs button:hover {
		background: transparent;
		color: var(--text);
	}
	.tabs strong {
		font-weight: 700;
	}
	.tabs .diff {
		color: var(--muted);
		font-size: 0.75rem;
		white-space: nowrap;
	}
	.tabs button.active {
		color: var(--text);
	}
	.tabs button.active span {
		text-decoration: underline;
		text-underline-offset: 4px;
		text-decoration-color: var(--line);
	}
	.runes {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 10px;
		margin: 0 0 10px;
		font-size: 0.85rem;
	}
	.runes .rlabel {
		color: var(--muted);
	}
	.runes strong.pos {
		color: var(--ok);
	}
	.runes ul {
		display: contents;
		list-style: none;
	}
	.runes li {
		display: inline-flex;
		gap: 6px;
		align-items: baseline;
		padding: 2px 8px;
		border: 1px solid var(--border);
		border-radius: 999px;
		font-size: 0.78rem;
		color: var(--muted);
	}
	.runes li b {
		color: var(--text);
		font-weight: 600;
	}
	.runes li em {
		font-style: normal;
		color: var(--warn);
	}
	.runes .link {
		border: none;
		background: transparent;
		padding: 0;
		text-decoration: underline;
		color: var(--muted);
		font-size: 0.8rem;
	}
	.export {
		display: flex;
		gap: 8px;
		align-items: center;
		flex-wrap: wrap;
		margin: 0 0 8px;
	}

	.help {
		margin: 0 0 8px;
		font-size: 0.82rem;
		color: var(--muted);
		border-left: 2px solid var(--border);
		padding: 2px 0 2px 10px;
	}
	.warn-text {
		color: var(--warn);
	}
</style>
