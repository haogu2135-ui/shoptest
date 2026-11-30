const assert = require('assert');

const browserSmoke = require('./commercial-browser-smoke');
const mobileSmoke = require('./commercial-mobile-device-smoke');

const unavailableErrors = [
  new Error("Executable doesn't exist at /tmp/chromium"),
  new Error('browserType.launch: this binary does not support Ubuntu on arm64'),
  new Error('Host system is not supported: ubuntu26.04-arm64'),
];

for (const error of unavailableErrors) {
  assert.strictEqual(browserSmoke.isBrowserUnavailable(error), true);
  assert.strictEqual(mobileSmoke.isBrowserUnavailable(error), true);
  assert.strictEqual(browserSmoke.browserLaunchDisposition(error, false), 'soft-skip');
  assert.strictEqual(mobileSmoke.browserLaunchDisposition(error, false), 'soft-skip');
  assert.strictEqual(browserSmoke.browserLaunchDisposition(error, true), 'fail');
  assert.strictEqual(mobileSmoke.browserLaunchDisposition(error, true), 'fail');
}

const ordinaryError = new Error('ECONNREFUSED 127.0.0.1:4187');
assert.strictEqual(browserSmoke.isBrowserUnavailable(ordinaryError), false);
assert.strictEqual(mobileSmoke.isBrowserUnavailable(ordinaryError), false);
assert.strictEqual(browserSmoke.browserLaunchDisposition(ordinaryError, false), 'fail');
assert.strictEqual(mobileSmoke.browserLaunchDisposition(ordinaryError, false), 'fail');

process.stdout.write('commercial browser smoke contract tests passed\n');
