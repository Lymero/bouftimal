<script lang="ts">
	/** A small, quiet info icon; its text shows on hover, focus or tap. */
	let { text, align = 'start' }: { text: string; align?: 'start' | 'end' } = $props();
</script>

<button type="button" class="hint {align}" aria-label={text}>
	<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
		<circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-width="1.3" />
		<path d="M8 7.2v4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
		<circle cx="8" cy="4.9" r="0.9" fill="currentColor" />
	</svg>
	<span class="tip" aria-hidden="true">{text}</span>
</button>

<style>
	.hint {
		position: relative;
		display: inline-grid;
		place-items: center;
		width: 20px;
		height: 20px;
		color: var(--muted);
		opacity: 0.6;
		cursor: help;
		padding: 0;
		border: none;
		background: transparent;
		border-radius: 50%;
		vertical-align: middle;
	}
	.hint:hover,
	.hint:focus-visible {
		opacity: 1;
		background: transparent;
	}
	.tip {
		position: absolute;
		top: calc(100% + 6px);
		z-index: 20;
		width: max-content;
		max-width: 260px;
		padding: 7px 10px;
		border-radius: 8px;
		background: #2a2a28;
		border: 1px solid var(--line);
		box-shadow: 0 8px 24px rgb(0 0 0 / 0.45);
		color: var(--text);
		font-family: var(--body);
		font-size: 0.8rem;
		font-weight: 500;
		line-height: 1.35;
		letter-spacing: 0;
		text-transform: none;
		text-align: left;
		white-space: normal;
		opacity: 0;
		visibility: hidden;
		transition: opacity 0.12s;
		pointer-events: none;
	}
	.end .tip {
		right: -4px;
	}
	.start .tip {
		left: -4px;
	}
	.hint:hover .tip,
	.hint:focus .tip {
		opacity: 1;
		visibility: visible;
	}
</style>
