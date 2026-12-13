const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const origin = 'https://shoptest.petsanything.com';
const locales = { zh: 'zh-CN', es: 'es-MX', en: 'en-US' };

async function checkSearch(browser, language, query, name, category, width = 1366) {
  const mobile = width < 768;
  const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: mobile, hasTouch: mobile });
  page.setDefaultTimeout(15000);
  await page.addInitScript(lang => {
    localStorage.setItem('shop-language', lang);
    localStorage.setItem('shopmx.cookie-consent.v1', JSON.stringify({
      version: 1, essentialOnly: true, acceptedAt: new Date().toISOString(),
    }));
  }, language);
  async function get(path, params) {
    const res = await page.request.get(`${origin}/api/${path}`, {
      params, headers: { 'Accept-Language': locales[language] },
    });
    assert.equal(res.status(), 200, path);
    return res.json();
  }
  const trending = await get('search/trending');
  assert.ok(trending.keywords.includes(category));
  if (language === 'zh') {
    const params = { keyword: '美容清洁套装' };
    const products = await get('products', params);
    assert.ok(products.items.some(item => item.id === 9104));
    assert.equal((await get('products/facets', params)).totalMatching, products.total);
  }
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  const input = page.locator('.shop-nav__search input:visible').first();
  if (mobile) await input.tap();
  else await input.click();
  await page.locator('.shop-nav__suggestChip').filter({ hasText: category }).first().waitFor();
  await input.fill(query);
  await page.locator('.shop-nav__suggestOptionText').filter({ hasText: name }).first().waitFor();
  const result = page.locator('.shop-nav__suggestProduct').filter({ hasText: name });
  await result.waitFor();
  const bounds = await result.boundingBox();
  assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width + 1, 'Search result within viewport');
  if (mobile) await result.tap();
  else await result.click();
  await page.waitForURL(`${origin}/products/9101`);
  await page.getByText(name, { exact: true }).filter({ visible: true }).first().waitFor();
  console.log(`PASS ${language} ${width}px: ${query} -> ${name}`);
  await page.close();
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    await checkSearch(browser, 'zh', '智能喂食', '智能喂食入门套装', '喂食套装');
    await checkSearch(browser, 'es', 'alimentación', 'Paquete inicial de alimentacion inteligente', 'Paquetes de alimentacion');
    await checkSearch(browser, 'en', 'Smart Feeding', 'Smart Feeding Starter Bundle', 'Feeding Bundles');
    await checkSearch(browser, 'es', 'alimentación', 'Paquete inicial de alimentacion inteligente', 'Paquetes de alimentacion', 320);
    await checkSearch(browser, 'zh', '智能喂食', '智能喂食入门套装', '喂食套装', 390);
  } finally {
    await browser.close();
  }
})();
