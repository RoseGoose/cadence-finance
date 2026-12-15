#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.volta/bin:$PATH"
if ! command -v node >/dev/null 2>&1 && [ -s "$HOME/.nvm/nvm.sh" ]; then
  # shellcheck source=/dev/null
  . "$HOME/.nvm/nvm.sh"
fi

if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "Node.js 22 or newer is required to run Cadence Finance."
  echo "Download the LTS installer from https://nodejs.org/ and double-click this launcher again."
  echo ""
  read -r -p "Press Enter to close..."
  exit 1
fi

if ! node --no-warnings bin/cadence-desktop.js; then
  echo ""
  read -r -p "Cadence Finance exited with an error. Press Enter to close..."
  exit 1
fi
