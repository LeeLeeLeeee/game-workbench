#!/bin/sh
# Exports one strip per part layer and tag from art/knight.aseprite:
#   assets/characters/knight/parts/<slot>.<variant>/<tag>.png, same frame size and count as the composite
#   strips from export.sh (full frames, no padding, no trim; a frame where the part is absent is transparent).
# Only layers named <slot>.<variant> are exported, hidden ones too: a variant kept hidden in the .aseprite
# stays out of the composite but still gets its strips.
#
#   sh art/aseprite/export-parts.sh        (any cwd; ASEPRITE=/path/to/aseprite overrides the CLI)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
GAME=$(cd "$HERE/../.." && pwd)
ASEPRITE=${ASEPRITE:-aseprite}
SRC="$GAME/art/knight.aseprite"
OUT="$GAME/assets/characters/knight/parts"

[ -f "$SRC" ] || { echo "missing $SRC" >&2; exit 1; }
LAYERS=$("$ASEPRITE" -b --list-layers --all-layers "$SRC" | grep -E '^[a-z0-9_]+\.[a-z0-9_]+$' || true)
[ -n "$LAYERS" ] || { echo "no <slot>.<variant> layers in $SRC (run art/aseprite/split_parts.lua first)" >&2; exit 1; }
TAGS=$("$ASEPRITE" -b --list-tags "$SRC")
for layer in $LAYERS; do
  mkdir -p "$OUT/$layer"
  for tag in $TAGS; do
    "$ASEPRITE" -b --layer "$layer" --tag "$tag" "$SRC" --sheet "$OUT/$layer/$tag.png" --sheet-type horizontal \
      --border-padding 0 --shape-padding 0 --inner-padding 0 >/dev/null   # stdout = sheet JSON
    echo "exported $OUT/$layer/$tag.png"
  done
done
