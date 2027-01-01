<script lang="ts">
	import type { Breed } from '#lib/core/types.ts';
	import { breedIconUrl } from '#lib/icons.ts';
	import { t, tr } from '#lib/i18n/index.ts';

	/** Class picker: a select-like button with the class symbol, opening a grid of every class. */
	let { breeds, value = $bindable() }: { breeds: Breed[]; value: number } = $props();

	let open = $state(false);
	let root: HTMLElement | undefined = $state();
	const current = $derived(breeds.find((b) => b.id === value));
	const failed = $state<Record<number, boolean>>({});

	function pick(id: number) {
		value = id;
		open = false;
		root?.querySelector<HTMLButtonElement>('.trigger')?.focus();
	}
	function onWindowClick(e: MouseEvent) {
		if (open && root && !root.contains(e.target as Node)) open = false;
	}
	function onKey(e: KeyboardEvent) {
		if (open && e.key === 'Escape') {
			e.preventDefault(); // Esc closes the menu, it does not stop a search
			open = false;
			root?.querySelector<HTMLButtonElement>('.trigger')?.focus();
		}
	}
</script>

<svelte:window onclick={onWindowClick} onkeydown={onKey} />

{#snippet symbol(b: Breed, size: number)}
	{#if !failed[b.id]}
		<img src={breedIconUrl(b.id)} alt="" width={size} height={size} onerror={() => (failed[b.id] = true)} />
	{:else}
		<span class="ini" style:width="{size}px" style:height="{size}px">{tr(b.name).slice(0, 1)}</span>
	{/if}
{/snippet}

<div class="breed" bind:this={root}>
	<button
		type="button"
		class="trigger"
		aria-haspopup="listbox"
		aria-expanded={open}
		aria-label="{t.breed}{t.sep}{current ? tr(current.name) : ''}"
		onclick={() => (open = !open)}
	>
		{#if current}{@render symbol(current, 22)}<span class="nm">{tr(current.name)}</span>{/if}
		<svg class="chev" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
			<path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
		</svg>
	</button>
	{#if open}
		<ul class="menu" role="listbox" aria-label={t.breed}>
			{#each breeds as b (b.id)}
				<li role="option" aria-selected={b.id === value}>
					<button type="button" class:on={b.id === value} onclick={() => pick(b.id)}>
						{@render symbol(b, 26)}<span>{tr(b.name)}</span>
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.breed {
		position: relative;
	}
	.trigger {
		width: 100%;
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 5px 10px 5px 7px;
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
		transition: transform 0.15s;
	}
	.trigger[aria-expanded='true'] .chev {
		transform: rotate(180deg);
	}
	img {
		flex: none;
		display: block;
		object-fit: contain;
	}
	.ini {
		flex: none;
		display: grid;
		place-items: center;
		border-radius: 50%;
		background: var(--chip);
		color: var(--muted);
		font-size: 0.7rem;
		font-weight: 700;
	}
	.menu {
		position: absolute;
		z-index: 30;
		left: 0;
		top: calc(100% + 4px);
		width: max(100%, 420px);
		max-width: calc(100vw - 32px);
		margin: 0;
		padding: 6px;
		list-style: none;
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 2px;
		background: var(--panel);
		border: 1px solid var(--line);
		border-radius: 10px;
		box-shadow: 0 12px 30px rgb(0 0 0 / 0.45);
	}
	.menu button {
		width: 100%;
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 6px 8px;
		border: none;
		border-radius: 7px;
		background: transparent;
		color: var(--text);
		font-size: 0.84rem;
		text-align: left;
	}
	.menu button:hover,
	.menu button:focus-visible {
		background: var(--chip);
	}
	/* The pick is a filled cell, the same size as the others: nothing shifts. */
	.menu button.on {
		background: var(--chip);
		box-shadow: inset 0 0 0 1px var(--line);
		font-weight: 700;
	}
</style>
