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
const item = { id: 71, productId: 91, productName: 'Lightweight folding travel carrier', quantity: 2, price: 99.75 };

function preview(quantity) {
  const amount = Math.min(quantity * item.price, order.totalAmount - order.refundedAmount);
  return {
    estimatedRefundAmount: amount, remainingRefundable: 149.5, isFullReturn: quantity === item.quantity,
    withinReturnWindow: true, willReleaseCoupon: false, estimatedLoyaltyClawbackPoints: 0,
    lineBreakdown: [{ orderItemId: item.id, productName: item.productName, maxReturnableQty: item.quantity,
      requestedQty: quantity, estimatedLineRefund: amount }],
  };
}

function staticAsset(route, url) {
  const asset = path.resolve(build, route.request().isNavigationRequest() ? 'index.html' : `.${url.pathname}`);
  if (!asset.startsWith(build + path.sep)) return route.abort();
  return route.fulfill({ path: asset }).catch(() => route.abort());
}

async function requestReturn(browser, width, height, language) {
  const page = await browser.newPage({ viewport: { width, height }, serviceWorkers: 'block' });
  page.setDefaultTimeout(15000);
  const labels = require(`../src/locales/${language}.json`).pages;
  const customerOrder = { ...order, orderNo: 'SO202606080101', status: 'COMPLETED', guestOrder: true, returnable: true, returnReason: '' };
  const submitted = [];
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(language => {
    localStorage.setItem('shop-language', language);
    localStorage.setItem('shopmx.cookie-consent.v1', JSON.stringify({ version: 1, essentialOnly: true, acceptedAt: new Date().toISOString() }));
  }, language);
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith('/api/')) return staticAsset(route, url);
    if (url.pathname === '/api/app/config') return route.fulfill({ json: { runtimeMode: 'production' } });
    if (url.pathname === '/api/orders/track') return route.fulfill({ json: { order: customerOrder, items: [item], detailsRestricted: false } });
    if (url.pathname === '/api/orders/guest/101/return-preview') {
      return route.fulfill({ json: preview(request.postDataJSON().items?.[0]?.quantity ?? item.quantity) });
    }
    if (url.pathname === '/api/orders/guest/101/return') {
      submitted.push(request.postDataJSON());
      Object.assign(customerOrder, { status: 'RETURN_REQUESTED', returnable: false });
      return route.fulfill({ json: customerOrder });
    }
    return route.fulfill({ json: [] });
  });
  await page.goto(`${origin}/track-order`, { waitUntil: 'domcontentloaded' });
  const form = page.locator('.order-tracking-page__lookupForm');
  await form.locator('input[inputmode=text]').fill(customerOrder.orderNo);
  await form.locator('input[inputmode=email]').fill('return@example.invalid');
  await form.locator('button[type=submit]').click();
  const action = { name: `${labels.profile.returnOrder}: ${customerOrder.orderNo}`, exact: true };
  await page.getByRole('button', action).click();
  const modal = page.locator('.order-tracking-page__returnModal');
  await modal.getByText(labels.orderTracking.returnAllDefault, { exact: true }).waitFor();
  const line = modal.locator('[data-return-line="71"]');
  await line.filter({ hasText: '149.50' }).waitFor();
  await modal.locator('textarea').fill(order.returnReason);
  await modal.locator('[data-order-tracking-return-items] input[type=checkbox]').check();
  await modal.locator('[data-order-tracking-return-items] input[type=number]').fill('1');
  await line.filter({ hasText: '99.75' }).waitFor();
  assert.match(await line.innerText(), /\(x1\)/);
  assert.match(await modal.locator('[data-return-preview-estimated]').innerText(), /99\.75/);
  const overflow = await modal.evaluate(root => [...root.querySelectorAll('.shop-modal__body, [data-order-tracking-return-items], [data-return-line]')]
    .filter(el => el.scrollWidth > el.clientWidth + 2 || el.getBoundingClientRect().right > innerWidth + 1)
    .map(el => [el.className, el.scrollWidth, el.clientWidth]));
  assert.deepEqual(overflow, []);
  await modal.getByRole('button', action).click();
  await modal.waitFor({ state: 'hidden' });
  assert.equal(submitted.length, 1);
  assert.equal(submitted[0].reason, order.returnReason);
  assert.deepEqual(submitted[0].items, [{ orderItemId: 71, quantity: 1 }]);
  assert.deepEqual(errors, []);
  await page.close();
  console.log(`${width} ${language}: guest return changed from full balance to one unit at 99.75 MXN`);
  return submitted[0].items[0].quantity;
}

async function verify(browser, width, height, language) {
  const requestedQty = await requestReturn(browser, width, height, language);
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
    '/api/admin/orders/101/return-preview': preview(requestedQty),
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
    return staticAsset(route, url);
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
  const capture = { ...payment, orderNo: order.orderNo, status: 'RECONCILE_REQUIRED', currency: 'MXN',
    amount: 180, transactionId: 'TX' + '7'.repeat(62), providerReference: 'REF' + '8'.repeat(125) };
  fixtures['/api/admin/orders/page'].items = [{ ...order, status: 'CANCELLED' }];
  const reopen = async payments => {
    fixtures['/api/admin/orders/101/payments'] = payments;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('button', action).first().click();
    await modal.getByText(capture.transactionId, { exact: true }).first().waitFor();
  };
  await reopen([capture, { ...payment, id: 502 }]);
  await modal.getByText(copy.refundVerifySettlement, { exact: true }).waitFor();
  assert(await ack.isDisabled() && await submit.isDisabled());
  await reopen([capture]);
  const evidence = modal.getByText(capture.providerReference, { exact: true });
  await evidence.scrollIntoViewIfNeeded();
  assert.ok(await evidence.evaluate(el => el.getBoundingClientRect().right <= innerWidth + 1 && el.scrollWidth <= el.clientWidth + 2));
  const amounts = await modal.locator('[data-refund-settlement]').innerText();
  assert.match(amounts, /199\.50/);
  assert.match(amounts, /180\.00/);
  assert.equal(await input.getAttribute('placeholder'), '130.00 MXN');
  await input.fill('130.01');
  assert(await ack.isDisabled() && await submit.isDisabled());
  await input.fill('');
  assert.match(await ack.getAttribute('aria-label'), /130\.00/);
  await ack.check();
  await submit.click();
  await modal.waitFor({ state: 'hidden' });
  assert.equal(sent.length, 2);
  assert.equal(sent[1].amount, 130);
  assert.equal(sent[1].restock, false);
  assert.deepEqual(errors, []);
  console.log(`${width} ${language}: reconciliation identifiers, multiple captures and captured balance passed`);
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
