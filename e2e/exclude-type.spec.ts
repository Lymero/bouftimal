import { expect, test } from '@playwright/test';

test('a type of items excluded with its chip stays excluded in the link', async ({ page, context }) => {
	await context.grantPermissions(['clipboard-write']);
	await page.goto('/');
	const chip = page.getByRole('button', { name: 'Trophées', exact: true });
	await expect(chip).toHaveAttribute('aria-pressed', 'false', { timeout: 15_000 });
	await chip.click();
	await expect(chip).toHaveAttribute('aria-pressed', 'true');
	await page.getByRole('button', { name: 'Copier le lien' }).click();
	expect(page.url()).toContain('#s=');
	await page.reload();
	await expect(chip).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
	await expect(page.getByRole('button', { name: 'Dofus', exact: true })).toHaveAttribute('aria-pressed', 'false');
	await chip.click();
	await expect(chip).toHaveAttribute('aria-pressed', 'false');
});
