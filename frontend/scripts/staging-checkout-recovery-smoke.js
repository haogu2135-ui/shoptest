const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

const origin = 'https://shoptest.petsanything.com';
const build = process.env.SHOPTEST_CHECKOUT_BUILD;
const submit = '.checkout-page__submitButton, .checkout-page__mobilePayBar';

async function checkGuest(browser, lang, width, failure) {
  const page = await browser.newPage({
    viewport: { width, height: 844 }, isMobile: width < 768, hasTouch: width < 768, serviceWorkers: 'block',
  });
  page.setDefaultTimeout(20000);
  const labels = require(`../src/locales/${lang}.json`);
  const response = await page.request.get(`${origin}/api/products/by-ids?ids=9101`);
  assert.ok(response.ok());
  const [product] = await response.json();
  const packs = Math.floor(product.stock / product.bundle.stockUnits);
  assert.ok(packs > 0 && packs < 99 && product.bundle.enabled);
  const item = {
    id: -1, productId: product.id, productName: product.name, price: 99, stock: packs + 1,
    quantity: packs + 1, productStatus: 'ACTIVE', selectedSpecs: JSON.stringify({ _purchaseMode: 'bundle' }),
  };
  await page.addInitScript(({ lang, item }) => {
    localStorage.setItem('shop-language', lang);
    localStorage.setItem('shopmx.cookie-consent.v1', JSON.stringify({
      version: 1, essentialOnly: true, acceptedAt: new Date().toISOString(),
    }));
    localStorage.setItem('shop-guest-cart', JSON.stringify([item]));
    sessionStorage.setItem('checkoutCartItemIds:guest', JSON.stringify([item.id]));
    sessionStorage.setItem('checkoutGuestDraft', JSON.stringify({ guestEmail: 'checkout-test@example.invalid' }));
  }, { lang, item });
  let mode = failure;
  let attempts = 0;
  let writes = 0;
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  await page.route(`${origin}/**`, async route => {
    const request = route.request();
    const file = new URL(request.url()).pathname;
    if (build && request.resourceType() === 'document') return route.fulfill({ path: path.join(build, 'index.html') });
    if (build && /^\/static\/(js|css)\/[\w.-]+\.(js|css)$/.test(file)) return route.fulfill({ path: path.join(build, file) });
    if (file === '/api/products/by-ids') {
      attempts++;
      if (mode === 'live') await hold;
      if (mode === '503') return route.fulfill({ status: 503, json: {} });
      if (mode === 'malformed') return route.fulfill({ json: { error: 'invalid' } });
      if (mode === 'short') return route.fulfill({ json: [{ ...product, stock: product.bundle.stockUnits - 1 }] });
    }
    if (request.method() !== 'GET' && /^\/api\/(orders|payments)\//.test(file)) {
      writes++;
      return route.abort();
    }
    return route.continue();
  });
  const cart = () => page.evaluate(() => JSON.parse(localStorage.getItem('shop-guest-cart')));
  await page.goto(`${origin}/checkout`, { waitUntil: 'domcontentloaded' });
  const recovery = page.locator('[data-checkout-load-recovery]');
  await recovery.getByText(labels.pages.checkout.cartVerificationFailed, { exact: true }).waitFor();
  assert.ok(attempts > 0);
  assert.equal(await page.locator(submit).count(), 0);
  assert.deepEqual(await cart(), [item]);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  mode = 'live';
  const refresh = page.waitForResponse(r => r.url().startsWith(`${origin}/api/products/by-ids`) && r.ok());
  await recovery.getByRole('button', { name: labels.messages.retry, exact: true }).click();
  await page.locator('.checkout-page--loading').waitFor();
  assert.equal(await page.locator(submit).count(), 0);
  release();
  await refresh;
  await page.locator(submit).first().waitFor({ state: 'attached' });
  await page.locator('.checkout-page__itemUnit').filter({ hasText: product.bundle.price.toFixed(2) }).first().waitFor({ state: 'attached' });
  const [line] = await cart();
  assert.equal(line.quantity, packs);
  assert.equal(line.stock, packs);
  assert.equal(line.price, product.bundle.price);
  assert.equal(await page.locator('input[autocomplete=email]').first().inputValue(), 'checkout-test@example.invalid');
  mode = 'short';
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('shop-guest-cart'))[0].stock === 0);
  await page.locator('.checkout-page--empty').waitFor();
  assert.equal(await page.locator(submit).count(), 0);
  assert.equal(writes, 0);
  console.log(`PASS ${lang} ${width}px: ${failure} -> retry -> ${packs} packs @ ${line.price} -> incomplete pack blocked`);
  await page.close();
}

(async () => {
  console.log(build ? 'Candidate assets with staging API' : 'Deployed staging assets and API');
  const browser = await chromium.launch({ headless: true });
  try {
    await checkGuest(browser, 'zh', 1366, '503');
    await checkGuest(browser, 'es', 390, 'malformed');
  } finally {
    await browser.close();
  }
})();
