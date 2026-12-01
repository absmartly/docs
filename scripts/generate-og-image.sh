#!/usr/bin/env bash
# Generates static/img/og-default.png, the site-wide social preview image
# (themeConfig.image in docusaurus.config.js). One-off: re-run only when the
# design changes, then commit the PNG. Requires ImageMagick 7 (`magick`).
set -euo pipefail
cd "$(dirname "$0")/.."

BRAND="#F4665C"     # --ifm-color-primary (dark mode) / favicon colour
TEXT="#1c1e21"
FONT="static/fonts/PolySans-Bulky.woff"
OUT="static/img/og-default.png"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT

sed "s/#465bff/${BRAND}/" static/img/logo.svg > "$tmp/logo.svg"
magick -background none -density 300 "$tmp/logo.svg" -resize 480x "$tmp/logo.png"

magick -size 1200x630 xc:white \
  "$tmp/logo.png" -gravity center -geometry +0-90 -composite \
  -font "$FONT" -fill "$TEXT" -pointsize 76 -gravity center \
  -annotate +0+150 "ABsmartly Docs" \
  -strip -define png:compression-level=9 "$OUT"

magick identify "$OUT"
