import { expect, test } from '@playwright/test';

test.use({ colorScheme: 'dark' });

for (const [name, url] of [['store', 'http://localhost:3000/login'], ['staff', 'http://localhost:3001/']]) {
  test(`${name} stays light with a blue button on a dark-mode device`, async ({ page }) => {
    await page.goto(url, { waitUntil: 'networkidle' });
    const css = (selector: string, prop: string) =>
      page.locator(selector).first().evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
    expect(await css('body', 'background-color')).toBe('rgb(238, 242, 243)');
    expect(await css('.btn.primary', 'background-color')).toBe('rgb(11, 99, 193)');
  });
}
