#!/usr/bin/env node
/**
 * Record physical-device commercial E2E evidence for ship-bar soft gate.
 * Requires adb + a connected device. Installs the release APK when possible and
 * writes a private install/launch record under ~/.shoptest.
 *
 * Usage:
 *   node scripts/record-commercial-device-e2e.js
 *   SHOPTEST_DEVICE_SERIAL=XXXX node scripts/record-commercial-device-e2e.js --confirm-shopping
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { createHash } = require('crypto');
const os = require('os');

const { verifyRelease } = require('./verify-android-release');
const { SHOPPING_STEPS } = require('./device-shopping-evidence');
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

const confirmShopping = process.argv.includes('--confirm-shopping');
if (confirmShopping && !process.stdin.isTTY) fail('Shopping checks require an interactive operator terminal');
let release;
try {
  release = verifyRelease();
} catch (error) {
  fail(error.message);
}
const { meta, apkPath, sha256 } = release;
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
  fail('Selected device not found among connected devices');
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
  passed: false,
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

function writeEvidence() {
  fs.mkdirSync(path.dirname(outPath), { recursive: true, mode: 0o700 });
  const temp = `${outPath}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(evidence, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
  fs.renameSync(temp, outPath);
}

async function recordShopping() {
  const terminal = require('node:readline/promises').createInterface({ input: process.stdin, output: process.stdout });
  try {
    console.log('Use only an authorized test account and sandbox checkout. Never enter customer or payment details here.');
    const steps = {};
    for (const [key, prompt] of Object.entries(SHOPPING_STEPS)) {
      const answer = await terminal.question(`${prompt} Type PASS after verifying on this device: `);
      if (answer.trim() !== 'PASS') throw new Error(`Shopping check not confirmed: ${key}`);
      steps[key] = new Date().toISOString();
    }
    const finalProcess = run('adb', ['-s', serial, 'shell', 'pidof', packageName]);
    if (finalProcess.status !== 0 || !finalProcess.stdout.trim()) throw new Error('App not running after payment return');
    evidence.shopping = { method: 'OPERATOR_CONFIRMED', steps };
    evidence.passed = true;
    writeEvidence();
    console.log('Physical device shopping checks recorded with operator confirmation.');
  } finally {
    terminal.close();
  }
}

writeEvidence();
if (confirmShopping) {
  process.exitCode = 1;
  recordShopping().then(() => { process.exitCode = 0; }).catch(error => console.error(error.message));
} else {
  console.log('Install and launch only. Shopping evidence incomplete; use --confirm-shopping for operator checks.');
}
