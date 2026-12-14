<script lang="ts">
	import type { SolveMsg, SolveResult, SolvedBuild } from '#lib/core/solve.ts';
	import type { SlotKind } from '#lib/core/types.ts';
	import { dofusbookMissing, dofusbookUrl } from '#lib/dofusbook.ts';
	import type { RollMode } from '#lib/core/types.ts';
	import { fmtNum, slotLabels, solveMsgText, statLabels, t } from '#lib/i18n/index.ts';
	import { runeValue } from '#lib/runeValue.ts';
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
		onMoreTime,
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
		/** Search again with this many seconds (offered when the search ran out of time). */
		onMoreTime?: (seconds: number) => void;
		/** Same search without Dracorunes (running, or its best score). */
		noRune?: { running: boolean; build?: SolvedBuild } | null;
		onStopNoRune?: () => void;
		onExport: (build: SolvedBuild) => Promise<void>;
		/** Character level, for the DofusBook import. */
		level: number;
		rollMode: RollMode;
		/** Lock / exclude / swap tools on result items (see BuildView). */
		tools?: ItemTools;
		scrolls: boolean;
		range: RangeKind;
	} = $props();

	/** Shown build: index in result.builds, or -1 for the best build without Dracorunes. */
	let active = $state(0);
	let comparing = $state(false);
	let exported = $state(false);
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
		if (result && (active >= result.builds.length || (active === -1 && !noRuneBuild))) active = 0;
	});

	/** For each build after the first: the slots where it differs from Stuff 1 ("Bottes, Anneau"). */
	const slotsOf = (b: SolvedBuild) => {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and read once, not state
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
			return {
				short: names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(', '),
				full: names.join(', ')
			};
		});
	});

	/**
	 * The search ran out of time before it finished (it ends on its own once nothing improves):
	 * more time may find better.
	 */
	const lateGain = $derived(!!result && result.info.timeLimited);
	const MAX_TIME = 600;
	const moreTime = $derived(Math.min(MAX_TIME, Math.max(120, Math.ceil((budgetS * 3) / 60) * 60)));

	/**
	 * Dracorunes: the best build without them (the second search, or Stuff 1 with its runes taken
	 * off when that is better), the gap to Stuff 1, and what each rune of the shown build adds.
	 */
	const stripped = $derived(
		!solving && tools && result?.builds[0]?.variants.some((v) => v.rune)
			? runeValue(tools.data, tools.query, result.builds[0]).stripped
			: null
	);
	const noRuneBuild = $derived.by(() => {
		if (!noRune || noRune.running) return undefined;
		const s = stripped?.valid ? stripped : undefined;
		const b = noRune.build;
		return !b ? s : s && s.score > b.score ? s : b;
	});
	/** Number shown for a build: its combo damage (as in the middle of the build), else its score. */
	const valueOf = (b: SolvedBuild) => b.evaluation.damage?.expected ?? b.score;
	/** With stat weights the score differs from the damage: said on hover. */
	const scoreTip = (b: SolvedBuild) =>
		b.evaluation.damage && Math.abs(b.score - b.evaluation.damage.expected) >= 0.5 ? `${t.score}${t.sep}${nf(b.score)}` : '';
	const gap = $derived.by(() => {
		const top = result?.builds[0];
		if (!top || !noRuneBuild) return null;
		const d = valueOf(top) - valueOf(noRuneBuild);
		return { abs: d, pct: valueOf(noRuneBuild) > 0 ? d / valueOf(noRuneBuild) : 0 };
	});
	const shown = $derived(active === -1 ? noRuneBuild : result?.builds[active]);
	const missing = $derived(shown ? dofusbookMissing(shown, rollMode) : []);
	const runeGains = $derived.by(() => {
		if (solving || !shown || !tools || !shown.variants.some((v) => v.rune)) return undefined;
		return new Map(runeValue(tools.data, tools.query, shown).runes.map((r) => [r.variant.key, r]));
	});
	const nf = (n: number) => fmtNum(Math.round(n));
	const signed = (n: number) => `${n >= 0 ? '+' : '−'}${nf(Math.abs(n))}`;
	const pctText = (x: number) => `${x >= 0 ? '+' : '−'}${t.pct(fmtNum(Math.abs(x * 100), { maximumFractionDigits: 1 }))}`;

	const pct = $derived(Math.min(100, (elapsedMs / 1000 / Math.max(1, budgetS)) * 100));
	const fmtS = (ms: number) => `${Math.floor(ms / 1000)} s`;

	async function exportBuild() {
		if (shown) await onExport(shown);
		exported = true;
		setTimeout(() => (exported = false), 1500);
	}
</script>

<section class="panel results" bind:this={panel} aria-busy={solving}>
	<div class="top">
		<h2 class="window-title">{t.results}</h2>
		{#if result && !solving}
			{#if result.fromLink}
				<small class="muted info">{t.fromLink}<Hint text={t.fromLinkHelp} align="end" /></small>
			{:else}
				<small class="muted info" title={result.info.timeLimited || stopped ? undefined : t.searchDone(result.info.ms)}>
					{t.searchTime(result.info.ms)}
					<Hint text={t.searchDetails(result.info.candidates, result.info.variants, result.info.solves)} align="end" />
				</small>
			{/if}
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
		{#if !solving && (result.status !== 'met' || stopped || lateGain)}
			<div class="statuses">
				{#if result.status !== 'met'}
					<div
						class="status"
						class:warn={result.status === 'closest'}
						class:bad={result.status === 'infeasible' || result.status === 'error'}
					>
						{result.status === 'closest' ? t.statusClosest : result.message ? solveMsgText(result.message) : t.statusInfeasible}
					</div>
				{/if}
				{#if stopped}
					<div class="status warn">{t.stoppedEarly}</div>
				{:else if lateGain}
					<div class="status warn">
						<span>{t.timeLimited}</span>
						{#if onMoreTime && budgetS < MAX_TIME}
							<button type="button" class="more-time" onclick={() => onMoreTime(moreTime)}>{t.moreTime(moreTime)}</button>
						{/if}
					</div>
				{/if}
			</div>
		{/if}
		{@const withRunes = !!noRune && !solving}
		{#if withRunes || result.builds.length > 1 || (!solving && shown && !comparing)}
			<div class="picker">
				{#if noRune && !solving}
					<!-- With / without Dracorunes: a switch, the gap on the "without" side. -->
					<div class="rseg" role="tablist" aria-label={t.withRunes}>
						<button
							type="button"
							role="tab"
							aria-selected={active !== -1}
							class:on={active !== -1}
							title={scoreTip(result.builds[0]) || undefined}
							onclick={() => ((active = 0), (comparing = false))}
						>
							{t.withRunes} <strong>{nf(valueOf(result.builds[0]))}</strong>
						</button>
						{#if noRuneBuild}
							<button
								type="button"
								role="tab"
								aria-selected={active === -1}
								class:on={active === -1}
								title={[gap && gap.abs <= 0 ? t.runesNoGain : '', scoreTip(noRuneBuild)].filter(Boolean).join('. ') || undefined}
								onclick={() => ((active = -1), (comparing = false))}
							>
								{t.withoutShort}
								<strong>{nf(valueOf(noRuneBuild))}</strong>
								{#if gap}<small class="gapv" class:warn={gap.abs <= 0} title="{pctText(-gap.pct)}. {t.runesHint}">
										({signed(-gap.abs)})
									</small>{/if}
							</button>
						{:else}
							<!-- the search without runes is running: spinner, and × to skip it -->
							<span class="running">
								{t.withoutShort}
								<span class="spinner" aria-label={t.solving}></span>
								{#if noRune.running}<button type="button" class="skip" title={t.runesSkip} aria-label={t.runesSkip} onclick={onStopNoRune}>
										×
									</button>{/if}
							</span>
						{/if}
					</div>
				{/if}
				{#if active !== -1 && result.builds.length > 1}
					<div class="pills" role="tablist" aria-label={t.build}>
						{#each result.builds as b, i (i)}
							<button
								type="button"
								role="tab"
								class="pill"
								aria-selected={!comparing && i === active}
								class:on={!comparing && i === active}
								title={[i > 0 && diffs[i] ? `${t.differsBy}${t.sep}${diffs[i]?.full}` : '', scoreTip(b)].filter(Boolean).join('. ') ||
									undefined}
								onclick={() => ((active = i), (comparing = false))}
							>
								{t.build}
								{i + 1} <strong>{nf(valueOf(b))}</strong>
							</button>
						{/each}
						{#if !solving}
							<button
								type="button"
								role="tab"
								class="pill cmp"
								aria-selected={comparing}
								class:on={comparing}
								onclick={() => (comparing = true)}
							>
								<svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
									<path d="M2 3h5v10H2zM9 3h5v10H9z" fill="none" stroke="currentColor" stroke-width="1.4" />
								</svg>
								{t.compare}
							</button>
						{/if}
					</div>
				{/if}
				{#if !solving && shown && !comparing}
					<div class="export">
						<a class="btn" href={dofusbookUrl(shown, level, rollMode, scrolls)} target="_blank" rel="noopener noreferrer">
							{t.openDofusbook} ↗
						</a>
						<button type="button" onclick={exportBuild}>{exported ? t.exportCopied : t.exportDofusbook}</button>
						<Hint text={t.hintExport} align="end" />
					</div>
				{/if}
			</div>
		{/if}
		{#if comparing && !solving && result.builds.length > 1}
			<CompareView builds={result.builds} {range} onPick={(i) => ((active = i), (comparing = false))} />
		{:else if shown}
			{#if !solving}
				{#if missing.length}<p class="help warn-text">{t.exportMissing(missing.map((k) => statLabels[k]).join(', '))}</p>{/if}
			{/if}
			<div class:dim={solving}>
				<BuildView build={shown} {range} tools={solving ? undefined : tools} {runeGains} />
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
	.more-time {
		margin-left: auto;
		white-space: nowrap;
	}
	.status {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 8px;
		font-size: 0.88rem;
		color: var(--text);
	}
	/* the text takes the line; the "more time" button goes under it when the panel is narrow */
	.status > span {
		flex: 1 1 14rem;
		min-width: 0;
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
	/* Build picker: the with / without Dracorunes switch, then one pill per build. */
	.picker {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 14px;
		margin: 2px 0 14px;
		padding-bottom: 12px;
		border-bottom: 1px solid var(--border);
	}
	.rseg {
		display: flex;
		gap: 3px;
		padding: 3px;
		border-radius: 8px;
		background: var(--panel-2);
		border: 1px solid var(--border);
	}
	.rseg button {
		display: inline-flex;
		align-items: baseline;
		gap: 6px;
		padding: 6px 12px;
		border: none;
		border-radius: 6px;
		background: transparent;
		color: var(--muted);
		font-size: 0.85rem;
	}
	.rseg button:hover:not(:disabled) {
		background: transparent;
		color: var(--text);
	}
	.rseg button.on {
		background: var(--chip);
		color: var(--text);
		box-shadow: inset 0 0 0 1px var(--line);
	}
	.rseg button:disabled {
		cursor: default;
		opacity: 1;
	}
	.rseg strong {
		font-weight: 700;
	}
	.gapv {
		color: var(--muted);
		font-size: 0.78rem;
	}
	.gapv.warn {
		color: var(--warn);
	}
	.spinner {
		width: 12px;
		height: 12px;
		align-self: center;
		border: 2px solid var(--line);
		border-top-color: var(--text);
		border-radius: 50%;
		animation: spin 0.8s linear infinite;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
	.running {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 0 4px 0 12px;
		color: var(--muted);
		font-size: 0.85rem;
	}
	.skip {
		width: 22px;
		height: 22px;
		padding: 0;
		border: none;
		border-radius: 50%;
		background: transparent;
		font-size: 0.95rem;
		line-height: 1;
		color: var(--muted);
	}
	.skip:hover {
		color: var(--text);
		background: var(--chip);
	}
	.pills {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.pill {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 4px 11px;
		border-radius: 999px;
		border: 1px solid var(--border);
		background: transparent;
		color: var(--muted);
		font-size: 0.82rem;
	}
	.pill:hover {
		background: transparent;
		color: var(--text);
	}
	.pill.on {
		color: var(--text);
		border-color: var(--line);
		background: var(--chip);
	}
	.pill strong {
		font-weight: 600;
	}
	.pill.on strong {
		font-weight: 800;
	}
	/* Build actions, at the right end of the picker row. */
	.export {
		display: flex;
		gap: 6px;
		align-items: center;
		margin-left: auto;
	}
	.export > a,
	.export > button {
		display: inline-flex;
		align-items: center;
		height: 30px;
		padding: 0 11px;
		border-radius: 8px;
		font-size: 0.82rem;
		box-sizing: border-box;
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
