// Read-only checks. Only the browser under test receives the alternate policies.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const origin = 'https://shoptest.petsanything.com';

async function check(browser, width, language, override) {
  const page = await browser.newPage({ viewport: { width, height: 844 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(15000);
  const copy = require(`../src/locales/${language}.json`);
  await page.addInitScript(lang => {
    localStorage.setItem('shop-language', lang);
    localStorage.setItem('shopmx.cookie-consent.v1', JSON.stringify({ version: 1, essentialOnly: true, acceptedAt: new Date().toISOString() }));
  }, language);
  if (override !== undefined) {
    await page.route(`${origin}/api/app/config`, async route => {
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      await route.fulfill({ response, json: { ...await response.json(), returnWindowDays: override } });
    });
  }
  const [config] = await Promise.all([
    page.waitForResponse(r => r.url() === `${origin}/api/app/config` && r.ok()),
    page.goto(`${origin}/products/9101`, { waitUntil: 'domcontentloaded' }),
  ]);
  const days = (await config.json()).returnWindowDays;
  if (override !== undefined) assert.equal(days, override);
  const expected = days > 0 ? copy.nav.easyReturns.replace('{days}', days) : copy.pages.productDetail.confidenceReturns;
  const strip = page.locator('.product-confidence-strip:visible').first();
  await strip.getByText(expected, { exact: true }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  assert.ok(await strip.evaluate(el => [...el.children].every(item => item.scrollWidth <= item.clientWidth + 1)));
  const checkCopy = async () => {
    assert.doesNotMatch(await page.locator('body').innerText(), /PAWS20|\{days\}|30-day returns|30 días para devolver|30天无忧退换/i);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  };
  await checkCopy();
  await page.goto(`${origin}/products`, { waitUntil: 'domcontentloaded' });
  await page.locator('.product-list__card:visible').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  const ticker = page.locator('[data-store-policy] .shop-nav__ticker');
  if (width > 780) await ticker.waitFor();
  if (await ticker.isVisible()) {
    const text = await ticker.innerText();
    if (days > 0 && width > 780) assert.ok(text.includes(expected));
    if (width > 780) await ticker.locator('a[href="/coupons"]').waitFor();
    assert.equal(await page.locator('[data-store-policy] .shop-nav__announcementToggle').count(), 0);
    assert.ok(await ticker.evaluate(el => {
      const close = el.parentElement.querySelector('.shop-nav__announcementDismiss').getBoundingClientRect();
      const bar = el.parentElement.getBoundingClientRect();
      const right = close.width ? close.left : bar.right;
      return [...el.children].every(child => {
        const rect = child.getBoundingClientRect();
        return !rect.width || (rect.left >= bar.left && rect.right <= right && rect.top >= bar.top
          && rect.bottom <= bar.bottom + 1 && child.scrollWidth <= child.clientWidth + 1);
      });
    }), `Policy text clipped at ${width}px`);
  }
  await checkCopy();
  console.log(`PASS ${width}px ${language} ${override === undefined ? 'live' : 'override'}: ${expected}`);
  await page.close();
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    await check(browser, 1366, 'zh');
    await check(browser, 1024, 'es', 14);
    await check(browser, 390, 'en', 0);
    await check(browser, 320, 'es');
  } finally {
    await browser.close();
  }
})();
