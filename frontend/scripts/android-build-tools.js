const fs = require('node:fs');
const path = require('node:path');

const ANDROID_DEBUG_CERT_SHA256 = 'A59C1DF808784AF870705AC1FB13B0A12E5099AB3D140A26052A885AD66687F1';

function findAndroidBuildTool(name) {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  if (!sdk) return name;
  const root = path.join(sdk, 'build-tools');
  if (!fs.existsSync(root)) return name;
  const executable = process.platform === 'win32' ? `${name}${name === 'apksigner' ? '.bat' : '.exe'}` : name;
  const versions = fs.readdirSync(root).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
  return versions.map(version => path.join(root, version, executable)).find(file => fs.existsSync(file)) || name;
}

module.exports = { ANDROID_DEBUG_CERT_SHA256, findAndroidBuildTool };
