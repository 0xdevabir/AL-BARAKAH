import { mkdirSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

/** A medical centre's admin runs their own part: overview, settings, other admins, and kiosks that sign in with a code. */
const STORE = 'http://localhost:3000';
/** What the quick sign-in buttons call each account. */
const LABEL: Record<string, string> = { Admin: 'Super admin', Partner: 'Centre admin', Kiosk: 'Centre kiosk' };
const PORTAL = 'http://localhost:3002/partner';
const SIZES = { tablet: { width: 1180, height: 820 }, phone: { width: 390, height: 844 } };

const signIn = async (page: Page, who: string) => {
  await page.goto(`${STORE}/login`);
  await page.getByRole('button', { name: `Demo ${LABEL[who] ?? who}`, exact: true }).click();
};

for (const size of ['tablet', 'phone'] as const) {
  test(`a centre's admin sets up a kiosk and another admin at ${size} size`, async ({ browser }) => {
    test.setTimeout(100_000);
    const problems: string[] = [];
    let n = 0;
    const watch = async (viewport = SIZES[size]) => {
      const p = await (await browser.newContext({ viewport, hasTouch: true })).newPage();
      p.on('pageerror', (e) => problems.push(e.message));
      return p;
    };
    const shot = async (p: Page, label: string) => {
      expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label} fits the screen`).toBe(true);
      if (!process.env.E2E_SHOTS) return;
      mkdirSync(process.env.E2E_SHOTS, { recursive: true });
      await p.waitForTimeout(1000);
      await p.screenshot({ path: `${process.env.E2E_SHOTS}/${size}-${String(++n).padStart(2, '0')}-${label}.png` });
    };

    const page = await watch();
    await signIn(page, 'Partner');
    await page.waitForURL(`${PORTAL}/overview`, { timeout: 60_000 });
    await expect(page.locator('.ov-flow')).toBeVisible();
    await shot(page, 'overview');

    // —— a kiosk, signed in on another device with its code ——
    await page.goto(`${PORTAL}/team`);
    const kiosk = `Library ${size} ${Date.now().toString(36).slice(-4)}`;
    await page.getByRole('button', { name: 'Add a kiosk' }).click();
    await page.getByLabel('Name').fill(kiosk);
    await shot(page, 'kiosk-name');
    await page.getByRole('button', { name: 'Get its sign-in code' }).click();
    await page.locator('.kc-code').waitFor();
    const code = (await page.locator('.kc-code b').allTextContents()).join('');
    expect(code).toMatch(/^[2-9A-HJKMNP-Z]{8}$/);
    await shot(page, 'kiosk-code');

    const device = await watch(SIZES.tablet);
    await device.goto(`${STORE}/login`);
    await device.getByRole('button', { name: /Set up a kiosk/ }).click();
    await device.getByLabel(/^Kiosk code/).fill('22222222');
    await expect(device.getByRole('alert').filter({ hasText: /\w/ })).toBeVisible();
    await shot(device, 'device-wrong-code');
    await device.getByLabel(/^Kiosk code/).fill(code.toLowerCase());
    await device.waitForURL(`${PORTAL}/desk`, { timeout: 60_000 });
    await expect(device.locator('.hero-btn')).toBeVisible();
    await expect(device.locator('.bar-nav a, .tabs a')).toHaveCount(0);
    await shot(device, 'device-desk');

    await expect(page.getByText(`${kiosk} is ready`)).toBeVisible();
    await shot(page, 'kiosk-ready');
    await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
    await expect(page.locator('.kiosks li.on', { hasText: kiosk })).toBeVisible();

    // The kiosk cannot open an admin's pages, and the code does not work twice.
    await device.goto(`${PORTAL}/settings`);
    await expect(device.locator('.set-sec')).toHaveCount(0);
    const again = await device.request.post('http://localhost:4000/auth/kiosk/pair', { data: { code } });
    expect(again.ok()).toBe(false);

    // —— another admin ——
    await page.getByRole('button', { name: 'Add someone' }).click();
    const person = `Nasima ${size}`;
    await page.getByLabel('Full name').fill(person);
    await page.getByLabel('Mobile number').fill(`018${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`);
    await page.getByRole('radio', { name: /^Admin/ }).click();
    await page.getByRole('button', { name: 'Add to team' }).click();
    await expect(page.getByRole('heading', { name: 'Nasima is on the team' })).toBeVisible();
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.locator('.people li', { hasText: person }).getByText(/^Admin since/)).toBeVisible();
    await shot(page, 'team');
    await page.getByRole('button', { name: `Edit ${person}` }).click();
    await shot(page, 'person-edit');
    await page.getByRole('button', { name: 'Remove Nasima' }).click();
    await page.getByRole('button', { name: 'Remove', exact: true }).last().click();
    await expect(page.getByRole('button', { name: `Edit ${person}` })).toHaveCount(0);

    // Removing the kiosk signs its device out.
    await page.getByRole('button', { name: `Options for ${kiosk}` }).click();
    await shot(page, 'kiosk-options');
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
    await page.getByRole('button', { name: 'Remove', exact: true }).last().click();
    await expect(page.locator('.kiosks li', { hasText: kiosk })).toHaveCount(0);
    await device.goto(`${PORTAL}/desk`);
    await device.waitForURL(/\/login/);

    // —— settings: nothing is kept until it is saved ——
    await page.goto(`${PORTAL}/settings`);
    const line = page.getByLabel('Short line under the name');
    await expect(line).toBeVisible();
    await shot(page, 'settings');
    const before = await line.inputValue();
    await line.fill(`Open all night ${n}`);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(line).toHaveValue(before);
    await line.fill(`Open all night ${n}`);
    await page.locator('.set-colours button').nth(2).click();
    await shot(page, 'settings-changed');
    await page.getByRole('button', { name: 'Undo' }).click();
    await line.fill(`Open all night ${n}`);
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.locator('.set-save[data-on]')).toHaveCount(0);
    await page.reload();
    await expect(line).toHaveValue(`Open all night ${n}`);
    await line.fill(before);
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.locator('.set-save[data-on]')).toHaveCount(0);
    expect(problems).toEqual([]);
  });
}

test('BarakaBari creates a partner with its admin, who can sign in a kiosk', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  const shot = async (label: string) => {
    if (!process.env.E2E_SHOTS) return;
    mkdirSync(process.env.E2E_SHOTS, { recursive: true });
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${process.env.E2E_SHOTS}/staff-${label}.png` });
  };
  const tag = Date.now().toString(36).slice(-5);
  await signIn(page, 'Admin');
  await page.waitForURL(/:3001\/admin/, { timeout: 60_000 });
  await page.goto('http://localhost:3001/admin/partners/new');
  await page.getByLabel('Name', { exact: true }).fill('Dr. Farhana Karim');
  await page.getByLabel('Mobile number').fill(`018${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`);
  await shot('new');
  await page.getByLabel('Legal name').fill(`Green Hall ${tag}`);
  await page.getByLabel(/^Short code/).fill(`G${tag}`.toUpperCase());
  await page.getByRole('button', { name: /^(Create|Save)/ }).click();
  await expect(page.getByText(/Dr\. Farhana Karim is its admin/)).toBeVisible();
  await page.goto('http://localhost:3001/admin/partners');
  await page.getByText(`Green Hall ${tag}`).first().click();
  await expect(page.getByText('Dr. Farhana Karim')).toBeVisible();
  await page.getByRole('radio', { name: 'Kiosk' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Front door tablet');
  await shot('detail');
  await page.getByRole('button', { name: 'Get its sign-in code' }).click();
  await expect(page.locator('.kc-code b')).toHaveCount(8);
  await shot('code');
  expect(problems).toEqual([]);
});
