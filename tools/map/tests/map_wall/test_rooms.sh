#!/usr/bin/env bash
set -euo pipefail

tools_dir="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$tools_dir/../../../.." && pwd)"
games="$repo/app/tests/fixtures/registration-game"
godot="${1:-/Applications/Godot_mono.app/Contents/MacOS/Godot}"
copies="$(mktemp -d /tmp/workbench-d2-rooms.XXXXXX)"
echo "Room copies: $copies"

run_godot() {
  local game="$1" script="$2" log="$3"
  shift 3
  "$godot" --headless --quit-after 120 --path "$copies/$game" --script "$tools_dir/$script" -- "$@" 2>&1 | tee "$copies/$log"
  if rg -q '^((SCRIPT )?ERROR:)' "$copies/$log"; then
    return 1
  fi
}

for game in quarter side; do
  rsync -a --exclude .git --exclude .godot "$games/$game/" "$copies/$game/"
  cp -R "$tools_dir/legacy_rooms" "$copies/$game/scripts"
  cp /etc/ssl/cert.pem "$copies/$game/d2-ca.pem"
  printf '\n[network]\ntls/certificate_bundle_override="res://d2-ca.pem"\n' >> "$copies/$game/override.cfg"
  "$godot" --headless --path "$copies/$game" --import > "$copies/$game-import.log" 2>&1
  run_godot "$game" legacy_ground.gd "$game-ground.log" "$game" "$copies/$game-old.png"
done
run_godot side door_reference.gd door-reference.log "$copies"
python3 "$tools_dir/migrate_rooms.py" "$copies"

validation_failed=0
PYTHONPATH="$repo/tools/map" python3 - "$copies" <<'PY' || validation_failed=1
import json
import sys
from pathlib import Path

from map_geometry import valid_layout

root = Path(sys.argv[1])
valid = True
for game, room in (("quarter", "hall_room"), ("side", "cliff_room")):
    original = json.loads((root / game / "d2-legacy/map.json").read_text())
    path = root / game / "assets/characters" / room / "map.json"
    layout = json.loads(path.read_text())
    settings = {**original, "props": [prop["name"] for prop in original["props"]]}
    ids = {terrain["id"] for terrain in original["terrains"]}
    if layout.get("version") != 2 or not valid_layout(settings, layout, ids):
        print(f"{game}: valid_layout rejected {path}", file=sys.stderr)
        valid = False
    else:
        print(f"{game}: valid_layout accepted map v2")
sys.exit(0 if valid else 1)
PY

"$repo/app/node_modules/.bin/tsc" --target ES2023 --module commonjs --strict --resolveJsonModule --esModuleInterop --skipLibCheck \
  --types node --typeRoots "$repo/app/node_modules/@types" --outDir "$copies/ts" "$repo/app/src/shared/maker/map.ts"
node - "$copies" <<'JS' || validation_failed=1
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const root = process.argv[2]
const { readMapOutput } = require(join(root, 'ts/maker/map.js'))
const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
for (const [game, room] of [['quarter', 'hall_room'], ['side', 'cliff_room']]) {
  const original = read(join(root, game, 'd2-legacy/map.json'))
  const path = join(root, game, 'assets/characters', room, 'map.json')
  const settings = { ...original, props: original.props.map((prop) => prop.name) }
  if (readMapOutput(read(path), settings)?.version !== 2) {
    console.error(`${game}: readMapOutput rejected ${path}`)
    process.exitCode = 1
  } else {
    console.log(`${game}: readMapOutput accepted map v2`)
  }
}
JS
if (( validation_failed != 0 )); then
  exit 1
fi

for game in quarter side; do
  mkdir -p "$copies/$game/addons/workbench_play"
  cp "$repo/godot/addons/workbench_play/map.gd" "$copies/$game/addons/workbench_play/"
  run_godot "$game" room_check.gd "$game-parity.log" "$game" "$copies/$game-old.png" "$copies"
  rg -q "^$game: 0 parity failures$" "$copies/$game-parity.log"
done
