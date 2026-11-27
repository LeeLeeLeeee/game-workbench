#!/usr/bin/env bash
set -euo pipefail

tools_dir="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$tools_dir/../../../.." && pwd)"
games="${1:-$HOME/agent-lab/games}"
godot="${2:-/Applications/Godot_mono.app/Contents/MacOS/Godot}"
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

for game in ink-archive ember-miner; do
  rsync -a --exclude .git "$games/$game/" "$copies/$game/"
  cp /etc/ssl/cert.pem "$copies/$game/d2-ca.pem"
  printf '\n[network]\ntls/certificate_bundle_override="res://d2-ca.pem"\n' >> "$copies/$game/override.cfg"
  run_godot "$game" legacy_ground.gd "$game-ground.log" "$game" "$copies/$game-old.png"
done
run_godot ember-miner door_reference.gd door-reference.log "$copies"
python3 "$tools_dir/migrate_rooms.py" "$copies"

for game in ink-archive ember-miner; do
  mkdir -p "$copies/$game/addons/workbench_play"
  cp "$repo/godot/addons/workbench_play/map.gd" "$copies/$game/addons/workbench_play/"
  run_godot "$game" room_check.gd "$game-parity.log" "$game" "$copies/$game-old.png" "$copies"
  rg -q "^$game: 0 parity failures$" "$copies/$game-parity.log"
done
