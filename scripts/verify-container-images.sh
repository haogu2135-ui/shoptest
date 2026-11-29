#!/usr/bin/env bash
set -euo pipefail

# Verify already-built images before a deployment. This intentionally does not
# build or start containers, so it is safe to run in CI and on a live host.

usage() {
  cat <<'USAGE'
Usage: verify-container-images.sh [options]

Options:
  --backend IMAGE    Backend image (default: shoptest-backend:verification)
  --gateway IMAGE    Gateway image (default: shop-gateway:verification)
  --frontend IMAGE   Frontend image (default: shoptest-frontend:verification)
  --arch ARCH        Expected architecture (default: docker host architecture)
  --compose FILE     Validate a Compose file with `docker compose config -q`
  -h, --help         Show this help

Environment alternatives: BACKEND_IMAGE, GATEWAY_IMAGE, FRONTEND_IMAGE,
EXPECTED_ARCH, COMPOSE_FILE.
USAGE
}

require_command() {
  command -v "$1" >/dev/null 2>&1 || {
    echo "ERROR: required command not found: $1" >&2
    exit 2
  }
}

normalize_arch() {
  case "${1,,}" in
    arm64|aarch64) echo arm64 ;;
    amd64|x86_64|x86-64) echo amd64 ;;
    *) echo "${1,,}" ;;
  esac
}

BACKEND_IMAGE="${BACKEND_IMAGE:-shoptest-backend:verification}"
GATEWAY_IMAGE="${GATEWAY_IMAGE:-shop-gateway:verification}"
FRONTEND_IMAGE="${FRONTEND_IMAGE:-shoptest-frontend:verification}"
EXPECTED_ARCH="${EXPECTED_ARCH:-}"
COMPOSE_FILE="${COMPOSE_FILE:-}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --backend) [[ $# -ge 2 ]] || { echo "ERROR: --backend requires an image" >&2; exit 2; }; BACKEND_IMAGE="$2"; shift 2 ;;
    --gateway) [[ $# -ge 2 ]] || { echo "ERROR: --gateway requires an image" >&2; exit 2; }; GATEWAY_IMAGE="$2"; shift 2 ;;
    --frontend) [[ $# -ge 2 ]] || { echo "ERROR: --frontend requires an image" >&2; exit 2; }; FRONTEND_IMAGE="$2"; shift 2 ;;
    --arch) [[ $# -ge 2 ]] || { echo "ERROR: --arch requires a value" >&2; exit 2; }; EXPECTED_ARCH="$2"; shift 2 ;;
    --compose) [[ $# -ge 2 ]] || { echo "ERROR: --compose requires a file" >&2; exit 2; }; COMPOSE_FILE="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "ERROR: unknown argument: $1" >&2; usage >&2; exit 2 ;;
  esac
done

require_command docker

if [[ -z "$EXPECTED_ARCH" ]]; then
  EXPECTED_ARCH="$(docker info --format '{{.Architecture}}')"
fi
EXPECTED_ARCH="$(normalize_arch "$EXPECTED_ARCH")"

if [[ -n "$COMPOSE_FILE" ]]; then
  [[ -f "$COMPOSE_FILE" ]] || { echo "ERROR: Compose file not found: $COMPOSE_FILE" >&2; exit 2; }
  docker compose -f "$COMPOSE_FILE" config -q
  echo "OK: Compose config $COMPOSE_FILE"
fi

inspect_image() {
  local image="$1"
  docker image inspect "$image" >/dev/null 2>&1 || {
    echo "ERROR: image not found: $image" >&2
    exit 1
  }
  docker image inspect --format '{{.Architecture}}|{{.Config.User}}|{{if .Config.Healthcheck}}{{join .Config.Healthcheck.Test " "}}{{end}}' "$image"
}

assert_java_image() {
  local role="$1" image="$2" metadata actual_arch user healthcheck
  metadata="$(inspect_image "$image")"
  IFS='|' read -r actual_arch user healthcheck <<< "$metadata"
  [[ "$(normalize_arch "$actual_arch")" == "$EXPECTED_ARCH" ]] || {
    echo "ERROR: $role image $image architecture=$actual_arch, expected=$EXPECTED_ARCH" >&2
    exit 1
  }
  [[ "$user" == "shoptest" ]] || {
    echo "ERROR: $role image $image runs as '${user:-root}', expected shoptest" >&2
    exit 1
  }
  echo "OK: $role image=$image arch=$actual_arch user=$user"
}

assert_frontend_image() {
  local image="$1" metadata actual_arch user healthcheck
  metadata="$(inspect_image "$image")"
  IFS='|' read -r actual_arch user healthcheck <<< "$metadata"
  [[ "$(normalize_arch "$actual_arch")" == "$EXPECTED_ARCH" ]] || {
    echo "ERROR: frontend image $image architecture=$actual_arch, expected=$EXPECTED_ARCH" >&2
    exit 1
  }
  [[ "$healthcheck" == *"/healthz"* ]] || {
    echo "ERROR: frontend image $image has no /healthz healthcheck" >&2
    exit 1
  }
  echo "OK: frontend image=$image arch=$actual_arch healthcheck=/healthz"
}

assert_java_image backend "$BACKEND_IMAGE"
assert_java_image gateway "$GATEWAY_IMAGE"
assert_frontend_image "$FRONTEND_IMAGE"
echo "Container image verification passed."
