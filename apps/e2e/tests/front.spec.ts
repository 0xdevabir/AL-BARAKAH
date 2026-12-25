import { expect, test, type Page } from '@playwright/test';

const STORE = 'http://localhost:3000';
const API = 'http://localhost:4000';
const SHOTS = process.env.E2E_SHOTS;
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };

async function demoDoctor(page: Page): Promise<{ id: string; name: string }> {
  const list = (await (await page.request.get(`${API}/doctors`)).json()) as { id: string; name: string }[];
  return list.find((d) => d.name === 'Dr. Demo Rahman')!;
}

for (const [size, viewport] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1280, height: 860 }]] as const) {
  test(`${size}: from the front page to a doctor, a time, sign-in, and back to the same booking`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize(viewport);
    const doctor = await demoDoctor(page);

    await page.goto(STORE);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('See a doctor without leaving home');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'nothing sticks out sideways').toBeLessThanOrEqual(0);
    await page.getByRole('link', { name: 'See all doctors' }).click();
    await expect(page).toHaveURL(`${STORE}/doctors`);

    // The card opens a page of its own, and Back returns to the list.
    const card = page.locator('.dc-card', { hasText: doctor.name });
    await card.locator('a.dc-head').click();
    await expect(page).toHaveURL(`${STORE}/doctors/${doctor.id}`);
    await expect(page.getByRole('heading', { level: 1, name: doctor.name })).toBeVisible();
    await expect(page).toHaveTitle(/Dr\. Demo Rahman, General Physician/);
    await shot(page, `${size}-doctor`);
    await page.getByRole('link', { name: 'Doctors', exact: true }).first().click();
    await expect(page).toHaveURL(`${STORE}/doctors`);
    await card.locator('a.dc-head').click();

    // A free time opens the booking sheet with that time chosen.
    await page.locator('.dp-times button').last().click();
    const sheet = page.getByRole('dialog');
    const go = sheet.getByRole('button', { name: /^Continue with/ });
    await expect(go).toBeEnabled();
    const label = await go.innerText();
    await shot(page, `${size}-booking`);
    await go.click();
    await sheet.locator('.btn.primary').click();

    // Not signed in: sign in, and land back on the review step with the same time.
    await expect(page).toHaveURL(/\/login\?next=/);
    await page.getByRole('button', { name: 'Demo Customer' }).click();
    await expect(page).toHaveURL(new RegExp(`/doctors/${doctor.id}`));
    const time = label.match(/\d{1,2}:\d{2}\s?[ap]m/i)![0];
    await expect(page.getByRole('dialog').getByText('Change time')).toBeVisible();
    await expect(page.getByRole('dialog')).toContainText(time);
    await shot(page, `${size}-resumed`);
    expect(errors).toEqual([]);
  });
}

test('old links to a doctor still work, and an unknown doctor gets a useful page', async ({ page }) => {
  const doctor = await demoDoctor(page);
  await page.goto(`${STORE}/doctors?doctor=${doctor.id}`);
  await expect(page).toHaveURL(`${STORE}/doctors/${doctor.id}`);
  await page.goto(`${STORE}/doctors/nobody`);
  await expect(page.locator('.doctor-gone h1')).toBeVisible();
  // The page has begun to load before the doctor is known to be missing, so this is what tells search engines.
  await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached();
});

test('search engines and chat apps get a site map and a picture', async ({ request }) => {
  const doctor = ((await (await request.get(`${API}/doctors`)).json()) as { id: string }[])[0]!;
  expect(await (await request.get(`${STORE}/sitemap.xml`)).text()).toContain(`/doctors/${doctor.id}`);
  expect(await (await request.get(`${STORE}/robots.txt`)).text()).toContain('Disallow: /account');
  const img = await request.get(`${STORE}/doctors/${doctor.id}/opengraph-image`);
  expect(img.headers()['content-type']).toBe('image/png');
});
