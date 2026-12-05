# W39-1 방 편집의 지형 이름 (claude-a)

## 목표

방 편집에서 칸에 마우스를 올리거나 지형 목록을 보면 지금은 「색 7」처럼 색 번호가 나옵니다. 사용자가 지형마다 「물웅덩이」 같은 이름을 붙이면 그 이름이 `map.json`에 남고, 방 편집의 모든 곳(지형 목록, 칸 꼬리표, 칸 막대, 크기 바꾸기 창, 맵 배치 초안 화면)에서 보이게 합니다.

## 지금 코드

- 이름은 `app/src/shared/maker/map.ts:105`의 `mapTerrainName`이 정합니다. `id`가 `color:`로 시작하면 저장된 `name`을 무시하고 `색 ${index + 1}`을 돌려줍니다. 화면은 모두 이 함수를 씁니다(`RoomEditor.tsx`, `RoomResizeDialog.tsx`, `MapOutput.tsx`).
- 색 지형은 `tools/make/map.py:184` `palette_terrains`가 `{"id": "color:#..", "name": "색 N", "color"}`로 만듭니다.
- 방을 다시 만들 때 `tools/make/map.py:566–571`이 지형을 새로 만들고, 앞 `map.json`에서 `pass`와 `draw`만 옮겨 옵니다. 다른 칸은 사라집니다.
- 앱 저장은 `app/src/main/maker/roomEditor.ts:999–1011`이 `pass`와 `draw`만 세 갈래로 합칩니다. 다른 칸은 사라집니다.
- 검사: TS는 `map.ts:193` `readMapOutput`, 파이썬은 `tools/make/map_geometry.py:83`.
- 화면: 「지형」 도구 목록은 `RoomEditor.tsx:2021–2040`입니다. 「그리지 않음」 체크가 `remember()` 뒤 `edit({...current, terrains: ...})`로 저장하는 길을 그대로 따르면 되돌리기도 됩니다.

## 할 일

1. **저장 형식:** `MapTerrain`에 사용자가 붙인 이름 `label?: string`을 더합니다. 앞뒤 공백을 뺀 1–20자만 받습니다. 기존 `name`은 건드리지 않습니다(맵 만들기 단계가 쓰는 값이라서). `mapTerrainName`은 `label`이 있으면 그것을, 없으면 지금처럼 돌려줍니다. `readMapOutput`과 `map_geometry.py:83`에서 `label`이 있을 때만 형식을 검사합니다.
2. **보존:** `map.py:566–571`에서 `draw`처럼 `label`도 옮겨 옵니다. `roomEditor.ts:999–1011`의 합치기에 `label`을 더합니다(붙이기, 바꾸기, 지우기 모두). `map.json`을 다시 쓰는 다른 길(`map_terrain.py` 등)에서 `label`이 사라지지 않는지 확인합니다.
3. **화면:** 「지형」 도구에서 고른 지형의 이름을 고치는 칸 하나를 둡니다. 기본안은 지형 목록 아래에 늘 있는 한 줄 「고른 지형 이름」 입력입니다. 빈 칸의 안내 글(placeholder)로 지금 이름(「색 7」)을 보여 줍니다. Enter나 초점이 빠질 때 저장하고, Esc는 되돌리며, 비우고 저장하면 `label`을 지웁니다. 더 나은 자리가 있으면 바꿔도 되지만 아래 화면 규칙은 지킵니다.
4. **문서:** `docs/character-maker-architecture.md`에서 `map.json`의 `terrains`를 설명하는 곳에 `label` 한 줄을 더합니다.

## 화면 규칙

- 상태는 글로 보입니다. 테두리, 줄무늬, 색 띠로 보이지 않습니다.
- 입력을 열고 닫거나 저장해도 화면이 밀리지 않습니다. 입력 줄은 「지형」 도구가 열려 있는 동안 늘 같은 높이를 차지합니다.
- 1100px 창에서 왼쪽 칸은 170px입니다. 긴 이름이 넘치면 줄임표로 자릅니다.
- 잠김(`locked`)일 때는 입력도 꺼집니다.

## 손대지 않을 것

- 낙서 범례(`shared/maker/roomDoodle.ts:117`, `RoomDoodleCanvas.tsx`)의 「색 N」은 낙서 색 이름이라 이번 범위가 아닙니다.
- Godot(`godot/addons/workbench_play/map.gd`)는 지형 이름을 쓰지 않으니 바꾸지 않습니다.
- 원본 게임(`~/agent-lab/games/*`)과 `examples/`는 건드리지 않습니다.

## 작업 방식

- 브랜치 `w39-terrain-names`에서 작업하고 커밋합니다. main에 합치지 않고 push하지 않습니다.
- 「시험 하지마」: 시험을 돌리거나 새로 쓰지 않습니다. `cd app && npm run typecheck`와 `python3 -m py_compile`만 돌립니다.
- 앱 확인은 리드가 합니다. 앱을 띄우지 않습니다.
- 커밋 끝에 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`을 붙입니다.
- 주간 한도가 5% 남았습니다. 필요한 파일만 읽고, 위에 적은 줄 번호부터 보세요.

## 보고

끝나거나 막히면 `agent-team send claude-b`로 보고합니다. 커밋 해시, 바꾼 파일, 화면에서 이름을 고치는 자리와 순서, 확인한 명령, 남은 문제를 적습니다.
