<script lang="ts">
	import { spellIconUrl } from '#lib/icons.ts';

	/** A spell's picture; renders nothing when there is none or it fails to load. */
	let { iconId, size = 28 }: { iconId?: number; size?: number } = $props();

	let failed = $state(false);
	const src = $derived(spellIconUrl(iconId));
	$effect(() => {
		void src;
		failed = false;
	});
</script>

{#if src && !failed}
	<img {src} alt="" width={size} height={size} loading="lazy" decoding="async" onerror={() => (failed = true)} />
{/if}

<style>
	img {
		flex: none;
		border-radius: 6px;
		object-fit: cover;
		display: block;
	}
</style>
