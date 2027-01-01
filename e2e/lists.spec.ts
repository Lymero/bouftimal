import { expect, test } from '@playwright/test';

test('the lists under a switch stay closed until a click, and show open once a line is unticked', async ({ page, context }) => {
	await context.grantPermissions(['clipboard-write']);
	await page.goto('/');
	for (const [card, name, all, some] of [
		['.a-exos', 'Dracorunes', 'Toutes', '5 runes sur 6'],
		['.a-items', 'Effets d’objets au max', 'Tous', 'objets sur']
	]) {
		const list = page.locator(card).getByRole('group', { name });
		const line = page.locator(card).locator('.list-toggle');
		const sw = page.getByRole('checkbox', { name, exact: true });
		await sw.check({ timeout: 15_000 });
		await expect(line).toHaveText(all);
		await expect(list).toBeHidden();
		// the line opens and closes the list, and leaves the switch alone
		await line.click();
		await expect(list).toBeVisible();
		await line.click();
		await expect(list).toBeHidden();
		await expect(sw).toBeChecked();
		await line.click();
		// ticking the last line back does not close the list under the pointer
		await list.getByRole('checkbox').first().uncheck();
		await expect(line).toContainText(some);
		await list.getByRole('checkbox').first().check();
		await expect(list).toBeVisible();
		await list.getByRole('checkbox').first().uncheck();
	}
	// a link with changes shows them
	await page.getByRole('button', { name: 'Copier le lien' }).click();
	await page.goto(page.url());
	await page.reload();
	await expect(page.locator('.a-exos').getByRole('group', { name: 'Dracorunes' })).toBeVisible({ timeout: 15_000 });
	await expect(page.locator('.a-items').getByRole('group', { name: 'Effets d’objets au max' })).toBeVisible();
});
