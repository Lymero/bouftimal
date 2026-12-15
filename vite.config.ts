import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

/**
 * Short hash of the game data, added to its URL (`data/game.json?v=…`): a data refresh gets a new
 * URL, so no browser or CDN keeps serving the old file.
 */
function gameDataVersion(): string {
	try {
		return createHash('sha256').update(readFileSync('static/data/game.json')).digest('hex').slice(0, 12);
	} catch {
		return 'missing'; // no data yet: the page says so when it loads
	}
}

export default defineConfig({
	plugins: [
		sveltekit({
			adapter: adapter(),
			paths: { base: (process.env.BASE_PATH ?? '') as '' | `/${string}` },
			// Everything (data, icons, fonts, workers, HiGHS) is served with the page: allow only
			// the page's own origin. Prerendered pages get it as a <meta> tag with the hash of
			// SvelteKit's inline start script. Inline styles stay allowed: Svelte and Vite use them.
			csp: {
				mode: 'auto',
				directives: {
					'default-src': ['self'],
					'script-src': ['self'],
					'worker-src': ['self'],
					'style-src': ['self', 'unsafe-inline'],
					'img-src': ['self', 'data:'],
					'font-src': ['self', 'data:'],
					'connect-src': ['self'],
					'object-src': ['none'],
					'base-uri': ['self'],
					'form-action': ['self']
				}
			}
		})
	],
	define: { __GAME_DATA_VERSION__: JSON.stringify(gameDataVersion()) },
	worker: { format: 'es' },
	test: {
		include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
		environment: 'node',
		testTimeout: 60000
	}
});
