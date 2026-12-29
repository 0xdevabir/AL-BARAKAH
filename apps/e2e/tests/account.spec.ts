import { expect, test } from '@playwright/test';

const STORE = 'http://localhost:3000';

test('a health profile fills its card, warns until saved, and is still there afterwards', async ({ page }) => {
  await page.goto(`${STORE}/login?next=/account/health`);
  await page.getByRole('button', { name: 'Demo Customer', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Health profile');
  const card = page.locator('.hcard');
  const allergies = page.getByRole('textbox', { name: 'Allergies' });
  await allergies.fill('');
  await page.getByRole('button', { name: 'None known' }).click();
  await expect(allergies).toHaveValue('None known');
  // A named allergy takes the place of "None known".
  await page.getByRole('button', { name: 'Penicillin' }).click();
  await expect(allergies).toHaveValue('Penicillin');
  await expect(card).toContainText('Penicillin');
  // Tapping the chosen one clears it, so start from another.
  const blood = page.getByRole('group', { name: 'Blood group' });
  await blood.getByRole('button', { name: 'O−' }).click();
  await expect(card).toContainText('O−');
  await blood.getByRole('button', { name: 'AB+' }).click();
  await expect(card).toContainText('AB+');

  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Not saved yet')).toHaveCount(0);
  await page.reload();
  await expect(allergies).toHaveValue('Penicillin');
  await expect(card).toContainText('AB+');
});

test('a medicine we do not have can be asked for in two taps', async ({ page }) => {
  const name = `Zolvax ${Date.now().toString(36)}`;
  await page.goto(`${STORE}/login?next=/search`);
  await page.getByRole('button', { name: 'Demo Customer', exact: true }).click();
  await page.getByPlaceholder('Search by brand or generic name').fill(name);
  await expect(page.getByText(`We don’t have “${name}” yet`)).toBeVisible();
  await page.getByRole('link', { name: 'Ask us to get it' }).click();

  await expect(page.getByLabel('Medicine name and strength')).toHaveValue(name);
  await expect(page.getByRole('button', { name: 'Fewer packs' })).toBeDisabled();
  await page.getByRole('button', { name: 'More packs' }).click();
  await page.getByRole('button', { name: 'Send request' }).click();
  const mine = page.getByRole('listitem').filter({ hasText: name });
  await expect(mine).toContainText('Received');
  await expect(mine).toContainText(/2\s?packs/);
});

test('signing up takes the code in six boxes and says when it is wrong', async ({ page }) => {
  await page.goto(`${STORE}/login`);
  await page.getByText('Create account', { exact: true }).first().click();
  await page.getByLabel('Mobile number').fill(`018${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByLabel('Mobile number')).toHaveCount(0);
  // A pasted code may come with spaces; a full one moves on to the password.
  await page.getByLabel('6-digit code').fill('000 000');
  await expect(page.getByLabel('6-digit code')).toHaveValue('000000');
  const password = page.getByRole('textbox', { name: 'New password' });
  await expect(password).toBeFocused();
  await password.fill('a-long-password');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.locator('.login-error')).toBeVisible();
  await page.getByRole('button', { name: 'Change number' }).click();
  await expect(page.getByLabel('Mobile number')).toBeVisible();
});

test('a past visit opens on its doctor and goes back to the list; a wrong link has a way on', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${STORE}/login?next=/doctors/bookings`);
  await page.getByRole('button', { name: 'Demo Customer', exact: true }).click();
  await page.getByText('Past visits', { exact: true }).click();
  const row = page.locator('.visit-list a').first();
  const name = await row.locator('strong').innerText();
  await row.click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(name);
  await page.getByRole('link', { name: 'Your visits' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Your visits');

  await page.goto(`${STORE}/doctors/bookings/not-a-visit`);
  await expect(page.getByText('We could not open this visit')).toBeVisible();
  await page.getByRole('link', { name: 'See your visits' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Your visits');
  expect(errors).toEqual([]);
});
