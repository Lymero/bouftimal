import { expect, test } from '@playwright/test';

test('exos and overs are rows with a value and a number of items, kept in the link', async ({ page, context }) => {
	await context.grantPermissions(['clipboard-write']);
	await page.goto('/');
	const card = page.locator('.a-exos');
	const row = (stat: string) => card.locator('[data-row="exos"]').filter({ hasText: stat });
	await expect(row('Dommages (%)').getByLabel(/Valeur/)).toHaveValue('1', { timeout: 15_000 });

	// one tap for PA; its value and number of items are plain text, not fields
	await card.getByRole('button', { name: '+1 PA' }).click();
	await expect(row('PA').locator('.fixed-val')).toHaveText(['+1', '1']);
	await expect(row('PA').locator('input')).toHaveCount(0);
	await expect(card.getByRole('button', { name: '+1 PA' })).toHaveCount(0);

	// an over starts with a usual value, on all items; the value stops at the game's limit
	await card.getByRole('button', { name: '+ Ajouter' }).click();
	await page.keyboard.type('Critique (');
	await page.keyboard.press('Enter');
	const value = row('Critique').getByLabel(/Valeur/);
	await expect(value).toHaveValue('3');
	await value.fill('30');
	await expect(value).toHaveValue('10');
	await value.fill('');
	await value.blur();
	await expect(value).toHaveValue('10');
	await row('Critique')
		.getByLabel(/Objets/)
		.fill('2');

	// Résistances (%) is a row too: gone once removed
	await row('Résistances (%)')
		.getByRole('button', { name: /Supprimer/ })
		.click();
	await expect(row('Résistances (%)')).toHaveCount(0);

	await page.getByRole('button', { name: 'Copier le lien' }).click();
	expect(page.url()).toContain('#s=');
	await page.reload();
	await expect(row('Critique').getByLabel(/Valeur/)).toHaveValue('10');
	await expect(row('Critique').getByLabel(/Objets/)).toHaveValue('2');
	await expect(row('PA')).toHaveCount(1);
	await expect(row('Résistances (%)')).toHaveCount(0);
});
