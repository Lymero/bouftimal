import { expect, test } from '@playwright/test';

test('on a touch screen, one tap picks a spell and shows its card', async ({ page, isMobile }) => {
	test.skip(!isMobile, 'touch only');
	await page.goto('/');
	const tiles = page.locator('.spell-tile');
	const tile = tiles.first();
	await tile.tap();
	await expect(tile).toHaveClass(/\bon\b/);
	const card = page.getByRole('dialog');
	await expect(card).toBeVisible();
	await card.getByRole('button', { name: 'Plus' }).tap();
	await expect(tile.locator('.badge')).toHaveText('2');
	await page.locator('header').tap(); // a tap elsewhere closes it
	await expect(card).toBeHidden();
	await expect(tile.locator('.badge')).toHaveText('2');
});

test('on a touch screen, spells are picked one after the other, and a second tap takes one off', async ({ page, isMobile }) => {
	test.skip(!isMobile, 'touch only');
	await page.goto('/');
	const tiles = page.locator('.spell-tile');
	await expect(tiles.first()).toBeVisible();
	const count = await tiles.count();
	// the card never covers the next tile: Playwright's tap would wait for it to be uncovered
	for (let i = 0; i < count; i++) {
		await tiles.nth(i).tap();
		await expect(tiles.nth(i)).toHaveClass(/\bon\b/);
		// and it stays right by the spell tapped
		const [tile, card] = [await tiles.nth(i).boundingBox(), await page.getByRole('dialog').boundingBox()];
		const gap = Math.max(tile!.y - (card!.y + card!.height), card!.y - (tile!.y + tile!.height));
		expect(gap).toBeGreaterThanOrEqual(0);
		expect(gap).toBeLessThan(12);
	}
	await expect(page.getByText(`${count} sorts choisis`)).toBeVisible();
	const last = tiles.nth(count - 1);
	await last.tap();
	await expect(last).not.toHaveClass(/\bon\b/);
	await expect(page.getByRole('dialog')).toBeHidden();
});
