import { expect, test } from '@playwright/test';

test("a picked spell's settings are on its card: the mouse can move onto it and use them", async ({ page, isMobile }) => {
	test.skip(isMobile, 'mouse only (the touch card is in spells-phone.spec.ts)');
	await page.goto('/');
	const tile = page.locator('.spell-tile').nth(1);
	await tile.click();
	await expect(tile).toHaveClass(/\bon\b/);
	await expect(page.getByText('1 sort choisi')).toBeVisible();
	await tile.hover();
	const card = page.getByRole('dialog');
	await expect(card).toBeVisible();
	const box = (await card.boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
	await card.locator('.range-chip').click(); // Distance -> Mêlée for this spell only
	await expect(tile.locator('.tile-tag')).toHaveText('Mêlée');
	await card.getByRole('button', { name: 'Plus' }).click();
	await expect(tile.locator('.badge')).toHaveText('2');
	await page.mouse.move(5, 5);
	await expect(card).toBeHidden();
});
