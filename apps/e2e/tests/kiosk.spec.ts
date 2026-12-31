import { mkdirSync } from 'node:fs';
import { expect, type Page, request, test } from '@playwright/test';

/** One patient walks the whole kiosk by touch: details, picture, questions, search, doctor, prescription, back to the desk. */
const API = 'http://localhost:4000';
test.use({
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  permissions: ['camera', 'microphone'],
});

const SIZES = { tablet: { width: 1180, height: 820 }, phone: { width: 390, height: 844 }, upright: { width: 820, height: 1180 } };

// The upright tablet also asks for reduced motion: every step must work without its animation.
for (const size of ['tablet', 'phone', 'upright'] as const) {
  test(`a patient goes from the start button to a prescription at ${size} size`, async ({ browser }) => {
    test.setTimeout(150_000);
    const c = await request.newContext({ baseURL: API });
    const { accessToken } = await (await c.post('/auth/demo-login', { data: { role: 'DOCTOR' } })).json();
    const doctor = async (method: string, path: string, data?: object) => {
      const r = await c.fetch(path, { method, data, headers: { authorization: `Bearer ${accessToken}` } });
      expect(r.ok(), `${path}: ${await r.text()}`).toBe(true);
      return r.json();
    };
    const closeVisits = async () => {
      for (const b of await doctor('GET', '/doctor/bookings')) {
        if (b.status === 'CONFIRMED' && b.kind === 'INSTANT') await doctor('PATCH', `/doctor/bookings/${b.id}`, { status: 'COMPLETED' });
      }
    };
    await closeVisits();
    await doctor('PUT', '/doctor/duty', { onDuty: true });

    const page = await (await browser.newContext({ viewport: SIZES[size], hasTouch: true, reducedMotion: size === 'upright' ? 'reduce' : 'no-preference' })).newPage();
    // In development the kiosk's fonts are under its own path; live, one domain serves them all.
    await page.route(/:3002\/fonts\//, (r) => r.continue({ url: r.request().url().replace('/fonts/', '/partner/fonts/') }));
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(e.message));
    let arrivals = 0;
    page.on('request', (r) => { if (r.isNavigationRequest() && r.url().includes(':3002/partner')) arrivals++; });
    // On the phone run the picture cannot be uploaded: the patient must still reach a doctor.
    if (size === 'phone') await page.route('**/faces/**', (r) => r.abort());
    let n = 0;
    const shot = async (name: string, settle = 900) => {
      if (!process.env.E2E_SHOTS) return;
      mkdirSync(process.env.E2E_SHOTS, { recursive: true });
      await page.waitForTimeout(settle);
      await page.screenshot({ path: `${process.env.E2E_SHOTS}/${size}-${String(++n).padStart(2, '0')}-${name}.png` });
    };
    const heading = (text: string | RegExp) => expect(page.getByRole('heading', { level: 1, name: text })).toBeVisible();
    /** Nothing may be pushed off the side of the screen, and the Next button is always in reach. */
    const fits = async (p: Page) => {
      expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await expect(p.locator('.kiosk-next')).toBeInViewport({ ratio: 1 });
    };

    await page.goto('http://localhost:3000/login');
    await page.getByRole('button', { name: 'Demo Centre kiosk' }).click();
    await page.waitForURL(/:3002\/partner\/desk/, { timeout: 60_000 });
    expect(arrivals, 'signing in opens the portal once').toBe(1);
    await shot('desk', 1500);
    await page.locator('.hero-btn').click();

    await heading('Tell us who you are');
    await page.getByRole('button', { name: /^Next$/ }).click();
    await expect(page.getByText('Write the full name')).toBeVisible();
    await shot('info-errors');
    const patient = `Salma ${Date.now().toString(36).slice(-4)}`;
    await page.getByLabel('Full name').fill(patient);
    await page.getByLabel('Mobile number').fill('01712345678');
    const member = page.locator('.field', { hasNotText: /Full name|Mobile|Age|Sex/ }).locator('input');
    await member.fill('E2E-1');
    await page.getByLabel('Age').fill('21');
    await page.getByRole('radio', { name: 'Female' }).click();
    await fits(page);
    await shot('info');
    await page.getByRole('button', { name: /^Next$/ }).click();

    await heading(/Look at the camera/);
    await shot('camera', 1500);
    await page.getByRole('button', { name: 'Take the picture' }).click();
    await heading('Happy with this picture?');
    await fits(page);
    await shot('picture');
    await page.getByRole('button', { name: 'Use this picture' }).click();

    await heading('What is bothering you?');
    await expect(page.locator('.rail-face img')).toBeVisible();
    await fits(page);
    await shot('area', 1200);
    await page.locator('.kiosk-choices button').first().click();
    await heading('Tap everything you feel');
    await page.locator('.kiosk-pills button').nth(0).click();
    await page.locator('.kiosk-pills button').nth(2).click();
    await fits(page);
    await shot('feel');
    await page.getByRole('button', { name: /^Next$/ }).click();
    await heading('How long have you felt this?');
    await shot('since', 1300);
    await page.locator('.kiosk-choices button').nth(1).click();
    await heading('How bad is it now?');
    await shot('bad', 1200);

    // Going back keeps the answer.
    await page.getByRole('button', { name: 'Back' }).click();
    await heading('How long have you felt this?');
    await expect(page.locator('.kiosk-choices button').nth(1)).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('button', { name: /^Next$/ }).click();
    await heading('How bad is it now?');
    await page.locator('.kiosk-choices button').nth(1).click();

    // A danger sign stops the patient until the staff know.
    await heading('Is any of this happening right now?');
    const flag = page.locator('.kiosk-pills button').first();
    await flag.click();
    await page.getByRole('button', { name: 'Find a doctor for advice' }).click();
    await expect(page.getByText('Tell the staff, then tick the box.')).toBeVisible();
    await expect(page.locator('.np-alarm strong')).toBeInViewport({ ratio: 1 });
    await shot('danger');
    await flag.click();
    await fits(page);
    await page.getByRole('button', { name: 'None of these, find a doctor' }).click();

    await page.waitForURL(/\/session\//, { timeout: 20_000 });
    await heading(/Finding a doctor for Salma/);
    if (size === 'phone') await expect(page.getByText('The picture could not be sent.')).toBeVisible();
    await expect(page.locator('.seek-timer')).toBeVisible();
    await expect(page.locator('.seek-orbit em').first()).toBeVisible();
    await shot('seek', 1500);

    const id = page.url().split('/').pop()!;
    await doctor('POST', `/doctor/requests/${id}/claim`);
    await expect(page.locator('.seek.found')).toBeVisible({ timeout: 15_000 });
    await shot('found', 1500);
    await expect(page.locator('.seek')).toHaveCount(0, { timeout: 10_000 });
    await expect(page.getByRole('button', { name: 'Video call' })).toBeVisible();
    await expect(page.locator('.sess-me img')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Video call' })).toBeInViewport({ ratio: 1 });
    // The message box must not be cut off by the chat's own frame.
    expect(await page.evaluate(() => {
      const frame = document.querySelector('.sess-chat')!.getBoundingClientRect();
      return document.querySelector('.sess-chat .chat-compose')!.getBoundingClientRect().bottom <= frame.bottom + 1;
    })).toBe(true);
    await shot('visit', 1200);

    // One device, one patient: the desk keeps no queue, only a way back into a visit left open.
    await page.goto('http://localhost:3002/partner/desk');
    await expect(page.getByRole('heading', { name: 'Seen today' })).toBeVisible();
    await expect(page.getByText('Waiting for a doctor')).toHaveCount(0);
    const reopen = page.getByRole('link', { name: `${patient}’s visit is still open` });
    await expect(reopen).toBeVisible();
    await shot('desk-open');
    await reopen.click();
    await expect(page.getByRole('button', { name: 'Video call' })).toBeVisible();

    await doctor('PATCH', `/doctor/bookings/${id}`, {
      status: 'COMPLETED',
      prescription: {
        diagnosis: 'Viral fever',
        items: [
          { medicine: 'Napa 500 mg', dose: '1 tablet', frequency: '1+1+1', days: 3, instructions: 'After food' },
          { medicine: 'ORS', dose: '1 sachet', frequency: 'After each loose stool', days: 2, instructions: '' },
        ],
        advice: 'Drink plenty of water and rest.',
      },
    });
    await heading(/All done, Salma/);
    await expect(page.getByText('Napa 500 mg')).toBeVisible();
    await shot('done', 2600);
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.rx-sheet')).toBeVisible();
    await expect(page.locator('.finish')).toBeHidden();
    await shot('print');
    await page.emulateMedia({ media: 'screen' });
    await page.getByRole('button', { name: /^Next \w+$/ }).click();
    await page.waitForURL(/\/desk$/, { timeout: 20_000 });
    await expect(page.locator('.hero-btn')).toBeVisible();
    await shot('desk-after', 1500);
    expect(problems).toEqual([]);
  });
}
