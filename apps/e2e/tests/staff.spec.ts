import { createRequire } from 'node:module';
import { expect, test, type Browser, type Page } from '@playwright/test';

const STORE = 'http://localhost:3000';
/** What the quick sign-in buttons call each account. */
const LABEL: Record<string, string> = { Admin: 'Super admin', Partner: 'Centre admin', Kiosk: 'Centre kiosk' };
const STAFF = 'http://localhost:3001';
const API = 'http://localhost:4000';
const PHONE = { width: 390, height: 844 };
const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js');

/** What a screen reader, a keyboard or weak eyes would trip over on the page as it stands. */
async function barriers(page: Page) {
  await page.addScriptTag({ path: AXE });
  return page.evaluate(async () => {
    // Read colours as they settle, not halfway through a fade.
    await Promise.all(document.getAnimations().filter((a) => Number(a.effect?.getComputedTiming().endTime) < 5000).map((a) => a.finished.catch(() => null)));
    const { violations } = await (window as unknown as { axe: typeof import('axe-core') }).axe.run(document);
    return violations.flatMap((v) => v.nodes.map((n) => `${v.id} on ${n.target.join(' ')}`));
  });
}

type Med = { id: string; inStock: boolean; isRx: boolean };

/** Calls the API as one of the demo accounts. */
async function as(page: Page, role: string) {
  const { accessToken, user } = await (await page.request.post(`${API}/auth/demo-login`, { data: { role } })).json();
  const headers = { authorization: `Bearer ${accessToken}` };
  return {
    id: user.id as string,
    call: async (method: string, path: string, data?: object) => {
      const r = await page.request.fetch(`${API}${path}`, { method, headers, data });
      expect(r.ok(), `${path}: ${await r.text()}`).toBe(true);
      return r.json();
    },
  };
}

/** A browser of its own, signed in through the demo buttons. */
async function signedIn(browser: Browser, role: string, viewport = PHONE) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  await page.goto(`${STORE}/login`);
  await page.getByRole('button', { name: `Demo ${LABEL[role] ?? role}`, exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
  return page;
}

test('an order is run from the screens: packed, given to a rider, delivered, cash handed in', async ({ page, browser }) => {
  test.setTimeout(150_000);
  const customer = await as(page, 'CUSTOMER');
  const [address] = await customer.call('GET', '/addresses');
  const list = (await (await page.request.get(`${API}/medicines?pageSize=60`)).json()) as Med[] | { items: Med[] };
  const med = (Array.isArray(list) ? list : list.items).find((m) => m.inStock && !m.isRx)!;
  const slot = new Date(Date.now() + 26 * 3_600_000);
  slot.setUTCHours(6, 0, 0, 0); // Midday in Dhaka.
  const { id } = await customer.call('POST', '/orders', {
    idempotencyKey: `staff-${Date.now()}`, addressId: address.id, type: 'NORMAL', slotStart: slot.toISOString(), paymentMethod: 'COD',
    items: [{ medicineId: med.id, qty: 1, unit: 'PACK' }],
  });
  const { code } = await customer.call('GET', `/orders/${id}`);

  // The office.
  const office = await signedIn(browser, 'Admin', { width: 1280, height: 900 });
  await office.goto(`${STAFF}/admin/orders?open=${id}`);
  const order = office.getByRole('dialog', { name: 'Order' });
  await expect(order).toContainText(code);
  await order.getByRole('button', { name: 'Confirm', exact: true }).click();
  await order.getByRole('button', { name: 'Mark packed', exact: true }).click();
  await order.getByRole('button', { name: 'Assign rider', exact: true }).click();
  await office.getByRole('button', { name: /^Demo Rider/ }).click();
  await expect(order.getByRole('button', { name: 'Reassign rider' })).toBeVisible();

  // The rider.
  const rider = await signedIn(browser, 'Rider');
  const errors: string[] = [];
  rider.on('pageerror', (e) => errors.push(e.message));
  await rider.goto(`${STAFF}/delivery`);
  const job = rider.locator('.job', { hasText: code });
  await job.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect(job.locator('[aria-current=step]')).toHaveText('Pharmacy');
  await job.getByRole('button', { name: 'I have picked it up' }).click();
  await rider.getByRole('button', { name: 'Start delivery' }).click();
  await expect(job.locator('[aria-current=step]')).toHaveText('Customer');
  await job.getByRole('button', { name: 'Hand over' }).click();

  const { handoverCode } = await customer.call('GET', `/orders/${id}`);
  const sheet = rider.getByRole('dialog', { name: /^Hand over to/ });
  const box = sheet.getByLabel('Handover code');
  await box.fill(handoverCode === '1234' ? '4321' : '1234');
  await sheet.getByRole('button', { name: 'Confirm delivery' }).click();
  await expect(box).toHaveValue('');
  await box.fill(handoverCode);
  await sheet.getByRole('button', { name: 'Confirm delivery' }).click();
  await expect(sheet).toContainText('Delivered');
  await expect(sheet).toContainText('You earned');
  await sheet.getByRole('button', { name: /^(Next|Done)/ }).click();
  await expect(sheet).toBeHidden();
  await expect(job).toHaveCount(0);
  expect(errors).toEqual([]);

  // The cash comes back to the office.
  const admin = await as(page, 'ADMIN');
  const { id: riderId } = await as(page, 'RIDER');
  const held = async () => (await admin.call('GET', `/admin/riders/${riderId}/ledger`)).cashHeldPoisha as number;
  const before = await held();
  expect(before).toBeGreaterThan(0);
  await office.goto(`${STAFF}/admin/people`);
  await office.locator('main').getByText(/^Riders/).first().click();
  await office.getByRole('button', { name: /Demo Rider/ }).first().click();
  await office.getByRole('button', { name: 'Settle cash' }).click();
  await office.getByPlaceholder('Amount in Tk').fill('10');
  await office.getByRole('button', { name: 'Next', exact: true }).click();
  await office.getByRole('dialog', { name: 'Note (optional)' }).getByRole('button', { name: /^Settle/ }).click();
  await expect.poll(held).toBe(before - 1000);
});

test('a doctor picks a patient up, writes the prescription and sends it', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const doctor = await as(page, 'DOCTOR');
  const kiosk = await as(page, 'KIOSK');
  for (const b of await doctor.call('GET', '/doctor/bookings')) {
    if (b.status === 'CONFIRMED' && b.kind === 'INSTANT') await doctor.call('PATCH', `/doctor/bookings/${b.id}`, { status: 'COMPLETED' });
  }
  await doctor.call('PUT', '/doctor/duty', { onDuty: true });
  const name = `Shirin ${Date.now().toString(36).slice(-5)}`;
  await kiosk.call('POST', '/partner/sessions', {
    patientName: name,
    reason: 'Fever since yesterday',
    triage: { forWhom: 'SELF', age: 34, sex: 'FEMALE', area: 'general', symptoms: ['Fever'], duration: 'DAYS', severity: 'MILD', redFlags: [] },
  });

  const screen = await signedIn(browser, 'Doctor');
  await screen.locator('.queue-card', { hasText: name }).getByRole('button', { name: 'Pick up' }).click();
  const panel = screen.getByRole('dialog', { name: 'Visit panel' });
  await expect(panel).toContainText(name);
  await expect(screen.locator('.queue-card', { hasText: name })).toHaveCount(0);

  await panel.getByLabel('Diagnosis').fill('Viral fever');
  const card = panel.locator('.rx-item.open');
  await card.getByLabel('Medicine name').fill('Nameless syrup');
  await card.getByRole('button', { name: '7 days', exact: true }).click();
  await panel.getByRole('button', { name: 'Add medicine' }).click();
  // Only the new, empty one is open; the first is folded to one line.
  await expect(card).toHaveCount(1);
  await expect(card.getByLabel('Medicine name')).toBeFocused();
  await card.getByLabel('Medicine name').fill('Oral saline');
  await card.getByRole('button', { name: 'Move up' }).click();
  await expect(panel.locator('.rx-sum').first()).toContainText('Oral saline');
  await expect(panel.locator('.rx-sum').last()).toContainText('7 days');

  // Minimised, it is a small bar; the writing is still there when it comes back.
  await panel.getByRole('button', { name: 'Minimise' }).click();
  await expect(panel.getByLabel('Diagnosis')).toHaveCount(0);
  await panel.getByRole('button', { name: 'Expand' }).click();
  await expect(panel.getByLabel('Diagnosis')).toHaveValue('Viral fever');

  await panel.getByRole('button', { name: 'Send and complete' }).click();
  await expect(panel.getByRole('heading', { name: `Prescription sent to ${name}` })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Done' })).toBeInViewport();
  await panel.getByRole('button', { name: 'Done' }).click();
  await expect(panel).toHaveCount(0);

  const past = (await doctor.call('GET', '/doctor/bookings?scope=past')) as { patientName: string | null; status: string; prescription: { diagnosis: string; items: { medicine: string; days: number }[] } | null }[];
  const visit = past.find((b) => JSON.stringify(b).includes(name));
  expect(visit?.status).toBe('COMPLETED');
  expect(visit?.prescription?.items.map((i) => i.medicine)).toEqual(['Oral saline', 'Nameless syrup']);
});

test('each role stays in its own part', async ({ browser }) => {
  const rider = await signedIn(browser, 'Rider');
  await rider.goto(`${STAFF}/admin/orders`);
  await expect(rider).not.toHaveURL(/\/admin/);
  const customer = await signedIn(browser, 'Customer');
  await customer.goto(`${STAFF}/delivery`);
  await expect(customer).not.toHaveURL(/\/delivery/);
});

test('the phone menu opens every admin screen that has no tab', async ({ browser }) => {
  const page = await signedIn(browser, 'Admin');
  await page.goto(`${STAFF}/admin`);
  await page.getByRole('button', { name: 'More' }).click();
  const menu = page.getByRole('navigation', { name: 'More screens' });
  await expect(menu.getByRole('link')).toHaveCount(13);
  await menu.getByRole('link', { name: 'Doctor payouts' }).click();
  await expect(page).toHaveURL(/\/admin\/payouts/);
  await expect(menu).toBeHidden();
});

const PAGES: Record<string, string[]> = {
  Customer: ['3000/', '3000/search', '3000/doctors', '3000/doctors/bookings', '3000/cart', '3000/orders', '3000/prescription', '3000/requests', '3000/notifications', '3000/account', '3000/account/health'],
  Rider: ['3001/delivery', '3001/delivery/history', '3001/delivery/earnings'],
  Doctor: ['', '/bookings', '/patients', '/availability', '/earnings', '/insights', '/inbox', '/profile'].map((p) => `3001/doctor${p}`),
  Partner: ['desk', 'new', 'patients', 'history', 'billing', 'overview', 'reports', 'settings', 'team'].map((p) => `3002/partner/${p}`),
  Admin: ['', '/orders', '/deliveries', '/medicines', '/customers', '/zones', '/inbox', '/consultations', '/prescriptions', '/partners', '/finance', '/invoices', '/payouts', '/people', '/mail', '/settings', '/audit'].map((p) => `3001/admin${p}`),
};
for (const [role, pages] of Object.entries(PAGES)) {
  test(`${role}: every page fits from 320 to 1280 px and runs without errors, for every reader`, async ({ browser }) => {
    test.setTimeout(240_000);
    const page = await signedIn(browser, role);
    // Colours are read at rest, so words that keep changing hold still.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(`${page.url()}: ${e.message}`));
    // A phone's clock and home bar, as the Android app and an installed web app have them.
    const notch = 53;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: notch, bottom: 24 } });
    for (const path of pages) {
      await page.goto(`http://localhost:${path}`);
      await expect(page.getByRole('heading').first(), path).toBeVisible();
      for (const width of [320, 390, 768, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        if (over > 0) problems.push(`${path} is ${over}px too wide at ${width}px`);
        const top = width === 390 ? await page.getByRole('heading').first().evaluate((h) => h.getBoundingClientRect().top + scrollY) : notch;
        if (top < notch) problems.push(`${path} has its heading under the phone's clock`);
        if (width === 390 || width === 1280) problems.push(...(await barriers(page)).map((b) => `${path} at ${width}px: ${b}`));
      }
    }
    expect(problems).toEqual([]);
  });
}
