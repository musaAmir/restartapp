#!/bin/bash
# Packs the workflow into "Restart App.alfredworkflow". Open that file to install it.
set -euo pipefail
cd "$(dirname "$0")"
file="Restart App.alfredworkflow"
rm -f "$file"
zip -q -X "$file" info.plist icon.png restart-app.js
echo "Made $file"
