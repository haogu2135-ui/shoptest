const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

const origin = 'https://shoptest.petsanything.com';
const build = process.env.SHOPTEST_CHOICE_BUILD;

async function checkChoices(browser, lang, width) {
  const mobile = width < 768;
  const page = await browser.newPage({
    viewport: { width, height: 844 }, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block',
  });
  page.setDefaultTimeout(15000);
  const labels = require(`../src/locales/${lang}.json`);
  const response = await page.request.get(`${origin}/api/products/by-ids?ids=9101,9102`);
  assert.ok(response.ok());
  const products = await response.json();
  assert.equal(products.length, 2);
  assert.ok(products.every(item => item.bundle?.enabled && item.stock > 0));
  const product = products.find(item => item.id === 9101);
  const name = product.localizedContent[lang].name;
  if (build) {
    // Preview only the candidate HTML and compiled assets; API requests stay on staging.
    await page.route(`${origin}/**`, route => {
      const request = route.request();
      const file = new URL(request.url()).pathname;
      if (request.resourceType() === 'document') return route.fulfill({ path: path.join(build, 'index.html') });
      if (/^\/static\/(js|css)\/[\w.-]+\.(js|css)$/.test(file)) return route.fulfill({ path: path.join(build, file) });
      return route.continue();
    });
  }
  await page.addInitScript(({ lang, name }) => {
    localStorage.setItem('shop-language', lang);
    localStorage.setItem('shopmx.cookie-consent.v1', JSON.stringify({
      version: 1, essentialOnly: true, acceptedAt: new Date().toISOString(),
    }));
    localStorage.setItem('shop-product-view-preferences', JSON.stringify({ recent: [9101] }));
    localStorage.setItem('shop-stock-alerts', JSON.stringify([{
      productId: 9101, productName: name, createdAt: new Date().toISOString(),
    }]));
  }, { lang, name });
  const routes = [
    ['/compare?ids=9101,9102', '.product-compare__tableMatrix', labels.pages.wishlist.selectOptions],
    ['/history', '.browsing-history__footer', labels.pages.browsingHistory.resumeProduct],
    ['/cart', '.cart-page__recentItem', labels.pages.wishlist.selectOptions],
    ['/stock-alerts', '.stock-alerts__itemActions', labels.pages.stockAlerts.selectOptions],
  ];
  for (const [route, selector, action] of routes) {
    await page.goto(origin + route, { waitUntil: 'domcontentloaded' });
    const choose = page.locator(selector).getByRole('button', { name: `${action}: ${name}`, exact: true });
    await choose.waitFor();
    if (route === '/history') {
      assert.equal(await page.locator(selector).getByRole('button', {
        name: `${labels.pages.browsingHistory.addToCart}: ${name}`, exact: true,
      }).count(), 0);
    }
    if (route.startsWith('/compare')) {
      const bulk = page.getByRole('button', { name: labels.pages.compare.addReady.replace('{count}', '0'), exact: true });
      assert.ok(await bulk.isDisabled());
      const prices = page.locator('tbody tr').filter({ hasText: labels.bundle.bundlePrice });
      for (const item of products) assert.ok((await prices.innerText()).includes(item.bundle.price.toFixed(2)));
      await page.locator('.product-compare__difference-toggle [role=switch]').click();
      await prices.waitFor();
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, route);
    if (mobile) await choose.tap();
    else await choose.click();
    await page.waitForURL(`${origin}/products/9101`);
    await page.getByText(name, { exact: true }).filter({ visible: true }).first().waitFor();
    const mode = page.locator('.product-purchase-mode');
    for (const [label, price] of [
      [labels.bundle.bundleDeal, product.bundle.price],
      [labels.pages.productDetail.oneTimePurchase, product.effectivePrice],
    ]) {
      const option = mode.getByRole('radio', { name: label, exact: true });
      if (mobile) await option.tap();
      else await option.click();
      assert.equal(await option.getAttribute('aria-checked'), 'true');
      await page.locator('.product-price-line__current').filter({ hasText: price.toFixed(2) }).first().waitFor();
    }
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('shop-guest-cart') || '[]')), []);
    console.log(`PASS ${lang} ${width}px ${route} -> 9101 without adding`);
  }
  await page.close();
}

(async () => {
  console.log(build ? 'Local candidate with staging API' : 'Deployed staging assets and API');
  const browser = await chromium.launch({ headless: true });
  try {
    await checkChoices(browser, 'zh', 1366);
    await checkChoices(browser, 'es', 390);
  } finally {
    await browser.close();
  }
})();
