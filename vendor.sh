#!/bin/sh
# Copies the PDF libraries into the extension. Run after changing their versions.
set -e
cd "$(dirname "$0")"
src=node_modules/pdfjs-dist
out=extension/vendor
rm -rf "$out"
mkdir -p "$out/images"
cp $src/legacy/build/pdf.min.mjs $src/legacy/build/pdf.worker.min.mjs $src/legacy/web/pdf_viewer.mjs $src/legacy/web/pdf_viewer.css $src/LICENSE "$out"
cp $src/legacy/web/images/loading-icon.gif $src/legacy/web/images/annotation-* "$out/images"
cp -R $src/cmaps $src/standard_fonts $src/wasm $src/iccs "$out"
cp node_modules/pdf-lib/dist/pdf-lib.min.js "$out"
cp node_modules/pdf-lib/LICENSE.md "$out/LICENSE-pdf-lib.md"
