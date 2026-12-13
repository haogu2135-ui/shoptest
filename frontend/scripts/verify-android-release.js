#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { ANDROID_DEBUG_CERT_SHA256, findAndroidBuildTool } = require('./android-build-tools');
const { verifyMobileWebBundle } = require('./verify-mobile-web-bundle');

function runTool(name, args) {
  const result = spawnSync(findAndroidBuildTool(name), args, {
    encoding: 'utf8', timeout: 30000, maxBuffer: 4 * 1024 * 1024,
    shell: process.platform === 'win32' && name === 'apksigner',
  });
  if (result.error || result.status !== 0) throw new Error(`${name} verification failed; check Android SDK build-tools and APK`);
  return result.stdout;
}

function verifyIdentity(meta, apkPath, trustedFingerprint, run = runTool) {
  const pin = String(trustedFingerprint || '').trim().replace(/:/g, '').toUpperCase();
  if (!/^[A-F0-9]{64}$/.test(pin) || pin === ANDROID_DEBUG_CERT_SHA256) {
    throw new Error('A trusted non-debug MOBILE_RELEASE_CERTIFICATE_SHA256 is required');
  }
  if (meta.releaseSigned !== true || String(meta.certificateSha256).toUpperCase() !== pin) {
    throw new Error('Release metadata does not match trusted certificate');
  }
  const signature = run('apksigner', ['verify', '--print-certs', apkPath]);
  const signers = [...signature.matchAll(/^Signer #\d+ certificate SHA-256 digest:\s*([a-f0-9]{64})\s*$/gim)];
  if (signers.length !== 1 || signers[0][1].toUpperCase() !== pin) throw new Error('APK signer mismatch');
  const badging = run('aapt', ['dump', 'badging', apkPath]);
  const identity = /^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/m.exec(badging);
  if (!identity || identity[1] !== meta.appId || identity[2] !== String(meta.versionCode) || identity[3] !== meta.versionName) {
    throw new Error('APK package or version mismatch');
  }
}

function readRelease(downloads = path.resolve(__dirname, '../public/downloads')) {
  const meta = JSON.parse(fs.readFileSync(path.join(downloads, 'mobile-version.json'), 'utf8'));
  if (typeof meta.fileName !== 'string' || !/^[\w-][\w.-]*\.apk$/.test(meta.fileName)) throw new Error('Invalid APK name');
  const apkPath = path.join(downloads, meta.fileName);
  const stat = fs.lstatSync(apkPath);
  if (!stat.isFile() || stat.size !== meta.sizeBytes || !stat.size) throw new Error('APK size mismatch');
  const sha256 = createHash('sha256').update(fs.readFileSync(apkPath)).digest('hex');
  if (sha256 !== String(meta.sha256).toLowerCase()) throw new Error('APK SHA-256 mismatch');
  return { meta, apkPath, sha256 };
}

function verifyRelease(buildDir = process.env.SHOPTEST_RELEASE_WEB_BUILD || path.resolve(__dirname, '../build')) {
  const release = readRelease();
  const bundle = verifyMobileWebBundle(path.resolve(buildDir), release.apkPath);
  verifyIdentity(release.meta, release.apkPath, process.env.MOBILE_RELEASE_CERTIFICATE_SHA256);
  return { ...release, bundle };
}

if (require.main === module) {
  try {
    const { meta, bundle } = verifyRelease(process.argv[2]);
    const minBytes = Number(process.argv[3] || 1048576);
    if (!Number.isSafeInteger(minBytes) || minBytes < 1 || meta.sizeBytes < minBytes) throw new Error('Invalid release APK size');
    console.log(`Verified signed ${meta.appId} ${meta.versionName} (${meta.versionCode}): ${bundle.main}, ${bundle.fileCount} assets`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { readRelease, verifyIdentity, verifyRelease };
