#!/usr/bin/env node
/**
 * Record physical-device commercial E2E evidence for ship-bar soft gate.
 * Requires adb + a connected device. Installs the release APK when possible and
 * writes a private install/launch record under ~/.shoptest.
 *
 * Usage:
 *   node scripts/record-commercial-device-e2e.js
 *   SHOPTEST_DEVICE_SERIAL=XXXX node scripts/record-commercial-device-e2e.js
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { createHash } = require('crypto');
const os = require('os');

const downloadsDir = path.resolve(__dirname, '../public/downloads');
const metaPath = path.join(downloadsDir, 'mobile-version.json');
const outPath = process.env.SHOPTEST_DEVICE_E2E_EVIDENCE
  || path.join(os.homedir(), '.shoptest', 'device-e2e-evidence.json');

function run(cmd, args, opts = {}) {
  const result = spawnSync(cmd, args, {
    encoding: 'utf8',
    timeout: opts.timeout || 120000,
  });
  return result;
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (!fs.existsSync(metaPath)) {
  fail(`missing ${metaPath}`);
}
const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
const apkName = meta.fileName;
if (!apkName || path.basename(apkName) !== apkName) fail('Invalid release APK filename');
const apkPath = path.join(downloadsDir, apkName);
if (!fs.existsSync(apkPath)) {
  fail(`missing APK ${apkPath}`);
}

const sha256 = createHash('sha256').update(fs.readFileSync(apkPath)).digest('hex');
if (meta.releaseSigned !== true || sha256 !== String(meta.sha256).toLowerCase()) fail('APK does not match signed release metadata');
const packageName = process.env.SHOPTEST_ANDROID_PACKAGE || meta.appId;
if (!packageName || packageName !== meta.appId || !/^[a-zA-Z][\w.]+$/.test(packageName)) fail('Invalid release appId');
const adbCheck = run('adb', ['version']);
if (adbCheck.status !== 0) {
  fail('adb not available. Connect a device with platform-tools and retry.');
}

const devicesOut = run('adb', ['devices', '-l']);
const lines = String(devicesOut.stdout || '')
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line && !line.startsWith('List of devices'));
const deviceLines = lines.filter((line) => /^\S+\s+device(\s|$)/.test(line));
if (!deviceLines.length) {
  fail('No authorized adb device in "device" state. Enable USB debugging and authorize this host.');
}

let serial = process.env.SHOPTEST_DEVICE_SERIAL || '';
if (!serial) {
  if (deviceLines.length !== 1) fail('Select one device via SHOPTEST_DEVICE_SERIAL');
  serial = deviceLines[0].split(/\s+/)[0];
}
const selected = deviceLines.find((line) => line.split(/\s+/)[0] === serial);
if (!selected) {
  fail(`serial ${serial} not found among connected devices`);
}

const modelMatch = selected.match(/model:(\S+)/);
const model = modelMatch ? modelMatch[1] : 'unknown';
const emulator = run('adb', ['-s', serial, 'shell', 'getprop', 'ro.kernel.qemu']);
if (emulator.status !== 0 || /^emulator-/.test(serial) || emulator.stdout.trim() === '1') fail('Physical device required');

console.log(`Installing ${apkPath} on ${model} ...`);
const install = run('adb', ['-s', serial, 'install', '-r', apkPath], { timeout: 180000 });
const installOk = install.status === 0;
if (!installOk) {
  console.error(install.stdout || '');
  console.error(install.stderr || '');
  fail('adb install failed');
}

const launch = run('adb', [
  '-s', serial, 'shell', 'monkey',
  '-p', packageName,
  '-c', 'android.intent.category.LAUNCHER', '1',
], { timeout: 30000 });
const launchOk = launch.status === 0 && /Events injected:\s*1\b/.test(launch.stdout);
if (!launchOk) {
  console.error(launch.stdout || '');
  console.error(launch.stderr || '');
  fail('adb launch failed');
}

const running = run('adb', ['-s', serial, 'shell', 'pidof', packageName]);
if (running.status !== 0 || !running.stdout.trim()) fail('Release app process not found after launch');
const evidence = {
  passed: true,
  recordedAt: new Date().toISOString(),
  physicalDevice: true,
  deviceId: createHash('sha256').update(serial).digest('hex'),
  model,
  packageName,
  versionName: meta.versionName || null,
  versionCode: meta.versionCode || null,
  sha256,
  installExitCode: install.status,
  launchExitCode: launch.status,
  notes: 'Commercial device install+launch recorded via adb for the current signed APK.',
};

fs.mkdirSync(path.dirname(outPath), { recursive: true, mode: 0o700 });
fs.writeFileSync(outPath, `${JSON.stringify(evidence, null, 2)}\n`, { mode: 0o600 });
console.log(`Wrote device E2E evidence: ${outPath}`);
console.log(JSON.stringify(evidence, null, 2));
