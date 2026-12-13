<script lang="ts">
	import type { SlotKind } from '#lib/core/types.ts';
	import { itemIconUrl } from '#lib/icons.ts';
	import SlotIcon from './SlotIcon.svelte';

	/** The item's picture, or the slot's line icon when there is none. */
	let { iconId, slot, size = 26 }: { iconId?: number; slot: SlotKind | 'companion'; size?: number } = $props();

	let failed = $state(false);
	const src = $derived(itemIconUrl(iconId));
	$effect(() => {
		void src;
		failed = false;
	});
</script>

{#if src && !failed}
	<img {src} alt="" width={size} height={size} loading="lazy" decoding="async" onerror={() => (failed = true)} />
{:else}
	<SlotIcon {slot} size={Math.round(size * 0.6)} />
{/if}

<style>
	img {
		object-fit: contain;
		display: block;
	}
</style>
