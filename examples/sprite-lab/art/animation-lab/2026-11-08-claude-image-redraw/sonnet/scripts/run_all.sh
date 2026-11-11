#!/bin/bash
# Reproduce every deliverable from the three read-only source PNGs.   bash scripts/run_all.sh
# Order = processing order: crop -> analysis -> grid -> palette -> placement -> REPRESENTATIVE (attack pose 2) built and
# compared first -> the three motions through Aseprite -> review/audit images and numbers -> process.json.
set -euo pipefail
export PYTHONDONTWRITEBYTECODE=1
OUT="/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-claude-image-redraw/sonnet"
PY="/tmp/game-workbench-make-venv/bin/python"
cd "$OUT"
if [ -f commands.log ]; then cat commands.log >> commands-development.log; rm commands.log; fi   # fresh log for the clean run
step() { echo "== $*"; "$PY" -I "$@"; }
step scripts/01_crop.py
step scripts/01b_pitch_scan.py
step scripts/02_grid.py
step scripts/03_palette.py
step scripts/04_place.py
step scripts/05_representative_build.py
step scripts/07_representative.py
step scripts/asepipe.py attack idle walk
step scripts/08_review_images.py
step scripts/09_discrepancy.py
step scripts/10_feature_inventory.py
step scripts/11_claw_audit.py
step scripts/12_holes.py
step scripts/13_color_compare.py
step scripts/15_patch_selftest.py
step scripts/16_sequence_stats.py
step scripts/17_v1_vs_v2.py
step scripts/14_process_json.py
rm -rf scripts/__pycache__
echo "== run_all done"
