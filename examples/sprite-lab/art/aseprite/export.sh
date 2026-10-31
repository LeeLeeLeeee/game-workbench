#!/bin/sh
# Exports the three workbench strips from art/knight.aseprite (the source of truth for hand edits):
#   assets/characters/knight/{idle,walk,attack}.png, one horizontal row per tag, no padding, no trim.
#
#   sh art/aseprite/export.sh        (any cwd; ASEPRITE=/path/to/aseprite overrides the CLI)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
GAME=$(cd "$HERE/../.." && pwd)
ASEPRITE=${ASEPRITE:-aseprite}
SRC="$GAME/art/knight.aseprite"
OUT="$GAME/assets/characters/knight"

[ -f "$SRC" ] || { echo "missing $SRC (build it once with: python3 art/pipeline.py)" >&2; exit 1; }
mkdir -p "$OUT"
for tag in idle walk attack; do
  "$ASEPRITE" -b --tag "$tag" "$SRC" --sheet "$OUT/$tag.png" --sheet-type horizontal \
    --border-padding 0 --shape-padding 0 --inner-padding 0 >/dev/null   # stdout = sheet JSON
  echo "exported $OUT/$tag.png"
done
