<script lang="ts">
	import type { Item } from '#lib/core/types.ts';
	import { normalizeSearch } from '#lib/data.ts';
	import { slotLabels, t, tr } from '#lib/i18n/index.ts';
	import ItemImg from './ItemImg.svelte';

	let {
		items,
		selected = $bindable([]),
		placeholder
	}: { items: Item[]; selected: number[]; placeholder?: string } = $props();

	let query = $state('');
	let open = $state(false);
	let highlighted = $state(0);
	const listId = `picker-${Math.random().toString(36).slice(2)}`;

	const index = $derived(items.map((it) => ({ it, key: normalizeSearch(tr(it.name)) })));
	const byId = $derived(new Map(items.map((it) => [it.id, it])));
	const matches = $derived.by(() => {
		const q = normalizeSearch(query.trim());
		if (q.length < 2) return [];
		return index
			.filter((e) => e.key.includes(q) && !selected.includes(e.it.id))
			.sort((a, b) => Number(!a.key.startsWith(q)) - Number(!b.key.startsWith(q)) || b.it.level - a.it.level)
			.slice(0, 12)
			.map((e) => e.it);
	});

	function add(id: number) {
		selected = [...selected, id];
		query = '';
		highlighted = 0;
	}

	// Enter must pick an item, not submit the form (which would start a search).
	function onKey(e: KeyboardEvent) {
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			open = true;
			const n = matches.length;
			if (n) highlighted = (highlighted + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
		} else if (e.key === 'Enter') {
			e.preventDefault();
			const it = matches[Math.min(highlighted, matches.length - 1)];
			if (it) add(it.id);
		} else if (e.key === 'Escape') {
			open = false;
		}
	}
	function remove(id: number) {
		selected = selected.filter((x) => x !== id);
	}
</script>

<div class="picker">
	<div class="chips">
		{#each selected as id (id)}
			{@const it = byId.get(id)}
			<span class="chip">
				{it ? tr(it.name) : `#${id}`}
				<button type="button" aria-label={t.remove} onclick={() => remove(id)}>×</button>
			</span>
		{/each}
	</div>
	<input
		type="search"
		bind:value={query}
		placeholder={placeholder ?? t.searchItem}
		role="combobox"
		aria-expanded={open && matches.length > 0}
		aria-controls={listId}
		aria-autocomplete="list"
		oninput={() => ((highlighted = 0), (open = true))}
		onkeydown={onKey}
		onfocus={() => (open = true)}
		onblur={() => setTimeout(() => (open = false), 150)}
	/>
	{#if open && matches.length}
		<ul class="menu" id={listId} role="listbox">
			{#each matches as it, i (it.id)}
				<li role="option" aria-selected={i === highlighted}>
					<button type="button" tabindex="-1" class:hl={i === highlighted} onmousedown={(e) => e.preventDefault()} onclick={() => add(it.id)}>
						<span class="pic"><ItemImg iconId={it.iconId} slot={it.slot} size={28} /></span>
						<span class="nm">{tr(it.name)}</span>
						<small class="parts"><span>{slotLabels[it.slot]}</span><span>niv. {it.level}</span></small>
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.parts {
		display: flex;
		flex-wrap: wrap;
		column-gap: 10px;
	}
	.picker {
		position: relative;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		margin-bottom: 4px;
	}
	.chip {
		background: var(--chip);
		border: 1px solid var(--border);
		border-radius: 999px;
		padding: 2px 4px 2px 10px;
		font-size: 0.85rem;
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.chip button {
		border: none;
		background: transparent;
		cursor: pointer;
		font-size: 1rem;
		color: inherit;
		padding: 0 4px;
	}
	input {
		width: 100%;
	}
	.menu {
		position: absolute;
		z-index: 10;
		left: 0;
		right: 0;
		list-style: none;
		margin: 2px 0 0;
		padding: 4px;
		background: var(--panel);
		border: 1px solid var(--border);
		border-radius: 8px;
		box-shadow: 0 12px 32px rgb(0 0 0 / 0.5);
		max-height: 320px;
		overflow: auto;
	}
	.menu button {
		width: 100%;
		display: flex;
		align-items: center;
		gap: 8px;
		text-align: left;
		background: transparent;
		border: none;
		padding: 6px 8px;
		border-radius: 6px;
		cursor: pointer;
		color: inherit;
	}
	.menu button:hover,
	.menu button.hl {
		background: var(--chip);
	}
	.pic {
		width: 28px;
		height: 28px;
		display: grid;
		place-items: center;
		flex: none;
		color: var(--muted);
	}
	.nm {
		flex: 1;
	}
	small {
		color: var(--muted);
		white-space: nowrap;
	}
</style>
