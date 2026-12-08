# partrig

> 아래 제작 도구는 기존 제작 자료와 이전 기록을 설명합니다. 새 리그와 동작은 aixel에서 만듭니다.

부위 기반 픽셀 캐릭터(`docs/part-sprite-spec.md`)를 Aseprite로 만들고 고치는 도구입니다. AI는 MCP 서버로, 사람은 CLI로 같은 도구 37개를 씁니다. 외부 패키지는 쓰지 않습니다(Python 3.13 표준 라이브러리, numpy, Pillow, Aseprite CLI).

## 실행

모든 명령은 `tools/partrig`에서 돌리거나 `PYTHONPATH=tools/partrig`를 둡니다. `PARTRIG_ROOT`는 캐릭터 폴더들이 있는 곳입니다(예: `examples/part-lab`).

```sh
export PARTRIG_ROOT=examples/part-lab PYTHONPATH=tools/partrig PYTHONDONTWRITEBYTECODE=1

# CLI: 결과 JSON을 stdout에 씁니다. 종료 코드 0 성공, 1 도구 오류, 2 사용법 오류
python3 -m partrig rig_read '{"char": "mini"}'
python3 -m partrig part_move --json '{"char": "mini", "base_sha256": "…", "part": "head", "frames": ["walk:3"], "dx": 0, "dy": 1}'
python3 -m partrig list            # 도구 37개와 inputSchema

# MCP stdio 서버
python3 -m partrig.mcp             # 또는 python3 tools/partrig/server.py
```

Claude Code 설정은 저장소 맨 위 `.mcp.json`에 있습니다. `python3 -m partrig.mcp`를 절대 경로 `PYTHONPATH`로 띄우므로 작업 폴더와 상관없이 돕니다. `PARTRIG_ROOT`는 `examples/part-lab`의 절대 경로입니다. `-m`으로 돌리면 패키지 `__init__.py`가 먼저 읽히므로 `PYTHONDONTWRITEBYTECODE=1`을 같이 둡니다. 사양 5-2의 `python3 tools/partrig/server.py` 꼴도 그대로 돕니다.

- `python3`는 numpy와 Pillow가 있는 것이어야 합니다. 이 기계에서는 pyenv의 3.13만 둘 다 있습니다. Homebrew·시스템 `python3`로 뜨면 서버가 시작하자마자 import 오류로 멈춥니다.

## 캐릭터 폴더

캐릭터 폴더는 `PARTRIG_ROOT/<char>/`(사양 5-1)이거나, 루트 바로 아래에서 `<char>.aseprite`를 가진 폴더 하나입니다. `mini`는 `examples/part-lab/art/`에 있습니다(`examples/sprite-lab/art/knight.aseprite`와 같은 배치). `build/`, `cand/`, `edits/`, `<char>.colors.json`이 모두 그 폴더에 생깁니다.

- **한 폴더에 캐릭터 하나.** `build/`, `cand/`, `edits/`의 경로에는 캐릭터 이름이 없습니다. 그래서 폴더에 다른 캐릭터의 `.aseprite`가 있으면, 그 폴더의 어느 캐릭터든 모든 도구가 `E_ARGS`로 거절합니다. 새 캐릭터는 `dir`을 빼고 `<root>/<char>/`에 만듭니다. `rig_new {dir: "art"}`는 `art/`에 캐릭터가 없을 때만 됩니다(`examples/part-lab`에서는 `mini`가 있어서 안 됩니다).
- 같은 이름이 두 폴더에 있으면 `E_ARGS`입니다. `<root>/<char>/`가 있으면 그것을 씁니다.
- `rig_new`의 `colors`가 그 폴더의 `<char>.colors.json` 자체이고 내용이 같으면 파일을 다시 쓰지 않습니다. `rig_new`가 실패하면 원래 바이트로 되돌립니다.

## 캐릭터를 처음 만드는 순서

1. `rig_new`: 캔버스, 땅선, 색 규칙(`colors` 객체, 또는 `PARTRIG_ROOT` 안의 `.colors.json`·`.gpl` 경로), 부위 목록, 태그(프레임 수, ms), 그룹, 규칙을 줍니다. 원본이 바로 생기고 기록 첫 줄이 `new`입니다.
2. `variant_new {rows, ref, anchors}`: 부위마다 모양을 글자 줄로 그립니다. 먼 쪽 팔다리는 `from: "<가까운 부위>.<모양>"`으로 복사하고 `palette_remap`으로 어둡게 합니다. 다른 부위에서 복사할 때는 타일 크기가 같아야 하고, 그 부위가 못 쓰는 색이 있으면 `E_BAD_SYMBOL`입니다.
3. `part_place`: 뿌리 부위는 `at: [x, y]`, 나머지는 `at: "anchor"`로 놓습니다. 이어서 `variant_swap`, `part_move`, `part_order`, `frame_add`로 동작을 맞춥니다.
4. `accept`: 검사(R·A·B)에 FAIL이 없으면 후보 줄의 마지막을 원본으로 만듭니다.
5. `palette_reorder {dry_run: true}`로 먼저 봅니다. 이미 `colors.json` 순서면(`old_to_new`가 그대로, `dropped` 빈 목록) 부르지 않습니다. 불러도 오류는 없지만 아무것도 안 바뀐 후보가 생깁니다.
6. `export {what: ["assets", …]}`: 게임용 가로 줄 `PARTRIG_ROOT/assets/characters/<char>/<tag>.png`를 원본에서만 씁니다(후보면 `E_ARGS`). 앱의 에셋 탭과 Sprite Lab이 쓰는 배치입니다.

편집 도구는 모두 `base_sha256`(직전 결과의 `sha256`)을 받고, 후보 `cand/c000N/`만 바꿉니다. 원본은 `accept`로만 바뀝니다.

`examples/part-lab/art/build_mini.py`가 이 순서를 CLI로만 돌리는 예입니다. `art/parts`와 `art/motions`를 읽고, 모양과 배치를 다시 읽어 데이터와 같은지 확인합니다.

## 데이터 폴더로 빨리 만들기 (`preview_data`, `rig_build`)

모양과 배치를 `parts/`, `motions/` 파일에서 고치는 동안에는 위 순서 대신 이 둘을 씁니다. 폴더 꼴은 `examples/part-lab/art`(`parts/parts.json`, `parts/<부위>.<모양>.json`, `motions/<태그>.json`)와 같습니다. `from`+`remap` 모양은 `build_mini.py`처럼 원래 모양을 복사한 뒤 색을 바꿉니다. `mini` 기준 `build_mini.py` 49초가 `rig_build` 1초, `preview_data` 0.5초입니다.

- `preview_data {dir, tags?, scale?: [1, 4], bg?: ["light", "dark"], phase?: "accept", out?}`: Aseprite 없이 데이터에서 바로 그리고 검사합니다. `<dir>/build/preview/`(또는 `out`)에 태그별 줄 `<tag>-<n>x-<bg>.png`, 한 장 모음 `contact-<n>x-<bg>.png`, `frames/<tag>-<i>.png`, `rig.json`을 씁니다. `bg`에는 `green`(#5a8a3a)도 됩니다. 결과는 `{char, heights, checks: {fail, warn, findings}, problems: [{file, check, level, msg}], paths, ms}`입니다. MCP 결과에는 가장 큰 배율 contact 그림이 붙습니다.
- `rig_build {char, dir, export?: false}`: 데이터로 `<dir>/<char>.aseprite`를 만듭니다. Aseprite는 `rig_new` 한 번, `apply_ops` 한 번(타일·셀·시간 전부), 덤프 한 번입니다. 덤프한 `rig.json`이 데이터로 만든 것과 다르면 파일을 지우고 `E_VERIFY`(`details.diffs`)입니다. 기록에 `new`와 `build`(데이터 파일 sha256) 두 줄을 남기고, 검사를 `accept` 기준으로 돌립니다. `export: true`면 `build_mini.py` 6단계처럼 게임용 줄, 시트, gif, 검토 그림도 씁니다.
- 파일이 있으면 `E_EXISTS`입니다. 다시 만들려면 `<char>.aseprite`를 지웁니다. `cand/`에 후보가 남아 있으면 `cand_reset`도 합니다.
- 데이터에 문제가 있으면 둘 다 아무것도 쓰지 않고 첫 문제의 코드로 실패합니다. `details.problems`에 문제 전부가 `{file, code, msg, at?}`로 들어갑니다(못 쓰는 글자, 줄 수·길이, 모션이 부른 없는 모양, 공식과 다른 `pos`, `from`+`remap` 결과와 다른 `rows`). 크기 예산(R5)처럼 검사가 찾는 것은 `preview_data`의 `problems`에 그 모양 파일 이름으로 나옵니다.
- 모션의 `pos`는 적어 두면 공식(`부모 pos + 부모 anchor − ref + offset`, 뿌리는 `at`)과 같아야 합니다. `z`도 받습니다. 태그는 `forward`, `repeat` 0만 됩니다.
- 만든 뒤 편집 도구로 고치면 데이터와 원본이 갈라집니다. 다시 `rig_build`할 거면 고친 것을 데이터에도 적습니다.

## 애니메이션 작업본 (`anim_*`, 2026-11-18)

애니메이션 요청의 `draft.aseprite`(프레임마다 그림 한 장, 부위 리그가 아님)를 보고 고치는 도구 8개입니다. 앱이 애니메이션 실행에 partrig를 붙일 때 `PARTRIG_ROOT`를 그 요청 폴더로 두므로 `file`은 `"draft.aseprite"`이고, 실행한 Claude Code는 이 8개만 부를 수 있습니다(`app/src/main/assets/animation.ts`).

- 읽기: `anim_read`(캔버스·프레임별 ms·레이어·팔레트·`sha256`, 기준 그림 옆의 전 프레임 그림), `anim_render`(배율·배경·앞 프레임 겹쳐 보기), `anim_pixels`(사각형 최대 64×64의 색을 글자 줄과 범례로).
- 편집: `anim_patch`(모든 `before`가 맞고 `after`가 팔레트 색이나 투명 `.`일 때만), `anim_copy`(다른 프레임이나 `"reference"`에서 사각형 복사), `anim_shift`, `anim_timing`, `anim_undo`.
- 편집은 모두 `base_sha256`을 받고, 한 번의 Aseprite 실행(`lua/anim_ops.lua`)으로 전부 바꾸거나 하나도 안 바꿉니다. 바꾸기 전 파일은 `.partrig-anim/history/`에 남고 `anim_undo`가 마지막 것을 되돌립니다. 결과에는 바뀐 프레임의 전(위)·후(아래) 그림이 붙고, 기록은 `.partrig-anim/log.jsonl`에 남습니다.
- 레이어를 안 주면 이름이 `fx.`로 시작하지 않는 이미지 레이어 하나를 고칩니다. 둘 이상이면 `E_ARGS`입니다. RGB 스프라이트만 받습니다.

## 파일

| 경로 | 내용 |
|---|---|
| `partrig/tools.py` | 도구 29개, 후보 흐름(5-5), `accept`와 기록(5-6), `rig_new`, `preview_data`, `rig_build` |
| `partrig/data.py` | 데이터 폴더 → `dump_rig.lua`와 같은 꼴의 덤프와 `apply_ops` 연산 |
| `partrig/plan.py` | 편집 도구 → Lua 연산 목록, 바뀌어도 되는 프레임, 다시 읽어 확인 |
| `partrig/rig_build.py` | Lua 덤프 → `rig.json`(4-2) |
| `partrig/schema.py` | 도구 inputSchema와 인자 검사 |
| `partrig/store.py` | `PARTRIG_ROOT` 범위 확인, 잠금, `log.jsonl`, `chain.json` |
| `partrig/aseprite.py` | Aseprite 실행(30초 제한, stderr 꼬리, 한 번 재시도) |
| `partrig/imaging.py` | 프레임 PNG, RGBA 비교, `compare.png`, 검토 그림 |
| `partrig/bridge.py` | 검사 패키지(`checks`, `colour`)로 가는 유일한 길 |
| `partrig/mcp.py`, `partrig/__main__.py`, `server.py` | MCP 서버, CLI |
| `lua/dump_rig.lua`, `lua/apply_ops.lua`, `lua/rig_new.lua`, `lua/lib.lua` | Aseprite 안에서 도는 부분 |
| `tests/test_core_*.py` | 실제 Aseprite로 도는 시험(`test_core_data.py`는 `mini` 데이터 복사본으로 두 데이터 도구) |

## 시험

```sh
cd tools/partrig && PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests -p 'test_core*.py'
```

검사 패키지 시험까지 모두 돌리려면 `-p 'test_*.py'`(기본값)로 둡니다. 시험은 작은 캐릭터(`tests/fixtures/core/tiny.json`)를 임시 `PARTRIG_ROOT`에 만들어 씁니다. `tests/test_core_review.py`는 독립 검토가 찾은 경우(도구 밖에서 바뀐 후보, 경로가 든 태그 이름, 한 폴더의 두 캐릭터, 안 쓰는 근접 색)를 다시 돌립니다. 검사 패키지와 따로 돌도록 `PARTRIG_CHECKS=off`를 켭니다. 이때 편집 결과에는 `W_CHECKS_UNAVAILABLE`이 붙고, `accept`는 `E_CHECKS_UNAVAILABLE`로 거절합니다(시험은 검사 결과를 바꿔 끼워 `accept`를 돕니다). `RealChecks` 시험 하나만 실제 검사 패키지를 부릅니다.

## 사양과 다른 점

- 파일 배치: 사양 5-1의 `partrig.py`·`server.py` 대신 패키지 `partrig/`로 나눴습니다. `server.py`는 사양의 `.mcp.json`이 그대로 돌도록 남겼습니다. CLI는 `python3 -m partrig <도구> '<JSON>'`이고 `--json`도 받습니다.
- Lua: 사양의 `place.lua`, `tiles.lua`, `frames.lua`, `palette.lua`를 `apply_ops.lua` 하나로 합쳤습니다. 모든 편집이 같은 "확인 후 적용, 끝에 한 번 저장" 길을 탑니다. 내보내기는 Lua 없이 CLI 옵션(`--split-tags`, `--sheet`, `--layer`)으로 합니다.
- 캐릭터 폴더: 사양 5-1은 `PARTRIG_ROOT/<char>/`만 둡니다. 위 "캐릭터 폴더"처럼 `art/` 같은 폴더도 받고, `rig_new`에 `dir`을 더했습니다(이름 규칙과 같은 폴더 이름 하나, 경로는 아님).
- 추가: `export`의 `what`에 `"parts"`(태그별·부위별 가로 줄)와 `"assets"`(게임용 줄)를 더했습니다. `variant_new`의 `from`은 `"<부위>.<모양>"`도 받습니다(사양 10절 3단계 "먼 쪽 팔다리는 가까운 쪽에서 `from`"). `rig_new`의 `colors`는 `.gpl` 경로도 받습니다. `.gpl` 항목 이름은 `outline`, `<램프>.<단계>`이고, 부위가 쓸 램프는 `PartDecl.ramps`로 줍니다.
- `part_move`, `part_place`, `variant_swap`은 셀 값(모양, 위치, zIndex)이 하나도 안 바뀔 때만 `E_NO_EFFECT`입니다. 셀은 바뀌었는데 보이는 픽셀이 0개면 사양(5-5 표)과 달리 `W_NO_VISIBLE_CHANGE` 경고만 붙이고 후보를 만듭니다. v1 `mini`의 먼 쪽 팔처럼 늘 가려진 부위도 놓고 모양을 바꿀 수 있어야 해서입니다.
- 추가 오류 코드: `E_CHECKS_UNAVAILABLE`(검사 패키지가 없거나 꺼짐). 경고 `W_CHECKS_UNAVAILABLE`, `W_BUILD_FAILED`.
- Aseprite가 가끔 멈춥니다(다른 Aseprite와 동시에 돌 때 80번에 1번 정도). 그래서 10초 뒤 한 번 다시 돌립니다. 합쳐서 30초를 넘으면 `E_ASEPRITE`입니다. `apply_ops.lua`는 입력 파일 위에 저장하지 않고 따로 쓴 뒤 바꿔 넣으므로 다시 돌려도 안전합니다.
- 아직 없는 것: `region_set`·`region_clear`와 `hooks/region_guard.py`(5-8, 11절 결정 전). 10절 시험용 `tests/seed_defects.lua`, `tests/simulate_gui_edit.lua`는 있습니다. `seed_defects.lua`의 색과 다리 모양 이름은 v2 `mini` 기준입니다(스크립트 맨 위 `C` 표).
