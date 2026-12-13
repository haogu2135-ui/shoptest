const assert = require('node:assert/strict');
const { canProbeWebhook, looksLikeShopStorefront, hasCheckoutChannel, hasPurchasableProduct, validateDeviceE2eEvidence, hasProviderEvidence, requiredProviders, isWebhookAcknowledged } = require('./commercial-production-readiness');

const loopback = 'http://127.0.0.1:4187';
assert.ok(canProbeWebhook(loopback, '1', false));
assert.equal(canProbeWebhook(loopback, '1', true), false);
assert.equal(canProbeWebhook(loopback, undefined, false), false);
assert.equal(canProbeWebhook('https://example.org', '1', false), false);

assert.equal(looksLikeShopStorefront('{"message":"API Server"}'), false);
assert.equal(looksLikeShopStorefront('<title>ShopMX</title>'), false);
assert.ok(looksLikeShopStorefront('<title>ShopMX</title><div id="root"></div><script defer src="/static/js/main.123abcd.js"></script>'));

const ok = data => ({ status: 200, body: JSON.stringify(data) });
assert.ok(isWebhookAcknowledged(ok({ received: true })));
for (const status of [0, 301, 400, 404, 429, 500, 503]) {
  assert.equal(isWebhookAcknowledged({ ...ok({ received: true }), status }), false);
}
for (const response of [ok({}), ok({ received: 'true' }), ok({ received: false }), { status: 200, body: '<html>' }]) {
  assert.equal(isWebhookAcknowledged(response), false);
}
const product = { id: 1, name: 'Food', stock: 5, price: 10 };
assert.ok(hasPurchasableProduct(ok({ items: [product] })));
assert.ok(hasPurchasableProduct(ok([product])));
assert.ok(hasCheckoutChannel(ok([{ code: 'STRIPE' }])));
assert.equal(hasCheckoutChannel(ok([{ code: 'ALIPAY', market: 'cn' }])), false);
for (const bad of [ok([]), ok({ items: [] }), { status: 200, body: '<html>[]</html>' }, { status: 503, body: '[]' }]) {
  assert.equal(hasPurchasableProduct(bad), false);
  assert.equal(hasCheckoutChannel(bad), false);
}
assert.equal(hasPurchasableProduct(ok([{ ...product, stock: 0 }])), false);
assert.equal(hasCheckoutChannel(ok([{ code: 'PAYPAL', enabled: false }])), false);

const ago = seconds => new Date(Date.now() - seconds * 1000).toISOString();
const delivery = { successCount: 1, lastMatchedProviderSuccessAt: ago(60) };
const audit = { available: true, evidenceStore: 'PERSISTENT_AUDIT_LOG', anyProviderLikeSuccess: true, generatedAt: ago(30), stripe: delivery };
const stripe = requiredProviders([{ code: 'STRIPE' }, { code: 'MERCADO_PAGO', enabled: false }]);
const both = requiredProviders([{ code: 'STRIPE' }, { code: 'MERCADO_PAGO' }]);
assert.deepEqual(stripe, ['stripe']);
assert.deepEqual(both, ['stripe', 'mercadoPago']);
assert.ok(hasProviderEvidence(audit, stripe));
assert.equal(hasProviderEvidence(audit, []), false);
assert.equal(hasProviderEvidence(audit, both), false);
assert.ok(hasProviderEvidence({ ...audit, mercadoPago: delivery }, both));
for (const invalid of [{ available: false }, { stripe: null }, { anyProviderLikeSuccess: 'false' }, { evidenceStore: 'MEMORY' },
  { generatedAt: ago(-100) }, { generatedAt: ago(90000), stripe: { ...delivery, lastMatchedProviderSuccessAt: ago(92000) } },
  { stripe: { successCount: 1 } }, { stripe: { ...delivery, lastMatchedProviderSuccessAt: ago(10) } },
  { stripe: { ...delivery, lastMatchedProviderSuccessAt: ago(15 * 86400) } }]) {
  assert.equal(hasProviderEvidence({ ...audit, ...invalid }, stripe), false);
}
const meta = { appId: 'com.shoptest.mobile', versionCode: 10, versionName: '1.0', sha256: 'a'.repeat(64) };
const artifact = { meta, apkOk: true };
const shopping = { method: 'OPERATOR_CONFIRMED', steps: { browse: ago(40), cart: ago(30), checkout: ago(20), paymentReturn: ago(10) } };
const device = { ...meta, deviceId: 'b'.repeat(64), packageName: meta.appId, physicalDevice: true, passed: true,
  recordedAt: ago(60), installExitCode: 0, launchExitCode: 0, shopping };
assert.ok(validateDeviceE2eEvidence(device, artifact).ok);
assert.equal(validateDeviceE2eEvidence(device, { ...artifact, apkOk: false }).ok, false);
for (const step of Object.keys(shopping.steps)) {
  for (const invalid of [null, ago(-60), ago(70), 'invalid']) {
    const steps = { ...shopping.steps, [step]: invalid };
    assert.equal(validateDeviceE2eEvidence({ ...device, shopping: { ...shopping, steps } }, artifact).ok, false);
  }
}
for (const invalid of [{ physicalDevice: false }, { packageName: 'other' }, { sha256: 'b' }, { versionCode: null },
  { shopping: undefined }, { shopping: { ...shopping, method: 'INSTALL_ONLY' } }, { deviceId: 'raw serial' },
  { shopping: { ...shopping, steps: { ...shopping.steps, checkout: ago(45) } } },
  { launchExitCode: null }, { installExitCode: 1 }, { recordedAt: new Date(Date.now() + 60000).toISOString() }]) {
  assert.equal(validateDeviceE2eEvidence({ ...device, ...invalid }, artifact).ok, false);
}
console.log('Commercial release evidence checks passed');
