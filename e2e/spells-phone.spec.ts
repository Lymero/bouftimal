import { expect, test } from '@playwright/test';

test('on a touch screen, a tap on a spell shows it before picking it', async ({ page, isMobile }) => {
	test.skip(!isMobile, 'touch only');
	await page.goto('/');
	const tile = page.locator('.spell-tile').first();
	await tile.tap();
	const card = page.getByRole('dialog');
	await expect(card).toBeVisible();
	await expect(tile).not.toHaveClass(/\bon\b/); // not picked yet
	await card.getByRole('button', { name: 'Choisir' }).tap();
	await expect(tile).toHaveClass(/\bon\b/);
	await card.getByRole('button', { name: 'Plus' }).tap();
	await expect(tile.locator('.badge')).toHaveText('2');
	await page.locator('header').tap(); // a tap elsewhere closes it
	await expect(card).toBeHidden();
});
