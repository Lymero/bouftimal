import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * The whole site in a real browser: data, workers, HiGHS (WebAssembly) and the
 * Content-Security-Policy together, which the unit tests can't cover.
 */
const data = JSON.parse(readFileSync(new URL('../static/data/game.json', import.meta.url), 'utf8')) as {
	spells: Array<{ id: number; breedId: number }>;
};
const spell = data.spells.find((s) => s.breedId === 17)!; // a Huppermage spell

/** An old-format share link (#q=, src/lib/share.ts) with a short search: old links must keep opening. */
const link = (q: object) => '/#q=' + Buffer.from(JSON.stringify({ ...q, v: 2 })).toString('base64url');

test('a short search shows a build, which the link then carries, with no console error', async ({ page, isMobile }) => {
	const errors: string[] = [];
	page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
	page.on('pageerror', (e) => errors.push(e.message));
	await page.goto(link({ combo: [{ spellId: spell.id, casts: 1 }], timeLimit: 5, alternatives: 0 }));
	const go = page.getByRole('button', { name: 'Optimiser' });
	await expect(go).toBeEnabled({ timeout: 15_000 }); // the data is loaded
	await go.click();
	// the search ends (the button comes back) and a build with its DofusBook link is shown
	await expect(page.getByRole('link', { name: /Ouvrir dans DofusBook/ })).toBeVisible({ timeout: 30_000 });
	await expect(go).toBeVisible();
	// the results (and their "more time" button) fit the screen
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()!.width);
	// the address now carries the build: opening it shows the build without a search
	expect(page.url()).toContain('#s=');
	await page.reload();
	await expect(page.getByText('Ouvert depuis un lien')).toBeVisible({ timeout: 15_000 });
	await expect(page.getByRole('link', { name: /Ouvrir dans DofusBook/ })).toBeVisible();
	if (isMobile) {
		// phone: a tapped item opens as a sheet that stays while the page scrolls, closed by its ×
		await page.locator('.results .slot').nth(2).tap();
		const card = page.locator('#item-tip');
		await expect(card).toBeVisible();
		await page.mouse.wheel(0, 300);
		await page.waitForTimeout(300);
		await expect(card).toBeVisible();
		await card.getByRole('button', { name: 'Fermer' }).tap();
		await expect(card).toBeHidden();
	}
	expect(errors).toEqual([]);
});

test('the page does not scroll sideways', async ({ page }) => {
	await page.goto('/');
	await expect(page.getByRole('button', { name: 'Optimiser' })).toBeEnabled({ timeout: 15_000 });
	const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
	expect(overflow).toBe(0);
});

test('Ctrl + Enter starts a search, Esc stops it; the footer dates the data', async ({ page, isMobile }) => {
	test.skip(isMobile, 'keyboard shortcuts are for desktop');
	await page.goto(link({ combo: [{ spellId: spell.id, casts: 1 }], timeLimit: 30, alternatives: 0 }));
	await expect(page.getByRole('button', { name: 'Optimiser' })).toBeEnabled({ timeout: 15_000 });
	await expect(page.locator('footer')).toContainText('DofusDB, données du');
	await page.keyboard.press('Control+Enter');
	await expect(page.getByRole('button', { name: 'Arrêter' })).toBeVisible();
	await page.waitForTimeout(3000);
	await page.keyboard.press('Escape');
	await expect(page.getByRole('button', { name: 'Optimiser' })).toBeVisible({ timeout: 5000 });
});
