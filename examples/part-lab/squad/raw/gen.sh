#!/bin/zsh
# Usage: gen.sh <asset-version> [reference.png ...]
# Calls Codex built-in image_gen once with <asset-version>.prompt.txt and records the request next to the raw PNG.
set -u
name=$1; shift
refs=("$@")
iargs=()
for r in "${refs[@]}"; do iargs+=(-i "$r"); done
start=$(date +%s)
codex exec --skip-git-repo-check -s workspace-write -C "$PWD" "${iargs[@]}" -- \
  "Use your built-in image generation tool (image_gen) exactly once, with the prompt in the file $name.prompt.txt in the current directory (pass its full text verbatim as the image prompt; attach the provided reference image(s) as references; request a transparent background). Then copy the generated PNG into the current directory as $name.png. Do nothing else: do not draw or edit images with code, do not create other files." \
  < /dev/null > "$name.codex.log" 2>&1
code=$?
secs=$(( $(date +%s) - start ))
src=$(grep -oE '/Users/[^ ]*/\.codex/generated_images/[^ ]*\.png' "$name.codex.log" | tail -1)
python3 - "$name" "$secs" "$src" "${refs[@]}" <<'PY'
import json, sys, pathlib
name, secs, src, *refs = sys.argv[1:]
asset, _, ver = name.rpartition('-v')
rec = {"asset": asset, "version": int(ver), "tool": "codex built-in image_gen",
       "prompt": pathlib.Path(f"{name}.prompt.txt").read_text(), "references": refs,
       "seconds": int(secs), "codexSource": src or None, "raw": f"{name}.png" if pathlib.Path(f"{name}.png").exists() else None}
pathlib.Path(f"{name}.json").write_text(json.dumps(rec, ensure_ascii=False, indent=2) + "\n")
PY
echo "$name exit=$code seconds=$secs png=$( [ -f $name.png ] && echo yes || echo NO )"
