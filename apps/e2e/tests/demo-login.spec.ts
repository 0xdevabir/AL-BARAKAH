import { expect, test } from '@playwright/test';

const STORE = 'http://localhost:3000';
const STAFF = 'http://localhost:3001';
const PARTNER = 'http://localhost:3002';

// One sign-in page for every account; each lands in its own system.
test('demo customer signs in and stays in the store', async ({ page }) => {
  await page.goto(`${STORE}/login?next=/account`);
  await page.getByRole('button', { name: 'Demo Customer' }).click();
  await expect(page).toHaveURL(`${STORE}/account`);
  await expect(page.getByText('+8801700000004').first()).toBeVisible();
});

for (const [role, path] of [['Rider', `${STAFF}/delivery`], ['Doctor', `${STAFF}/doctor`], ['Super admin', `${STAFF}/admin`], ['Centre admin', `${PARTNER}/partner/overview`], ['Centre staff', `${PARTNER}/partner/desk`], ['Centre kiosk', `${PARTNER}/partner/desk`]]) {
  test(`demo ${role} signs in at /login and lands in that portal`, async ({ page }) => {
    await page.goto(`${STORE}/login`);
    await page.getByRole('button', { name: `Demo ${role}` }).click();
    await expect(page).toHaveURL(new RegExp(`^${path}(/|$)`));
  });
}

test('signed-out portal visit goes to the one sign-in page', async ({ page }) => {
  await page.goto(`${STAFF}/admin`);
  await expect(page).toHaveURL(new RegExp(`^${STORE}/login\\?next=%2Fadmin`));
});
