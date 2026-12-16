#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
launch=0
universal=0
for option in "$@"; do
    case "$option" in
        --open) launch=1 ;;
        --universal) universal=1 ;;
        *) echo "Usage: bash native/mac/package.sh [--open] [--universal]" >&2; exit 2 ;;
    esac
done

# Some Command Line Tools installations only include Swift compatibility
# libraries for the host. A Terminal running under Rosetta reports x86_64.
case "$(uname -m)" in
    arm64) host=arm64 ;;
    x86_64)
        host=x86_64
        if [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || true)" = 1 ] ||
           [ "$(sysctl -n hw.optional.arm64 2>/dev/null || true)" = 1 ]; then
            host=arm64
        fi ;;
    *) echo "This installer requires an Apple Silicon or Intel Mac." >&2; exit 1 ;;
esac
out="$PWD/dist"
mkdir -p "$out"
stage=$(mktemp -d "$out/build.XXXXXXXX")
app="$stage/StreamWindows Installer.app"
bin="$app/Contents/MacOS"
res="$app/Contents/Resources"
mkdir -p "$bin" "$res/native"
cp Setup.command installer.mjs "$res"
mkdir -p "$res/streamWindows"
cp streamWindows/{index.ts,layout.ts,ui.tsx,style.css} "$res/streamWindows/"
cp native/worker.mjs "$res/native"
cp native/icons/StreamWindows.icns "$res/"
cp native/mac/Info.plist "$app/Contents/"
sdk=$(xcrun --sdk macosx --show-sdk-path)
compile_installer() {
    echo "Building StreamWindows Installer for $1…"
    xcrun swiftc -sdk "$sdk" -swift-version 5 -target "$1-apple-macos12.0" \
        -module-name StreamWindowsInstaller -framework AppKit -O native/mac/Installer.swift -o "$2"
}
if [ "$universal" = 1 ]; then
    compile_installer arm64 "$stage/arm64"
    compile_installer x86_64 "$stage/x86_64"
    xcrun lipo -create "$stage/arm64" "$stage/x86_64" -output "$bin/StreamWindows"
else
    compile_installer "$host" "$bin/StreamWindows"
fi
plutil -lint "$app/Contents/Info.plist"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
"$bin/StreamWindows" --smoke-test
variant=$host
if [ "$universal" = 1 ]; then variant=universal; fi
archive="$out/StreamWindows-0.9.0-macOS-$variant.zip"
ditto -c -k --keepParent "$app" "$archive"
echo "Created $archive"
if [ "$launch" = 1 ]; then
    if [ ! -e "$out/StreamWindows Installer.app" ]; then
        mv "$app" "$out/StreamWindows Installer.app"
        app="$out/StreamWindows Installer.app"
    fi
    echo "Opening $app"
    open "$app"
fi
