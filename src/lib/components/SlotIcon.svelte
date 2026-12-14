<script lang="ts">
	import type { SlotKind } from '#lib/core/types.ts';

	let { slot, size = 26 }: { slot: SlotKind | 'companion'; size?: number } = $props();
</script>

<!-- Simple line glyphs for the gear slots (drawn for this app). -->
<svg
	width={size}
	height={size}
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width="1.7"
	stroke-linecap="round"
	stroke-linejoin="round"
	aria-hidden="true"
>
	{#if slot === 'hat'}
		<path d="M4 17h16M7 17c0-5 2-9 5-11 3 2 5 6 5 11" /><path d="M9.5 12.5h5" />
	{:else if slot === 'amulet'}
		<path d="M6 3l6 9 6-9" /><circle cx="12" cy="16" r="4" /><circle cx="12" cy="16" r="1.2" fill="currentColor" />
	{:else if slot === 'ring'}
		<circle cx="12" cy="14.5" r="5.5" /><path d="M9.5 6.5 12 4l2.5 2.5L12 9Z" />
	{:else if slot === 'belt'}
		<path d="M3 10h18v5H3z" /><rect x="9.5" y="8.5" width="5" height="8" rx="1" />
	{:else if slot === 'boots'}
		<path d="M8 3h5v9l6 3v4H6l-1-4 3-3z" /><path d="M6 19h13" />
	{:else if slot === 'weapon'}
		<path d="M19 3l-9.5 9.5M19 3v4l-8 8M19 3h-4L7 11" /><path d="M6.5 13.5l4 4M8 16l-4 4" />
	{:else if slot === 'shield'}
		<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z" /><path d="M12 7v10" />
	{:else if slot === 'cape'}
		<path d="M8 4h8l1 3 3 13H4L7 7z" /><path d="M8 4c1 2 7 2 8 0" />
	{:else if slot === 'pet'}
		<circle cx="7" cy="9" r="1.8" /><circle cx="11" cy="6.5" r="1.8" /><circle cx="15.5" cy="7.5" r="1.8" /><circle
			cx="18"
			cy="11.5"
			r="1.8"
		/><path d="M8.5 17c0-3 2-5 4-5s4 2 3.5 4.5c-.3 2-2.5 2.5-4 2-1.5.5-3.5.5-3.5-1.5z" />
	{:else if slot === 'companion'}
		<circle cx="12" cy="8" r="3.5" /><path d="M5 20c.5-4 3.5-6.5 7-6.5s6.5 2.5 7 6.5" />
	{:else}
		<path d="M12 3c4 0 6.5 5.5 6.5 10A6.5 6.5 0 0 1 5.5 13C5.5 8.5 8 3 12 3z" /><path d="M8.5 12c1-1.5 2.5-1.5 3.5 0s2.5 1.5 3.5 0" />
	{/if}
</svg>
