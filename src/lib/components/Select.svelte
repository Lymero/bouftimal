<script lang="ts" generics="T extends string | number">
	/**
	 * Drop-down list with the same menu as the stat picker, for short lists of plain options.
	 * Looks: `field` (like an input), `pill` (rounded, in option rows), `chip` (small, in the
	 * weapon row; `on` marks a value that is set).
	 */
	let {
		options,
		value = $bindable(),
		label,
		look = 'field',
		on = false,
		align = 'start'
	}: {
		options: Array<{ value: T; label: string }>;
		value: T;
		label: string;
		look?: 'field' | 'pill' | 'chip';
		on?: boolean;
		align?: 'start' | 'end';
	} = $props();

	let open = $state(false);
	let hl = $state(0);
	let root: HTMLElement | undefined = $state();
	const current = $derived(options.find((o) => o.value === value));

	function show() {
		open = true;
		hl = Math.max(
			0,
			options.findIndex((o) => o.value === value)
		);
	}
	function choose(v: T) {
		open = false;
		value = v;
		root?.querySelector<HTMLButtonElement>('.trigger')?.focus();
	}
	function onKey(e: KeyboardEvent) {
		const n = options.length;
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			if (!open) show();
			else if (n) hl = (hl + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
		} else if (open && (e.key === 'Enter' || e.key === ' ')) {
			e.preventDefault();
			if (options[hl]) choose(options[hl].value);
		} else if (open && (e.key === 'Escape' || e.key === 'Tab')) {
			if (e.key === 'Escape') {
				e.preventDefault(); // Esc closes the menu, it does not stop a search
				e.stopPropagation();
			}
			open = false;
		}
	}
	function onWindowClick(e: MouseEvent) {
		if (open && root && !root.contains(e.target as Node)) open = false;
	}
</script>

<svelte:window onclick={onWindowClick} />

<div class="select {look}" class:end={align === 'end'} bind:this={root}>
	<button
		type="button"
		class="trigger"
		class:on
		aria-haspopup="listbox"
		aria-expanded={open}
		aria-label="{label} : {current?.label ?? ''}"
		title={look === 'chip' ? label : undefined}
		onclick={() => (open ? (open = false) : show())}
		onkeydown={onKey}
	>
		{#if look === 'chip'}
			<!-- every label in one cell: the chip is as wide as the longest, so picking one moves nothing -->
			<span class="nm stack">
				{#each options as o (o.value)}<span class:off={o.value !== value}>{o.label}</span>{/each}
			</span>
		{:else}
			<span class="nm">{current?.label ?? '—'}</span>
		{/if}
		<svg class="chev" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
			<path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
		</svg>
	</button>
	{#if open}
		<div class="dd-menu">
			<ul role="listbox" aria-label={label}>
				{#each options as o, i (o.value)}
					<li role="option" aria-selected={o.value === value}>
						<button
							type="button"
							tabindex="-1"
							class:hl={i === hl}
							class:on={o.value === value}
							onmousedown={(e) => e.preventDefault()}
							onmouseenter={() => (hl = i)}
							onclick={() => choose(o.value)}
						>
							{o.label}
						</button>
					</li>
				{/each}
			</ul>
		</div>
	{/if}
</div>

<style>
	.select {
		position: relative;
		min-width: 0;
	}
	.trigger {
		width: 100%;
		display: flex;
		align-items: center;
		gap: 8px;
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
	.field .trigger {
		font-size: 0.92rem;
	}
	.pill .trigger {
		padding: 5px 12px 5px 14px;
		font-size: 0.8rem;
		font-weight: 600;
		border-radius: 999px;
		border-color: var(--line);
		background: var(--panel);
	}
	.chip .trigger {
		gap: 4px;
		min-height: 28px;
		padding: 2px 6px;
		border-radius: 7px;
		background: transparent;
		color: var(--muted);
		font-size: 0.72rem;
		font-weight: 600;
	}
	.stack {
		display: inline-grid;
		justify-items: center;
	}
	.stack > span {
		grid-area: 1 / 1;
	}
	.stack > .off {
		visibility: hidden;
	}
	.chip .trigger.on {
		color: var(--text);
		border-color: var(--muted);
	}
	.dd-menu {
		width: max-content;
		min-width: 100%;
	}
	.end .dd-menu {
		left: auto;
		right: 0;
	}
</style>
