#!/usr/bin/env bash
# Build dist/scene-buttons.zip, with the module at the top level of the zip.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p dist
rm -f dist/scene-buttons.zip
zip -qr dist/scene-buttons.zip module.json LICENSE README.md scripts styles templates lang
cp module.json dist/
unzip -l dist/scene-buttons.zip
