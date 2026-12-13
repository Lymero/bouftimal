<script lang="ts">
	let { size = 28 }: { size?: number } = $props();
	// Unique gradient ids: the mark appears several times on one page.
	const uid = $props.id();
</script>

<!-- The app's mark: a dragon egg held in a cog (an item plus the solver). -->
<svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
	<defs>
		<linearGradient id="{uid}-g" x1="0" y1="0" x2="0" y2="1">
			<stop offset="0" stop-color="#e4ded0" />
			<stop offset="1" stop-color="#a59e8f" />
		</linearGradient>
		<radialGradient id="{uid}-e" cx=".38" cy=".32" r=".8">
			<stop offset="0" stop-color="#ffe7a6" />
			<stop offset=".55" stop-color="#e9bf5c" />
			<stop offset="1" stop-color="#b8842e" />
		</radialGradient>
	</defs>
	<path
		d="M13.62 4.85 L14.16 1.92 L17.84 1.92 L18.38 4.85 L22.20 6.44 L24.65 4.74 L27.26 7.35 L25.56 9.80 L27.15 13.62 L30.08 14.16 L30.08 17.84 L27.15 18.38 L25.56 22.20 L27.26 24.65 L24.65 27.26 L22.20 25.56 L18.38 27.15 L17.84 30.08 L14.16 30.08 L13.62 27.15 L9.80 25.56 L7.35 27.26 L4.74 24.65 L6.44 22.20 L4.85 18.38 L1.92 17.84 L1.92 14.16 L4.85 13.62 L6.44 9.80 L4.74 7.35 L7.35 4.74 L9.80 6.44Z"
		fill="url(#{uid}-g)"
		stroke="url(#{uid}-g)"
		stroke-width="1.4"
		stroke-linejoin="round"
	/>
	<circle cx="16" cy="16" r="9.3" fill="#1b1a18" />
	<circle cx="16" cy="16" r="9.3" fill="none" stroke="#000" stroke-opacity=".35" stroke-width="1" />
	<path
		d="M16 8.6c3.4 0 5.7 4.9 5.7 8.2 0 3.2-2.6 5.2-5.7 5.2s-5.7-2-5.7-5.2c0-3.3 2.3-8.2 5.7-8.2Z"
		fill="url(#{uid}-e)"
	/>
	<circle cx="18.4" cy="16.4" r="1.25" fill="#9a6b22" fill-opacity=".75" />
	<circle cx="15.2" cy="19.3" r=".85" fill="#9a6b22" fill-opacity=".75" />
	<circle cx="19" cy="12.9" r=".7" fill="#9a6b22" fill-opacity=".6" />
	<path
		d="M13.4 12.6c.5-1.4 1.3-2.4 2.1-2.7"
		fill="none"
		stroke="#fff"
		stroke-opacity=".8"
		stroke-width="1.1"
		stroke-linecap="round"
	/>
</svg>
