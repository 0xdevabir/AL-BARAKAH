import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

/** With a face in front of it, the kiosk takes the picture without anyone touching the screen. */
test.use({
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${fileURLToPath(new URL('../fixtures/face.mjpeg', import.meta.url))}`],
  },
  permissions: ['camera', 'microphone'],
  viewport: { width: 1180, height: 820 },
});

test('the picture takes itself once a face is in place', async ({ page }) => {
  // In development the kiosk's fonts are under its own path; live, one domain serves them all.
  await page.route('**/fonts/**', (r) => (r.request().url().includes('/partner/') ? r.continue() : r.continue({ url: r.request().url().replace('/fonts/', '/partner/fonts/') })));
  await page.goto('http://localhost:3000/login');
  await page.getByRole('button', { name: 'Demo Centre kiosk' }).click();
  await page.waitForURL(/:3002\/partner\/desk/, { timeout: 60_000 });
  await page.locator('.hero-btn').click();
  await page.getByLabel('Full name').fill('Salma Khatun');
  await page.getByLabel('Mobile number').fill('01712345678');
  await page.locator('.field', { hasNotText: /Full name|Mobile|Age|Sex/ }).locator('input').fill('E2E-CAM');
  await page.getByLabel('Age').fill('21');
  await page.getByRole('radio', { name: 'Female' }).click();
  await page.getByRole('button', { name: /^Next$/ }).click();

  await expect(page.locator('.cam-say')).toContainText('Very good, stay still');
  await expect(page.locator('.cam-count')).toBeVisible();
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/auto-camera.png` });
  await expect(page.getByRole('heading', { name: /Happy with this picture\?/ })).toBeVisible();
  if (process.env.E2E_SHOTS) { await page.waitForTimeout(900); await page.screenshot({ path: `${process.env.E2E_SHOTS}/auto-taken.png` }); }

  // Taking it again starts looking again, and gets there by itself too.
  await page.getByRole('button', { name: /Take it again/ }).click();
  await expect(page.getByRole('heading', { name: /Look at the camera/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Happy with this picture\?/ })).toBeVisible();
});
