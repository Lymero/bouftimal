<script lang="ts">
	let { size = 28 }: { size?: number } = $props();
	// Unique gradient id: the mark appears several times on one page.
	const uid = $props.id();
</script>

<!-- The app's mark: a bouftou in a gauge ring that is almost full (an optimised build). -->
<svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
	<defs>
		<linearGradient id="{uid}-r" gradientUnits="userSpaceOnUse" x1="4.5" y1="59.5" x2="59.5" y2="23.75">
			<stop offset="0" stop-color="#a89d84" />
			<stop offset=".55" stop-color="#c9b98f" />
			<stop offset="1" stop-color="#f0d58a" />
		</linearGradient>
	</defs>
	<path
		d="M12.55 51.45 A27.5 27.5 0 1 1 51.45 51.45"
		fill="none"
		stroke="#2a221a"
		stroke-width="9.6"
		stroke-linecap="round"
		stroke-linejoin="round"
	/>
	<path
		d="M12.55 51.45 A27.5 27.5 0 1 1 51.45 51.45"
		fill="none"
		stroke="#45433e"
		stroke-width="6.4"
		stroke-linecap="round"
		stroke-linejoin="round"
	/>
	<path
		d="M12.55 51.45 A27.5 27.5 0 1 1 57.5 42.3"
		fill="none"
		stroke="url(#{uid}-r)"
		stroke-width="6.4"
		stroke-linecap="round"
		stroke-linejoin="round"
	/>
	<circle cx="57.5" cy="42.3" r="3.97" fill="#f0d58a" stroke="#2a221a" stroke-width="1.6" />
	<path
		d="M26.5 22 C23.5 13, 13 12, 12 19 C11 26, 18 27.5, 20 23.5"
		fill="none"
		stroke="#2a221a"
		stroke-width="7.8"
		stroke-linecap="round"
		stroke-linejoin="round"
	/>
	<path
		d="M 37.5 22 C 40.5 13 51 12 52 19 C 53 26 46 27.5 44 23.5"
		fill="none"
		stroke="#2a221a"
		stroke-width="7.8"
		stroke-linecap="round"
		stroke-linejoin="round"
	/>
	<path
		d="M26.5 22 C23.5 13, 13 12, 12 19 C11 26, 18 27.5, 20 23.5"
		fill="none"
		stroke="#c9a467"
		stroke-width="5"
		stroke-linecap="round"
		stroke-linejoin="round"
	/>
	<path
		d="M 37.5 22 C 40.5 13 51 12 52 19 C 53 26 46 27.5 44 23.5"
		fill="none"
		stroke="#c9a467"
		stroke-width="5"
		stroke-linecap="round"
		stroke-linejoin="round"
	/>
	<circle cx="32" cy="35.5" r="13.5" fill="#2a221a" />
	<circle cx="32" cy="24.3" r="7.5" fill="#2a221a" />
	<circle cx="38.58" cy="26.44" r="7.5" fill="#2a221a" />
	<circle cx="42.65" cy="32.04" r="7.5" fill="#2a221a" />
	<circle cx="42.65" cy="38.96" r="7.5" fill="#2a221a" />
	<circle cx="38.58" cy="44.56" r="7.5" fill="#2a221a" />
	<circle cx="32" cy="46.7" r="7.5" fill="#2a221a" />
	<circle cx="25.42" cy="44.56" r="7.5" fill="#2a221a" />
	<circle cx="21.35" cy="38.96" r="7.5" fill="#2a221a" />
	<circle cx="21.35" cy="32.04" r="7.5" fill="#2a221a" />
	<circle cx="25.42" cy="26.44" r="7.5" fill="#2a221a" />
	<circle cx="32" cy="35.5" r="12" fill="#efe8d6" />
	<circle cx="32" cy="24.3" r="6" fill="#efe8d6" />
	<circle cx="38.58" cy="26.44" r="6" fill="#efe8d6" />
	<circle cx="42.65" cy="32.04" r="6" fill="#efe8d6" />
	<circle cx="42.65" cy="38.96" r="6" fill="#efe8d6" />
	<circle cx="38.58" cy="44.56" r="6" fill="#efe8d6" />
	<circle cx="32" cy="46.7" r="6" fill="#efe8d6" />
	<circle cx="25.42" cy="44.56" r="6" fill="#efe8d6" />
	<circle cx="21.35" cy="38.96" r="6" fill="#efe8d6" />
	<circle cx="21.35" cy="32.04" r="6" fill="#efe8d6" />
	<circle cx="25.42" cy="26.44" r="6" fill="#efe8d6" />
	<ellipse cx="32" cy="38.7" rx="8.4" ry="8" fill="#4a3b2d" />
	<circle cx="26.8" cy="31.1" r="4.16" fill="#efe8d6" />
	<circle cx="32" cy="29.9" r="4.48" fill="#efe8d6" />
	<circle cx="37.2" cy="31.1" r="4.16" fill="#efe8d6" />
	<circle cx="28.32" cy="38.06" r="2.16" fill="#f8f4ea" />
	<circle cx="28.72" cy="38.3" r="1.16" fill="#1a140f" />
	<circle cx="35.68" cy="38.06" r="2.16" fill="#f8f4ea" />
	<circle cx="36.08" cy="38.3" r="1.16" fill="#1a140f" />
	<ellipse cx="32" cy="43.18" rx="2.4" ry="1.44" fill="#c9a467" />
</svg>
