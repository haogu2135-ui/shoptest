// Exercise a built SPA without starting a server or contacting a payment provider.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

const build = path.resolve(process.env.SHOPTEST_CHECKOUT_BUILD || path.join(__dirname, '../build'));
const origin = 'https://checkout.test';
const product = { id: 12, name: 'Travel carrier', price: 125, stock: 6, status: 'ACTIVE' };
const order = { id: 91, orderNo: 'SO202612130091', totalAmount: 250, status: 'PENDING_PAYMENT' };
const guestPaymentEmail = 'guest@example.com';

async function checkRecovery(browser, width, height, language) {
  const page = await browser.newPage({ viewport: { width, height }, serviceWorkers: 'block' });
  const errors = [];
  const mutations = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    const pathname = url.pathname;
    if (pathname.startsWith('/api/')) {
      if (pathname.startsWith('/api/orders/') || pathname.startsWith('/api/payments')) {
        if (request.method() !== 'GET' && pathname !== '/api/payments/guest/order/91/latest') mutations.push(pathname);
      }
      if (pathname === '/api/orders/guest/91/cancel-pending') {
        return route.fulfill({ json: { status: 'CANCELLED', refunded: false } });
      }
      if (pathname === '/api/products/by-ids') return route.fulfill({ json: [product] });
      if (pathname === '/api/app/config') return route.fulfill({ json: { runtimeMode: 'production' } });
      if (pathname.startsWith('/api/payments/guest/')) return route.fulfill({ status: 404, json: {} });
      return route.fulfill({ json: [] });
    }
    const asset = path.resolve(build, request.isNavigationRequest() ? 'index.html' : `.${pathname}`);
    if (!asset.startsWith(build + path.sep)) return route.abort();
    return route.fulfill({ path: asset }).catch(() => route.abort());
  });
  await page.addInitScript(({ language, order, guestPaymentEmail }) => {
    localStorage.setItem('shop-language', language);
    localStorage.setItem('shopmx.cookie-consent.v1', JSON.stringify({ version: 1, essentialOnly: true, acceptedAt: new Date().toISOString() }));
    sessionStorage.setItem('checkoutPendingOrder', JSON.stringify({
      order, guestPaymentEmail, paymentMethod: 'STRIPE', savedAt: Date.now(), authenticated: false,
      cartItems: [{ id: 1, productId: 12, quantity: 2, productName: 'Travel carrier', price: 125, stock: 6 }],
    }));
  }, { language, order, guestPaymentEmail });
  const label = require(`../src/locales/${language}.json`).pages.checkout.rollbackPaymentAction;
  await page.goto(`${origin}/checkout`, { waitUntil: 'domcontentloaded' });
  const rollback = page.getByRole('button', { name: new RegExp(`^${label}`) });
  await rollback.waitFor({ timeout: 12000 });
  await page.evaluate(() => document.fonts.ready);
  const output = process.env.SHOPTEST_CHECKOUT_SCREENSHOTS;
  if (output) await page.screenshot({ path: path.join(output, `checkout-${width}.png`), animations: 'disabled' });
  const metrics = await page.locator('.checkout-page__resultExtra button').evaluateAll(buttons => buttons.map(button => {
    const label = button.querySelector('.shop-button__label');
    const { x, width, height } = button.getBoundingClientRect();
    return { x, width, height, text: label.innerText, wrap: getComputedStyle(label).whiteSpace,
      size: [label.scrollWidth, label.clientWidth, label.scrollHeight, label.clientHeight],
      clipped: label.scrollWidth > label.clientWidth + 1 || label.scrollHeight > label.clientHeight + 1 };
  }));
  assert.equal(metrics.length, 4);
  for (const button of metrics) {
    assert.ok(button.height >= 44 && button.x >= 0 && button.x + button.width <= width + 1 && !button.clipped, JSON.stringify(button));
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await rollback.click({ timeout: 12000 });
  const dialog = page.getByRole('dialog');
  await dialog.waitFor({ timeout: 4000 });
  assert.ok((await dialog.innerText()).includes(order.orderNo));
  if (output) await page.screenshot({ path: path.join(output, `confirmation-${width}.png`), animations: 'disabled' });
  const confirm = dialog.getByRole('button', { name: label, exact: true });
  await confirm.scrollIntoViewIfNeeded();
  const rect = await confirm.boundingBox();
  assert.ok(await confirm.evaluate(button => {
    const label = button.querySelector('.shop-button__label') || button;
    return label.scrollWidth <= label.clientWidth + 1 && label.scrollHeight <= label.clientHeight + 1;
  }), `Confirmation text clipped at ${width}`);
  assert.ok(rect && rect.height >= 44 && rect.x >= 0 && rect.x + rect.width <= width + 1, JSON.stringify(rect));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.ok(!mutations.includes('/api/orders/guest/91/cancel-pending'));
  await confirm.click({ timeout: 4000 });
  await page.waitForURL(`${origin}/cart`, { timeout: 8000 });
  const state = await page.evaluate(() => ({
    cart: JSON.parse(localStorage.getItem('shop-guest-cart') || '[]'),
    pending: sessionStorage.getItem('checkoutPendingOrder'),
  }));
  assert.equal(state.pending, null);
  assert.deepEqual(state.cart.map(item => [item.productId, item.quantity]), [[12, 2]]);
  assert.deepEqual(mutations, ['/api/orders/guest/91/cancel-pending']);
  assert.deepEqual(errors, []);
  await page.close();
  console.log(`PASS checkout rollback ${width}x${height} ${language}`);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    await checkRecovery(browser, 320, 568, 'es');
    await checkRecovery(browser, 390, 844, 'en');
    await checkRecovery(browser, 1280, 800, 'zh');
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
