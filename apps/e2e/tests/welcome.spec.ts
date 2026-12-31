import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, test } from '@playwright/test';

/** An invited doctor: the admin's link, their number and code, profile, hours, and live on the same day. */
const STAFF = 'http://localhost:3001';
const codeFor = (phone: string) => {
  const log = readFileSync(resolve(import.meta.dirname, '../.run/auth.log'), 'utf8');
  return [...log.matchAll(new RegExp(`${phone}\\D[^\\n]*?(?<!\\d)(\\d{6})(?!\\d)`, 'g'))].at(-1)?.[1] ?? '';
};

test('an invited doctor sets up their account and goes live', async ({ browser }) => {
  test.setTimeout(150_000);
  const problems: string[] = [];
  let n = 0;
  const shot = async (p: Page, label: string) => {
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label} fits the screen`).toBe(true);
    if (!process.env.E2E_SHOTS) return;
    mkdirSync(process.env.E2E_SHOTS, { recursive: true });
    await p.waitForTimeout(1000);
    await p.screenshot({ path: `${process.env.E2E_SHOTS}/join-${String(++n).padStart(2, '0')}-${label}.png` });
  };
  const id = String(Date.now()).slice(-8);
  const phone = `017${id}`;

  const admin = await (await browser.newContext()).newPage();
  await admin.goto('http://localhost:3000/login');
  await admin.getByRole('button', { name: 'Demo Super admin', exact: true }).click();
  await admin.waitForURL(`${STAFF}/admin**`, { timeout: 60_000 });
  await admin.goto(`${STAFF}/admin/people?view=DOCTOR`);
  await admin.locator('.large-act').getByRole('button', { name: 'Add' }).click();
  const sheet = admin.getByRole('dialog');
  await sheet.getByLabel('Email').fill(`doctor${id}@example.com`);
  await sheet.getByLabel('Full name').fill('Dr. Nusrat Karim');
  await sheet.getByLabel('BMDC no.').fill(`T-${id}`);
  await sheet.getByLabel('Specialty').fill('Child health');
  await sheet.getByRole('button', { name: 'Send invitation' }).click();
  const link = await sheet.locator('.inv-link .mono').textContent();

  const page = await (await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true })).newPage();
  page.on('pageerror', (e) => problems.push(e.message));
  await page.goto(`${STAFF}/join#${link!.split('#')[1]}`);
  await expect(page.getByRole('heading', { name: 'Welcome, Dr. Nusrat Karim' })).toBeVisible({ timeout: 60_000 });
  await shot(page, 'welcome');
  await page.getByRole('button', { name: 'Get started' }).click();
  await page.getByLabel('Mobile number').fill(phone);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('6-digit code').waitFor();
  await expect.poll(() => codeFor(phone), { timeout: 20_000 }).toMatch(/^\d{6}$/);
  const code = codeFor(phone);

  await page.getByLabel('6-digit code').fill(code === '000000' ? '111111' : '000000');
  await page.getByLabel('Password', { exact: true }).fill('a-good-password');
  await page.getByRole('button', { name: 'Create my account' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'incorrect' })).toBeVisible();
  await shot(page, 'wrong-code');
  await page.getByLabel('6-digit code').fill(code);
  await page.getByRole('button', { name: 'Create my account' }).click();

  await expect(page.getByRole('heading', { name: 'Welcome, Nusrat' })).toBeVisible({ timeout: 60_000 });
  const next = page.getByRole('button', { name: 'Continue' });
  await expect(next).toBeDisabled();
  await page.getByLabel('Qualifications').fill('MBBS, DCH');
  await page.getByLabel('About you').fill('I look after babies and children, and take time to explain things to parents.');
  await shot(page, 'about');
  await next.click();
  await expect(page.getByRole('heading', { name: 'How you’ll talk to patients' })).toBeVisible();
  await next.click();

  // Every pattern on offer has to be one the doctor is allowed to keep.
  const hours = page.getByRole('heading', { name: 'When can you consult?' });
  const preview = page.getByRole('heading', { name: 'This is how patients see you' });
  await expect(hours).toBeVisible();
  for (const pattern of ['Mornings', 'Split day', 'Weekends', 'Evenings']) {
    await page.getByRole('button', { name: new RegExp(`^${pattern}`) }).click();
    if (pattern === 'Split day') await shot(page, 'hours');
    await next.click();
    await expect(preview, `${pattern} can be saved`).toBeVisible();
    if (pattern === 'Evenings') break;
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(hours).toBeVisible();
  }
  await shot(page, 'preview');
  await page.locator('.ob-foot').getByRole('button', { name: 'Go live' }).click();
  await expect(page.getByRole('heading', { name: 'You’re live, Nusrat' })).toBeVisible();
  await shot(page, 'live');
  await page.getByRole('button', { name: 'Open my day' }).click();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible({ timeout: 60_000 });

  // The link has done its job and says so.
  await page.goto('about:blank');
  await page.goto(`${STAFF}/join#${link!.split('#')[1]}`);
  await expect(page.getByRole('heading', { name: 'Already set up' })).toBeVisible();
  expect(problems).toEqual([]);
});
