// Exercise a built SPA without starting a server or contacting a payment provider.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

const build = path.resolve(process.env.SHOPTEST_CHECKOUT_BUILD || path.join(__dirname, '../build'));
const origin = 'https://checkout.test';
const product = {
  id: 12, name: 'Travel carrier', price: 125, stock: 6, status: 'ACTIVE',
  bundle: { enabled: true, title: 'Pair', price: 210, stockUnits: 2, items: [{ name: 'Travel carrier', quantity: 2 }] },
  optionGroups: [{ name: 'Size', values: ['S', 'M', 'L', 'XL'] }],
  variants: [
    { sku: 'S1', options: { Size: 'S' }, price: 125, stock: 6 },
    { sku: 'M1', options: { Size: 'M' }, price: 140, stock: 1 },
    { sku: 'L1', options: { Size: 'L' }, price: 155, stock: 3 },
    { sku: 'XL1', options: { Size: 'XL' }, price: 170, stock: 5 },
  ],
};
const order = { id: 91, orderNo: 'SO202612130091', totalAmount: 250, status: 'PENDING_PAYMENT' };
const guestPaymentEmail = 'guest@example.com';

async function checkRecovery(browser, width, height, language) {
  const page = await browser.newPage({ viewport: { width, height }, serviceWorkers: 'block' });
  const errors = [];
  const mutations = [];
  const mergeAttempts = [];
  let memberQuantity = 0;
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    const pathname = url.pathname;
    if (pathname.startsWith('/api/')) {
      if (pathname === '/api/auth/login') {
        return route.fulfill({ json: { id: 42, username: 'shopper', role: 'USER',
          token: 'local-smoke-session', refreshToken: 'local-smoke-refresh' } });
      }
      if (pathname === '/api/cart/me/merge') {
        const lines = request.postDataJSON().items;
        const [line] = lines;
        const prior = mergeAttempts.find(attempt => attempt[0].sourceLineId === line.sourceLineId);
        const addedQuantity = prior ? 0 : line.quantity;
        memberQuantity += addedQuantity;
        mergeAttempts.push(lines);
        // Drop only the response. The first request has already changed the simulated account.
        if (mergeAttempts.length === 1) return route.abort('connectionreset');
        return route.fulfill({ json: { requested: 1, merged: 1, failed: 0, failures: [], addedQuantity,
          items: [{ ...line, id: 100, quantity: memberQuantity, productName: product.name, price: 210, stock: 2 }] } });
      }
      if (pathname.startsWith('/api/orders/') || pathname.startsWith('/api/payments')) {
        if (request.method() !== 'GET' && pathname !== '/api/payments/guest/order/91/latest') mutations.push(pathname);
      }
      if (pathname === '/api/orders/guest/91/cancel-pending') {
        return route.fulfill({ json: { status: 'CANCELLED', refunded: false } });
      }
      if (pathname === '/api/products/by-ids') return route.fulfill({ json: [product] });
      if (pathname === '/api/products/12') return route.fulfill({ json: product });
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
      cartItems: [{ id: 1, productId: 12, quantity: 2, productName: 'Travel carrier', price: 125, stock: 6,
        selectedSpecs: JSON.stringify({ Size: 'S', _variantSku: 'S1' }) }],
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
  await checkOptionSwitch(page, language, width, output);
  await checkBundleSwitch(page);
  await checkLoginReplay(page, mergeAttempts);
  assert.equal(memberQuantity, 2);
  assert.deepEqual(mutations, ['/api/orders/guest/91/cancel-pending']);
  assert.deepEqual(errors, []);
  await page.close();
  console.log(`PASS checkout rollback + option switch + bundle + login replay ${width}x${height} ${language}`);
}

async function checkLoginReplay(page, attempts) {
  const getCart = () => page.evaluate(() => JSON.parse(localStorage.getItem('shop-guest-cart') || '[]'));
  const [source] = await getCart();
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.evaluate(() => {
      for (const key of ['token', 'refreshToken', 'userId', 'username', 'role']) localStorage.removeItem(key);
    });
    await page.goto(`${origin}/login?redirect=%2Fcart`, { waitUntil: 'domcontentloaded' });
    await page.locator('input[autocomplete="username"]:visible').fill('shopper', { timeout: 10000 });
    await page.locator('input[autocomplete="current-password"]:visible').fill('LocalTestOnly123');
    const submit = page.locator('button[type="submit"]:visible').first();
    await submit.scrollIntoViewIfNeeded();
    assert.ok(await submit.evaluate(button => button.getBoundingClientRect().right <= innerWidth + 1
      && document.documentElement.scrollWidth <= innerWidth + 1));
    await submit.click({ timeout: 5000 });
    await page.waitForURL(`${origin}/cart`, { timeout: 10000 });
    assert.equal(attempts.length, attempt + 1);
    assert.deepEqual(attempts[attempt], [{ sourceLineId: source.id, productId: 12, selectedSpecs: source.selectedSpecs, quantity: 2 }]);
    assert.deepEqual((await getCart()).map(line => line.id), attempt === 0 ? [source.id] : []);
  }
}

async function checkBundleSwitch(page) {
  await page.evaluate(() => {
    const [line] = JSON.parse(localStorage.getItem('shop-guest-cart'));
    line.selectedSpecs = JSON.stringify({ Size: 'S', _variantSku: 'S1', _purchaseMode: 'bundle',
      _bundleItems: JSON.stringify([{ name: 'Travel carrier', quantity: 2, productId: 12 }]) });
    line.price = 210;
    line.stock = 3;
    localStorage.setItem('shop-guest-cart', JSON.stringify([line]));
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByText(/Travel carrier x2/).first().waitFor({ state: 'attached', timeout: 10000 });
  const text = await page.locator('body').innerText();
  assert.match(text, /Travel carrier x2/);
  assert.ok(!text.includes('"productId"'));
  await page.locator('.cart-page__changeOptionBtn:visible').first().click({ timeout: 10000 });
  const modal = page.locator('.cart-page__optionModal');
  const options = modal.locator('.cart-page__optionPill');
  const submit = modal.locator('.shop-modal__footer .ant-btn-primary');
  await options.nth(2).click({ timeout: 5000 });
  await modal.locator('.cart-option-summary__warning').waitFor({ timeout: 3000 });
  const assertSummaryFits = async selector => {
    assert.ok(await modal.locator(selector).evaluate(el => {
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.left >= 0 && rect.right <= innerWidth + 1
        && el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1;
    }), `${selector} clipped`);
  };
  await assertSummaryFits('.cart-option-summary__warning');
  assert.ok(await submit.isDisabled());
  await options.nth(3).click();
  assert.match(await modal.locator('.cart-option-summary__amount').innerText(), /420/);
  await assertSummaryFits('.cart-option-summary__amount');
  assert.ok(await submit.isEnabled());
  await submit.click();
  await modal.waitFor({ state: 'hidden', timeout: 4000 });
  const line = await page.evaluate(() => JSON.parse(localStorage.getItem('shop-guest-cart'))[0]);
  const specs = JSON.parse(line.selectedSpecs);
  assert.deepEqual([line.price, line.stock, line.quantity, specs._purchaseMode, specs.Size], [210, 2, 2, 'bundle', 'XL']);
}

async function checkOptionSwitch(page, language, width, output) {
  const copy = require(`../src/locales/${language}.json`);
  const change = page.locator('.cart-page__changeOptionBtn:visible').first();
  await change.click({ timeout: 10000 });
  const modal = page.locator('.cart-page__optionModal');
  const options = modal.locator('.cart-page__optionPill');
  const submit = modal.locator('.shop-modal__footer .ant-btn-primary');
  await options.nth(1).click({ timeout: 5000 });
  await modal.locator('.cart-option-summary__warning').waitFor({ timeout: 3000 });
  assert.ok(await submit.isDisabled());
  assert.ok(await modal.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth + 1));
  if (output) await page.screenshot({ path: path.join(output, `stock-${width}.png`), animations: 'disabled' });
  await options.nth(2).click();
  assert.ok(await submit.isEnabled());
  assert.match(await modal.locator('.cart-option-summary__amount').innerText(), /310/);
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'shop-guest-cart') {
        Storage.prototype.setItem = original;
        throw new DOMException('quota', 'QuotaExceededError');
      }
      return original.call(this, key, value);
    };
  });
  await submit.click();
  await modal.getByText(copy.messages.guestCartSaveFailed, { exact: true }).waitFor({ timeout: 4000 });
  const readLine = () => page.evaluate(() => {
    const [line] = JSON.parse(localStorage.getItem('shop-guest-cart'));
    return [JSON.parse(line.selectedSpecs).Size, line.quantity, line.price];
  });
  assert.deepEqual(await readLine(), ['S', 2, 125]);
  assert.equal(await options.nth(2).getAttribute('aria-pressed'), 'true');
  await submit.click();
  await modal.waitFor({ state: 'hidden', timeout: 4000 });
  assert.deepEqual(await readLine(), ['L', 2, 155]);

  await page.evaluate(() => window.dispatchEvent(new CustomEvent('shop:open-cart')));
  await page.locator('[data-cart-drawer-change-option]:visible').first().click({ timeout: 8000 });
  const drawerModal = page.locator('.cart-drawer__optionModal');
  const drawerOptions = drawerModal.locator('.cart-drawer__optionPill');
  await drawerOptions.nth(2).waitFor({ timeout: 5000 });
  assert.equal(await drawerOptions.nth(2).getAttribute('aria-pressed'), 'true');
  await drawerOptions.first().click();
  assert.match(await drawerModal.locator('.cart-option-summary__amount').innerText(), /250/);
  assert.ok(await drawerModal.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth + 1));
  if (output) await page.screenshot({ path: path.join(output, `drawer-${width}.png`), animations: 'disabled' });
  await drawerModal.locator('.shop-modal__footer .ant-btn-primary').click({ timeout: 4000 });
  await drawerModal.waitFor({ state: 'hidden', timeout: 4000 });
  assert.deepEqual(await readLine(), ['S', 2, 125]);
}

async function checkListPurchase(page, width, language, output) {
  await page.goto(`${origin}/products`, { waitUntil: 'domcontentloaded' });
  const card = page.locator('.product-list__card').first();
  const copy = require(`../src/locales/${language}.json`);
  const modal = page.locator('.product-list__quickAddModal');
  const submit = modal.locator('.shop-modal__footer .ant-btn-primary');
  const summary = modal.locator('.product-list__quickAddSummary');
  for (const size of ['M', 'L']) {
    await card.locator(`[data-card-variant-swatch="${size}"]`).click();
    await card.locator('.product-list__actionButton.ant-btn-primary').click();
    await modal.waitFor();
    assert.equal(await modal.getByRole('radio', { name: copy.pages.productDetail.oneTimePurchase }).getAttribute('aria-checked'), 'true');
    assert.match(await summary.innerText(), size === 'M' ? /140/ : /155/);
    assert.ok(await submit.isEnabled());
    await modal.getByRole('radio', { name: copy.bundle.bundleDeal }).click();
    assert.match(await summary.innerText(), /210/);
    if (size === 'M') {
      assert.ok(await submit.isDisabled());
      await modal.locator('.shop-modal__close').click();
      await modal.waitFor({ state: 'hidden' });
      continue;
    }
    assert.ok(await submit.isEnabled());
    await page.evaluate(() => document.fonts.ready);
    if (output) await page.screenshot({ path: path.join(output, `list-bundle-${width}.png`), animations: 'disabled' });
    assert.ok(await modal.evaluate(el => [el, ...el.querySelectorAll('[role=radio], .shop-button__label, .product-list__quickAddSummary')].every(node => {
      const rect = node.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= innerWidth + 1 && node.scrollWidth <= node.clientWidth + 1;
    })), `Quick add clipped at ${width}`);
    await submit.click();
    await modal.waitFor({ state: 'hidden' });
  }
  const lines = await page.evaluate(() => JSON.parse(localStorage.getItem('shop-guest-cart')));
  const [line] = lines.filter(row => row.productId === product.id);
  assert.deepEqual([line.quantity, line.price, line.stock], [1, 210, 1]);
  const specs = JSON.parse(line.selectedSpecs);
  assert.deepEqual([specs.Size, specs._variantSku, specs._purchaseMode], ['L', 'L1', 'bundle']);
  console.log(`PASS product list single and bundle ${width} ${language}`);
}

async function checkRepricing(browser, width, height, language) {
  const page = await browser.newPage({ viewport: { width, height }, serviceWorkers: 'block' });
  page.setDefaultTimeout(10000);
  const attempts = [];
  const payments = [];
  const errors = [];
  const item = { id: 77, name: 'Travel kit', price: 500, stock: 6, freeShipping: false, status: 'ACTIVE' };
  const direct = { ...item, id: 78, name: 'Travel mat', price: 125, categoryId: 1, description: 'Lightweight travel mat' };
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    const { pathname } = url;
    if (pathname.startsWith('/api/')) {
      if (pathname === '/api/products') return route.fulfill({ json: [product] });
      if (pathname === '/api/products/12') return route.fulfill({ json: product });
      if (pathname === '/api/products/78') return route.fulfill({ json: direct });
      if (pathname === '/api/products/by-ids') {
        const ids = url.searchParams.getAll('ids').map(Number);
        assert.ok(ids.length > 0);
        return route.fulfill({ json: [item, product, direct].filter(entry => ids.includes(entry.id)) });
      }
      if (pathname === '/api/app/config') return route.fulfill({ json: { freeShippingThreshold: -1, defaultShippingFee: 30 } });
      if (pathname === '/api/payments/channels') return route.fulfill({ json: [{ code: 'STRIPE', displayName: 'Stripe', enabled: true }] });
      if (pathname.startsWith('/api/payments/')) payments.push(pathname);
      if (pathname === '/api/orders/checkout/guest') {
        attempts.push(request.postDataJSON());
        return route.fulfill({ status: 409, json: { code: 'CHECKOUT_TOTAL_CHANGED', currentTotalAmount: 1040, error: 'Checkout total changed' } });
      }
      return route.fulfill({ json: [] });
    }
    const asset = path.resolve(build, request.isNavigationRequest() ? 'index.html' : `.${pathname}`);
    if (!asset.startsWith(build + path.sep)) return route.abort();
    return route.fulfill({ path: asset }).catch(() => route.abort());
  });
  await page.addInitScript(({ language, item, guestPaymentEmail }) => {
    localStorage.setItem('shop-language', language);
    if (location.pathname.startsWith('/products') || sessionStorage.getItem('checkoutCartItemIds:guest') === 'broken') {
      localStorage.setItem('currency', 'MXN');
      return;
    }
    localStorage.setItem('currency', language === 'en' ? 'USD' : 'MXN');
    if (!sessionStorage.getItem('checkoutPaymentMethod')) sessionStorage.setItem('checkoutPaymentMethod', 'OXXO');
    localStorage.setItem('shopmx.cookie-consent.v1', JSON.stringify({ version: 1, essentialOnly: true, acceptedAt: new Date().toISOString() }));
    localStorage.setItem('shop-guest-cart', JSON.stringify([{ id: 1, productId: item.id, productName: item.name,
      price: item.price, stock: item.stock, quantity: 2, freeShipping: false }]));
    sessionStorage.setItem('checkoutGuestDraft', JSON.stringify({ guestEmail: guestPaymentEmail, recipientName: 'Guest Buyer',
      phone: '5512345678', region: ['Mexico', 'Ciudad de México', 'Coyoacán'], postalCode: '04000', shippingAddress: '88 Guest Road' }));
  }, { language, item, guestPaymentEmail });
  const copy = require(`../src/locales/${language}.json`).pages.checkout;
  await page.goto(`${origin}/checkout`, { waitUntil: 'domcontentloaded' });
  const action = page.locator('.checkout-page__mobilePayBar > button:visible:enabled, .checkout-page__submitButton:visible:enabled').first();
  const warning = page.locator('#checkout-reselect-payment');
  const stripe = page.locator('[data-payment-method="STRIPE"]');
  await warning.getByText(copy.paymentReselect, { exact: true }).waitFor();
  assert.equal(await stripe.getAttribute('aria-checked'), 'false');
  assert.ok(await warning.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth + 1));
  await action.click();
  await page.locator('[data-payment-method="STRIPE"]:focus').waitFor();
  assert.equal(attempts.length, 0);
  assert.equal(await page.evaluate(() => sessionStorage.getItem('checkoutPaymentMethod')), 'OXXO');
  await page.keyboard.press('Space');
  await warning.waitFor({ state: 'hidden' });
  assert.equal(await stripe.getAttribute('aria-checked'), 'true');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('[data-payment-method="STRIPE"][aria-checked="true"]').waitFor();
  assert.equal(await warning.count(), 0);
  await action.click();
  const dialog = page.getByRole('dialog').filter({ hasText: copy.totalChanged });
  await dialog.waitFor();
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].expectedTotalAmount, 1030);
  assert.equal(attempts[0].paymentMethod, 'STRIPE');
  const totals = await dialog.locator('dd').allInnerTexts();
  assert.equal(totals.length, 2);
  if (language === 'en') {
    assert.match(totals[0], /\d.*\(MXN 1030\.00\)$/s);
    assert.match(totals[1], /\d.*\(MXN 1040\.00\)$/s);
  } else {
    assert.deepEqual(totals.map(text => text.replace(/\D/g, '')), ['103000', '104000']);
  }
  const output = process.env.SHOPTEST_CHECKOUT_SCREENSHOTS;
  if (output) await page.screenshot({ path: path.join(output, `repricing-${width}.png`), animations: 'disabled' });
  assert.ok(await dialog.evaluate(el => [el, ...el.querySelectorAll('dt, dd, .shop-button__label')].every(node => {
    const rect = node.getBoundingClientRect();
    return rect.left >= 0 && rect.right <= innerWidth + 1 && node.scrollWidth <= node.clientWidth + 1;
  })), `Repricing dialog clipped at ${width}`);
  await dialog.getByRole('button', { name: copy.reviewCart, exact: true }).click();
  await page.waitForURL(`${origin}/cart`);
  assert.equal(await page.evaluate(() => JSON.parse(sessionStorage.getItem('checkoutGuestDraft'))?.shippingAddress), '88 Guest Road');
  assert.equal(await page.evaluate(() => sessionStorage.getItem('checkoutPendingOrder')), null);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('shop-guest-cart'))[0].quantity), 2);
  await checkListPurchase(page, width, language, output);
  const buyLabel = require(`../src/locales/${language}.json`).pages.productDetail.buyNow;
  const buyNow = async () => {
    await page.goto(`${origin}/products/78`, { waitUntil: 'domcontentloaded' });
    await page.locator('button:enabled:visible').filter({ hasText: buyLabel }).first().click();
  };
  await buyNow();
  await page.waitForURL(`${origin}/checkout`);
  const selection = await page.evaluate(() => ({
    lines: JSON.parse(localStorage.getItem('shop-guest-cart')),
    ids: JSON.parse(sessionStorage.getItem('checkoutCartItemIds:guest')),
  }));
  const selected = selection.lines.find(line => line.productId === direct.id);
  assert.ok(selected.id < 0);
  assert.equal(selection.lines.length, 3);
  assert.deepEqual(selection.ids, [selected.id]);
  await page.locator('.checkout-page__mobilePayBar > button:visible:enabled, .checkout-page__submitButton:visible:enabled').first().click();
  await dialog.waitFor();
  assert.equal(attempts.length, 2);
  assert.equal(attempts[1].expectedTotalAmount, 155);
  assert.deepEqual(attempts[1].items.map(row => [row.productId, row.quantity]), [[78, 1]]);
  await buyNow();
  await page.waitForURL(`${origin}/cart`);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('shop-guest-cart')).find(line => line.productId === 78).quantity), 2);
  await page.evaluate(() => sessionStorage.setItem('checkoutCartItemIds:guest', 'broken'));
  await page.goto(`${origin}/checkout`, { waitUntil: 'domcontentloaded' });
  const recovery = page.locator('[data-checkout-load-recovery]');
  const cartCopy = require(`../src/locales/${language}.json`).pages.cart;
  await recovery.getByText(cartCopy.selectionInvalid, { exact: true }).waitFor();
  assert.equal(await page.locator('.checkout-page__submitButton').count(), 0);
  await recovery.getByRole('button', { name: cartCopy.title, exact: true }).click();
  await page.waitForURL(`${origin}/cart`);
  assert.equal(attempts.length, 2);
  console.log(`PASS guest buy now selection and merge ${width} ${language}`);
  assert.deepEqual(payments, []);
  assert.deepEqual(errors, []);
  await page.close();
  console.log(`PASS checkout repricing ${width}x${height} ${language}`);
}

async function checkAdminBundle(browser, width, height, language) {
  const page = await browser.newPage({ viewport: { width, height }, serviceWorkers: 'block' });
  page.setDefaultTimeout(10000);
  const errors = [];
  const saved = [];
  const items = [{ name: 'Pack', quantity: 3, productId: 71 }];
  const entry = {
    id: 42, name: 'Travel set', categoryId: 1, categoryName: 'Travel', status: 'ACTIVE',
    stock: 18, price: 100, description: 'Lightweight set for travel and everyday use.',
    specifications: { Material: 'Cotton', FitCode: 'M' },
    localizedContent: { fr: { name: 'Voyage' }, es: { description: 'Viaje '.repeat(120).trim() } },
    imageUrl: `${origin}/favicon.ico`, images: JSON.stringify([`${origin}/favicon.ico`]),
    bundle: { enabled: true, title: 'Set', price: 240, stockUnits: 2, stockUnitsAutomatic: false, items },
  };
  const profile = { id: 42, username: 'shopper', role: 'SUPER_ADMIN', roleCode: 'SUPER_ADMIN' };
  const fixtures = {
    '/api/app/config': { runtimeMode: 'production' },
    '/api/users/profile': profile,
    '/api/admin/me/permissions': { ...profile, permissions: ['products', 'products:read', 'products:write'] },
    '/api/admin/products': { items: [entry], total: 1, page: 0, size: 50, totalPages: 1 },
    '/api/admin/products/categories/options': [{ id: 1, name: 'Travel', level: 1 }],
    '/api/admin/products/summary': { totalProducts: 1, activeProducts: 1 },
  };
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/api/admin/products/42' && request.method() === 'PUT') {
      saved.push(request.postDataJSON());
      return route.fulfill({ json: entry });
    }
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: fixtures[url.pathname] || [] });
    const asset = path.resolve(build, request.isNavigationRequest() ? 'index.html' : `.${url.pathname}`);
    if (!asset.startsWith(build + path.sep)) return route.abort();
    return route.fulfill({ path: asset }).catch(() => route.abort());
  });
  await page.addInitScript(language => {
    Object.assign(localStorage, { 'shop-language': language, token: 'local-session', refreshToken: 'local-refresh',
      userId: '42', username: 'shopper', role: 'SUPER_ADMIN',
      'shopmx.cookie-consent.v1': JSON.stringify({ version: 1, essentialOnly: true, acceptedAt: new Date().toISOString() }) });
  }, language);
  const copy = require(`../src/locales/${language}.json`);
  await page.goto(`${origin}/admin/products`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: `${copy.common.edit}: ${entry.name}`, exact: true }).first().click();
  const inventory = page.locator('.shopify-bundle-inventory');
  const input = inventory.locator('input');
  const count = n => inventory.locator('output strong').filter({ hasText: new RegExp(`^${n}$`) }).waitFor();
  await count(9);
  await input.fill('4');
  await input.blur();
  await count(4);
  if (width < 1000) {
    await input.fill('');
    await input.blur();
    await count(6);
  }
  await inventory.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  const output = process.env.SHOPTEST_CHECKOUT_SCREENSHOTS;
  if (output) await page.screenshot({ path: path.join(output, `inventory-${width}.png`), animations: 'disabled' });
  assert.ok(await inventory.evaluate(el => [el, ...el.querySelectorAll('label, input, output')].every(node => {
    const rect = node.getBoundingClientRect();
    return rect.left >= 0 && rect.right <= innerWidth + 1 && node.scrollWidth <= node.clientWidth + 1;
  })), `Inventory clipped at ${width}`);
  const save = page.getByRole('button', { name: `${copy.common.save}: ${entry.name}`, exact: true });
  const row = page.locator('.shopify-metafield-row').nth(1);
  const key = row.locator('input').first();
  await key.fill('Material');
  await save.click();
  const duplicate = row.getByText(copy.apiErrors.specName, { exact: true });
  await duplicate.waitFor();
  assert.equal(saved.length, 0);
  if (output) await page.screenshot({ path: path.join(output, `spec-validation-${width}.png`), animations: 'disabled' });
  // The form scroll and validation animation can finish after the error becomes visible.
  await page.waitForFunction(node => {
    const rect = node.getBoundingClientRect();
    return rect.left >= 0 && rect.right <= innerWidth + 1 && rect.top >= 0 && rect.bottom <= innerHeight
      && node.scrollWidth <= node.clientWidth + 1 && node.scrollHeight <= node.clientHeight + 1;
  }, await duplicate.elementHandle(), { timeout: 3000 });
  await key.fill('Fit');
  await save.click();
  await inventory.waitFor({ state: 'hidden' });
  assert.equal(saved.length, 1);
  const raw = saved[0].specifications;
  const specs = typeof raw === 'string' ? JSON.parse(raw) : raw;
  assert.equal(specs['bundle.stockUnits'], width < 1000 ? undefined : '4');
  assert.deepEqual(JSON.parse(specs['bundle.items']), items);
  assert.equal(specs.Material, 'Cotton');
  assert.equal(specs.Fit, 'M');
  assert.equal(specs['i18n.fr.name'], 'Voyage');
  assert.equal(specs['i18n.es.description'], entry.localizedContent.es.description);
  assert.deepEqual(errors, []);
  await page.close();
  console.log(`PASS admin bundle inventory ${width}x${height} ${language}`);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const [width, height, language] of [[320, 568, 'es'], [390, 844, 'en'], [1280, 800, 'zh']]) {
      await checkRepricing(browser, width, height, language);
      await checkAdminBundle(browser, width, height, language);
      await checkRecovery(browser, width, height, language);
    }
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
