<script lang="ts">
	import type { SolveResult } from '#lib/core/solve.ts';
	import { dofusbookMissing, dofusbookUrl } from '#lib/dofusbook.ts';
	import type { RollMode } from '#lib/core/types.ts';
	import { statLabels, t } from '#lib/i18n/index.ts';
	import BuildView from './BuildView.svelte';
	import RuneMark from './RuneMark.svelte';

	let {
		result,
		solving,
		progress,
		elapsedMs,
		budgetS,
		stopped,
		error,
		onStop,
		onExport,
		level,
		rollMode,
		scrolls
	}: {
		/** Final result, or the best build so far while solving. */
		result: SolveResult | null;
		solving: boolean;
		progress: string;
		elapsedMs: number;
		budgetS: number;
		/** The user stopped the search early. */
		stopped: boolean;
		error: string;
		onStop: () => void;
		onExport: (buildIndex: number) => Promise<void>;
		/** Character level, for the DofusBook import. */
		level: number;
		rollMode: RollMode;
		scrolls: boolean;
	} = $props();

	let active = $state(0);
	let exported = $state(false);
	let showHelp = $state(false);
	const missing = $derived(result?.builds[active] ? dofusbookMissing(result.builds[active], rollMode) : []);
	let panel: HTMLElement | undefined = $state();

	// A new search starts on the first build, and on phones the panel is below the form.
	$effect(() => {
		if (solving) {
			active = 0;
			if (panel && window.matchMedia('(max-width: 900px)').matches) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
		}
	});
	$effect(() => {
		if (result && active >= result.builds.length) active = 0;
	});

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
		<h2>{t.results}</h2>
		{#if result && !solving}
			<small class="muted info">{t.info(result.info.candidates, result.info.variants, result.info.solves, result.info.ms)}</small>
		{/if}
	</div>

	{#if solving}
		<div class="progress" role="status">
			<div class="bar" style:width="{pct}%"></div>
			<div class="progress-text">
				<span>{progress || t.solving}</span>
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
		{#if !solving}
			<div class="statuses">
				<div class="status" class:ok={result.status === 'optimal'} class:warn={result.status === 'closest'} class:bad={result.status === 'infeasible' || result.status === 'error'}>
					{result.status === 'optimal' ? t.statusOptimal : result.status === 'closest' ? t.statusClosest : (result.message ?? t.statusInfeasible)}
				</div>
				{#if stopped}
					<div class="status warn">{t.stoppedEarly}</div>
				{:else if result.info.timeLimited}
					<div class="status warn">{t.timeLimited}</div>
				{/if}
			</div>
		{/if}
		{#if result.builds.length > 1}
			<div class="tabs" role="tablist">
				{#each result.builds as b, i (i)}
					<button type="button" role="tab" aria-selected={i === active} class:active={i === active} onclick={() => (active = i)}>
						<span>{t.build} {i + 1}</span>
						<strong>{Math.round(b.score).toLocaleString('fr-FR')}</strong>
					</button>
				{/each}
			</div>
		{/if}
		{#if result.builds[active]}
			{#if !solving}
				<div class="export">
					<a class="btn-primary" href={dofusbookUrl(result.builds[active], level, rollMode, scrolls)} target="_blank" rel="noopener noreferrer"
						>{t.openDofusbook} ↗</a
					>
					<button type="button" onclick={exportBuild}>{exported ? t.exportCopied : t.exportDofusbook}</button>
					<button type="button" class="help-btn" class:on={showHelp} aria-expanded={showHelp} aria-label="Aide" onclick={() => (showHelp = !showHelp)}>?</button>
				</div>
				{#if showHelp}<p class="help">{t.exportHelp}</p>{/if}
				{#if missing.length}<p class="help warn-text">{t.exportMissing(missing.map((k) => statLabels[k]).join(', '))}</p>{/if}
			{/if}
			<div class:dim={solving}>
				<BuildView build={result.builds[active]} />
			</div>
		{/if}
	{/if}
</section>

<style>
	.results {
		padding-top: 0;
		overflow: hidden;
	}
	/* Title strip, like the settings windows. */
	.top {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 12px;
		flex-wrap: wrap;
		margin: 0 -18px 14px;
		padding: 9px 18px;
		background: linear-gradient(180deg, #45382a, #342a1e);
		border-bottom: 1px solid var(--frame);
		box-shadow:
			inset 0 1px 0 rgb(255 235 190 / 0.14),
			0 1px 0 var(--bevel);
	}
	h2 {
		margin: 0;
		font-family: var(--display);
		font-weight: 600;
		font-size: 1.2rem;
		letter-spacing: 0.02em;
		text-shadow: 0 1px 0 var(--frame);
	}
	.info {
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
		box-shadow: 0 0 12px var(--accent);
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
	.dim {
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
	.status {
		display: flex;
		align-items: baseline;
		gap: 8px;
		padding: 7px 12px;
		border-radius: 6px;
		font-size: 0.9rem;
		border-left: 3px solid currentColor;
		background: var(--panel-2);
	}
	.status::before {
		font-weight: 800;
	}
	.status.ok {
		color: var(--ok);
	}
	.status.ok::before {
		content: '✓';
	}
	.status.warn {
		color: var(--warn);
	}
	.status.warn::before {
		content: '!';
	}
	.status.bad {
		color: var(--ko);
	}
	.status.bad::before {
		content: '✗';
	}
	.tabs {
		display: flex;
		gap: 4px;
		margin: 4px 0 14px;
		padding: 3px;
		background: var(--panel-2);
		border: 1px solid var(--border);
		border-radius: 10px;
		overflow-x: auto;
	}
	.tabs button {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0;
		border: none;
		background: transparent;
		box-shadow: none;
		color: var(--muted);
		border-radius: 7px;
		padding: 5px 12px;
		font-size: 0.78rem;
		min-width: 80px;
	}
	.tabs strong {
		font-size: 1rem;
		font-weight: 600;
	}
	.tabs button.active {
		background: var(--chip);
		color: var(--text);
		box-shadow: inset 0 -2px 0 var(--accent);
	}
	.export {
		display: flex;
		gap: 8px;
		align-items: center;
		flex-wrap: wrap;
		margin: 0 0 8px;
	}
	.export .btn-primary {
		padding: 8px 18px;
	}
	.help-btn {
		width: 28px;
		height: 28px;
		padding: 0;
		border-radius: 50%;
		font-size: 0.8rem;
		font-weight: 700;
		color: var(--muted);
		background: transparent;
	}
	.help-btn.on {
		color: var(--accent-ink);
		background: var(--accent);
		border-color: var(--frame);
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
