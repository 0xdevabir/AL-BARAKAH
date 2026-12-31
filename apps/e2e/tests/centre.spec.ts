import { mkdirSync } from 'node:fs';
import { expect, request, test } from '@playwright/test';

/** The centre's own pages: people, history, reports, bills and team, on the desk's screen and on a phone. */
const API = 'http://localhost:4000';
const PORTAL = 'http://localhost:3002/partner';
const SIZES = { tablet: { width: 1180, height: 820 }, phone: { width: 390, height: 844 } };

const month = (back: number) => {
  const d = new Date();
  return new Date(Date.UTC(d.getFullYear(), d.getMonth() - back, 15)).toISOString().slice(0, 7);
};
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
// Bills only exist after a month has closed, so the two bill pages are shown a made-up pair.
const invoices = [
  { id: 'bill-2', number: 'BB-2-DEMO', month: month(1), sessions: 2, amountPoisha: 60_000, status: 'PENDING', dueAt: day(6), paidAt: null, method: null, reference: null },
  { id: 'bill-1', number: 'BB-1-DEMO', month: month(2), sessions: 14, amountPoisha: 420_000, status: 'PAID', dueAt: day(-24), paidAt: day(-30), method: 'Bank transfer', reference: 'TRX-88' },
];
const visit = (n: number) => ({ id: `v${n}`, code: `DEMOVIS${n}`, createdAt: day(-20 - n), patientName: `Demo Student ${n}`, memberId: `STU-${n}`, areaLabel: 'General illness', feePoisha: 30_000, callSeconds: 300, doctor: 'Dr. Demo Rahman' });

test('the centre looks after its patients, history, reports, bills and team', async ({ browser }) => {
  test.setTimeout(120_000);
  const c = await request.newContext({ baseURL: API });
  const login = async (role: string) => (await (await c.post('/auth/demo-login', { data: { role } })).json()).accessToken as string;
  const [partner, doctor] = [await login('PARTNER'), await login('DOCTOR')];
  const call = async (token: string, method: string, path: string, data?: object) => {
    const r = await c.fetch(path, { method, data, headers: { authorization: `Bearer ${token}` } });
    expect(r.ok(), `${path}: ${await r.text()}`).toBe(true);
    return r.json();
  };
  for (const b of await call(doctor, 'GET', '/doctor/bookings')) {
    if (b.status === 'CONFIRMED' && b.kind === 'INSTANT') await call(doctor, 'PATCH', `/doctor/bookings/${b.id}`, { status: 'COMPLETED' });
  }
  await call(doctor, 'PUT', '/doctor/duty', { onDuty: true });

  // One finished visit, so every page has something true to show.
  const name = `Rina ${Math.random().toString(36).slice(2, 6)}`;
  const phone = `017${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  const s = await call(partner, 'POST', '/partner/sessions', {
    patientName: name, patientPhone: phone, memberId: `STU-${phone.slice(-4)}`, reason: 'Fever and cough',
    triage: { forWhom: 'SELF', age: 20, sex: 'FEMALE', area: 'general', symptoms: ['Fever'], duration: 'DAYS', severity: 'MODERATE', redFlags: [] },
  });
  await call(doctor, 'POST', `/doctor/requests/${s.id}/claim`);
  await call(doctor, 'PATCH', `/doctor/bookings/${s.id}`, {
    status: 'COMPLETED',
    prescription: { diagnosis: 'Viral fever', items: [{ medicine: 'Napa 500 mg', dose: '1 tablet', frequency: '1+1+1', days: 3, instructions: 'After food' }], advice: 'Rest.' },
  });

  await Promise.all((['tablet', 'phone'] as const).map(async (size) => {
    const page = await (await browser.newContext({ viewport: SIZES[size] })).newPage();
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(e.message));
    const bill = (path: string, json: object) => page.route(`${API}/partner/${path}`, (r) => r.fulfill({ json, headers: { 'access-control-allow-origin': 'http://localhost:3002', 'access-control-allow-credentials': 'true' } }));
    await bill('billing', { running: { month: month(0), sessions: 3, amountPoisha: 90_000, billedOn: day(8) }, duePoisha: 60_000, invoices });
    await bill('billing/bill-2', { ...invoices[0], createdAt: day(-3), organization: { name: 'Demo Medical Centre', displayName: 'Demo Medical Centre', code: 'DEMO', contactName: 'Demo Centre admin', contactEmail: null, contactPhone: null }, visits: [visit(1), visit(2)] });

    await bill('billing/bill-1', { ...invoices[1], createdAt: day(-34), organization: { name: 'Demo Medical Centre', displayName: 'Demo Medical Centre', code: 'DEMO', contactName: 'Demo Centre admin', contactEmail: null, contactPhone: null }, visits: [visit(1), visit(2)] });

    let n = 0;
    const shot = async (label: string) => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label} fits the screen`).toBe(true);
      if (!process.env.E2E_SHOTS) return;
      mkdirSync(process.env.E2E_SHOTS, { recursive: true });
      await page.waitForTimeout(1000);
      await page.screenshot({ path: `${process.env.E2E_SHOTS}/${size}-${String(++n).padStart(2, '0')}-${label}.png` });
    };
    const seen = async (label: string, heading: string | RegExp) => {
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
      await expect(page.locator('.skeleton, [class*=skel]')).toHaveCount(0);
      await shot(label);
    };
    const open = (path: string) => page.goto(`${PORTAL}${path}`);

    await page.goto('http://localhost:3000/login');
    await page.getByRole('button', { name: 'Demo Centre admin' }).click();
    await page.waitForURL(/:3002\/partner\/overview/, { timeout: 60_000 });

    await open('/patients');
    await seen('patients', 'Students');
    await page.getByRole('searchbox').or(page.getByPlaceholder(/Name, mobile/)).first().fill(name);
    await expect(page.locator('.people li')).toHaveCount(1);
    await page.locator('.people li > a').first().click();
    await page.waitForURL(/\/patients\/.+/);
    await seen('record', name);
    await expect(page.getByText('Viral fever')).toBeVisible();
    await page.getByRole('button', { name: 'Edit' }).click();
    await expect(page.getByRole('textbox', { name: 'Allergies' })).toBeVisible();
    await shot('record-edit');
    await page.getByRole('button', { name: 'Cancel' }).click();

    // Someone known starts with their details filled in, and the next patient does not get them.
    await page.getByRole('link', { name: 'See a doctor now' }).click();
    await page.waitForURL(/\/new$/);
    await expect(page.getByRole('heading', { name: 'Welcome back, Rina' })).toBeVisible();
    await expect(page.locator(`input[value="${phone}"]`)).toBeVisible();
    await shot('welcome-back');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.waitForURL(/\/desk$/);
    await page.locator('a[href$="/new"]:visible').first().click();
    await page.waitForURL(/\/new$/);
    await expect(page.getByRole('heading', { name: 'Tell us who you are' })).toBeVisible();
    await expect(page.locator(`input[value="${phone}"]`)).toHaveCount(0);

    await open('/history');
    await seen('history', 'History');
    await expect(page.getByText(name)).toBeVisible();
    await page.getByRole('radio', { name: /^Seen/ }).click();
    await expect(page.getByText(name)).toBeVisible();
    await open('/reports');
    await seen('reports', 'Reports');
    // The demo centre has 80 days of visits, so an empty month is four back.
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Previous month' }).click();
    await expect(page.getByText(/^No visits in/)).toBeVisible();
    await shot('reports-empty');
    await open('/billing');
    await seen('billing', 'Billing');
    await open('/billing/bill-2');
    await expect(page.getByText('BB-2-DEMO')).toBeVisible();
    await expect(page.getByText('Demo Student 2')).toBeVisible();
    await shot('bill');
    await open('/billing/bill-1');
    await expect(page.getByText('BB-1-DEMO')).toBeVisible();
    await shot('bill-paid');
    await open('/team');
    await seen('team', 'Team');
    await page.getByRole('button', { name: 'Add someone' }).click();
    await page.getByRole('radio', { name: /^Admin/ }).click();
    await expect(page.getByRole('radio', { name: /^Admin/ })).toBeChecked();
    await shot('team-add');
    const member = `Karim ${size}`;
    const theirs = `018${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
    await page.getByRole('radio', { name: /^Desk staff/ }).click();
    await page.getByLabel('Full name').fill(member);
    await page.getByLabel('Mobile number').fill(theirs);
    await page.getByRole('button', { name: 'Add to team' }).click();
    await expect(page.getByRole('heading', { name: 'Karim is on the team' })).toBeVisible();
    await shot('team-added');
    await page.getByRole('button', { name: 'Done' }).click();
    // Leave the team as it was.
    await page.getByRole('button', { name: `Edit ${member}` }).click();
    await page.getByRole('button', { name: 'Remove Karim' }).click();
    await page.getByRole('button', { name: 'Remove', exact: true }).last().click();
    await expect(page.getByRole('button', { name: `Edit ${member}` })).toHaveCount(0);
    expect(problems).toEqual([]);
  }));
});
