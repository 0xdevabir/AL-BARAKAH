import { expect, test } from '@playwright/test';

// A person on a new device: nothing remembered, so the site picks the language itself.
test.use({ storageState: { cookies: [], origins: [] } });

test('the shop starts in Bangla, one language at a time, and remembers a switch', async ({ page }) => {
  await page.goto('http://localhost:3000/login');
  await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
  await expect(page.getByRole('heading', { name: 'লগইন করুন' })).toBeVisible();
  await expect(page.getByText('Mobile number', { exact: true })).toBeHidden();

  // Switching keeps what was typed.
  const number = page.locator('input[type="tel"]').first();
  await number.fill('01712345678');
  await page.getByRole('button', { name: 'English' }).filter({ visible: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByText('Mobile number', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'লগইন করুন' })).toBeHidden();
  await expect(number).toHaveValue(/01712.?345678/);

  // The choice holds on the next page and after a reload.
  await page.goto('http://localhost:3000/doctors');
  await expect(page.getByRole('heading', { name: 'Find your doctor' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Find your doctor' })).toBeVisible();
  await page.getByRole('button', { name: 'বাংলা' }).filter({ visible: true }).click();
  await expect(page.getByRole('heading', { name: 'আপনার ডাক্তার খুঁজুন' })).toBeVisible();
});

for (const width of [360, 390, 950, 1280]) {
  test(`the language button is in reach on every page at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ['/', '/login', '/doctors', '/search', '/cart', '/emergency', '/no-such-page']) {
      await page.goto(`http://localhost:3000${path}`);
      const button = page.getByRole('button', { name: 'English' }).filter({ visible: true });
      await expect(button, path).toHaveCount(1);
      await button.click({ trial: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0);
    }
  });
}
