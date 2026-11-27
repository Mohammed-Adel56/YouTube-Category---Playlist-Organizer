#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="${ROOT_DIR}/safari"
STAGE_DIR="${ROOT_DIR}/.safari-stage"

cleanup() {
  rm -rf "${STAGE_DIR}"
}
trap cleanup EXIT

rm -rf "${STAGE_DIR}"
mkdir -p "${STAGE_DIR}"

cp "${ROOT_DIR}/manifest.json" "${STAGE_DIR}/manifest.json"
cp -R "${ROOT_DIR}/icons" "${STAGE_DIR}/icons"
cp -R "${ROOT_DIR}/src" "${STAGE_DIR}/src"

node "${ROOT_DIR}/scripts/bundle-safari-sw.mjs" "${ROOT_DIR}" "${STAGE_DIR}"
node --check "${STAGE_DIR}/src/background/service-worker.js"

xcrun safari-web-extension-converter "${STAGE_DIR}" \
  --project-location "${OUT_DIR}" \
  --app-name "YT Categories" \
  --bundle-identifier "com.mohamedadel.ytcategories" \
  --swift \
  --copy-resources \
  --no-open \
  --no-prompt \
  --force

echo "Safari Xcode project generated at: ${OUT_DIR}/YT Categories"
