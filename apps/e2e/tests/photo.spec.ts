import { expect, type Page, test } from '@playwright/test';

const STORE = 'http://localhost:3000';
/** What the quick sign-in buttons call each account. */
const LABEL: Record<string, string> = { Admin: 'Super admin', Partner: 'Centre admin', Kiosk: 'Centre kiosk' };
const STAFF = 'http://localhost:3001';
const API = 'http://localhost:4000';

const signIn = async (page: Page, role: string) => {
  await page.goto(`${STORE}/login`);
  await page.getByRole('button', { name: `Demo ${LABEL[role] ?? role}` }).click();
  await page.waitForURL(`${STAFF}/**`);
};

const shot = async (page: Page, name: string) => {
  if (!process.env.E2E_SHOTS) return;
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png` });
};

/** A picture that is red on the left half and blue on the right, so the crop can be checked by its colour. */
const picture = async (page: Page, w: number, h: number) => {
  const data = await page.evaluate(([w, h]) => {
    const c = document.createElement('canvas');
    c.width = w!;
    c.height = h!;
    const g = c.getContext('2d')!;
    g.fillStyle = '#d02020';
    g.fillRect(0, 0, w! / 2, h!);
    g.fillStyle = '#2040d0';
    g.fillRect(w! / 2, 0, w! / 2, h!);
    return c.toDataURL('image/png').split(',')[1]!;
  }, [w, h]);
  return { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') };
};

/** What was really stored: its size, and the colour in the middle. */
const stored = (page: Page, url: string) =>
  page.evaluate(async (url) => {
    const img = await createImageBitmap(await (await fetch(url)).blob());
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    const [r, , b] = g.getImageData(c.width / 2, c.height / 2, 1, 1).data;
    return { w: c.width, h: c.height, side: r! > b! ? 'red' : 'blue' };
  }, url);

test('an admin positions a photo for a doctor, patients see it, and it can be removed', async ({ page }) => {
  const listed = async () => ((await (await page.request.get(`${API}/doctors`)).json()) as { photoUrl: string | null }[])[0]!.photoUrl;
  await signIn(page, 'Admin');
  await page.goto(`${STAFF}/admin/people`);
  await page.getByRole('radio', { name: /Doctors/ }).or(page.getByRole('tab', { name: /Doctors/ })).first().click();
  await page.getByRole('button', { name: /Dr\. Demo Rahman/ }).first().click();
  await page.locator('.ob-photo input[type=file]').setInputFiles(await picture(page, 3000, 2000));

  // Drag the picture far to the left: the frame ends on the blue half and stops at the photo's edge.
  const frame = page.locator('.crop-frame');
  await expect(frame.locator('img')).toBeVisible();
  await shot(page, 'crop');
  const box = (await frame.boundingBox())!;
  for (let i = 0; i < 2; i++) {
    await page.mouse.move(box.x + box.width * 0.9, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 4, box.y + box.height / 2, { steps: 8 });
    await page.mouse.up();
  }
  await page.getByRole('button', { name: 'Use this photo' }).click();
  await expect(page.getByText('Photo saved')).toBeVisible();
  await expect(frame).toBeHidden();
  const url = (await listed())!;
  expect(url).toMatch(/\/doctors\/[\w-]+\.jpg$/);
  expect(await stored(page, url)).toEqual({ w: 900, h: 1200, side: 'blue' });
  await shot(page, 'admin');

  await page.locator('.ob-photo').getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('Photo removed')).toBeVisible();
  expect(await listed()).toBeFalsy();
});

test('a doctor sees their new photo before saving, and a tiny picture is refused', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'Doctor');
  await page.goto(`${STAFF}/doctor/profile`);
  await expect(page.locator('.ob-photo')).toBeVisible();
  const input = page.locator('.ob-photo input[type=file]');
  await input.setInputFiles(await picture(page, 100, 100));
  await expect(page.getByText(/This photo is too small/)).toBeVisible();

  await input.setInputFiles(await picture(page, 1200, 1600));
  await expect(page.locator('.crop-frame img')).toBeVisible();
  await shot(page, 'crop-phone');
  await page.getByRole('button', { name: 'Use this photo' }).click();
  await expect(page.locator('.crop-frame')).toBeHidden();
  await expect(page.locator('.ob-photo .dr-portrait img')).toBeVisible();
  await shot(page, 'doctor-phone');
});
