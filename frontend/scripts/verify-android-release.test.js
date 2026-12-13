const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { verifyIdentity, readRelease } = require('./verify-android-release');
const { ANDROID_DEBUG_CERT_SHA256 } = require('./android-build-tools');

const pin = 'ab'.repeat(32);
const apk = Buffer.from('fixture');
const meta = { appId: 'com.shoptest.mobile', versionCode: 107, versionName: '1.0.7', releaseSigned: true,
  certificateSha256: pin, fileName: 'shoptest-1.0.7.apk', sizeBytes: apk.length,
  sha256: createHash('sha256').update(apk).digest('hex') };
const signer = `Signer #1 certificate SHA-256 digest: ${pin}`;
const identity = "package: name='com.shoptest.mobile' versionCode='107' versionName='1.0.7' compileSdkVersion='35'";
const stub = (signing = signer, badging = identity) => (tool, args) => {
  assert.deepEqual(args, tool === 'apksigner' ? ['verify', '--print-certs', 'file.apk'] : ['dump', 'badging', 'file.apk']);
  return tool === 'apksigner' ? signing : badging;
};
verifyIdentity(meta, 'file.apk', pin.toUpperCase(), stub());
for (const wrong of [{ appId: 'another' }, { versionName: '1.0.8' }, { versionCode: 1 }, { releaseSigned: false }]) {
  assert.throws(() => verifyIdentity({ ...meta, ...wrong }, 'file.apk', pin, stub()));
}
for (const cert of ['', ANDROID_DEBUG_CERT_SHA256, 'ab']) {
  assert.throws(() => verifyIdentity({ ...meta, certificateSha256: cert }, 'file.apk', cert, stub()));
}
for (const output of ['', signer.replace(pin, 'f'.repeat(64)), `${signer}\n${signer.replace('#1', '#2')}`, `SHA256: ${pin}`]) {
  assert.throws(() => verifyIdentity(meta, 'file.apk', pin, stub(output)), /signer mismatch/);
}
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'shoptest-android-'));
try {
  fs.writeFileSync(path.join(temp, meta.fileName), apk);
  const save = data => fs.writeFileSync(path.join(temp, 'mobile-version.json'), JSON.stringify(data));
  save(meta);
  assert.equal(readRelease(temp).sha256, meta.sha256);
  for (const invalid of [{ fileName: '../wrong.apk' }, { sizeBytes: 1 }, { sha256: pin }, { sha256: null }]) {
    save({ ...meta, ...invalid });
    assert.throws(() => readRelease(temp));
  }
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
console.log('Android release identity and integrity checks passed');
