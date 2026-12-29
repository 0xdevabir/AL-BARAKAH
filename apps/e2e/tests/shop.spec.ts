import { expect, test, type Page } from '@playwright/test';

const STORE = 'http://localhost:3000';
const API = 'http://localhost:4000';

type Med = { id: string; slug: string; name: string; form: string; strength: string; pricePoisha: number; isRx: boolean; inStock: boolean };

/** Signs in as the demo customer with two medicines already in the cart. */
async function withCart(page: Page) {
  await page.goto(`${STORE}/login`);
  await page.getByRole('button', { name: 'Demo Customer', exact: true }).click();
  await expect(page).not.toHaveURL(/login/);
  const list = (await (await page.request.get(`${API}/medicines?pageSize=60`)).json()) as Med[] | { items: Med[] };
  const meds = (Array.isArray(list) ? list : list.items).filter((m) => m.inStock).slice(0, 2);
  await page.evaluate((lines) => localStorage.setItem('ab_cart', JSON.stringify(lines)), meds.map((m) => ({ ...m, unit: 'PACK', qty: 1 })));
  await page.goto(`${STORE}/cart`);
  return meds as [Med, Med];
}

async function toPayment(page: Page) {
  await page.getByRole('button', { name: 'Checkout' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Where should we bring it?');
  await expect(page.getByRole('radio', { checked: true })).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('When should it arrive?');
  const hour = page.locator('.hour').nth(1);
  await hour.click();
  await expect(hour).toBeChecked();
  const when = (await hour.innerText()).trim();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('How will you pay?');
  return when;
}

test('a removed medicine can be put back, and an order goes from the cart to the door of the pharmacy', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 390, height: 844 });
  const [first, second] = await withCart(page);

  await page.getByRole('button', { name: `Remove ${first.name}` }).click();
  await expect(page.locator('.cart-row')).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.cart-row')).toHaveCount(2);
  await expect(page.locator('.cart-row').first()).toContainText(first.name);
  await page.getByRole('button', { name: `More ${second.name}` }).click();

  const when = await toPayment(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'nothing sticks out sideways').toBeLessThanOrEqual(0);
  // What was chosen is shown before paying, and can be changed from here.
  await page.getByRole('button', { name: /Change time/ }).click();
  await expect(page.locator('.hour[aria-checked=true]')).toHaveText(when);
  await page.getByRole('button', { name: 'Next' }).click();

  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page).toHaveURL(/\/orders\/[^/?]+$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('We have your order');
  await expect(page.locator('.order-eta')).toContainText(when);
  await expect(page.getByRole('region', { name: 'What you ordered' })).toContainText(second.name);
  expect(await page.evaluate(() => localStorage.getItem('ab_cart'))).toBe('[]');

  await page.getByRole('button', { name: 'Cancel order' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel order' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Order cancelled');
  expect(errors).toEqual([]);
});

test('when bKash does not open, the customer still lands on the order, with a way to pay', async ({ page }) => {
  await withCart(page);
  await toPayment(page);
  await page.route(`${API}/payments/start`, (r) => (r.request().method() === 'POST' ? r.fulfill({ status: 503, json: { message: 'down' }, headers: { 'access-control-allow-origin': STORE, 'access-control-allow-credentials': 'true' } }) : r.fallback()));
  await page.getByRole('radio', { name: /bKash/ }).click();
  await page.getByRole('button', { name: 'Pay now' }).click();
  await expect(page).toHaveURL(/\/orders\/[^/?]+$/);
  await expect(page.getByRole('button', { name: /with bKash$/ })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel order' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel order' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Order cancelled');
});

test('an order moves along its road while the customer watches, and can be rated at the end', async ({ page }) => {
  const as = async (role: string) => {
    const { accessToken, user } = await (await page.request.post(`${API}/auth/demo-login`, { data: { role } })).json();
    const headers = { authorization: `Bearer ${accessToken}` };
    return { id: user.id as string, call: async (method: string, path: string, data?: object) => {
      const r = await page.request.fetch(`${API}${path}`, { method, headers, data });
      expect(r.ok(), `${path}: ${await r.text()}`).toBe(true);
      return r.json();
    } };
  };
  const [admin, rider, customer] = [await as('ADMIN'), await as('RIDER'), await as('CUSTOMER')];
  await withCart(page);
  await toPayment(page);
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page).toHaveURL(/\/orders\/[^/?]+$/);
  const id = new URL(page.url()).pathname.split('/').pop()!;
  const title = page.getByRole('heading', { level: 1 });
  await expect(title).toContainText('We have your order');

  // Nobody touches the page from here on: every change arrives by itself.
  const move = (to: string, more = {}) => admin.call('PATCH', `/admin/orders/${id}/status`, { to, ...more });
  await move('CONFIRMED');
  await expect(title).toContainText('Your medicines are being packed');
  await move('PACKED');
  await expect(title).toContainText('Packed and ready to go');
  await move('ASSIGNED', { riderId: rider.id });
  await rider.call('POST', `/delivery/jobs/${id}/respond`, { accept: true });
  await rider.call('PATCH', `/delivery/jobs/${id}/status`, { to: 'OUT_FOR_DELIVERY' });
  await expect(title).toContainText('On the way to you');
  const { handoverCode } = await customer.call('GET', `/orders/${id}`);
  await expect(page.getByText('Give this code to the rider')).toBeVisible();
  await rider.call('PATCH', `/delivery/jobs/${id}/status`, { to: 'DELIVERED', code: handoverCode });
  await expect(title).toContainText('Delivered');

  const star = (n: string) => page.getByRole('radio', { name: n, exact: true });
  const colour = (n: string) => star(n).locator('.star-icon').evaluate((e) => getComputedStyle(e).color);
  await star('4 stars').click();
  await expect.poll(async () => (await colour('4 stars')) !== (await colour('5 stars')), { message: 'only the chosen stars are filled' }).toBe(true);
  await page.getByRole('button', { name: /send|rate/i }).click();
  await expect(page.getByText('Your rating', { exact: true })).toBeVisible();
});
