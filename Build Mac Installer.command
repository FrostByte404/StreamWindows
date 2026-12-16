#!/bin/bash
set -eu
cd "$(dirname "$0")"
if ! xcode-select -p >/dev/null 2>&1; then
    echo "Finish installing Apple Command Line Tools and open this file again."
    xcode-select --install
    exit 1
fi
exec /bin/bash native/mac/package.sh --open
