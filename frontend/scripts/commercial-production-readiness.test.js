const assert = require('node:assert/strict');
const { canProbeWebhook, looksLikeShopStorefront, hasCheckoutChannel, hasPurchasableProduct, validateDeviceE2eEvidence, hasProviderEvidence } = require('./commercial-production-readiness');

const loopback = 'http://127.0.0.1:4187';
assert.ok(canProbeWebhook(loopback, '1', false));
assert.equal(canProbeWebhook(loopback, '1', true), false);
assert.equal(canProbeWebhook(loopback, undefined, false), false);
assert.equal(canProbeWebhook('https://example.org', '1', false), false);

assert.equal(looksLikeShopStorefront('{"message":"API Server"}'), false);
assert.equal(looksLikeShopStorefront('<title>ShopMX</title>'), false);
assert.ok(looksLikeShopStorefront('<title>ShopMX</title><div id="root"></div><script defer src="/static/js/main.123abcd.js"></script>'));

const ok = data => ({ status: 200, body: JSON.stringify(data) });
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

const audit = { available: true, evidenceStore: 'PERSISTENT_AUDIT_LOG', anyProviderLikeSuccess: true, stripe: { successCount: 1 } };
assert.ok(hasProviderEvidence(audit));
for (const invalid of [{ available: false }, { stripe: null }, { anyProviderLikeSuccess: 'false' }, { evidenceStore: 'MEMORY' }]) {
  assert.equal(hasProviderEvidence({ ...audit, ...invalid }), false);
}
const meta = { appId: 'com.shoptest.mobile', versionCode: 10, versionName: '1.0', sha256: 'a'.repeat(64) };
const artifact = { meta, apkOk: true };
const device = { ...meta, deviceId: 'device', packageName: meta.appId, physicalDevice: true, passed: true,
  recordedAt: new Date().toISOString(), installExitCode: 0, launchExitCode: 0 };
assert.ok(validateDeviceE2eEvidence(device, artifact).ok);
for (const invalid of [{ physicalDevice: false }, { packageName: 'other' }, { sha256: 'b' }, { versionCode: null },
  { launchExitCode: null }, { installExitCode: 1 }, { recordedAt: new Date(Date.now() + 60000).toISOString() }]) {
  assert.equal(validateDeviceE2eEvidence({ ...device, ...invalid }, artifact).ok, false);
}
console.log('Commercial release evidence checks passed');
