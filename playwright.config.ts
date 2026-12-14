import { defineConfig, devices } from '@playwright/test';

/**
 * Browser smoke test of the built site (npm run build first): `npm run e2e`. PW_CHROMIUM points
 * at an already installed Chromium instead of Playwright's own download.
 */
export default defineConfig({
	testDir: 'e2e',
	timeout: 90_000,
	reporter: process.env.CI ? 'github' : 'list',
	use: {
		baseURL: 'http://localhost:4173',
		locale: 'fr-FR',
		trace: 'off',
		launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}
	},
	projects: [
		{ name: 'desktop', use: { ...devices['Desktop Chrome'] } },
		{ name: 'phone', use: { ...devices['Pixel 7'] } }
	],
	webServer: {
		command: 'npx vite preview --port 4173 --strictPort',
		port: 4173,
		reuseExistingServer: !process.env.CI
	}
});
