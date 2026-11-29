#!/usr/bin/env bash
set -euo pipefail

tools_dir="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$tools_dir/../../../.." && pwd)"
godot="${GODOT:-/Applications/Godot_mono.app/Contents/MacOS/Godot}"
project="$(mktemp -d /tmp/workbench-d2-wall.XXXXXX)"
echo "Wall room project and captures: $project"
if [[ "${1:-}" == "--b8" ]]; then
  PYTHONPATH="$repo/tools/make${PYTHONPATH:+:$PYTHONPATH}" python3 "$tools_dir/wall_fixture.py" "$project" --b8
else
  python3 "$tools_dir/wall_fixture.py" "$project"
fi
mkdir -p "$project/addons/workbench_play"
cp "$repo/godot/addons/workbench_play/map.gd" "$project/addons/workbench_play/"
cp /etc/ssl/cert.pem "$project/d2-ca.pem"
printf '[network]\ntls/certificate_bundle_override="res://d2-ca.pem"\n' > "$project/override.cfg"

if [[ "${1:-}" == "--play" ]]; then
  exec "$godot" --audio-driver Dummy --path "$project" --script "$tools_dir/wall_check.gd"
fi

godot_flags=(--audio-driver Dummy --quit-after 900)
mode="$project"
if [[ "${1:-}" == "--layout" || "${1:-}" == "--b8" ]]; then
  godot_flags+=(--headless)
  mode="--layout"
fi

"$godot" "${godot_flags[@]}" --path "$project" --script "$tools_dir/wall_check.gd" -- "$mode" 2>&1 | tee "$project/capture.log"
if rg -q '^((SCRIPT )?ERROR:)' "$project/capture.log"; then
  exit 1
fi
rg -q '^wall room: 0 failures$' "$project/capture.log"
