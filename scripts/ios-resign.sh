#!/usr/bin/env bash
# Weekly iOS re-sign + reinstall for personal use with a free Apple ID team.
#
# Rebuilds with a fresh 7-day development provisioning profile and reinstalls
# over the same bundle id (dev.atrium.app) via `tauri ios run` (xcrun devicectl
# device install app), so the on-device app container (offline mirror/outbox)
# is preserved. No TestFlight, App Store, or paid developer account is used.
#
# Usage:
#   ATRIUM_SERVER_URL=https://atrium.example.com \
#   APPLE_DEVELOPMENT_TEAM=ABCDE12345 \
#     ./scripts/ios-resign.sh "My iPhone"
#
# Set IOS_DEVICE instead of the positional argument if you prefer.
set -euo pipefail

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "error: iOS signing requires macOS with Xcode and a connected iOS device." >&2
  echo "Run this script on your Mac (see docs/deployment.md)." >&2
  exit 1
fi

if [[ -z "${APPLE_DEVELOPMENT_TEAM:-}" ]]; then
  echo "error: set APPLE_DEVELOPMENT_TEAM to your 10-character personal team id." >&2
  echo "Find it in Xcode > Settings > Accounts (or your Apple developer membership page)." >&2
  exit 1
fi

if [[ -z "${ATRIUM_SERVER_URL:-}" ]]; then
  echo "error: set ATRIUM_SERVER_URL to your Atrium server URL (e.g. https://atrium.example.com)." >&2
  exit 1
fi

if ! [[ "$ATRIUM_SERVER_URL" =~ ^https?:// ]]; then
  echo "error: ATRIUM_SERVER_URL must start with http:// or https://." >&2
  exit 1
fi

DEVICE="${1:-${IOS_DEVICE:-}}"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR/src-tauri"

if [[ ! -d gen/apple ]]; then
  echo "Initializing the iOS Xcode project (first run only)..."
  npm run tauri -- ios init
fi

export APPLE_DEVELOPMENT_TEAM ATRIUM_SERVER_URL
args=(ios run --no-watch)
if [[ -n "$DEVICE" ]]; then
  args+=("$DEVICE")
fi
exec npm run tauri -- "${args[@]}"
