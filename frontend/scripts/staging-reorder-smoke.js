const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

const origin = 'https://shoptest.petsanything.com';
const build = process.env.SHOPTEST_CHECKOUT_BUILD;

async function checkReorder(browser, lang, width) {
  const page = await browser.newPage({
    viewport: { width, height: 844 }, isMobile: width < 768, hasTouch: width < 768, serviceWorkers: 'block',
  });
  page.setDefaultTimeout(15000);
  const labels = require(`../src/locales/${lang}.json`).pages.profile;
  const response = await page.request.get(`${origin}/api/products/by-ids?ids=9101`);
  assert.ok(response.ok());
  const [product] = await response.json();
  const packs = Math.floor(product.stock / product.bundle.stockUnits);
  assert.ok(packs > 1 && packs < 99 && product.bundle.enabled);
  const order = {
    id: 42, orderNo: 'SO202606080001', status: 'COMPLETED', guestOrder: true,
    createdAt: '2026-06-08T00:00:00Z', totalAmount: 297, paymentMethod: 'STRIPE',
  };
  const item = {
    id: 21, productId: product.id, productName: 'Old name', quantity: 3, price: 99,
    imageUrl: '', selectedSpecs: JSON.stringify({ _purchaseMode: 'bundle' }),
  };
  await page.addInitScript(lang => {
    localStorage.setItem('shop-language', lang);
    localStorage.setItem('shopmx.cookie-consent.v1', JSON.stringify({
      version: 1, essentialOnly: true, acceptedAt: new Date().toISOString(),
    }));
  }, lang);
  let offline = true;
  const writes = [];
  await page.route(`${origin}/**`, async route => {
    const request = route.request();
    const file = new URL(request.url()).pathname;
    if (build && request.resourceType() === 'document') return route.fulfill({ path: path.join(build, 'index.html') });
    if (build && /^\/static\/(js|css)\/[\w.-]+\.(js|css)$/.test(file)) return route.fulfill({ path: path.join(build, file) });
    if (file === '/api/orders/track') return route.fulfill({ json: { order, items: [item], detailsRestricted: false } });
    if (file === `/api/orders/guest/${order.id}/timeline`) return route.fulfill({ json: [] });
    if (offline && file === '/api/products/by-ids') return route.fulfill({ status: 503, json: {} });
    if (file.startsWith('/api/') && request.method() !== 'GET') {
      if (/^\/api\/(orders|payments|cart)\b/.test(file)) writes.push(file);
      return route.abort();
    }
    return route.continue();
  });
  await page.goto(`${origin}/track-order`, { waitUntil: 'domcontentloaded' });
  const form = page.locator('.order-tracking-page__lookupForm');
  await form.locator('input[inputmode=text]').fill(order.orderNo);
  await form.locator('input[inputmode=email]').fill('reorder@example.invalid');
  await form.locator('button[type=submit]').click();
  const reorder = page.getByRole('button', { name: labels.reorder }).first();
  await reorder.waitFor();
  const seed = { ...item, id: -1, quantity: packs - 1, stock: packs, productStatus: 'ACTIVE' };
  await page.evaluate(seed => localStorage.setItem('shop-guest-cart', JSON.stringify([seed])), seed);
  const cart = () => page.evaluate(() => JSON.parse(localStorage.getItem('shop-guest-cart')));
  const failed = page.waitForResponse(r => r.url().startsWith(`${origin}/api/products/by-ids`) && r.status() === 503);
  await reorder.click();
  await failed;
  await page.locator('[data-shell-toast="error"]').first().waitFor();
  assert.deepEqual(await cart(), [seed]);
  offline = false;
  await reorder.click();
  const adjusted = page.locator('[data-profile-reorder-adjusted] li');
  await adjusted.waitFor();
  const lines = await cart();
  assert.equal(lines.length, 1);
  const [line] = lines;
  assert.equal(line.quantity, packs);
  assert.equal(line.stock, packs);
  assert.equal(line.price, product.bundle.price);
  assert.notEqual(line.productName, item.productName);
  assert.equal(await adjusted.innerText(), labels.reorderAdjustedLine.replace('{name}', line.productName)
    .replace('{addedQty}', '1').replace('{requestedQty}', '3'));
  assert.ok((await page.locator('[data-profile-reorder-price-changes] li').innerText()).includes(line.price.toFixed(2)));
  assert.ok(await adjusted.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  assert.deepEqual(writes, []);
  console.log(`PASS ${lang} ${width}px: ${await adjusted.innerText()} @ ${line.price}`);
  await page.close();
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    await checkReorder(browser, 'zh', 1366);
    await checkReorder(browser, 'es', 390);
  } finally {
    await browser.close();
  }
})();
