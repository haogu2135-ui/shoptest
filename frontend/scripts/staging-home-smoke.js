const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const origin = 'https://shoptest.petsanything.com';

async function checkHome(browser, language, width) {
  const page = await browser.newPage({
    viewport: { width, height: 844 }, isMobile: width < 768, hasTouch: width < 768,
  });
  page.setDefaultTimeout(15000);
  const labels = require(`../src/locales/${language}.json`);
  await page.addInitScript(lang => {
    localStorage.setItem('shop-language', lang);
    localStorage.setItem('shopmx.cookie-consent.v1', JSON.stringify({
      version: 1, essentialOnly: true, acceptedAt: new Date().toISOString(),
    }));
  }, language);
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { level: 1, name: labels.home.heroTitle, exact: true }).waitFor();
  const actions = page.locator('.shopee-editorial-band__actions');
  const choose = actions.getByText(labels.pages.productList.chooseOptionsAction, { exact: true });
  await choose.waitFor();
  await page.evaluate(() => document.fonts.ready);
  const clipped = await page.locator('.shopee-hero h1, .shopee-hero p, .shopee-hero__actions button, .shopee-editorial-band__actions button')
    .evaluateAll(nodes => nodes.filter(node => node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1)
      .map(node => node.textContent));
  assert.deepEqual(clipped, []);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  const productName = await page.locator('.shopee-editorial-band__feature strong').innerText();
  await choose.click();
  await page.waitForURL(/\/products\/\d+$/);
  const res = await page.request.get(`${origin}/api${new URL(page.url()).pathname}`);
  assert.ok(res.ok());
  const product = await res.json();
  assert.ok(product.bundle?.enabled, 'Expected a seeded bundle');
  assert.equal(productName, product.localizedContent?.[language]?.name || product.name);
  await page.getByText(productName, { exact: true }).filter({ visible: true }).first().waitFor();
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('shop-guest-cart') || '[]')), []);
  console.log(`PASS ${language} ${width}px: ${productName} -> choice before cart`);
  await page.close();
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    await checkHome(browser, 'es', 320);
    await checkHome(browser, 'zh', 390);
    await checkHome(browser, 'en', 768);
    await checkHome(browser, 'es', 1366);
  } finally {
    await browser.close();
  }
})();
