import { mkdirSync } from 'node:fs';
import { expect, type Locator, type Page, request, test } from '@playwright/test';

/** Two real browsers and Chrome's test camera: the doctor picks a patient up and both see each other. */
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
/** True once a video is drawing new frames, not only attached. */
const playing = (v: Locator) => expect.poll(() => v.evaluate(async (el: HTMLVideoElement) => {
  const at = el.currentTime;
  await new Promise((r) => setTimeout(r, 300));
  return el.videoWidth > 0 && el.currentTime > at;
}), { timeout: 30_000 }).toBe(true);
const shot = async (page: Page, name: string) => {
  if (!process.env.E2E_SHOTS) return;
  mkdirSync(process.env.E2E_SHOTS, { recursive: true });
  await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png` });
};

test('a doctor and a medical centre talk on a video call', async ({ browser }) => {
  test.setTimeout(180_000);
  const partner = await apiAs('KIOSK');
  const doctor = await apiAs('DOCTOR');
  // A doctor sees one patient at a time, so a visit left open by an earlier run would block this one.
  const closeVisits = async () => {
    for (const b of await doctor('GET', '/doctor/bookings')) {
      if (b.status === 'CONFIRMED' && b.kind === 'INSTANT') await doctor('PATCH', `/doctor/bookings/${b.id}`, { status: 'COMPLETED' });
    }
  };
  await closeVisits();
  await doctor('PUT', '/doctor/duty', { onDuty: true });
  const patient = `Salma ${Date.now().toString(36).slice(-4)}`;
  const visit = await partner('POST', '/partner/sessions', {
    patientName: patient,
    reason: 'Fever since yesterday',
    triage: { forWhom: 'SELF', age: 21, sex: 'FEMALE', area: 'general', symptoms: ['Fever'], duration: 'DAYS', severity: 'MILD', redFlags: [] },
  });

  const kiosk = await (await browser.newContext({ viewport: { width: 1180, height: 820 } })).newPage();
  const desk = await (await browser.newContext({ viewport: { width: 1360, height: 860 } })).newPage();
  const problems: string[] = [];
  for (const p of [kiosk, desk]) p.on('pageerror', (e) => problems.push(e.message));
  await Promise.all([signIn(kiosk, 'Kiosk'), signIn(desk, 'Doctor')]);
  await kiosk.goto(`http://localhost:3002/partner/session/${visit.id}`);

  // Picking the patient up rings the kiosk with the doctor's camera on.
  await desk.locator('.queue-card', { hasText: patient }).getByRole('button', { name: 'Pick up' }).click();
  const ringing = kiosk.locator('.vcall.incoming');
  await expect(ringing).toBeVisible({ timeout: 45_000 });
  await playing(desk.locator('.vc-self video'));
  await kiosk.waitForTimeout(900);
  await shot(kiosk, '1-kiosk-ringing');
  await shot(desk, '1-doctor-ringing');
  await ringing.getByRole('button', { name: 'Answer' }).click();

  await expect(kiosk.locator('.vcall.live.seeing')).toBeVisible({ timeout: 30_000 });
  await expect(desk.locator('.vcall.live.seeing')).toBeVisible();
  await Promise.all([playing(kiosk.locator('.vc-remote')), playing(desk.locator('.vc-remote'))]);
  await kiosk.waitForTimeout(900);
  await shot(kiosk, '2-kiosk-live');
  await shot(desk, '2-doctor-live');

  // Mute and camera off are shown on the other side, and the camera comes back without a new call.
  await kiosk.mouse.move(400, 400);
  await kiosk.getByRole('button', { name: 'Mute' }).click();
  await kiosk.getByRole('button', { name: 'Camera off' }).click();
  await expect(desk.locator('.vc-name em')).toHaveText('Muted');
  await expect(desk.locator('.vcall.seeing')).toHaveCount(0);
  await desk.waitForTimeout(700);
  await shot(desk, '3-doctor-camera-off');
  await kiosk.getByRole('button', { name: 'Camera on' }).click();
  await expect(desk.locator('.vcall.seeing')).toBeVisible();
  await playing(desk.locator('.vc-remote'));

  // Full screen and back keeps the same call running.
  await desk.getByRole('button', { name: 'Full screen' }).click();
  await expect(desk.locator('.vcall.wide')).toBeVisible();
  await playing(desk.locator('.vc-remote'));
  await desk.waitForTimeout(700);
  await shot(desk, '4-doctor-wide');
  await desk.keyboard.press('Escape');
  await expect(desk.locator('.vcall.wide')).toHaveCount(0);

  // Left alone the controls step aside.
  await expect(kiosk.locator('.vcall.quiet')).toBeVisible({ timeout: 10_000 });
  await shot(kiosk, '5-kiosk-quiet');

  // At the kiosk a call can shrink into the page and leaves the chat beside it uncovered.
  await kiosk.mouse.move(420, 420);
  await kiosk.getByRole('button', { name: 'Make the call smaller' }).click();
  await expect(kiosk.locator('.vcall.wide')).toHaveCount(0);
  await playing(kiosk.locator('.vc-remote'));
  await kiosk.waitForTimeout(700);
  await shot(kiosk, '5-kiosk-small');
  const fit = await kiosk.evaluate(() => {
    const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
    return { call: box('.vcall').height, space: box('.sess-live > :first-child').height };
  });
  expect(Math.abs(fit.call - fit.space)).toBeLessThan(2);

  await desk.locator('.vcall').hover();
  await desk.locator('.vcall').getByRole('button', { name: 'End' }).click();
  await expect(kiosk.getByText(/Call ended/).first()).toBeVisible();
  await kiosk.waitForTimeout(600);
  await shot(kiosk, '6-kiosk-ended');
  await expect(kiosk.locator('.vcall')).toHaveCount(0);
  await expect(kiosk.getByRole('button', { name: 'Video call' })).toBeVisible();
  await closeVisits();
  expect(problems).toEqual([]);
});
