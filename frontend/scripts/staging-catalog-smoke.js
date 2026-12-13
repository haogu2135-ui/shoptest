// Run against the seeded staging shop only; stop before placing an order.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const origin = 'https://shoptest.petsanything.com';
const id = 9101;

async function checkCatalog(browser, language, width) {
  const page = await browser.newPage({ viewport: { width, height: 844 } });
  page.setDefaultTimeout(12000);
  await page.addInitScript(lang => {
    localStorage.setItem('shop-language', lang);
    localStorage.setItem('shopmx.cookie-consent.v1', JSON.stringify({
      version: 1, essentialOnly: true, acceptedAt: new Date().toISOString(),
    }));
  }, language);
  const response = await page.request.get(`${origin}/api/products/${id}`);
  assert.equal(response.status(), 200);
  const product = await response.json();
  assert.ok(product.bundle?.enabled && product.stock > 0, `Expected in-stock bundle ${id}`);
  const name = product.localizedContent[language].name;
  assert.ok(name && name !== product.name);
  const visit = path => page.goto(origin + path, { waitUntil: 'domcontentloaded' });
  await visit(`/products/${id}`);
  await page.getByText(name, { exact: true }).filter({ visible: true }).first().waitFor();
  await visit('/products');
  const actions = page.getByRole('group', { name, exact: true });
  const label = require(`../src/locales/${language}.json`).pages.productList.chooseOptionsAction;
  await actions.getByRole('button', { name: `${label}: ${name}`, exact: true }).click();
  await page.locator('.product-list__quickAddModal .shop-modal__footer .ant-btn-primary').click();
  await page.waitForFunction(key => JSON.parse(localStorage.getItem('shop-guest-cart') || '[]')
    .some(item => Number(item.productId) === key), id);
  const [refresh] = await Promise.all([
    page.waitForResponse(r => r.url().startsWith(`${origin}/api/products/by-ids`) && r.ok()),
    visit('/cart'),
  ]);
  await refresh.finished();
  await page.locator('.cart-page__summaryFooter button:visible:enabled').first().waitFor();
  await page.locator(`a[href="/products/${id}"]:visible`).filter({ hasText: name }).first().waitFor();
  const [channelsResponse] = await Promise.all([
    page.waitForResponse(r => r.url().startsWith(`${origin}/api/payments/channels`) && r.ok()),
    page.locator('.cart-page__summaryFooter button:visible').first().click(),
  ]);
  const channels = await channelsResponse.json();
  assert.ok(channels.length > 0, 'Checkout needs at least one payment channel');
  for (const channel of channels) {
    assert.equal(channel.currency, 'MXN', `Unexpected settlement currency: ${channel.code}`);
  }
  await page.waitForURL(`${origin}/checkout`);
  await page.locator('.checkout-page__mobilePayBar button:visible, .checkout-page__submitButton:visible').first().waitFor();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('shop-guest-cart'))[0].productName), name);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  console.log(`PASS ${language} ${width}px: ${name} -> cart -> checkout`);
  await page.close();
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    await checkCatalog(browser, 'es', 390);
    await checkCatalog(browser, 'zh', 1366);
  } finally {
    await browser.close();
  }
})();
