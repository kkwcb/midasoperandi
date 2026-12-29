#!/bin/bash
# Package the Vite output and local agent process. Requires macOS and Swift.
set -euo pipefail
cd "$(dirname "$0")"
if [[ ! -f dist/index.html || ! -f server/bridge.mjs ]]; then
    echo "Missing frontend or backend files. Run npm run mac from a complete checkout." >&2
    exit 1
fi
sounds=(music.m4a chat.wav permission.wav complete.wav radio.wav grab.wav fall.wav baritone.wav splash.wav)
for sound in "${sounds[@]}"; do
    if [[ ! -s "dist/audio/$sound" ]]; then
        echo "Missing dist/audio/$sound. Run npm run mac from a complete checkout." >&2
        exit 1
    fi
done

stage=$(mktemp -d ./.mac-build.XXXXXXXX)
trap 'rm -rf "$stage"' EXIT
product="Midas Operandi"
app="$stage/$product.app"
contents="$app/Contents"
resources="$contents/Resources"
mkdir -p "$contents/MacOS" "$resources/server"
cp mac/Info.plist "$contents/"
if [[ -f mac/Subrosa.icns ]]; then
    cp mac/Subrosa.icns "$resources/"
    plutil -insert CFBundleIconFile -string Subrosa.icns "$contents/Info.plist"
fi
# The globe is inlined and the game uses real-time geometry. Leave the
# historical illustrated room artwork out of the signed application.
mkdir -p "$resources/dist"
cp dist/index.html dist/agents.png dist/eye.png dist/*-LICENSE.txt "$resources/dist/"
mkdir -p "$resources/dist/audio"
for sound in "${sounds[@]}"; do cp "dist/audio/$sound" "$resources/dist/audio/"; done
cp server/*.mjs "$resources/server/"
swiftc -O -target "$(uname -m)-apple-macosx13.0" mac/App.swift mac/Bridge.swift mac/Audio.swift -o "$contents/MacOS/$product"
codesign --force --sign - "$app"
codesign --verify --strict "$app"

# Only replace our own previous build after the new one passes verification.
if [[ -e "$product.app" ]]; then
    if [[ "$(plutil -extract CFBundleIdentifier raw "$product.app/Contents/Info.plist")" != local.subrosa.desktop ]]; then
        echo "Can't replace an unrelated $product.app." >&2
        exit 1
    fi
    mv "$product.app" "$stage/previous.app"
fi
mv "$app" .
echo "Built $PWD/$product.app"
