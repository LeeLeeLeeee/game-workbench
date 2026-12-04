#!/bin/zsh
# Usage: tools/make/gen.sh <char_dir> [<step>/]<name> [reference.png ...] [--mask mask.png]      e.g. gen.sh art/make/goblin_sword design-v1
# Calls Codex built-in image_gen once in <char_dir>/<step>/ (default 01-design) with <name>.prompt.txt and
# tileset or wall references, prop-ref.png, skeleton-ref.png or (maps) the verified layout-ref.png and terrain-ref.png if present, then any other references,
# For a character with a saved sketch, attaches the skeleton and sketch first, then one earlier candidate if supplied,
# then the selection mask if supplied, then style-ref.png last if present (spec styleRef: a same-game style reference), and records the request next to the
# PNG as <name>.json (items and materials have no kind reference, so their references may be empty).
# The background follows spec.json's kind: materials are opaque edge to edge, maps and tilesets follow the prompt,
# characters, items and props are transparent.
# (docs/asset-rules.md §1-2). Without <name>.prompt.txt, the text block of requests/01-design.md becomes it, verbatim.
# Another step (06-parts/draw, 2026-11-23: a part's hidden cells drawn by the image model) attaches only the pictures
# given, the first being the one to edit, on a transparent background; its <name>.prompt.txt must exist.
# Main session only: from a subagent the permission classifier blocks it (CLAUDE.md).
set -u
char_dir=${1:A}; name=$2; shift 2
step=01-design
if [[ $name == */* ]]; then step=${name%/*}; name=${name##*/}; fi
out=$char_dir/$step
mask=""
positional=()
while (( $# )); do
  if [[ $1 == --mask ]]; then
    if [[ $step != 01-design || -n $mask || $# -lt 2 || $2 == --* ]]; then
      echo "gen.sh: 01 디자인에서 --mask <PNG 경로>를 한 번만 씁니다." >&2
      exit 1
    fi
    mask=${2:A}
    if [[ ! -f $mask || ! -r $mask ]]; then
      echo "표시 마스크를 읽을 수 없습니다. $mask" >&2
      exit 1
    fi
    shift 2
  else
    positional+=("$1")
    shift
  fi
done
set -- "${positional[@]}"
refs=()
if [[ $step == 01-design ]]; then
  pinned=$(python3 "${0:A:h}/status.py" markup-ref "$char_dir" --paths) || exit 1
  if [[ -n $pinned ]]; then
    pinned_paths=("${(@f)pinned}")
    if [[ $# != 1 || ${1:A} != "${pinned_paths[1]}" || $mask != "${pinned_paths[2]}" || ! -s "$out/$name.prompt.txt" ]]; then
      echo "status.py markup-ref가 확인한 원본·마스크와 표시 지시를 담은 프롬프트를 함께 쓰세요." >&2
      exit 1
    fi
  elif [[ -n $mask && $# != 1 ]]; then
    echo "표시한 원본 후보 한 장을 마스크와 같이 붙이세요." >&2
    exit 1
  fi
fi
kind=$(python3 -c 'import json, sys; print(json.load(open(sys.argv[1], encoding="utf-8")).get("kind", "character"))' "$char_dir/spec.json" 2>/dev/null) || kind=character
sketch=""
if [[ $step == 01-design && $kind == character ]]; then
  sketch=$(python3 "${0:A:h}/status.py" sketch-ref "$char_dir") || exit 1
fi
background="request a transparent background"
edit=""
if [[ $step != 01-design ]]; then
  if [[ $step != 06-poses/sources && $step != 07-directions/sources ]]; then
    edit=" The first reference image is the picture to edit; the others are for reference."
  fi
  if [[ ! -f $out/$name.prompt.txt ]]; then echo "gen.sh: $out/$name.prompt.txt가 없습니다" >&2; exit 1; fi
elif [[ $kind == material ]]; then
  background="request an opaque picture: the pattern fills the whole image edge to edge, with no transparent or empty margin"
elif [[ $kind == map ]]; then
  background="follow the prompt's map footprint and opacity rules"
  layout=$(python3 "${0:A:h}/status.py" room-doodle-ref "$char_dir") || exit 1
  if [[ -n $layout ]]; then refs+=("$layout"); fi
  if [[ -f "$char_dir/terrain-ref.png" ]]; then refs+=("$char_dir/terrain-ref.png"); fi
fi
if [[ $step != 01-design ]]; then
  :   # only the pictures given below
elif [[ -f "$char_dir/tileset-ref.png" ]]; then
  refs+=("$char_dir/tileset-ref.png")
  for r in upper-ref.png lower-ref.png; do
    if [[ -f "$char_dir/$r" ]]; then refs+=("$char_dir/$r"); fi
  done
  background="follow the prompt's tile footprint and opacity rules"
elif [[ $kind == wall ]]; then
  refs+=("$char_dir/wall-ref.png" "$char_dir/wall-ref-room.png")
  background="follow the prompt's wall silhouettes and background rules"
elif [[ -f "$char_dir/prop-ref.png" ]]; then
  refs+=("$char_dir/prop-ref.png")
elif [[ -f "$char_dir/skeleton-ref.png" ]]; then
  refs+=("$char_dir/skeleton-ref.png")
fi
if [[ -n $sketch ]]; then
  skeleton=$char_dir/skeleton-ref.png
  if [[ ! -f $skeleton ]]; then
    echo "뼈대 그림이 없습니다. 앱에서 요청을 다시 저장하세요." >&2
    exit 1
  fi
  skeleton=${skeleton:A}
  style=$char_dir/style-ref.png
  style=${style:A}
  refs=("$skeleton" "$sketch")
  candidate=""
  for r in "$@"; do
    r=${r:A}
    if [[ $r == "$skeleton" || $r == "$sketch" || $r == "$style" || $r == "$candidate" ]]; then continue; fi
    if [[ -n $candidate ]]; then
      echo "파생할 원본 후보는 한 장만 붙이세요." >&2
      exit 1
    fi
    candidate=$r
  done
  if [[ -n $candidate ]]; then refs+=("$candidate"); fi
  if [[ -n $mask ]]; then refs+=("$mask"); fi
  if [[ -f $style && $style != "$skeleton" && $style != "$sketch" ]]; then refs+=("$style"); fi
elif [[ $step == 01-design && $kind == map ]]; then
  style=$char_dir/style-ref.png
  style=${style:A}
  for r in "$@"; do
    r=${r:A}
    if [[ $r != "$style" && ${refs[(Ie)$r]} -eq 0 ]]; then refs+=("$r"); fi
  done
  if [[ -n $mask ]]; then refs+=("$mask"); fi
  if [[ -f $style ]]; then refs+=("$style"); fi
else
  for r in "$@"; do refs+=("${r:A}"); done
  if [[ -n $mask ]]; then refs+=("$mask"); fi
  if [[ $step == 01-design && $kind != wall && -f "$char_dir/style-ref.png" && ${refs[(Ie)$char_dir/style-ref.png]} -eq 0 ]]; then refs+=("$char_dir/style-ref.png"); fi
fi
if [[ $step == 01-design ]]; then
  for r in "$@"; do
    if [[ ! -f $r ]]; then
      echo "참조 그림 파일이 없습니다. 경로를 확인하세요. $r" >&2
      exit 1
    fi
  done
fi
mkdir -p "$out"
cd "$out" || exit 1
if [[ ! -f $name.prompt.txt ]]; then
  awk '/^```text$/ {f = 1; next} /^```$/ {f = 0} f' "$char_dir/requests/01-design.md" > "$name.prompt.txt"
fi
iargs=()
for r in "${refs[@]}"; do iargs+=(-i "$r"); done
start=$(date +%s)
codex exec --skip-git-repo-check -s workspace-write -C "$PWD" "${iargs[@]}" -- \
  "Use your built-in image generation tool (image_gen) exactly once, with the prompt in the file $name.prompt.txt in the current directory (pass its full text verbatim as the image prompt; attach the provided reference image(s) as references; $background).$edit Then copy the generated PNG into the current directory as $name.png. Do nothing else: do not draw or edit images with code, do not create other files." \
  < /dev/null > "$name.codex.log" 2>&1
code=$?
secs=$(( $(date +%s) - start ))
echo "$name exit=$code seconds=$secs png=$( [ -f $name.png ] && echo yes || echo NO )"
[[ $code -eq 0 ]] || exit "$code"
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
[[ -f $name.png ]]
