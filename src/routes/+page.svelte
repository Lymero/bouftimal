<script lang="ts">
	import { onMount } from 'svelte';
	import ResultsPanel from '#lib/components/ResultsPanel.svelte';
	import ItemPicker from '#lib/components/ItemPicker.svelte';
	import RuneMark from '#lib/components/RuneMark.svelte';
	import { statClass } from '#lib/statStyle.ts';
	import { allocationTotalCost, statPoints } from '#lib/core/character.ts';
	import { defaultQuery, sanitizeQuery, type SolveQuery, type Target, type TargetStat } from '#lib/core/query.ts';
	import type { SolveResult } from '#lib/core/solve.ts';
	import type { ExoOffer } from '#lib/core/exo.ts';
	import { buildToText } from '#lib/exportText.ts';
	import { spellAtLevel, spellsForBreed } from '#lib/core/spells.ts';
	import { CHARACTERISTICS, STAT_KEYS, type StatKey } from '#lib/core/stats.ts';
	import type { GameData } from '#lib/core/types.ts';
	import { loadGameData } from '#lib/data.ts';
	import { elementLabels, statLabels, t, tr } from '#lib/i18n/index.ts';
	import { decodeQuery, encodeQuery } from '#lib/share.ts';
	import { cancelSolve, runSolve } from '#lib/solverClient.ts';

	let data = $state<GameData | null>(null);
	let loadError = $state('');
	let query = $state<SolveQuery>(defaultQuery());
	let weightRows = $state<Array<{ stat: StatKey; value: number }>>([]);
	let solving = $state(false);
	let progress = $state('');
	let result = $state<SolveResult | null>(null);
	let solveError = $state('');
	let copied = $state(false);
	let stopped = $state(false);
	let elapsedMs = $state(0);

	const targetStats: Array<{ value: TargetStat; label: string }> = [
		{ value: 'resPctAll', label: 'Rés. % (tous éléments)' },
		{ value: 'resFixedAll', label: 'Rés. fixes (tous éléments)' },
		...STAT_KEYS.map((k) => ({ value: k as TargetStat, label: statLabels[k] }))
	];
	const targetLabel = (s: TargetStat) => targetStats.find((x) => x.value === s)?.label ?? s;

	const breeds = $derived(data ? [...data.breeds].sort((a, b) => tr(a.name).localeCompare(tr(b.name))) : []);
	const spells = $derived(
		data
			? spellsForBreed(data.spells, query.character.breedId, query.character.level).sort((a, b) =>
					tr(a.name).localeCompare(tr(b.name))
				)
			: []
	);
	const hasCombo = $derived((query.combo ?? []).length > 0);

	function addSpell() {
		const used = new Set((query.combo ?? []).map((e) => e.spellId));
		const next = spells.find((s) => !used.has(s.id)) ?? spells[0];
		if (next) query.combo = [...(query.combo ?? []), { spellId: next.id, casts: 1 }];
	}
	const pointsLeft = $derived(statPoints(query.character.level) - allocationTotalCost(query.character.allocation));

	onMount(() => {
		const m = /[#&]q=([^&]+)/.exec(location.hash);
		const fromUrl = m ? decodeQuery(m[1]) : null;
		if (fromUrl) query = fromUrl; // already sanitized (old links included)
		weightRows = Object.entries(query.weights).map(([stat, value]) => ({ stat: stat as StatKey, value: value ?? 0 }));
		loadGameData()
			.then((d) => (data = d))
			.catch(() => (loadError = t.dataMissing));
	});

	function syncWeights() {
		const w: Partial<Record<StatKey, number>> = {};
		for (const r of weightRows) if (r.value) w[r.stat] = (w[r.stat] ?? 0) + Number(r.value);
		query.weights = w;
	}

	function addTarget(tg: Target) {
		query.targets = [...query.targets, tg];
	}

	function addExo(ex: ExoOffer) {
		const list = query.exos ?? [];
		const same = list.find((e) => e.stat === ex.stat && e.value === ex.value);
		if (same) same.count += ex.count;
		else query.exos = [...list, ex];
	}

	// Spells of another class (after a class change) can't be cast: drop them right away.
	$effect(() => {
		const ids = new Set(spells.map((s) => s.id));
		if (data && (query.combo ?? []).some((e) => !ids.has(e.spellId)))
			query.combo = (query.combo ?? []).filter((e) => ids.has(e.spellId));
	});

	const noObjective = $derived(!hasCombo && !weightRows.some((w) => Number(w.value)));

	async function solve() {
		if (!data || solving) return;
		open = null;
		syncWeights();
		query = sanitizeQuery($state.snapshot(query));
		history.replaceState(null, '', `#q=${encodeQuery($state.snapshot(query))}`);
		solving = true;
		stopped = false;
		solveError = '';
		progress = '';
		result = null;
		const t0 = Date.now();
		elapsedMs = 0;
		const tick = setInterval(() => (elapsedMs = Date.now() - t0), 250);
		try {
			result = await runSolve(
				$state.snapshot(query),
				(m) => (progress = m),
				(snapshot) => (result = snapshot)
			);
		} catch (e) {
			solveError = e instanceof Error ? e.message : String(e);
		} finally {
			clearInterval(tick);
			solving = false;
		}
	}

	function stop() {
		stopped = true;
		cancelSolve();
	}

	async function exportBuild(index: number) {
		const b = result?.builds[index];
		if (!b) return;
		const breed = data?.breeds.find((x) => x.id === query.character.breedId);
		const link = `${location.origin}${location.pathname}#q=${encodeQuery($state.snapshot(query))}`;
		await navigator.clipboard?.writeText(buildToText(b, { title: t.exportTitle(tr(breed?.name), query.character.level), link }));
	}

	async function share() {
		syncWeights();
		const url = `${location.origin}${location.pathname}#q=${encodeQuery($state.snapshot(query))}`;
		history.replaceState(null, '', url);
		await navigator.clipboard?.writeText(url);
		copied = true;
		setTimeout(() => (copied = false), 1500);
	}

	function reset() {
		if (solving) stop();
		query = defaultQuery();
		weightRows = [];
		result = null;
		solveError = '';
		history.replaceState(null, '', location.pathname);
	}

	/** Help texts are folded away by default: one "?" per section. */
	let help = $state<Record<string, boolean>>({});
	const toggleHelp = (k: string) => (help[k] = !help[k]);
	/** The settings are split into sections; one is open at a time (or none, to see the results). */
	type SectionId = 'character' | 'targets' | 'exos' | 'objective' | 'options';
	const sections: Array<{ id: SectionId; label: string; help?: boolean }> = [
		{ id: 'character', label: t.character },
		{ id: 'targets', label: t.constraints, help: true },
		{ id: 'exos', label: t.exos, help: true },
		{ id: 'objective', label: t.objective, help: true },
		{ id: 'options', label: t.options }
	];
	let open = $state<SectionId | null>('character');
	const current = $derived(sections.find((s) => s.id === open));
	const opSign = (op: string) => (op === '>=' ? '≥' : op === '<=' ? '≤' : '=');
	const list = (xs: string[], none: string) => (xs.length ? (xs.length > 2 ? `${xs.slice(0, 2).join(' · ')} +${xs.length - 2}` : xs.join(' · ')) : none);

	/** One short line per section, so the closed tabs still say what is set. */
	const summary = $derived.by((): Record<SectionId, string> => {
		const breed = data?.breeds.find((b) => b.id === query.character.breedId);
		const spellName = (id: number) => tr(data?.spells.find((s) => s.id === id)?.name);
		const roll = { max: t.rollMax, avg: t.rollAvg, min: t.rollMin }[query.rollMode] ?? '';
		return {
			character: `${tr(breed?.name)} ${query.character.level}`,
			targets: list(query.targets.map((x) => `${targetLabel(x.stat)} ${opSign(x.op)} ${x.value}`), '—'),
			exos: list((query.exos ?? []).map((e) => `${e.value > 0 ? '+' : ''}${e.value} ${statLabels[e.stat]}${e.count > 1 ? ` ×${e.count}` : ''}`), '—'),
			objective: list(
				[
					...(query.combo ?? []).map((e) => `${spellName(e.spellId)}${e.casts > 1 ? ` ×${e.casts}` : ''}`),
					...weightRows.filter((w) => Number(w.value)).map((w) => statLabels[w.stat])
				],
				'—'
			),
			options: `${roll} · ${query.timeLimit ?? 20} s`
		};
	});
	const toggle = (id: SectionId) => (open = open === id ? null : id);
</script>

<svelte:head>
	<title>{t.appTitle}</title>
</svelte:head>

<header>
	<div class="brand">
		<RuneMark size={30} />
		<div>
			<h1>Dracorune <span>Solver</span></h1>
			<p>{t.appSubtitle}</p>
		</div>
	</div>
	{#if data}
		<small class="muted data-info">{t.data(data.items.length, new Date(data.fetchedAt).toLocaleDateString('fr-FR'))}</small>
	{/if}
</header>

{#if loadError}
	<div class="error">{loadError}</div>
{:else if !data}
	<p class="muted center loading"><RuneMark size={40} /><br />{t.loadingData}</p>
{:else}
	<main>
		<form class="setup" onsubmit={(e) => (e.preventDefault(), solve())}>
			<div class="bar">
				<div class="tabs" role="tablist" aria-label="Réglages">
					{#each sections as s, i (s.id)}
						<button type="button" role="tab" aria-selected={open === s.id} class:active={open === s.id} onclick={() => toggle(s.id)}>
							<span class="tab-label"><span class="n">{i + 1}</span>{s.label}</span>
							<span class="tab-sum">{summary[s.id]}</span>
						</button>
					{/each}
				</div>
				<div class="actions">
					{#if solving}
						<button type="button" class="btn-primary go" onclick={stop}>{t.cancel}</button>
					{:else}
						<button type="submit" class="btn-primary go">{t.solve}</button>
					{/if}
					<button type="button" class="btn-ghost" onclick={share} title={t.share}>{copied ? t.copied : t.share}</button>
					<button type="button" class="btn-ghost" onclick={reset}>{t.reset}</button>
				</div>
			</div>

			<div class="editor" hidden={!open}>
				{#if current}
					<div class="editor-head">
						<h2>{current.label}</h2>
						{#if current.help}
							<button type="button" class="help-btn" class:on={help[current.id]} aria-expanded={!!help[current.id]} aria-label="Aide" onclick={() => toggleHelp(current.id)}>?</button>
						{/if}
						<button type="button" class="close" aria-label="Fermer" onclick={() => (open = null)}>×</button>
					</div>
				{/if}
		<fieldset hidden={open !== 'character'}>
			<div class="row">
				<label>
					{t.breed}
					<select bind:value={query.character.breedId}>
						{#each breeds as b (b.id)}
							<option value={b.id}>{tr(b.name)}</option>
						{/each}
					</select>
				</label>
				<label class="small">
					{t.level}
					<input type="number" min="1" max="200" bind:value={query.character.level} />
				</label>
			</div>
			<label class="check"><input type="checkbox" bind:checked={query.character.scrolls} /> {t.scrolls}</label>
			<div class="seg" role="radiogroup" aria-label={t.points}>
				<label class:on={query.character.autoAllocate}>
					<input type="radio" name="alloc" value={true} bind:group={query.character.autoAllocate} />
					{t.autoAllocate}
				</label>
				<label class:on={!query.character.autoAllocate}>
					<input type="radio" name="alloc" value={false} bind:group={query.character.autoAllocate} />
					{t.manualAllocate}
				</label>
			</div>
			{#if !query.character.autoAllocate}
				<div class="alloc">
					{#each CHARACTERISTICS as c (c)}
						<label>
							<span class={statClass(c)}>{statLabels[c]}</span>
							<input type="number" min="0" bind:value={query.character.allocation[c]} placeholder="0" />
						</label>
					{/each}
				</div>
				<small class:bad={pointsLeft < 0} class="muted">{pointsLeft} {t.pointsLeft}</small>
			{/if}
		</fieldset>

		<fieldset hidden={open !== 'targets'}>
			{#if help.targets}<p class="help">{t.constraintsHelp} {t.importance} : {t.importanceHelp}</p>{/if}
			<div class="presets">
				<button type="button" onclick={() => (addTarget({ stat: 'ap', op: '>=', value: 12 }), addTarget({ stat: 'mp', op: '>=', value: 6 }))}>12 PA 6 PM</button>
				<button type="button" onclick={() => addTarget({ stat: 'resPctAll', op: '>=', value: 30 })}>30 % rés.</button>
				<button type="button" onclick={() => addTarget({ stat: 'range', op: '>=', value: 6 })}>6 PO</button>
			</div>
			{#if query.targets.length}
				<div class="target head" aria-hidden="true">
					<span class="grow">{t.colStat}</span>
					<span class="op"></span>
					<span class="num">{t.colValue}</span>
					<span class="num small-num" title={t.importanceHelp}>{t.importance}</span>
					<span class="icon-space"></span>
				</div>
			{/if}
			{#each query.targets as tg, i (i)}
				<div class="target">
					<select bind:value={tg.stat} aria-label="Caractéristique">
						{#each targetStats as s (s.value)}
							<option value={s.value}>{s.label}</option>
						{/each}
					</select>
					<select bind:value={tg.op} aria-label="Opérateur" class="op">
						<option value=">=">≥</option>
						<option value="<=">≤</option>
						<option value="=">=</option>
					</select>
					<input type="number" bind:value={tg.value} aria-label="Valeur" class="num" />
					<input type="number" min="0" step="0.5" bind:value={tg.weight} placeholder="1" title={t.importance} aria-label={t.importance} class="num small-num" />
					<button type="button" class="icon" aria-label="Supprimer" onclick={() => (query.targets = query.targets.filter((_, j) => j !== i))}>×</button>
				</div>
			{/each}
			<button type="button" class="add" onclick={() => addTarget({ stat: 'vitality', op: '>=', value: 3000 })}>+ {t.addConstraint}</button>
		</fieldset>

		<fieldset hidden={open !== 'exos'}>
			{#if help.exos}<p class="help">{t.exosHelp}</p>{/if}
			<div class="presets">
				<button type="button" onclick={() => addExo({ stat: 'ap', value: 1, count: 1 })}>+1 PA</button>
				<button type="button" onclick={() => addExo({ stat: 'mp', value: 1, count: 1 })}>+1 PM</button>
				<button type="button" onclick={() => addExo({ stat: 'range', value: 1, count: 1 })}>+1 PO</button>
				<button type="button" onclick={() => addExo({ stat: 'crit', value: 4, count: 1 })}>+4 % crit.</button>
			</div>
			{#each query.exos ?? [] as ex, i (i)}
				<div class="target">
					<select bind:value={ex.stat} aria-label="Caractéristique">
						{#each STAT_KEYS as k (k)}
							<option value={k}>{statLabels[k]}</option>
						{/each}
					</select>
					<input type="number" bind:value={ex.value} aria-label="Valeur" class="num" />
					<span class="muted">×</span>
					<input type="number" min="1" max="15" bind:value={ex.count} title={t.exoCount} aria-label={t.exoCount} class="num small-num" />
					<button type="button" class="icon" aria-label="Supprimer" onclick={() => (query.exos = (query.exos ?? []).filter((_, j) => j !== i))}>×</button>
				</div>
			{/each}
			<button type="button" class="add" onclick={() => addExo({ stat: 'vitality', value: 100, count: 1 })}>+ {t.addExo}</button>
		</fieldset>

		<fieldset hidden={open !== 'objective'}>
			{#if help.objective}<p class="help">{t.spellComboHelp} {t.weightsHelp}</p>{/if}
			<span class="sub">{t.spellCombo}</span>
			{#each query.combo ?? [] as entry, i (i)}
				{@const sd = data.spells.find((s) => s.id === entry.spellId)}
				{@const g = sd ? spellAtLevel(sd, query.character.level) : undefined}
				<div class="spell">
					<div class="target">
						<select bind:value={entry.spellId} aria-label={t.spell}>
							{#each spells as s (s.id)}
								<option value={s.id}>{tr(s.name)}</option>
							{/each}
						</select>
						<span class="muted">×</span>
						<input type="number" min="1" max="20" bind:value={entry.casts} title={t.casts} aria-label={t.casts} class="num small-num" />
						<button type="button" class="icon" aria-label="Supprimer" onclick={() => (query.combo = (query.combo ?? []).filter((_, j) => j !== i))}>×</button>
					</div>
					{#if g}
						<div class="spell-info">
							<span class="tag">{g.apCost} PA</span>
							<span class="tag">{g.critChance} % crit.</span>
							{#each g.normal as l, j (j)}
								<span class="tag el-{l.element}">{l.min === l.max ? l.min : `${l.min}–${l.max}`} {elementLabels[l.element]}</span>
							{/each}
						</div>
					{/if}
				</div>
			{/each}
			<button type="button" class="add" disabled={!spells.length} onclick={addSpell}>+ {t.addSpell}</button>
			{#if hasCombo}
				<div class="row">
					<label>
						{t.range}
						<select bind:value={query.range}>
							<option value="ranged">{t.ranged}</option>
							<option value="melee">{t.melee}</option>
						</select>
					</label>
					<label>
						{t.critMode}
						<select bind:value={query.critMode}>
							<option value="expected">{t.critExpected}</option>
							<option value="normal">{t.critNormal}</option>
							<option value="critical">{t.critCritical}</option>
						</select>
					</label>
				</div>
			{/if}
			<span class="sub">{t.weights}</span>
			{#each weightRows as w, i (i)}
				<div class="target">
					<select bind:value={w.stat} aria-label="Caractéristique">
						{#each STAT_KEYS as k (k)}
							<option value={k}>{statLabels[k]}</option>
						{/each}
					</select>
					<input type="number" step="0.1" bind:value={w.value} aria-label="Poids" class="num" />
					<button type="button" class="icon" aria-label="Supprimer" onclick={() => (weightRows = weightRows.filter((_, j) => j !== i))}>×</button>
				</div>
			{/each}
			<button type="button" class="add" onclick={() => (weightRows = [...weightRows, { stat: 'vitality', value: 0.1 }])}>+ {t.addWeight}</button>
			{#if hasCombo && weightRows.length}
				<label class="small">
					{t.damageWeight}
					<input type="number" step="0.1" bind:value={query.damageWeight} />
				</label>
			{/if}
		</fieldset>

		<fieldset hidden={open !== 'options'}>
			<label class="check"><input type="checkbox" bind:checked={query.allowDracorunes} /> {t.allowDracorunes}</label>
			<div class="row">
				<label>
					{t.rolls}
					<select bind:value={query.rollMode}>
						<option value="max">{t.rollMax}</option>
						<option value="avg">{t.rollAvg}</option>
						<option value="min">{t.rollMin}</option>
					</select>
				</label>
				<label class="small">
					{t.alternatives}
					<input type="number" min="0" max="5" bind:value={query.alternatives} />
				</label>
				<label class="small">
					{t.timeLimit}
					<input type="number" min="3" max="600" bind:value={query.timeLimit} />
				</label>
			</div>
			<span class="sub">{t.lockedItems}</span>
			<ItemPicker items={data.items} bind:selected={query.lockedItems} />
			<span class="sub">{t.excludedItems}</span>
			<ItemPicker items={data.items} bind:selected={query.excludedItems} />
		</fieldset>				{#if noObjective && open === 'objective'}<p class="help">{t.noObjective}</p>{/if}
			</div>
		</form>

		<ResultsPanel
			{result}
			{solving}
			{progress}
			{elapsedMs}
			budgetS={query.timeLimit ?? 20}
			{stopped}
			error={solveError}
			onStop={stop}
			onExport={exportBuild}
			level={query.character.level}
			rollMode={query.rollMode}
			scrolls={query.character.scrolls}
		/>
	</main>
{/if}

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
		font-weight: 700;
		font-size: 1.3rem;
		letter-spacing: -0.02em;
		line-height: 1.1;
	}
	h1 span {
		color: var(--muted);
		font-weight: 400;
	}
	header p {
		margin: 1px 0 0;
		color: var(--muted);
		font-size: 0.8rem;
	}
	.data-info {
		font-size: 0.75rem;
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
		gap: 0;
		position: relative;
		z-index: 3;
	}

	/* The settings bar: five tabs with a one-line summary, then the actions. */
	.bar {
		display: flex;
		align-items: stretch;
		background: var(--panel);
		border: 1px solid var(--border);
		border-radius: 14px;
		overflow: hidden;
	}
	.tabs {
		display: flex;
		flex: 1;
		min-width: 0;
	}
	.tabs button {
		flex: 1 1 0;
		min-width: 0;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 3px;
		text-align: left;
		border: none;
		border-right: 1px solid var(--border);
		border-radius: 0;
		background: transparent;
		padding: 12px 16px 13px;
	}
	.tabs button:hover {
		background: var(--panel-2);
	}
	.tabs button.active {
		background: var(--panel-2);
		box-shadow: inset 0 -2px 0 var(--accent);
	}
	.tab-label {
		display: flex;
		align-items: baseline;
		gap: 7px;
		font-weight: 600;
		font-size: 0.9rem;
	}
	.n {
		font-size: 0.7rem;
		color: var(--muted);
		font-weight: 500;
	}
	.tab-sum {
		max-width: 100%;
		font-size: 0.78rem;
		color: var(--muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.actions {
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 10px 12px;
	}
	.go {
		min-width: 130px;
		padding: 11px 20px;
		font-size: 0.95rem;
	}
	.actions .btn-ghost {
		font-size: 0.85rem;
		white-space: nowrap;
	}

	/* The open section, right under its tab. */
	.editor {
		margin-top: 8px;
		background: var(--panel);
		border: 1px solid var(--border);
		border-radius: 14px;
		padding: 14px 18px 18px;
		box-shadow: 0 18px 40px rgb(0 0 0 / 0.35);
	}
	.editor[hidden] {
		display: none;
	}
	.editor-head {
		display: flex;
		align-items: center;
		gap: 10px;
		margin-bottom: 10px;
	}
	.editor-head h2 {
		margin: 0;
		font-size: 1rem;
		font-weight: 600;
		flex: 1;
	}
	.close {
		width: 30px;
		height: 30px;
		padding: 0;
		border-color: transparent;
		background: transparent;
		color: var(--muted);
		font-size: 1.2rem;
	}
	.close:hover {
		color: var(--text);
		background: var(--panel-2);
	}
	.help-btn {
		width: 24px;
		height: 24px;
		padding: 0;
		border-radius: 50%;
		font-size: 0.8rem;
		font-weight: 700;
		color: var(--muted);
		background: transparent;
	}
	.help-btn.on {
		color: var(--bg);
		background: var(--text);
		border-color: var(--text);
	}
	fieldset {
		min-width: 0;
		max-width: 640px;
		border: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	fieldset[hidden] {
		display: none;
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
	label > :is(input, select) {
		font-size: 0.92rem;
		color: var(--text);
	}
	label.check {
		flex-direction: row;
		align-items: center;
		gap: 8px;
		color: var(--text);
		font-size: 0.9rem;
		flex: none;
	}
	label.small {
		max-width: 120px;
		min-width: 70px;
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
		box-shadow: inset 0 -2px 0 var(--accent);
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
	.target select:first-child,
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
	.op {
		width: 52px;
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
	.add {
		align-self: flex-start;
		background: transparent;
		border: 1px dashed var(--border);
		color: var(--muted);
		font-size: 0.85rem;
		padding: 5px 12px;
	}
	.add:hover {
		border-color: var(--muted);
		color: var(--text);
	}
	.presets {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
	}
	.presets button {
		font-size: 0.8rem;
		font-weight: 700;
		border-radius: 999px;
		padding: 4px 12px;
		background: var(--chip);
	}
	.presets button:hover {
		border-color: var(--muted);
	}
	.presets button::before {
		content: '+ ';
		color: var(--muted);
	}
	.sub {
		font-size: 0.72rem;
		color: var(--muted);
		text-transform: uppercase;
		letter-spacing: 0.06em;
		margin-top: 4px;
	}
	.help {
		margin: 8px 0 0;
		max-width: 640px;
		font-size: 0.82rem;
		color: var(--muted);
		border-left: 2px solid var(--border);
		padding: 2px 0 2px 10px;
	}
	fieldset .help {
		margin: 0;
	}
	.spell {
		display: flex;
		flex-direction: column;
		gap: 5px;
	}
	.spell-info {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}
	.tag {
		font-size: 0.75rem;
		background: var(--panel-2);
		border-radius: 4px;
		padding: 1px 7px;
		color: var(--muted);
	}
	.tag.el-neutral { color: var(--el-neutral); }
	.tag.el-earth { color: var(--el-earth); }
	.tag.el-fire { color: var(--el-fire); }
	.tag.el-water { color: var(--el-water); }
	.tag.el-air { color: var(--el-air); }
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

	/* Phones and narrow windows: tabs scroll sideways, actions stick to the bottom. */
	@media (max-width: 900px) {
		header {
			padding: 12px 12px 8px;
		}
		main {
			padding: 0 10px 90px;
		}
		.bar {
			flex-direction: column;
			overflow: visible;
		}
		/* All five tabs stay visible: three per row. */
		.tabs {
			display: grid;
			grid-template-columns: repeat(6, minmax(0, 1fr));
		}
		.tabs button {
			grid-column: span 2;
			padding: 9px 12px 10px;
			border-bottom: 1px solid var(--border);
		}
		.tabs button:nth-child(n + 4) {
			grid-column: span 3;
			border-bottom: none;
		}
		.tabs button:nth-child(3),
		.tabs button:nth-child(5) {
			border-right: none;
		}
		.tab-label {
			font-size: 0.85rem;
		}
		.actions {
			position: fixed;
			left: 0;
			right: 0;
			bottom: 0;
			z-index: 5;
			padding: 10px 12px calc(10px + env(safe-area-inset-bottom));
			background: color-mix(in srgb, var(--panel) 94%, transparent);
			backdrop-filter: blur(8px);
			border-top: 1px solid var(--border);
		}
		.go {
			flex: 1;
		}
		.editor {
			padding: 12px 14px 16px;
		}
	}
</style>
