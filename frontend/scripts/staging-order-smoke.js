// Writes a cancelled order to the seeded staging shop. Never send a payment.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { chromium } = require('playwright');
const copy = require('../src/locales/zh.json');
const origin = 'https://shoptest.petsanything.com';
const productId = 9101;

async function run(browser) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(15000);
  const guestEmail = `stage-${randomUUID()}@example.invalid`;
  const api = async (path, data, headers) => {
    const response = await page.request.fetch(`${origin}/api/${path}`, {
      method: data ? 'POST' : 'GET', data, headers, maxRedirects: 0, timeout: 12000,
    });
    assert.equal(response.status(), 200, `${path}: HTTP ${response.status()}`);
    return response.json();
  };
  const product = () => api(`products/${productId}`);
  const before = await product();
  assert.equal(before.bundle.stockUnits, 4);
  assert.equal(before.bundle.price, 159.9);
  assert.ok(before.stock >= 4);
  const total = 189.90;
  const checkout = 'orders/checkout/guest';
  let order;
  let blockedPayments = 0;
  await page.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/api/payments' && request.method() === 'POST') {
      blockedPayments++;
      return route.fulfill({ status: 503, json: { message: 'Payment unavailable' } });
    }
    if (request.method() !== 'GET' && url.pathname !== `/api/${checkout}`
        && url.pathname !== `/api/orders/guest/${order?.id}/cancel-pending`) return route.abort();
    return route.continue();
  });
  await page.addInitScript(email => {
    localStorage.setItem('shop-language', 'zh');
    localStorage.setItem('currency', 'MXN');
    localStorage.setItem('shopmx.cookie-consent.v1', JSON.stringify({ version: 1, essentialOnly: true, acceptedAt: new Date().toISOString() }));
    sessionStorage.setItem('checkoutGuestDraft', JSON.stringify({ guestEmail: email, recipientName: 'Staging Test',
      phone: '5500000000', region: ['Mexico', 'Ciudad de M\u00e9xico', 'Coyoac\u00e1n'], postalCode: '04000', shippingAddress: 'Test only 100' }));
  }, guestEmail);
  const track = () => api('orders/track', { email: guestEmail, orderNo: order.orderNo });
  const visit = path => page.goto(origin + path, { waitUntil: 'domcontentloaded' });
  await visit('/products');
  const group = page.getByRole('group', { name: before.localizedContent.zh.name, exact: true });
  await group.locator('.product-list__actionItem--primary button').click();
  const modal = page.locator('.product-list__quickAddModal');
  await modal.getByRole('radio', { name: copy.bundle.bundleDeal }).click();
  await modal.locator('.shop-modal__footer .ant-btn-primary').click();
  await modal.waitFor({ state: 'hidden' });
  await visit('/cart');
  await page.locator('.cart-page__summaryFooter button:visible:enabled').first().click();
  await page.waitForURL(`${origin}/checkout`);
  const submit = page.locator('.checkout-page__mobilePayBar > button:visible:enabled, .checkout-page__submitButton:visible:enabled').first();
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url() === `${origin}/api/${checkout}`), submit.click(),
  ]);
  assert.equal(response.status(), 200, `Checkout HTTP ${response.status()}`);
  order = await response.json();
  const cancel = `orders/guest/${order.id}/cancel-pending`;
  let cancelled = false;
  try {
    assert.equal(order.status, 'PENDING_PAYMENT');
    assert.equal(order.totalAmount, total);
    const request = response.request();
    const key = request.headers()['idempotency-key'];
    assert.ok(key);
    const replay = await api(checkout, request.postDataJSON(), { 'Idempotency-Key': key });
    assert.equal(replay.id, order.id);
    assert.equal((await product()).stock, before.stock - before.bundle.stockUnits);
    const pending = await track();
    assert.equal(pending.order.status, 'PENDING_PAYMENT');
    assert.equal(pending.items[0].productName, before.localizedContent.zh.name);
    console.log('PASS pending order, idempotent replay, stock reservation, tracking');
    const label = copy.pages.checkout.rollbackPaymentAction;
    await page.getByRole('button', { name: new RegExp(`^${label}`) }).click();
    assert.equal(blockedPayments, 1);
    const dialog = page.getByRole('dialog');
    assert.ok((await dialog.innerText()).includes(order.orderNo));
    await dialog.getByRole('button', { name: label, exact: true }).click();
    await page.waitForURL(`${origin}/cart`);
    await page.locator('.cart-page__summaryFooter button:visible:enabled').first().waitFor();
    const cart = await page.evaluate(() => JSON.parse(localStorage.getItem('shop-guest-cart')));
    assert.equal(cart.length, 1);
    assert.equal(cart[0].productId, productId);
    assert.equal(cart[0].quantity, 1);
    assert.equal(cart[0].price, before.bundle.price);
    assert.equal(JSON.parse(cart[0].selectedSpecs)._purchaseMode, 'bundle');
    assert.equal((await track()).order.status, 'CANCELLED');
    cancelled = true;
    console.log('PASS browser rollback and bundle restoration');
  } finally {
    if (!cancelled) {
      // The pending-only endpoint cannot initiate a refund. A finished UI
      // cancellation can race with cleanup; verify the final state in that case.
      const result = await page.request.post(`${origin}/api/${cancel}`, {
        data: { guestEmail, orderNo: order.orderNo }, maxRedirects: 0, timeout: 12000,
      });
      assert.ok([200, 409].includes(result.status()), `Cleanup HTTP ${result.status()}`);
      assert.equal((await track()).order.status, 'CANCELLED');
    }
    assert.equal((await product()).stock, before.stock);
    console.log('PASS stock restored');
  }
}

(async () => {
  assert.equal(process.env.SHOPTEST_ALLOW_STAGING_ORDER, '1', 'Explicit staging order opt-in required');
  const browser = await chromium.launch({ headless: true });
  try { await run(browser); } finally { await browser.close(); }
})();
