#!/bin/bash
# Exercise the Finder launcher's architecture selection without using Apple's SDK.
set -euo pipefail
cd "$(dirname "$0")/../.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
root="$tmp/Source with spaces"
mkdir -p "$root" "$tmp/tools"
cp -R native streamWindows "Build Mac Installer.command" Setup.command installer.mjs plugin-files.txt "$root/"
cd "$root"
export PATH="$tmp/tools:$PATH" TRACE="$tmp/calls" VERSION=1.2.4
cat > "$tmp/tools/mock" <<'MOCK'
#!/bin/bash
set -eu
case "${0##*/}" in
    xcode-select) exit 0 ;;
    plutil)
        test "$1" = -lint
        cmp native/mac/Info.plist "$2"
        echo lint >> "$TRACE" ;;
    codesign)
        case "$1" in
            --force) test "$2 $3" = "--sign -"; test -x "$4/Contents/MacOS/StreamWindows"; echo sign >> "$TRACE" ;;
            --verify) test "$2" = --strict; test -x "$3/Contents/MacOS/StreamWindows"; echo verify >> "$TRACE" ;;
            *) exit 2 ;;
        esac ;;
    open)
        test "$1" = "$PWD/dist/$VERSION-$SUPPORTED/StreamWindows Installer.app"
        test -x "$1/Contents/MacOS/StreamWindows"
        echo opened >> "$TRACE" ;;
    ditto)
        test "$1 $2 $3" = "-c -k --keepParent"
        variant=$SUPPORTED
        if [ "$SUPPORTED" = both ]; then variant=universal; fi
        test "$5" = "$PWD/dist/StreamWindows-$VERSION-macOS-$variant.zip"
        test -x "$4/Contents/MacOS/StreamWindows"
        cmp native/mac/Info.plist "$4/Contents/Info.plist"
        for file in Setup.command installer.mjs native/worker.mjs plugin-files.txt; do
            cmp "$file" "$4/Contents/Resources/$file"
        done
        while IFS= read -r file; do
            cmp "streamWindows/$file" "$4/Contents/Resources/streamWindows/$file" || exit 1
        done < plugin-files.txt
        cmp native/icons/StreamWindows.icns "$4/Contents/Resources/StreamWindows.icns"
        touch "$5"
        echo archive >> "$TRACE" ;;
    uname) echo "$MACHINE" ;;
    sysctl)
        case "$2" in
            sysctl.proc_translated) echo "$TRANSLATED" ;;
            hw.optional.arm64) echo "$ARM" ;;
        esac ;;
    xcrun)
        case "$1" in
            --sdk) echo "/Mock SDK" ;;
            lipo) echo lipo >> "$TRACE"; cp "$3" "$6" ;;
            swiftc)
                shift
                while [ $# -gt 0 ]; do
                    case "$1" in
                        -target) arch=${2%%-*}; shift ;;
                        -o) output=$2; shift ;;
                    esac
                    shift
                done
                echo "$arch" >> "$TRACE"
                if [ "$arch" != "$SUPPORTED" ] && [ "$SUPPORTED" != both ]; then
                    echo "Missing Swift compatibility libraries for $arch" >&2; exit 1
                fi
                printf '%s\n' '#!/bin/bash' 'test "$1" = --smoke-test || exit 1' 'echo smoke >> "$TRACE"' > "$output"
                chmod +x "$output" ;;
            *) exit 2 ;;
        esac ;;
esac
MOCK
chmod +x "$tmp/tools/mock"
for tool in xcode-select plutil codesign open ditto uname sysctl xcrun; do
    ln -s mock "$tmp/tools/$tool"
done
check_build() {
    export MACHINE="$1" TRANSLATED="$2" ARM="$3" SUPPORTED="$4"
    : > "$TRACE"
    bash "Build Mac Installer.command"
    [ -z "$(find dist -maxdepth 1 -name 'build.*' -print)" ]
    [ "$(cat "$TRACE")" = "$(printf '%s\nlint\nsign\nverify\nsmoke\narchive\nopened' "$SUPPORTED")" ]
}
check_build arm64 0 1 arm64
check_build x86_64 1 0 arm64
check_build x86_64 0 1 arm64
check_build x86_64 0 0 x86_64
export SUPPORTED=both
: > "$TRACE"
bash native/mac/package.sh --universal
[ "$(cat "$TRACE")" = "$(printf 'arm64\nx86_64\nlipo\nlint\nsign\nverify\nsmoke\narchive')" ]
echo "PASS Apple Silicon, Rosetta, hardware fallback, Intel and universal packaging, resources and startup sequence (mock tools)"
