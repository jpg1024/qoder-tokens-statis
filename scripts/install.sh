#!/usr/bin/env bash
# Wrapper: installs via the cross-platform Node script.
set -euo pipefail
node "$(dirname "$0")/install.mjs" "$@"
