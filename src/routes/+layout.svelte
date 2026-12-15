<script lang="ts">
	import '@fontsource-variable/outfit';
	import '@fontsource-variable/nunito';
	import '../app.css';
	import { onMount } from 'svelte';

	let { children } = $props();

	// The text shown until the app starts, for crawlers (see src/lib/seo.ts): the app replaces it.
	onMount(() => document.getElementById('seo-intro')?.remove());
</script>

{@render children()}
