import { expect, test } from '@playwright/test';

/** A Sadida search saved when the field was "N pts = 1 dmg": 200 typed there, a weight of 0.005 on Retrait PM. */
const OLD_LINK =
	'AcgBCoOACAADBwDAAQgAYAkAYAEcVguY0wEAlNMBAKjTAQCi0wEArtMBAILUAQCO1AEA7tMBAJLUAQCy0wEA9NMBABAAAAaUb6QJBOTOAsQpjgUCADICBxABCBABADxmAA';

test('a stat weight is what one point is worth, decimals included, kept in the link', async ({ page, context }) => {
	await context.grantPermissions(['clipboard-write']);
	await page.goto(`/#s=${OLD_LINK}`);
	const field = page.locator('[data-row="weights"]').getByLabel('Poids');
	await expect(field).toHaveValue('0.005', { timeout: 15_000 });

	// typed key by key: nothing is erased on the way
	for (const text of ['0.05', '0.5', '200']) {
		await field.fill('');
		await field.pressSequentially(text);
		await expect(field).toHaveValue(text);
	}

	await page.getByRole('button', { name: 'Copier le lien' }).click();
	expect(page.url()).not.toContain(OLD_LINK);
	await page.reload();
	await expect(field).toHaveValue('200');
});
