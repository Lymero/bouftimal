<script lang="ts">
	import type { Item } from '#lib/core/types.ts';
	import { ITEM_CLASSES, type ItemClass } from '#lib/core/items.ts';
	import { normalizeSearch } from '#lib/data.ts';
	import { classLabels, slotLabels, t, tr } from '#lib/i18n/index.ts';
	import ItemImg from './ItemImg.svelte';

	/**
	 * Imposed and excluded items: one search, each result can be imposed or excluded, and the
	 * picks are listed below with their picture. An item already picked leaves the search results.
	 * Whole classes of items (Dofus, trophies…) are excluded with one chip each.
	 */
	let {
		items,
		locked = $bindable([]),
		excluded = $bindable([]),
		excludedClasses = $bindable([])
	}: { items: Item[]; locked: number[]; excluded: number[]; excludedClasses?: ItemClass[] } = $props();
	const toggleClass = (c: ItemClass) =>
		(excludedClasses = excludedClasses.includes(c) ? excludedClasses.filter((x) => x !== c) : [...excludedClasses, c]);

	let query = $state('');
	let open = $state(false);
	let highlighted = $state(0);
	const listId = `items-${Math.random().toString(36).slice(2)}`;

	const index = $derived(items.map((it) => ({ it, key: normalizeSearch(tr(it.name)) })));
	const byId = $derived(new Map(items.map((it) => [it.id, it])));
	const picked = $derived(new Set([...locked, ...excluded]));
	const matches = $derived.by(() => {
		const q = normalizeSearch(query.trim());
		if (q.length < 2) return [];
		return index
			.filter((e) => e.key.includes(q) && !picked.has(e.it.id))
			.sort((a, b) => Number(!a.key.startsWith(q)) - Number(!b.key.startsWith(q)) || b.it.level - a.it.level)
			.slice(0, 12)
			.map((e) => e.it);
	});

	function lock(id: number) {
		locked = [...locked, id];
		query = '';
		highlighted = 0;
	}
	function exclude(id: number) {
		excluded = [...excluded, id];
		query = '';
		highlighted = 0;
	}

	// Enter imposes the highlighted item, Shift+Enter excludes it; never submits the form.
	function onKey(e: KeyboardEvent) {
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			open = true;
			const n = matches.length;
			if (n) highlighted = (highlighted + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
		} else if (e.key === 'Enter') {
			e.preventDefault();
			const it = matches[Math.min(highlighted, matches.length - 1)];
			if (it) (e.shiftKey ? exclude : lock)(it.id);
		} else if (e.key === 'Escape') {
			if (open) e.preventDefault(); // Esc closes the list, it does not stop a search
			open = false;
		}
	}
</script>

{#snippet lockIcon()}
	<svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true">
		<rect x="2" y="5.5" width="8" height="5.5" rx="1" fill="currentColor" /><path
			d="M4 5.5V4a2 2 0 0 1 4 0v1.5"
			fill="none"
			stroke="currentColor"
			stroke-width="1.4"
		/>
	</svg>
{/snippet}
{#snippet banIcon()}
	<svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true">
		<circle cx="6" cy="6" r="4.3" fill="none" stroke="currentColor" stroke-width="1.4" /><path
			d="M3 9 9 3"
			stroke="currentColor"
			stroke-width="1.4"
		/>
	</svg>
{/snippet}

{#snippet list(ids: number[], kind: 'lock' | 'ban', label: string)}
	{#if ids.length}
		<div class="group">
			<span class="sub">{label}</span>
			<ul class="picked {kind}">
				{#each ids as id (id)}
					{@const it = byId.get(id)}
					<li title={it ? `${tr(it.name)}, ${slotLabels[it.slot]}, ${t.lvl(it.level)}` : undefined}>
						<span class="pic">
							{#if it}<ItemImg iconId={it.iconId} slot={it.slot} size={26} />{/if}
						</span>
						<span class="nm">{it ? tr(it.name) : `#${id}`}</span>
						<span class="kind" aria-hidden="true">
							{#if kind === 'lock'}{@render lockIcon()}{:else}{@render banIcon()}{/if}
						</span>
						<button
							type="button"
							class="rm"
							aria-label="{t.remove}{t.sep}{it ? tr(it.name) : id}"
							onclick={() => (kind === 'lock' ? (locked = locked.filter((x) => x !== id)) : (excluded = excluded.filter((x) => x !== id)))}
						>
							×
						</button>
					</li>
				{/each}
			</ul>
		</div>
	{/if}
{/snippet}

<div class="box">
	<div class="search">
		<input
			type="search"
			bind:value={query}
			placeholder={t.searchItem}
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
					<li role="option" aria-selected={i === highlighted} class:hl={i === highlighted}>
						<span class="pic"><ItemImg iconId={it.iconId} slot={it.slot} size={28} /></span>
						<span class="nm">
							{tr(it.name)}
							<small>{slotLabels[it.slot]}&nbsp;&nbsp;{t.lvl(it.level)}</small>
						</span>
						<button
							type="button"
							tabindex="-1"
							class="act"
							onmousedown={(e) => e.preventDefault()}
							onclick={() => lock(it.id)}
							aria-label={t.lockItem}
							title={t.lockItem}
						>
							{@render lockIcon()}<span class="act-t">{t.lockItem}</span>
						</button>
						<button
							type="button"
							tabindex="-1"
							class="act ban"
							onmousedown={(e) => e.preventDefault()}
							onclick={() => exclude(it.id)}
							aria-label={t.excludeItem}
							title={t.excludeItem}
						>
							{@render banIcon()}<span class="act-t">{t.excludeItem}</span>
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	</div>

	{@render list(locked, 'lock', t.lockedItems)}
	{@render list(excluded, 'ban', t.excludedItems)}

	<div class="group" role="group" aria-label={t.excludedTypes} title={t.excludedTypesHelp}>
		<span class="sub">{t.excludedTypes}</span>
		<div class="classes">
			{#each ITEM_CLASSES as c (c)}
				{@const on = excludedClasses.includes(c)}
				<button type="button" class="class" class:on aria-pressed={on} onclick={() => toggleClass(c)}>
					{#if on}{@render banIcon()}{/if}<span>{classLabels[c]}</span>
				</button>
			{/each}
		</div>
	</div>
</div>

<style>
	.box {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.search {
		position: relative;
	}
	input {
		width: 100%;
	}
	.group {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.sub {
		font-size: 0.72rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	/* Picked items: small tiles with the picture, two or three per row. */
	.picked {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
		gap: 6px;
	}
	.picked li {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
		padding: 4px 4px 4px 5px;
		border-radius: 9px;
		background: var(--panel-2);
		border: 1px solid var(--border);
	}
	.picked.lock li {
		border-color: color-mix(in srgb, var(--sand) 45%, var(--border));
	}
	.picked.ban .nm {
		color: var(--muted);
		text-decoration: line-through;
		text-decoration-color: color-mix(in srgb, var(--ko) 70%, transparent);
	}
	.picked.ban .pic {
		opacity: 0.55;
		filter: grayscale(0.7);
	}
	.classes {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.class {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 4px 11px;
		font-size: 0.8rem;
		font-weight: 700;
		white-space: nowrap;
		border-radius: 999px;
		background: transparent;
		border: 1px solid var(--border);
		color: var(--muted);
	}
	.class:hover {
		color: var(--text);
		border-color: var(--muted);
	}
	/* Excluded: struck through, as an excluded item is. */
	.class.on {
		color: var(--ko);
		border-color: color-mix(in srgb, var(--ko) 55%, var(--border));
	}
	.class.on span {
		text-decoration: line-through;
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
		min-width: 0;
		font-size: 0.84rem;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.kind {
		flex: none;
		display: grid;
		color: var(--sand);
	}
	.picked.ban .kind {
		color: var(--ko);
	}
	.rm {
		flex: none;
		width: 22px;
		height: 22px;
		padding: 0;
		border: none;
		background: transparent;
		color: var(--muted);
		font-size: 1rem;
		line-height: 1;
	}
	.rm:hover {
		color: var(--text);
		background: #2c2c2a;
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
		max-height: 340px;
		overflow: auto;
	}
	.menu li {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 5px 6px;
		border-radius: 6px;
	}
	.menu li.hl,
	.menu li:hover {
		background: var(--chip);
	}
	.menu .nm {
		display: flex;
		flex-direction: column;
		white-space: normal;
		line-height: 1.25;
	}
	.menu small {
		font-size: 0.72rem;
		color: var(--muted);
	}
	.act {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 3px 8px;
		font-size: 0.75rem;
		border-radius: 999px;
		color: var(--muted);
	}
	.act:hover {
		color: var(--sand);
		border-color: color-mix(in srgb, var(--sand) 55%, var(--border));
	}
	/* Narrow screens: icons only, the name keeps the room. */
	@media (max-width: 480px) {
		.act-t {
			display: none;
		}
		.act {
			padding: 6px 8px;
		}
	}
	.act.ban:hover {
		color: var(--ko);
		border-color: color-mix(in srgb, var(--ko) 55%, var(--border));
	}
</style>
