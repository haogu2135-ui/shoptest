// Serve the built SPA inside Playwright. No request can reach a payment gateway.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

const build = path.resolve(process.env.SHOPTEST_CHECKOUT_BUILD || path.join(__dirname, '../build'));
const origin = 'https://checkout.test';
const profile = { id: 42, username: 'operator', role: 'SUPER_ADMIN', roleCode: 'SUPER_ADMIN' };
const order = { id: 101, orderNo: 'ORD-101', userId: 7, totalAmount: 199.5, refundedAmount: 50,
  status: 'RETURN_SHIPPED', returnReason: 'Damaged bag', createdAt: '2026-06-10T10:00:00Z' };
const payment = { id: 501, orderId: 101, channel: 'OXXO', status: 'PAID', amount: 199.5,
  refundedAmount: 50, refundReference: 'BANK-1' };

async function verify(browser, width, height, language) {
  const page = await browser.newPage({ viewport: { width, height }, serviceWorkers: 'block' });
  page.setDefaultTimeout(15000);
  const errors = [];
  const sent = [];
  const fixtures = {
    '/api/app/config': { runtimeMode: 'production' },
    '/api/users/profile': profile,
    '/api/admin/me/permissions': { ...profile, permissions: ['orders', 'orders:payment', 'orders:refund'] },
    '/api/admin/orders/page': { items: [order], total: 1, page: 1, size: 20, totalPages: 1, summary: {} },
    '/api/admin/orders/101/payments': [payment],
    '/api/admin/orders/101/return-preview': {
      estimatedRefundAmount: 99.75, remainingRefundable: 149.5, isFullReturn: false,
      lineBreakdown: [{ orderItemId: 71, productName: 'Lightweight folding travel carrier', maxReturnableQty: 2,
        requestedQty: 1, estimatedLineRefund: 99.75 }],
    },
  };
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/api/admin/orders/101/refund' && request.method() === 'POST') {
      sent.push(request.postDataJSON());
      return route.fulfill({ json: { payment: { ...payment, refundReference: 'BANK-2' } } });
    }
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: fixtures[url.pathname] || [] });
    const asset = path.resolve(build, request.isNavigationRequest() ? 'index.html' : `.${url.pathname}`);
    if (!asset.startsWith(build + path.sep)) return route.abort();
    return route.fulfill({ path: asset }).catch(() => route.abort());
  });
  await page.addInitScript(language => Object.assign(localStorage, {
    'shop-language': language, token: 'local-session', refreshToken: 'local-refresh',
    userId: '42', username: 'operator', role: 'SUPER_ADMIN',
    'shopmx.cookie-consent.v1': JSON.stringify({ version: 1, essentialOnly: true, acceptedAt: new Date().toISOString() }),
  }), language);
  const copy = require(`../src/locales/${language === 'es' ? 'es-admin-pages' : language}.json`).pages.adminOrders;
  await page.goto(`${origin}/admin/orders`, { waitUntil: 'domcontentloaded' });
  const action = { name: `${copy.refundNow}: ORD-101`, exact: true };
  await page.getByRole('button', action).first().click();
  const modal = page.locator('.order-management-page__refundModal');
  const input = modal.locator('#admin-order-partial-refund-amount');
  const reference = modal.locator('input[maxlength="128"]');
  const ack = modal.locator('input[type="checkbox"]').first();
  const submit = modal.getByRole('button', action);
  await modal.getByText('BANK-1', { exact: true }).first().waitFor();
  await modal.getByText(copy.requestedReturnItems, { exact: true }).waitFor();
  await modal.getByText('Lightweight folding travel carrier (1/2)', { exact: true }).waitFor();
  assert.equal(await input.getAttribute('placeholder'), '99.75 MXN');
  assert.equal(await input.inputValue(), '99.75');
  await ack.check();
  for (const value of ['', '0', 'abc', '12.345', '99.76', '150']) {
    await input.fill(value);
    assert.equal(await input.inputValue(), value);
    assert.equal(await ack.isChecked(), false);
    assert(await ack.isDisabled() && await submit.isDisabled());
    await modal.getByText(copy.invalidRefundAmount, { exact: true }).waitFor();
  }
  await input.scrollIntoViewIfNeeded();
  const overflow = await modal.evaluate(root => [root, ...root.querySelectorAll('.order-management-page__returnLines, .order-management-page__partialRefundField, #refund-amount-guidance, .shop-modal__body')]
    .filter(el => el.scrollWidth > el.clientWidth + 2 || el.getBoundingClientRect().right > innerWidth + 1 || el.getBoundingClientRect().left < -1)
    .map(el => [el.className, el.scrollWidth, el.clientWidth]));
  assert.deepEqual(overflow, []);
  await input.fill('75,25');
  await ack.check();
  await reference.fill('BANK-1');
  await modal.getByText(copy.invalidRefundReference, { exact: true }).waitFor();
  assert(await ack.isDisabled() && await submit.isDisabled());
  await reference.fill('BANK-2');
  assert(await submit.isDisabled());
  assert.match(await ack.getAttribute('aria-label'), /75\.25/);
  await ack.check();
  assert.equal(sent.length, 0);
  await submit.click();
  await modal.waitFor({ state: 'hidden' });
  assert.deepEqual(sent, [{ amount: 75.25, reason: order.returnReason, manualRefundReference: 'BANK-2', restock: true }]);
  assert.deepEqual(errors, []);
  console.log(`${width} ${language}: invalid amounts, duplicate reference, confirmation, layout and partial refund passed`);
  await page.close();
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const viewport of [[320, 680, 'es'], [390, 844, 'en'], [1280, 900, 'zh']]) await verify(browser, ...viewport);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
