#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="${SHOPTEST_PROJECT_DIR:-/home/guhao/shoptest}"
FRONTEND_DIR="${PROJECT_DIR}/frontend"
MOBILE_PROJECT_DIR="${SHOPTEST_MOBILE_PROJECT_DIR:-/home/guhao/shoptest-mobile}"
MIN_RELEASE_APK_BYTES="${SHOPTEST_MIN_RELEASE_APK_BYTES:-1048576}"

fail() {
  echo "build-shoptest-apk: $*" >&2
  exit 1
}

[[ -d "$PROJECT_DIR" ]] || fail "project directory not found: $PROJECT_DIR"
[[ -d "$FRONTEND_DIR" ]] || fail "frontend directory not found: $FRONTEND_DIR"
[[ -d "$MOBILE_PROJECT_DIR" ]] || fail "mobile project directory not found: $MOBILE_PROJECT_DIR"
[[ -f "${MOBILE_PROJECT_DIR}/package.json" ]] || fail "mobile package.json not found"

(
  cd "$MOBILE_PROJECT_DIR"
  npm run build:apk
)

WEB_BUILD="${SHOPTEST_RELEASE_WEB_BUILD:-${FRONTEND_DIR}/build}"
[[ -f "${WEB_BUILD}/asset-manifest.json" ]] || fail "current web asset manifest not found: ${WEB_BUILD}/asset-manifest.json"
node "${FRONTEND_DIR}/scripts/verify-android-release.js" "$WEB_BUILD" "$MIN_RELEASE_APK_BYTES"
