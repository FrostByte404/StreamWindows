#!/bin/bash
# StreamWindows 1.2.3 | macOS desktop
# Compatible with the Bash shipped with macOS. Run as your own user.
set -eu
umask 077
cd -P -- "$(dirname -- "$0")"
fail() { printf '\n%s\n' "$*" >&2; exit 1; }
[ "$(uname -s)" = Darwin ] || fail "Use Setup.command on macOS or Setup.cmd on Windows."
[ -f installer.mjs ] && [ -s plugin-files.txt ] || fail "Extract the entire archive before running setup."
while IFS= read -r file; do
    [ -f "streamWindows/$file" ] || fail "Extract the entire archive before running setup."
done < plugin-files.txt
case "${1:-}" in
    "") mode=setup ;;
    --desktop) mode=desktop ;;
    --check) mode=check ;;
    --tools-only) mode=tools ;;
    *) fail "Usage: bash Setup.command [--check | --tools-only]" ;;
esac
if [ "$mode" = desktop ]; then
    case "${SW_CLIENT:-}" in Vencord|Equicord) client="$SW_CLIENT" ;; *) fail "Select a client." ;; esac
else
printf '\nStreamWindows 1.2.3   /   macOS desktop\n\n  1. Vencord\n  2. Equicord\n  Q. Quit\n\n'
echo "Setup checks Git, Node.js, npm and pnpm. A separate prompt controls applying the build."
read -r -p "Select a client [1/2/Q] " choice
case "$choice" in
    1) client=Vencord ;;
    2) client=Equicord ;;
    q|Q|"") exit 0 ;;
    *) fail "Choose 1 or 2." ;;
esac
fi

version=24.24.0
case "$(uname -m)" in
    arm64) arch=arm64 ;;
    x86_64)
        # Prefer a native Node binary when Terminal runs under Rosetta.
        if [ "$(sysctl -n hw.optional.arm64 2>/dev/null || true)" = 1 ]; then arch=arm64; else arch=x64; fi ;;
    *) fail "Supported Macs use Apple Silicon or 64-bit Intel processors." ;;
esac
case "$arch" in
    arm64) hash=a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14 ;;
    x64) hash=584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272 ;;
esac
cache="$HOME/Library/Application Support/StreamWindows/tools"
folder="node-v$version-darwin-$arch"
export PATH="$cache/$folder/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
echo "Checking Git..."
git_path=$(command -v git || true)
if [ -z "$git_path" ] || { [ "$git_path" = /usr/bin/git ] && ! xcode-select -p >/dev/null 2>&1; }; then
    if [ "$mode" = desktop ]; then
        if [ "${SW_ACTION:-}" = probe ]; then echo "SWPLAN|git|$client||Unknown|Install Apple Command Line Tools, then rescan."; exit 0; fi
        fail "Git is missing. Choose Install Tools, finish Apple’s setup, then retry."
    elif [ "$mode" != check ]; then
        read -r -p "Launch Apple's Command Line Tools installer for Git? [y/N] " confirm
        case "$confirm" in y|Y|yes|YES) xcode-select --install || true ;; esac
    fi
    fail "Install Apple's Command Line Tools with xcode-select --install and rerun setup when finished."
fi
git --version || fail "Git failed. Check your Command Line Tools installation."
node_ok() {
    command -v node >/dev/null && command -v npm >/dev/null &&
    node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit((a>22 || (a===22 && b>=13)) && process.arch===process.argv[1]?0:1)' "$arch" &&
    npm --version >/dev/null
}
if ! node_ok; then
    if [ "$mode" = desktop ] && [ "${SW_ACTION:-}" = probe ]; then
        echo "SWPLAN|prepare|$client||Unknown|Setup will download Node.js and verify your selection before building."
        exit 0
    fi
    [ "$mode" != check ] || fail "A compatible $arch Node.js and npm are missing. Run Setup.command to install them."
    [ ! -e "$cache/$folder" ] || fail "The portable Node directory is incomplete. Move it aside and try again: $cache/$folder"
    mkdir -p "$cache"
    stage=$(mktemp -d "$cache/.node-XXXXXXXX")
    if [ "$mode" = desktop ]; then echo "SWPHASE|runtime"; fi
    echo "Downloading Node.js $version for $arch from nodejs.org..."
    curl --fail --location --proto '=https' --proto-redir '=https' --retry 2 --connect-timeout 20 --max-time 300 \
        --output "$stage/node.tar.gz" "https://nodejs.org/dist/v$version/$folder.tar.gz"
    actual=$(shasum -a 256 "$stage/node.tar.gz" | awk '{print $1}')
    [ "$actual" = "$hash" ] || fail "Checksum mismatch. The Node.js download has not been extracted."
    tar -xzf "$stage/node.tar.gz" -C "$stage"
    [ -x "$stage/$folder/bin/node" ] || fail "The Node.js archive was incomplete."
    mv "$stage/$folder" "$cache/$folder"
    rm -f "$stage/node.tar.gz"
    rmdir "$stage"
    hash -r
    node_ok || fail "Node.js did not start. Check your macOS version and CPU architecture."
fi
echo "Node $(node --version) / npm $(npm --version)"
if [ "$mode" = desktop ]; then exec node "$PWD/native/worker.mjs"; fi
exec node "$PWD/installer.mjs" "$client" "$mode"
