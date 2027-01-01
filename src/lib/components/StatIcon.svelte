<script lang="ts" module>
	/** The app's own small stat glyphs (not game art): a shape per kind of stat, coloured by element. */
	type Shape =
		| 'star'
		| 'chevrons'
		| 'target'
		| 'heart'
		| 'eye'
		| 'gem'
		| 'paw'
		| 'burst'
		| 'bolt'
		| 'sword'
		| 'plus'
		| 'clock'
		| 'coin'
		| 'bag'
		| 'lock'
		| 'feather'
		| 'shield'
		| 'dot';

	const C = {
		gold: '#e7c77a',
		green: '#8fc97a',
		teal: '#7fc4b8',
		red: '#e07a7a',
		violet: '#b49be0',
		earth: '#c39a64',
		fire: '#e2794f',
		water: '#5aa7e0',
		air: '#7cc48a',
		neutral: '#a9a59b',
		light: '#d9d4c7',
		muted: '#8b877d'
	};
	const EL: Record<string, string> = { neutral: C.neutral, earth: C.earth, fire: C.fire, water: C.water, air: C.air };

	function glyph(stat: string): [Shape, string] {
		const fixed: Record<string, [Shape, string]> = {
			ap: ['star', C.gold],
			apReduction: ['star', C.muted],
			apParry: ['shield', C.gold],
			mp: ['chevrons', C.green],
			mpReduction: ['chevrons', C.muted],
			mpParry: ['shield', C.green],
			range: ['target', C.teal],
			vitality: ['heart', C.red],
			wisdom: ['eye', C.violet],
			strength: ['gem', C.earth],
			intelligence: ['gem', C.fire],
			chance: ['gem', C.water],
			agility: ['gem', C.air],
			summons: ['paw', C.light],
			crit: ['burst', C.gold],
			critDamage: ['burst', C.fire],
			critRes: ['shield', C.gold],
			power: ['bolt', C.gold],
			weaponPower: ['bolt', C.muted],
			trapPower: ['bolt', C.muted],
			damage: ['sword', C.light],
			heals: ['plus', C.green],
			initiative: ['clock', C.light],
			prospecting: ['coin', C.gold],
			pods: ['bag', C.earth],
			lock: ['lock', C.light],
			dodge: ['feather', C.light],
			resPctAll: ['shield', C.light],
			resPctMain: ['shield', C.light],
			// the two kinds of overs the search shares out by itself
			pctPerItem: ['sword', C.light],
			resPerItem: ['shield', C.light],
			resFixedAll: ['shield', C.light]
		};
		if (fixed[stat]) return fixed[stat];
		const el = /^(neutral|earth|fire|water|air)(Damage|ResPct|Res)$/.exec(stat);
		if (el) return [el[2] === 'Damage' ? 'sword' : 'shield', EL[el[1]]];
		if (/Res(Pct)?$|reflect/.test(stat)) return ['shield', C.muted];
		if (/Dmg|Damage/.test(stat)) return ['sword', C.muted];
		return ['dot', C.muted];
	}
</script>

<script lang="ts">
	let { stat, size = 14 }: { stat: string; size?: number } = $props();
	const g = $derived(glyph(stat));
</script>

<svg class="stat-icon" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" style:color={g[1]}>
	{#if g[0] === 'star'}
		<path d="M8 1.5l1.9 4 4.4.5-3.3 3 .9 4.4L8 11.2l-3.9 2.2.9-4.4-3.3-3 4.4-.5Z" fill="currentColor" />
	{:else if g[0] === 'chevrons'}
		<path
			d="M3 3.5 7.5 8 3 12.5M8.5 3.5 13 8l-4.5 4.5"
			fill="none"
			stroke="currentColor"
			stroke-width="2"
			stroke-linecap="round"
			stroke-linejoin="round"
		/>
	{:else if g[0] === 'target'}
		<circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.6" /><circle cx="8" cy="8" r="2.4" fill="currentColor" />
	{:else if g[0] === 'heart'}
		<path d="M8 13.8S2 10.2 2 6.2A3.1 3.1 0 0 1 8 4.6a3.1 3.1 0 0 1 6 1.6c0 4-6 7.6-6 7.6Z" fill="currentColor" />
	{:else if g[0] === 'eye'}
		<path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z" fill="none" stroke="currentColor" stroke-width="1.5" /><circle
			cx="8"
			cy="8"
			r="2.2"
			fill="currentColor"
		/>
	{:else if g[0] === 'gem'}
		<path d="M8 1.5 13.5 8 8 14.5 2.5 8Z" fill="currentColor" /><path
			d="M8 1.5 5.5 8 8 14.5"
			fill="none"
			stroke="#000"
			stroke-opacity=".25"
			stroke-width="1"
		/>
	{:else if g[0] === 'paw'}
		<circle cx="4.2" cy="6.5" r="1.5" fill="currentColor" /><circle cx="6.8" cy="3.8" r="1.5" fill="currentColor" /><circle
			cx="9.8"
			cy="3.8"
			r="1.5"
			fill="currentColor"
		/><circle cx="12.2" cy="6.5" r="1.5" fill="currentColor" /><path
			d="M8 7.5c2.3 0 4 2.6 4 4.3 0 1.3-1 1.8-2 1.8-.8 0-1.3-.4-2-.4s-1.2.4-2 .4c-1 0-2-.5-2-1.8 0-1.7 1.7-4.3 4-4.3Z"
			fill="currentColor"
		/>
	{:else if g[0] === 'burst'}
		<path d="M8 1l1.4 4.1L13.6 3l-2.1 4.2L15 8.9l-4.3.9.9 4.3L8 11.6 4.4 14.1l.9-4.3L1 8.9l3.5-1.7L2.4 3l4.2 2.1Z" fill="currentColor" />
	{:else if g[0] === 'bolt'}
		<path d="M9.5 1 3 9h4.2L6.5 15 13 7H8.8Z" fill="currentColor" />
	{:else if g[0] === 'sword'}
		<path
			d="M13.5 2.5 6.8 9.2M10 2.5h3.5V6"
			fill="none"
			stroke="currentColor"
			stroke-width="1.8"
			stroke-linecap="round"
			stroke-linejoin="round"
		/><path d="M4 8.5l3.5 3.5M5.7 10.3 2.5 13.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
	{:else if g[0] === 'plus'}
		<path d="M8 2.5v11M2.5 8h11" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" />
	{:else if g[0] === 'clock'}
		<circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.6" /><path
			d="M8 4.5V8l2.5 1.6"
			fill="none"
			stroke="currentColor"
			stroke-width="1.6"
			stroke-linecap="round"
		/>
	{:else if g[0] === 'coin'}
		<circle cx="8" cy="8" r="6" fill="currentColor" /><circle
			cx="8"
			cy="8"
			r="3.6"
			fill="none"
			stroke="#000"
			stroke-opacity=".3"
			stroke-width="1.2"
		/>
	{:else if g[0] === 'bag'}
		<path d="M5.5 5V4a2.5 2.5 0 0 1 5 0v1" fill="none" stroke="currentColor" stroke-width="1.5" /><path
			d="M3 5.5h10l-1 8.5H4Z"
			fill="currentColor"
		/>
	{:else if g[0] === 'lock'}
		<rect x="3" y="7" width="10" height="7.5" rx="1.5" fill="currentColor" /><path
			d="M5.3 7V5a2.7 2.7 0 0 1 5.4 0v2"
			fill="none"
			stroke="currentColor"
			stroke-width="1.6"
		/>
	{:else if g[0] === 'feather'}
		<path
			d="M13.5 2.5C8 3 4.5 6.5 4 12l-1.5 1.5M4 12c5.5-.5 9-4 9.5-9.5"
			fill="none"
			stroke="currentColor"
			stroke-width="1.6"
			stroke-linecap="round"
			stroke-linejoin="round"
		/><path d="M6.5 9.5 10 6" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" />
	{:else if g[0] === 'shield'}
		<path d="M8 1.5 13.5 3.5v4c0 3.6-2.4 6-5.5 7-3.1-1-5.5-3.4-5.5-7v-4Z" fill="currentColor" />
	{:else}
		<circle cx="8" cy="8" r="3" fill="currentColor" />
	{/if}
</svg>

<style>
	.stat-icon {
		flex: none;
		display: block;
	}
</style>
