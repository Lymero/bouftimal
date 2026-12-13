<script lang="ts">
	let { size = 28 }: { size?: number } = $props();
</script>

<!-- A Dracorune: a cut gem with a dragon-eye slit. -->
<svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
	<path d="M16 1.5 29 10v12L16 30.5 3 22V10Z" fill="#c9b98f" />
	<path d="M16 1.5 29 10 16 16 3 10Z" fill="#e8dfc6" />
	<path d="M16 16v14.5L3 22V10Z" fill="#968660" />
	<path d="M16 8.5c3.2 2.4 3.2 12.6 0 15-3.2-2.4-3.2-12.6 0-15Z" fill="#171716" />
</svg>
