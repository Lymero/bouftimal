<script lang="ts">
	import { normalizeSearch } from '#lib/data.ts';
	import { t } from '#lib/i18n/index.ts';
	import StatIcon from './StatIcon.svelte';

	/**
	 * Stat menu with icons and a filter. Two looks: a select-like field showing the current
	 * stat (`value`), or a "+ Ajouter" button (`add`) that calls `onpick` with the chosen stat.
	 */
	let {
		options,
		value = $bindable(),
		add,
		onpick,
		label
	}: {
		options: Array<{ value: string; label: string }>;
		value?: string;
		add?: string;
		onpick?: (v: string) => void;
		label: string;
	} = $props();

	let open = $state(false);
	let filter = $state('');
	let hl = $state(0);
	let root: HTMLElement | undefined = $state();
	let input: HTMLInputElement | undefined = $state();
	let list: HTMLElement | undefined = $state();
	const current = $derived(options.find((o) => o.value === value));
	const shown = $derived.by(() => {
		const q = normalizeSearch(filter.trim());
		return q ? options.filter((o) => normalizeSearch(o.label).includes(q)) : options;
	});

	function toggle() {
		open = !open;
		if (open) {
			filter = '';
			hl = Math.max(
				0,
				options.findIndex((o) => o.value === value)
			);
			queueMicrotask(() => {
				input?.focus();
				list?.querySelector('.hl')?.scrollIntoView({ block: 'nearest' });
			});
		}
	}
	function choose(v: string) {
		open = false;
		if (add) onpick?.(v);
		else value = v;
		root?.querySelector<HTMLButtonElement>('.trigger')?.focus();
	}
	function onKey(e: KeyboardEvent) {
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			const n = shown.length;
			if (n) hl = (hl + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
			queueMicrotask(() => list?.querySelector('.hl')?.scrollIntoView({ block: 'nearest' }));
		} else if (e.key === 'Enter') {
			e.preventDefault();
			const o = shown[Math.min(hl, shown.length - 1)];
			if (o) choose(o.value);
		} else if (e.key === 'Escape') {
			e.preventDefault(); // Esc closes the menu, it does not stop a search
			e.stopPropagation();
			open = false;
			root?.querySelector<HTMLButtonElement>('.trigger')?.focus();
		}
	}
	function onWindowClick(e: MouseEvent) {
		if (open && root && !root.contains(e.target as Node)) open = false;
	}
</script>

<svelte:window onclick={onWindowClick} />

<div class="stat-picker" class:is-add={!!add} bind:this={root}>
	{#if add}
		<button type="button" class="trigger add-btn" aria-haspopup="listbox" aria-expanded={open} onclick={toggle}>+ {add}</button>
	{:else}
		<button
			type="button"
			class="trigger field"
			aria-haspopup="listbox"
			aria-expanded={open}
			aria-label="{label}{t.sep}{current?.label ?? ''}"
			title={current?.label}
			onclick={toggle}
		>
			{#if value}<StatIcon stat={value} />{/if}
			<span class="nm">{current?.label ?? '—'}</span>
			<svg class="chev" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
				<path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
			</svg>
		</button>
	{/if}
	{#if open}
		<div class="menu">
			<input
				bind:this={input}
				type="search"
				bind:value={filter}
				placeholder={label}
				aria-label={label}
				oninput={() => (hl = 0)}
				onkeydown={onKey}
			/>
			<ul role="listbox" aria-label={label} bind:this={list}>
				{#each shown as o, i (o.value)}
					<li role="option" aria-selected={o.value === value}>
						<button
							type="button"
							tabindex="-1"
							class:hl={i === hl}
							class:on={o.value === value}
							onmousedown={(e) => e.preventDefault()}
							onclick={() => choose(o.value)}
						>
							<StatIcon stat={o.value} /><span>{o.label}</span>
						</button>
					</li>
				{/each}
			</ul>
		</div>
	{/if}
</div>

<style>
	.stat-picker {
		position: relative;
		min-width: 0;
	}
	.field {
		width: 100%;
		display: flex;
		align-items: center;
		gap: 7px;
		text-align: left;
		color: var(--text);
	}
	.nm {
		flex: 1;
		min-width: 0;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.chev {
		flex: none;
		color: var(--muted);
	}
	/* Same look as the quick-add chips next to it, dashed to read as "add". */
	.add-btn {
		white-space: nowrap;
		font-size: 0.8rem;
		font-weight: 700;
		border-radius: 999px;
		padding: 4px 11px;
		background: transparent;
		border: 1px dashed var(--border);
		color: var(--muted);
	}
	.add-btn:hover,
	.add-btn[aria-expanded='true'] {
		color: var(--text);
		border-color: var(--muted);
	}
	.menu {
		position: absolute;
		z-index: 30;
		left: 0;
		top: calc(100% + 4px);
		width: max(100%, 240px);
		padding: 5px;
		background: var(--panel);
		border: 1px solid var(--line);
		border-radius: 10px;
		box-shadow: 0 12px 30px rgb(0 0 0 / 0.45);
	}
	.menu input {
		width: 100%;
		margin-bottom: 4px;
		padding: 5px 8px;
		font-size: 0.82rem;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		max-height: 280px;
		overflow-y: auto;
	}
	ul button {
		width: 100%;
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 5px 8px;
		border: none;
		border-radius: 6px;
		background: transparent;
		color: var(--text);
		font-size: 0.84rem;
		text-align: left;
	}
	ul button:hover,
	ul button.hl {
		background: var(--chip);
	}
	ul button.on {
		font-weight: 700;
	}
</style>
