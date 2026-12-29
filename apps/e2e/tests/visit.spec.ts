import { mkdirSync } from 'node:fs';
import { expect, type Page, request, test } from '@playwright/test';

/** A patient's side of a visit: waiting for it, reading the prescription, following the medicine plan, and leaving a booking. */
const API = 'http://localhost:4000';
const STORE = 'http://localhost:3000';

async function apiAs(role: 'DOCTOR' | 'CUSTOMER') {
  const c = await request.newContext({ baseURL: API });
  const { accessToken } = await (await c.post('/auth/demo-login', { data: { role } })).json();
  const headers = { authorization: `Bearer ${accessToken}` };
  return async (method: 'GET' | 'POST' | 'PUT' | 'PATCH', path: string, data?: object) => {
    const r = await c.fetch(path, { method, headers, data });
    expect(r.ok(), `${path}: ${await r.text()}`).toBe(true);
    return r.json();
  };
}
type Api = Awaited<ReturnType<typeof apiAs>>;

/** The stand-in bKash page is two links; following "pay" settles the booking. */
async function pay(customer: Api, refId: string) {
  const { redirectUrl } = await customer('POST', '/payments/start', { purpose: 'CONSULTATION', refId });
  const q = new URL(redirectUrl).searchParams;
  const c = await request.newContext();
  const r = await c.get(`${q.get('callback')}?paymentID=${q.get('paymentID')}&status=success`, { maxRedirects: 0 });
  expect(r.headers().location).toContain('payment=success');
}
async function signIn(page: Page) {
  await page.goto(`${STORE}/login`);
  await page.getByRole('button', { name: 'Demo Customer' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60_000 });
}
const shot = async (page: Page, name: string) => {
  if (!process.env.E2E_SHOTS) return;
  mkdirSync(process.env.E2E_SHOTS, { recursive: true });
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png`, fullPage: true });
};
const watch = (page: Page) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  return problems;
};
const DESK = { width: 1280, height: 900 };
const PHONE = { width: 390, height: 844 };
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

test('a patient follows the plan their prescription makes, and rates the doctor', async ({ page }) => {
  test.setTimeout(120_000);
  const [customer, doctor] = [await apiAs('CUSTOMER'), await apiAs('DOCTOR')];
  for (const b of await doctor('GET', '/doctor/bookings')) {
    if (b.status === 'CONFIRMED' && b.kind === 'INSTANT') await doctor('PATCH', `/doctor/bookings/${b.id}`, { status: 'COMPLETED' });
  }
  await doctor('PUT', '/doctor/duty', { onDuty: true });
  const visit = await customer('POST', '/consultations/instant', { reason: 'Fever and a sore throat for two days' });
  await pay(customer, visit.id);
  await doctor('POST', `/doctor/requests/${visit.id}/claim`);
  await doctor('PATCH', `/doctor/bookings/${visit.id}`, {
    status: 'COMPLETED',
    prescription: {
      diagnosis: 'Acute pharyngitis',
      items: [
        { medicine: 'Ace', dose: '500 mg', frequency: '1+1+1', days: 5, instructions: 'After food' },
        { medicine: 'Alatrol', dose: '10 mg', frequency: '0+0+1', days: 7, instructions: '' },
        { medicine: 'Throat lozenge', dose: '', frequency: 'When needed', days: 0, instructions: '' },
      ],
      advice: 'Warm salt water gargle three times a day. Rest and drink plenty of water.',
      followUpDays: 5,
    },
  });

  const problems = watch(page);
  await page.setViewportSize(PHONE);
  await signIn(page);
  await page.goto(`${STORE}/doctors/bookings/${visit.id}?plan=1`);
  const plan = page.getByRole('region', { name: 'Your medicines' });
  await expect(plan).toBeVisible({ timeout: 30_000 });
  await expect(plan.getByRole('tab').first()).toHaveAttribute('aria-selected', 'true');
  await expect(plan.getByText('When needed', { exact: false })).toBeVisible();

  // Tomorrow's doses can be read but not ticked. A dose due today can, and stays ticked after a reload.
  await plan.getByRole('tab').nth(1).click();
  await expect(plan.getByRole('checkbox').first()).toBeDisabled();
  await plan.getByRole('tab').first().click();
  const dose = plan.getByRole('checkbox').first();
  if (await dose.isEnabled()) {
    const saved = page.waitForResponse((r) => r.url().endsWith('/plan/taken') && r.ok());
    await dose.click();
    await expect(dose).toBeChecked();
    await saved;
    await page.reload();
    await expect(plan.getByRole('checkbox').first()).toBeChecked({ timeout: 30_000 });
  }

  await plan.getByRole('switch', { name: 'Remind me at these times' }).click();
  await expect(page.getByText('Reminders are on')).toBeVisible();
  await plan.getByRole('button', { name: 'Change times' }).click();
  const sheet = page.getByRole('dialog', { name: 'When you take them' });
  await sheet.getByLabel('Morning').fill('23:30');
  await expect(sheet.getByRole('alert')).toContainText('later than the one before');
  await sheet.getByLabel('Morning').fill('07:15');
  await shot(page, 'm_times');
  await sheet.getByRole('button', { name: 'Save times' }).click();
  await expect(sheet).toBeHidden();
  const kept = await customer('GET', `/consultations/${visit.id}/plan`);
  expect(kept.remind).toBe(true);
  expect(kept.times.MORNING).toBe(7 * 60 + 15);

  await page.getByRole('radio', { name: '5 stars' }).click();
  await expect(page.getByText('Excellent')).toBeVisible();
  await shot(page, 'm_done');
  await noSideScroll(page);
  await page.setViewportSize(DESK);
  await shot(page, 'd_done');
  await page.getByRole('button', { name: 'Send rating' }).click();
  await expect(page.getByRole('img', { name: '5 of 5 stars' })).toBeVisible();

  // The page a pharmacy opens from the QR code shows the same prescription, without signing in.
  const link = await customer('GET', `/consultations/${visit.id}/share`);
  const guest = await page.context().browser()!.newContext({ viewport: PHONE });
  const pharmacy = await guest.newPage();
  const more = watch(pharmacy);
  await pharmacy.goto(String(link.url).replace(/^https?:\/\/[^/]+/, STORE));
  await expect(pharmacy.getByText('Acute pharyngitis')).toBeVisible({ timeout: 30_000 });
  await shot(pharmacy, 'm_shared');
  await guest.close();
  expect([...problems, ...more]).toEqual([]);
});

test('a patient sees the next visit first, and can cancel it in one step', async ({ page }) => {
  test.setTimeout(120_000);
  const customer = await apiAs('CUSTOMER');
  const doctors = await customer('GET', '/doctors');
  const slots = await customer('GET', `/doctors/${doctors[0].id}/slots`);
  const slot = slots.at(-1);
  const visit = await customer('POST', '/consultations', { doctorId: doctors[0].id, startsAt: slot.start, channel: 'WHATSAPP', reason: 'Blood pressure check' });
  await pay(customer, visit.id);

  const problems = watch(page);
  await page.setViewportSize(PHONE);
  await signIn(page);
  await page.goto(`${STORE}/doctors/bookings`);
  await expect(page.locator('.visit-next')).toBeVisible({ timeout: 30_000 });
  await shot(page, 'm_list');
  await noSideScroll(page);
  await page.setViewportSize(DESK);
  await shot(page, 'd_list');
  await page.getByRole('button', { name: 'Past visits' }).or(page.getByRole('tab', { name: 'Past visits' })).or(page.getByRole('radio', { name: 'Past visits' })).first().click();
  await shot(page, 'd_past');

  await page.goto(`${STORE}/doctors/bookings/${visit.id}`);
  await expect(page.getByRole('list', { name: 'What happens next' })).toBeVisible({ timeout: 30_000 });
  await shot(page, 'd_before');
  await page.setViewportSize(PHONE);
  await shot(page, 'm_before');
  await noSideScroll(page);
  await page.getByRole('button', { name: /Cancel/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Cancel this visit?' });
  await sheet.getByRole('button', { name: 'I feel better' }).click();
  await shot(page, 'm_cancel');
  await sheet.getByRole('button', { name: 'Cancel visit' }).click();
  await expect(sheet).toBeHidden();
  await expect.poll(async () => (await customer('GET', `/consultations/${visit.id}`)).status).toBe('CANCELLED');
  expect(problems).toEqual([]);
});

test('a patient asks for a doctor now, is warned about an emergency in plain sight, pays and can cancel', async ({ page }) => {
  test.setTimeout(120_000);
  const doctor = await apiAs('DOCTOR');
  await doctor('PUT', '/doctor/duty', { onDuty: true });
  const problems = watch(page);
  await page.setViewportSize(PHONE);
  await signIn(page);
  // The saved health profile comes late, as it does on a weak network.
  await page.route('**/me/health', async (r) => { await new Promise((done) => setTimeout(done, 2500)); await r.continue(); });
  await page.goto(`${STORE}/doctors`);
  const profile = page.waitForResponse('**/me/health');
  await page.getByRole('button', { name: /Start now/ }).click();
  const flow = page.getByRole('dialog', { name: 'Talk to a doctor' });
  const next = flow.getByRole('button', { name: 'Next' });

  await expect(flow.getByRole('heading', { name: 'Who needs the doctor?' })).toBeFocused();
  await flow.getByLabel('Your age').fill('40');
  await flow.getByLabel('Your age').fill('');
  await profile;
  await next.click();
  await expect(flow.getByRole('alert')).toContainText('Fill in the age and sex');
  await expect(flow.getByLabel('Your age')).toHaveValue('');
  await flow.getByLabel('Your age').fill('37');
  await flow.getByRole('radio', { name: /\bMale$/ }).click();
  await next.click();
  await flow.getByRole('button', { name: 'Skip the picture' }).click();
  await flow.getByRole('radio', { name: /Heart & blood/ }).click();
  await expect(flow.locator('.flow-area')).toHaveCount(1);
  await flow.locator('.triage-pills button').first().click();
  await next.click();
  await flow.getByRole('radio', { name: 'Since today' }).click();
  await flow.getByRole('radio', { name: /Moderate/ }).click();

  const flag = flow.getByRole('button', { name: 'Chest pain or pressure' });
  await flag.click();
  // Not just on the page: on the screen, without scrolling, and nothing goes on until it is answered.
  await expect(flow.getByText('This may be an emergency.')).toBeInViewport({ ratio: 1 });
  await expect(flow.getByRole('link', { name: '999' })).toBeInViewport({ ratio: 1 });
  await next.click();
  await expect(flow.getByText('Read the warning, then tick the box.')).toBeInViewport({ ratio: 1 });
  await shot(page, 'm_alarm');
  await flag.click();
  await next.click();
  await flow.getByRole('button', { name: /Pay .*with bKash/ }).click();
  await page.locator('a[href*="status=success"]').click();

  await expect(page.locator('.seeking')).toBeVisible({ timeout: 30_000 });
  await shot(page, 'm_seeking');
  await page.getByRole('button', { name: 'Details or cancel' }).click();
  await expect(page.locator('.seeking')).toHaveCount(0);
  await shot(page, 'm_details');
  await page.getByRole('button', { name: /Cancel/ }).first().click();
  await page.locator('dialog[open], .action-sheet').getByRole('button', { name: /cancel/i }).first().click();
  await expect(page.getByText(/cancelled/i).first()).toBeVisible();
  await shot(page, 'm_cancelled');
  await doctor('PUT', '/doctor/duty', { onDuty: false });
  expect(problems).toEqual([]);
});
