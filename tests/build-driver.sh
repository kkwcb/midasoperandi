#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .qa
clang -fobjc-arc -Wno-deprecated-declarations -c tests/WebView.m -o .qa/WebView.o
swiftc -import-objc-header tests/WebView.h tests/WebDriver.swift mac/Bridge.swift mac/Audio.swift .qa/WebView.o \
    -framework WebKit -framework JavaScriptCore -framework AppKit -o .qa/web-driver
