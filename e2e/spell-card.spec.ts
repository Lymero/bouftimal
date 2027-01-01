import { expect, test } from '@playwright/test';

test("a spell's hover card is read-only and lets the pointer through", async ({ page, isMobile }) => {
	test.skip(isMobile, 'mouse only (the touch card is in spells-phone.spec.ts)');
	await page.goto('/');
	const tile = page.locator('.spell-tile').nth(1);
	await tile.click();
	await expect(tile).toHaveClass(/\bon\b/);
	await expect(page.getByText('1 sort choisi')).toBeVisible();
	await tile.hover();
	const card = page.getByRole('tooltip');
	await expect(card).toBeVisible();
	await expect(card.locator('button, select')).toHaveCount(0);
	await page.mouse.move(5, 5);
	await expect(card).toBeHidden();
});

test("an imposed weapon's hit has one row above the spells, with its settings", async ({ page }) => {
	// Masse de Glourdorak imposed: its three hits are neutral life steals
	const q = Buffer.from(JSON.stringify({ v: 2, lockedItems: [32238] })).toString('base64url');
	await page.goto(`/#q=${q}`);
	const row = page.locator('.weapon-row');
	await expect(row).toContainText('Masse de Glourdorak');
	await expect(row).toContainText('Neutre (vol) ×3');
	await expect(row.getByRole('button', { name: 'Moins' })).toBeDisabled();
	// choosing a forgemagie element picks the hit (the menu lists the elements alone: "Feu")
	await row.locator('.select .trigger').click();
	await row.getByRole('listbox').getByRole('button', { name: 'Feu', exact: true }).click();
	await expect(row).toContainText('Feu (vol) ×3');
	await expect(row.locator('.stepper span')).toHaveText('1');
	await row.getByRole('button', { name: 'Plus' }).click();
	await expect(row.locator('.stepper span')).toHaveText('2');
	// its own range, apart from the one of the spells
	await row.getByText('Mêlée', { exact: true }).click();
	await expect(row.getByRole('radio', { name: 'Mêlée' })).toBeChecked();
	await expect(page.locator('.opts').getByRole('radio', { name: 'Distance' })).toBeChecked();
	await expect(page.locator('.spell-grid')).not.toContainText('Masse');
});
