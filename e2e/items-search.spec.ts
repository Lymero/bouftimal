import { expect, test } from '@playwright/test';

test('an item already imposed or excluded leaves the item search until it is removed', async ({ page }) => {
	await page.goto('/');
	await expect(page.getByRole('button', { name: 'Optimiser' })).toBeEnabled({ timeout: 15_000 });
	const search = page.getByPlaceholder('Imposer ou exclure un objet…');
	const names = page.getByRole('option').locator('.nm');
	const listed = async () => {
		await search.fill('bouftou');
		await expect(names.first()).toBeVisible();
		return (await names.allInnerTexts()).map((n) => n.split('\n')[0].trim());
	};

	for (const action of ['Imposer', 'Exclure']) {
		const [name] = await listed();
		await page.getByRole('option').first().getByRole('button', { name: action }).click();
		const remove = page.getByRole('button', { name: `Supprimer : ${name}`, exact: true });
		await expect(remove).toBeVisible();
		expect(await listed()).not.toContain(name);
		await search.press('Escape'); // the open list covers the picks
		await remove.click();
		await page.waitForTimeout(300); // the list closes 150 ms after the search loses the focus
		expect(await listed()).toContain(name);
	}
});
