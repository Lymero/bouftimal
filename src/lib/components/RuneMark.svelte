<script lang="ts">
	let { size = 28 }: { size?: number } = $props();
</script>

<!-- The app's mark: a rune diamond with a dragon-eye slit, on a light tile. -->
<svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
	<rect x="2.5" y="2.5" width="27" height="27" rx="8" fill="#e9dfc4" />
	<path d="M16 6.5 24.5 16 16 25.5 7.5 16Z" fill="none" stroke="#1d1c19" stroke-width="2.2" stroke-linejoin="round" />
	<path d="M16 11c2 1.6 2 8.4 0 10-2-1.6-2-8.4 0-10Z" fill="#1d1c19" />
</svg>
