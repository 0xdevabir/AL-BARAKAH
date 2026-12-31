import { mkdirSync } from 'node:fs';
import { devices, expect, type Page, request, test } from '@playwright/test';

/** The doctor's visit page during a real video call: every screen size, and moving around the portal while talking. */
const API = 'http://localhost:4000';
const STORE = 'http://localhost:3000';
/** What the quick sign-in buttons call each account. */
const LABEL: Record<string, string> = { Admin: 'Super admin', Partner: 'Centre admin', Kiosk: 'Centre kiosk' };
test.use({
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  permissions: ['camera', 'microphone'],
});

async function apiAs(role: 'DOCTOR' | 'KIOSK') {
  const c = await request.newContext({ baseURL: API });
  const { accessToken } = await (await c.post('/auth/demo-login', { data: { role } })).json();
  const headers = { authorization: `Bearer ${accessToken}` };
  return async (method: 'GET' | 'POST' | 'PUT' | 'PATCH', path: string, data?: object) => {
    const r = await c.fetch(path, { method, headers, data });
    expect(r.ok(), `${path}: ${await r.text()}`).toBe(true);
    return r.json();
  };
}
async function signIn(page: Page, role: 'Doctor' | 'Kiosk') {
  await page.goto(`${STORE}/login`);
  await page.getByRole('button', { name: `Demo ${LABEL[role] ?? role}` }).click();
  await page.waitForURL(role === 'Doctor' ? /:3001\/doctor/ : /:3002\/partner\/desk/, { timeout: 60_000 });
}
const shot = async (page: Page, name: string) => {
  if (!process.env.E2E_SHOTS) return;
  mkdirSync(process.env.E2E_SHOTS, { recursive: true });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png` });
};
const SIZES = [['desktop', 1440, 900], ['laptop', 1180, 720], ['tablet', 820, 1180], ['phone', 390, 844], ['small', 320, 600], ['side', 844, 390]] as const;

test('a doctor talks, writes and prescribes on one page at every screen size', async ({ browser }) => {
  test.setTimeout(240_000);
  const partner = await apiAs('KIOSK');
  const doctor = await apiAs('DOCTOR');
  const closeVisits = async () => {
    for (const b of await doctor('GET', '/doctor/bookings')) {
      if (b.status === 'CONFIRMED' && b.kind === 'INSTANT') await doctor('PATCH', `/doctor/bookings/${b.id}`, { status: 'COMPLETED' });
    }
  };
  await closeVisits();
  await doctor('PUT', '/doctor/duty', { onDuty: true });
  const patient = `Rahima ${Date.now().toString(36).slice(-4)}`;
  const visit = await partner('POST', '/partner/sessions', {
    patientName: patient,
    reason: 'Chest pain since the morning',
    triage: { forWhom: 'SELF', age: 54, sex: 'FEMALE', area: 'general', symptoms: ['Chest pain', 'Cough'], duration: 'DAYS', severity: 'SEVERE', redFlags: ['Chest pain'] },
  });
  const kiosk = await (await browser.newContext({ viewport: { width: 1180, height: 820 } })).newPage();
  const desk = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const problems: string[] = [];
  desk.on('pageerror', (e) => problems.push(e.message));
  desk.on('console', (m) => m.type() === 'error' && /hydrat|key|act\(/i.test(m.text()) && problems.push(m.text()));
  await Promise.all([signIn(kiosk, 'Kiosk'), signIn(desk, 'Doctor')]);
  await kiosk.goto(`http://localhost:3002/partner/session/${visit.id}`);
  await desk.locator('.queue-card', { hasText: patient }).getByRole('button', { name: 'Pick up' }).click();
  await kiosk.locator('.vcall.incoming').getByRole('button', { name: 'Answer' }).click({ timeout: 45_000 });
  await expect(desk.locator('.vcall.live.seeing')).toBeVisible({ timeout: 30_000 });

  const page = desk.getByRole('dialog', { name: 'Visit panel' });
  const tab = (name: string) => page.getByRole('tab', { name });
  const send = page.getByRole('button', { name: /^(Send and complete|Complete visit)/ });
  for (const [size, width, height] of SIZES) {
    await desk.setViewportSize({ width, height });
    await desk.waitForTimeout(500);
    const at = await page.evaluate((el) => {
      const r = (q: string) => { const b = el.querySelector(q)!.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, h: b.height }; };
      const own = el.getBoundingClientRect();
      const spill = [...el.querySelectorAll<HTMLElement>('.vdock-side, .vdock-work, .vdock-body, .vdock-bar')].filter((n) => n.scrollWidth > n.clientWidth + 1).map((n) => n.className);
      return { w: own.width, h: own.height, call: r('.vcall'), work: r('.vdock-work'), body: r('.vdock-body'), spill };
    });
    expect([at.w, at.h], size).toEqual([width, height]);
    expect(at.spill, `${size}: nothing is cut off sideways`).toEqual([]);
    // Side by side where there is width for it, one above the other where there is not.
    if (width >= 1000 || width > height) expect(at.work.l, size).toBeGreaterThanOrEqual(at.call.r - 1);
    else expect(at.work.t, size).toBeGreaterThanOrEqual(at.call.b - 1);
    expect(at.call.h, `${size}: the picture is worth looking at`).toBeGreaterThan(130);
    expect(at.body.h, `${size}: there is room to write`).toBeGreaterThan(180);
    await tab('Rx').click();
    await expect(send, size).toBeInViewport({ ratio: 0.9 });
    expect(await page.locator('.vdock-body').evaluate((el) => el.scrollWidth - el.clientWidth), `${size}: the prescription fits`).toBeLessThanOrEqual(1);
    await shot(desk, `${size}-rx`);
    for (const [name, key] of [['Notes', 'notes'], ['Patient', 'patient'], ['Chat', 'chat']] as const) {
      await tab(name).click();
      await shot(desk, `${size}-${key}`);
    }
  }

  // Looking something up on another screen makes the call small and keeps it going.
  await desk.setViewportSize({ width: 1440, height: 900 });
  await tab('Notes').click();
  await page.getByRole('button', { name: 'Minimise' }).click();
  await expect(page).toHaveClass(/min/);
  await shot(desk, 'min-desktop');
  await desk.getByRole('link', { name: /^Bookings/ }).first().click();
  await desk.waitForURL(/bookings/);
  await expect(desk.locator('.vcall.live.seeing')).toBeVisible();
  await shot(desk, 'min-bookings');
  await desk.setViewportSize({ width: 390, height: 844 });
  await shot(desk, 'min-phone');
  await page.getByRole('button', { name: 'Expand' }).click();
  await expect(tab('Notes')).toHaveAttribute('aria-selected', 'true');
  await desk.goBack();
  await expect(page).toHaveClass(/min/);
  await expect(desk.locator('.vcall.live.seeing')).toBeVisible();
  await page.getByRole('button', { name: 'Expand' }).click();

  // The call ends, the page stays for the prescription.
  await desk.locator('.vcall').hover();
  await desk.locator('.vcall').getByRole('button', { name: 'End' }).click();
  await expect(desk.locator('.vcall')).toHaveCount(0);
  for (const [size, width, height] of SIZES) {
    await desk.setViewportSize({ width, height });
    await tab('Rx').click();
    await expect(send, size).toBeInViewport({ ratio: 0.9 });
    await expect(page.getByRole('button', { name: 'Video call' }), size).toBeInViewport({ ratio: 0.9 });
    await shot(desk, `idle-${size}`);
  }
  // On a phone the keyboard takes half the screen: the page fits what is left and the field stays in sight.
  const phone = await (await browser.newContext({ ...devices['Pixel 7'], viewport: { width: 390, height: 844 } })).newPage();
  await signIn(phone, 'Doctor');
  await phone.getByRole('button', { name: /^Write/ }).first().click();
  const visitPage = phone.getByRole('dialog', { name: 'Visit panel' });
  const diagnosis = visitPage.getByLabel('Diagnosis');
  await diagnosis.fill('Costochondritis');
  await phone.setViewportSize({ width: 390, height: 430 });
  await expect(visitPage).toHaveAttribute('data-keys', '');
  await expect(diagnosis).toBeInViewport({ ratio: 1 });
  expect(await visitPage.evaluate((el) => el.getBoundingClientRect().height)).toBe(430);
  await shot(phone, 'keys-phone');
  await phone.setViewportSize({ width: 390, height: 844 });
  await expect(visitPage).not.toHaveAttribute('data-keys', '');
  await expect(diagnosis).toHaveValue('Costochondritis');
  await closeVisits();
  expect(problems).toEqual([]);
});
