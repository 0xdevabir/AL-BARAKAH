import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, test } from '@playwright/test';

/** One page, one field: the number decides whether the next step is a password or a texted code. */
const STORE = 'http://localhost:3000';
const codesFor = (phone: string) => {
  const log = readFileSync(resolve(import.meta.dirname, '../.run/auth.log'), 'utf8');
  return [...log.matchAll(new RegExp(`${phone}\\D[^\\n]*?(?<!\\d)(\\d{6})(?!\\d)`, 'g'))].map((m) => m[1]!);
};

for (const [size, viewport] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 360, height: 740 }]] as const) {
  test(`a new number opens an account and comes back with its password at ${size} size`, async ({ browser }) => {
    test.setTimeout(150_000);
    let n = 0;
    const shot = async (p: Page, label: string) => {
      expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label} fits the screen`).toBe(true);
      if (!process.env.E2E_SHOTS) return;
      mkdirSync(process.env.E2E_SHOTS, { recursive: true });
      await p.waitForTimeout(900);
      await p.screenshot({ path: `${process.env.E2E_SHOTS}/login-${size}-${++n}-${label}.png`, fullPage: true });
    };
    const fresh = async (path = '/login') => {
      const p = await (await browser.newContext({ viewport })).newPage();
      await p.goto(`${STORE}${path}`);
      await p.getByRole('button', { name: 'Demo Customer' }).waitFor({ timeout: 60_000 });
      return p;
    };
    const phone = `018${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
    const go = (p: Page) => p.getByRole('button', { name: 'Continue' });

    // —— a number nobody has used ——
    const page = await fresh();
    await expect(page.locator('form')).toHaveCount(1);
    await expect(page.getByRole('textbox')).toHaveCount(1);
    await expect(go(page)).toBeDisabled();
    await shot(page, 'number');
    await page.getByLabel('Mobile number').fill(phone);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
    await expect(page.locator('.login-number')).toContainText(phone);
    await expect(page.getByLabel('6-digit code')).toBeFocused();
    await expect.poll(() => codesFor(phone).length, { timeout: 20_000 }).toBe(1);

    // Going back and on again keeps the code that was already texted.
    await page.getByRole('button', { name: 'Change number' }).click();
    await expect(page.getByLabel('Mobile number')).toHaveValue(phone);
    await go(page).click();
    await page.getByLabel('6-digit code').waitFor();
    await page.waitForTimeout(1500);
    expect(codesFor(phone)).toHaveLength(1);

    // A pasted code may come with spaces; a full one moves on to the password.
    const code = codesFor(phone)[0]!;
    await page.getByLabel('6-digit code').fill(code === '000000' ? '111 111' : '000 000');
    const chosen = page.getByRole('textbox', { name: 'New password' });
    await expect(chosen).toBeFocused();
    await chosen.fill('first-password');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.locator('.login-error')).toContainText('That code is wrong');
    await shot(page, 'wrong-code');
    await page.getByLabel('6-digit code').fill(code);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page).toHaveURL(`${STORE}/account`, { timeout: 30_000 });

    // —— the same number later: straight to its password, and no text ——
    const back = await fresh('/login?next=/orders');
    await back.getByLabel('Mobile number').fill(phone);
    await go(back).click();
    await expect(back.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    const password = back.locator('#login-password');
    await expect(password).toBeFocused();
    expect(codesFor(phone)).toHaveLength(1);
    await password.fill('not-the-password');
    await password.press('Enter');
    await expect(back.locator('.login-error')).toContainText('That password is not right');
    await shot(back, 'wrong-password');
    await password.fill('first-password');
    await password.press('Enter');
    await expect(back).toHaveURL(`${STORE}/orders`, { timeout: 30_000 });

    // —— forgotten: one tap texts a code to the number already given ——
    const lost = await fresh();
    await lost.getByLabel('Mobile number').fill(phone);
    await go(lost).click();
    await lost.getByRole('button', { name: 'Forgot password?' }).click();
    await expect(lost.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
    await expect.poll(() => codesFor(phone).length, { timeout: 20_000 }).toBe(2);
    await lost.getByLabel('6-digit code').fill(codesFor(phone)[1]!);
    await lost.getByRole('textbox', { name: 'New password' }).fill('second-password');
    await shot(lost, 'reset');
    await lost.getByRole('button', { name: 'Save and sign in' }).click();
    await expect(lost).toHaveURL(`${STORE}/account`, { timeout: 30_000 });

    // —— a kiosk is set up on this same page, and there is a way back ——
    const kiosk = await fresh();
    await kiosk.getByRole('button', { name: /Set up a kiosk/ }).click();
    await kiosk.getByLabel(/^Kiosk code/).waitFor();
    await shot(kiosk, 'kiosk');
    await kiosk.getByRole('button', { name: 'Sign in with a phone number instead' }).click();
    await expect(kiosk.getByLabel('Mobile number')).toBeVisible();
  });
}
