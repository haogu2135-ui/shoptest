// Creates one isolated member and cancelled order. No payment or admin requests.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { chromium } = require('playwright');

const origin = 'https://shoptest.petsanything.com';
const build = process.env.SHOPTEST_CHECKOUT_BUILD;
const productId = 9101;
const profile = require('../src/locales/es.json').pages.profile;

async function run(browser) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', isMobile: true, hasTouch: true });
  page.setDefaultTimeout(16000);
  const username = `stage${randomUUID().replaceAll('-', '').slice(0, 16)}`;
  const email = `${username}@example.invalid`;
  const phone = `55000${String(Date.now()).slice(-5)}`;
  const password = `T9!${randomUUID()}`;
  let token;
  let order;
  let mode = 'offline';
  let writes = 0;
  const request = async (endpoint, method = 'GET', data, headers = {}) => {
    const response = await page.request.fetch(`${origin}/api/${endpoint}`, {
      method, data, maxRedirects: 0, timeout: 15000,
      headers: token ? { ...headers, Authorization: `Bearer ${token}` } : headers,
    });
    assert.ok(response.ok(), `${endpoint.split('?')[0]}: HTTP ${response.status()}`);
    const body = await response.text();
    return body ? JSON.parse(body) : null;
  };
  const cart = () => request('cart/me');
  const product = () => request(`products/${productId}`);
  const before = await product();
  assert.equal(before.bundle.stockUnits, 4);
  assert.equal(before.bundle.price, 159.9);
  assert.ok(before.stock >= 8 && before.stock <= 99);
  const singles = before.stock - 7;
  const add = (quantity, specs) => request(`cart/me/add?${new URLSearchParams({
    productId, quantity, ...(specs ? { selectedSpecs: JSON.stringify(specs) } : {}),
  })}`, 'POST');
  await page.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    const file = url.pathname;
    if (build && req.resourceType() === 'document') return route.fulfill({ path: path.join(build, 'index.html') });
    if (build && /^\/static\/(js|css)\/[\w.-]+\.(js|css)$/.test(file)) return route.fulfill({ path: path.join(build, file) });
    if (req.method() === 'GET' || file === '/api/auth/login') return route.continue();
    if (order && file === `/api/orders/${order.id}/reorder-preview`) {
      if (mode === 'offline') return route.fulfill({ status: 503, json: {} });
      if (mode === 'wrong-total') {
        const response = await route.fetch({ maxRedirects: 0 });
        const preview = await response.json();
        return route.fulfill({ response, json: { ...preview, currentSubtotal: 0 } });
      }
      return route.continue();
    }
    if (order && file === `/api/orders/${order.id}/reorder`) {
      writes++;
      return route.continue();
    }
    return route.abort();
  });
  await page.addInitScript(() => {
    localStorage.setItem('shop-language', 'es');
    localStorage.setItem('currency', 'MXN');
    localStorage.setItem('shopmx.cookie-consent.v1', JSON.stringify({ version: 1, essentialOnly: true, acceptedAt: new Date().toISOString() }));
  });
  const account = await request('auth/register', 'POST', { username, email, password, phone });
  assert.ok(account.id > 0 && account.username === username);
  await page.goto(`${origin}/login?redirect=%2Fcart`, { waitUntil: 'domcontentloaded' });
  await page.locator('input[autocomplete=username]:visible').fill(username);
  await page.locator('input[autocomplete=current-password]:visible').fill(password);
  await page.locator('button[type=submit]:visible').first().click();
  await page.waitForURL(`${origin}/cart`);
  token = await page.evaluate(() => localStorage.getItem('token'));
  assert.ok(token);
  assert.equal((await request('users/profile')).id, account.id);
  assert.deepEqual(await cart(), []);
  console.log('PASS isolated member registration and browser login');
  try {
    await add(2, { _purchaseMode: 'bundle' });
    const [line] = await cart();
    assert.equal(line.price, before.bundle.price);
    const checkout = {
      cartItemIds: [line.id], shippingAddress: 'Test only 100, Coyoacan, Ciudad de Mexico 04000, MX',
      recipientName: 'Staging Reorder Test', recipientPhone: phone, contactEmail: email,
      paymentMethod: 'MERCADO_PAGO', expectedTotalAmount: 349.8, autoSelectCoupon: false,
    };
    const key = { 'Idempotency-Key': `stage-reorder-${randomUUID()}` };
    try {
      order = await request('orders/checkout/me', 'POST', checkout, key);
      assert.equal(order.status, 'PENDING_PAYMENT');
      assert.equal(order.totalAmount, checkout.expectedTotalAmount);
      assert.equal((await product()).stock, before.stock - 8);
      assert.deepEqual(await cart(), []);
    } finally {
      // Recover the pending order even if the checkout response was lost.
      if (!order?.id) {
        const mine = await request('orders/me');
        order = mine.items.find(item => item.status === 'PENDING_PAYMENT');
      }
      if (order?.id) {
        await request(`orders/${order.id}/cancel-pending`, 'POST');
        assert.equal((await request(`orders/${order.id}`)).status, 'CANCELLED');
        assert.equal((await product()).stock, before.stock);
      }
    }
    console.log('PASS member checkout, cancellation and physical stock restoration');
    await add(singles);
    const unchanged = async () => {
      assert.equal(writes, 0);
      assert.deepEqual((await cart()).map(row => [row.productId, row.quantity]), [[productId, singles]]);
    };
    await page.goto(`${origin}/profile?tab=orders`, { waitUntil: 'domcontentloaded' });
    const buy = page.locator('.profile-order-card__buyAgainBtn');
    const failure = page.locator('[data-shell-toast="error"]').filter({ hasText: profile.reorderPreviewFailed });
    for (mode of ['offline', 'wrong-total']) {
      await buy.click();
      await failure.first().waitFor();
      await unchanged();
      await failure.first().waitFor({ state: 'hidden' });
    }
    mode = 'live';
    const [response] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith(`/orders/${order.id}/reorder-preview`)), buy.click(),
    ]);
    assert.equal(response.status(), 200);
    const preview = await response.json();
    assert.equal(preview.currentSubtotal, before.bundle.price);
    assert.equal(preview.purchasableItems[0].addableQty, 1);
    const adjustment = page.locator('[data-profile-reorder-adjusted] li');
    const label = template => template.replace('{name}', preview.adjustedItems[0].productName)
      .replace('{addedQty}', '1').replace('{requestedQty}', '2');
    assert.equal(await adjustment.innerText(), label(profile.reorderPreviewAdjustedLine));
    const confirm = page.locator('[data-profile-reorder-confirm]');
    await confirm.waitFor();
    assert.ok(await confirm.evaluate(button => button.getBoundingClientRect().right <= innerWidth + 1
      && button.scrollWidth <= button.clientWidth + 1));
    await unchanged();
    console.log('PASS failed preview, retry and read-only stock adjustment');
    await confirm.click();
    await page.locator('[data-profile-reorder-go-to-cart]').waitFor();
    assert.equal(await adjustment.innerText(), label(profile.reorderAdjustedLine));
    assert.equal(writes, 1);
    const rows = await cart();
    assert.equal(rows.length, 2);
    const pack = rows.find(row => JSON.parse(row.selectedSpecs || '{}')._purchaseMode === 'bundle');
    assert.equal(pack.quantity, 1);
    assert.equal(pack.price, before.bundle.price);
    assert.equal(rows.find(row => row.id !== pack.id).quantity, singles);
    assert.equal((await product()).stock, before.stock);
    console.log(`PASS confirmed exactly once: ${singles} singles and 1 pack at MXN ${pack.price.toFixed(2)}`);
  } finally {
    await request('cart/me/clear', 'DELETE');
    assert.deepEqual(await cart(), []);
    console.log('PASS isolated cart cleared');
  }
}

(async () => {
  assert.equal(process.env.SHOPTEST_ALLOW_STAGING_ORDER, '1', 'Explicit staging order opt-in required');
  const browser = await chromium.launch({ headless: true });
  try { await run(browser); } finally { await browser.close(); }
})();
