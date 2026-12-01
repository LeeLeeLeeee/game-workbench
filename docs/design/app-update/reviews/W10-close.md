닫는 확인 · 안 고쳐짐 0건, 새 P1 0건, 새 P2 0건

최종 통합 커밋 `965442f2`에서 기존 지적 19건(P1 2건, P2 8건, P3 9건)이 모두 고쳐졌다. N2·N3 리뷰에서 다시 언급한 지적은 처음 보고한 단계에 한 번만 셌다.

## W10-N1 · 이펙트 표시와 저장

| 원래 지적 | 판정 | 구현과 시험 근거 |
|---|---|---|
| Opus P2-1 · 매끄러운 층을 구우면 게임에서 원본 크기의 픽셀 그림으로 재생됨 | **고쳐짐** | 굽기 기록에 `display`와 `resolution`을 저장하고, Godot은 재생 배율을 해상도로 나눈다. 시험은 매끄러운 층에만 두 필드가 기록되는지 확인한다. `effectBake.ts:325`, `baked_effects.gd:185`. [copies smooth frames at source resolution and writes display metadata only for the smooth layer](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/unit/effect-bake.test.ts:100) |
| Opus P2-2 · MCP `save_effect`가 표시 설정을 지움 | **고쳐짐** | MCP가 두 필드와 최대 4096px 프레임을 받는다. 2048px 매끄러운 시트를 `list_effects_skills`로 읽어 `save_effect`로 돌려보내도 해상도 2.5가 남는다. `mcpSchemas.ts:60`, `mcpSchemas.ts:66`. [round-trips a smooth sheet from list_effects_skills through save_effect](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/unit/workbench-mcp.test.ts:157) |
| Opus P3-1 · 앱의 실제 그리기 경로에 해상도 시험이 없음 | **고쳐짐** | `drawEffect`에 72×64 시트와 해상도 2.5를 주고, 캔버스가 받은 크기가 28.8×25.6인지 검사한다. 이번 확인에서도 통과했다. `playDraw.ts:104`. [samples a smooth sheet at its game size](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/unit/play-draw.test.ts:29) |
| Opus P3-2 · Godot에서 숫자 `display`를 읽으면 스크립트 오류 발생 | **고쳐짐** | `display_of`가 문자열 여부를 먼저 검사하므로 `display: 5`는 문자열 비교 전에 빈 사전을 반환한다. 관련 표 시험은 같은 함수를 호출하지만 숫자 `display` 자체를 넣는 사례는 없어, 이 판정은 구현에서 확인했다. `baked_effects.gd:174`, `display-table.gd:23`. [app display rectangles and filters agree with Godot Sprite2D placements](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/e2e/display-table.spec.ts:27) |
| Astra P2 · 고해상도 썸네일이 두 번 축소됨 | **고쳐짐** | 썸네일은 게임 표시 크기로 맞춤 배율을 계산한다. 256×256, 해상도 8이면 표시 폭 32px에 추가 축소를 적용하지 않는다. 이번 확인에서도 통과했다. `EffectThumb.tsx:5`. [fits smooth thumbnails by their game size](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/unit/play-draw.test.ts:11) |
| Astra P2 · Godot 픽셀 필터를 선형으로 바꿔도 표 시험이 통과함 | **고쳐짐** | 시험이 최근접 필터와 밉맵을 쓰는 선형 필터의 실제 열거값을 구별한다. 밉맵 없는 원본을 변환한 뒤 매끄러운 층에만 밉맵이 생겼는지도 검사한다. `display-table.gd:14`, `display-table.gd:29`. [app display rectangles and filters agree with Godot Sprite2D placements](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/e2e/display-table.spec.ts:52) |
| Astra P3 · README의 매끄러운 층 재생 안내가 실제 동작과 다름 | **고쳐짐** | 애드온 README는 설정을 바꾼 뒤 다시 구워야 한다고 안내한다. 통합 시험도 앱에서 다시 구운 시트를 Godot으로 열어 크기·필터·밉맵을 확인한다. `godot/addons/workbench_play/README.md:36`. [Godot plays app-baked pixel and smooth sheets with facing offsets and isolated frame mipmaps](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/e2e/baked-play.spec.ts:16) |

## W10-N2 · 굽기와 Godot 재생

| 원래 지적 | 판정 | 구현과 시험 근거 |
|---|---|---|
| Opus P3-1 · 앱에서 구운 매끄러운 층의 Godot 재생을 자동 시험이 거치지 않음 | **고쳐짐** | 한 시험에서 `bakeEffect`로 픽셀·매끄러운 층을 굽고 Godot을 실행한다. 두 시점의 실제 스프라이트 위치·크기·필터를 검사하고, 재생 종료 뒤 스프라이트가 사라지는지도 확인한다. `baked-play.spec.ts:37`, `baked-play.spec.ts:58`. [Godot plays app-baked pixel and smooth sheets with facing offsets and isolated frame mipmaps](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/e2e/baked-play.spec.ts:65) |
| Opus P3-2 · 크게 줄여 구우면 1px 선이 사라짐 | **고쳐짐** | 축소할 때 원본 픽셀이 차지하는 면적과 알파를 반영한다. 시험은 1px 선이 든 16×16 프레임을 4×4로 구워 결과 픽셀의 색과 알파를 검사한다. `effectBake.ts:128`. [keeps one-pixel lines when a smooth size curve shrinks the frame to a quarter](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/unit/effect-bake.test.ts:146) |
| Astra P1 · 앱과 Godot에서 스킬 이펙트가 앵커의 반대편에 표시됨 | **고쳐짐** | 오른쪽 공격은 반전하지 않고, 왼쪽 공격은 반전 옵션을 켰을 때만 뒤집는다. 시험은 방향과 옵션의 네 조합에서 앱이 계산한 사각형을 Godot 스프라이트와 대조한다. `stagePaint.ts:71`, `combatPlayback.ts:174`, `baked_effects.gd:157`. [Godot plays app-baked pixel and smooth sheets with facing offsets and isolated frame mipmaps](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/e2e/baked-play.spec.ts:66) |
| Astra P2 · PNG 가져오기가 사용자가 정한 해상도 1을 덮어씀 | **고쳐짐** | 직접 입력한 `1`을 저장하고, 값이 비어 있을 때만 첫 PNG로 해상도를 제안한다. 높이 160px인 PNG를 가져오면 미지정 상태에서는 2.5를 제안하고, 직접 정한 1은 유지한다. `EffectFields.tsx:78`, `EffectFields.tsx:86`. [keeps a manually chosen resolution of 1 when importing the first smooth sheet](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/e2e/skills.spec.ts:393) |
| Astra P2 · 앵커가 프레임 맨 아래에 있으면 구운 시트에 한 줄이 추가됨 | **고쳐짐** | 첫 프레임의 실제 사각형으로 굽기 경계를 잡는다. 아래 끝에 앵커를 둔 높이 128px과 4096px 모두 원본 높이·앵커·RGBA를 보존하는 시험이 있다. `effectBake.ts:242`. [bakes a %ipx smooth frame with a bottom-edge anchor at its original size](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/unit/effect-bake.test.ts:125) |
| Astra P3 · 밉맵에서 이웃 프레임 색이 섞여도 시험이 통과함 | **고쳐짐** | Godot이 각 프레임을 자른 뒤 밉맵을 만든다. 시험은 붙어 있는 빨강·파랑 두 칸을 실제로 재생하고, 각 프레임의 가장 작은 밉맵까지 각각 빨강·파랑인지 검사한다. `baked_effects.gd:94`. [Godot plays app-baked pixel and smooth sheets with facing offsets and isolated frame mipmaps](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/e2e/baked-play.spec.ts:77) |

## W10-N3 · 방 그림 편집과 등록

| 원래 지적 | 판정 | 구현과 시험 근거 |
|---|---|---|
| Opus P3-1 · 같은 층에 있는 그림의 편집기 겹침 순서를 시험하지 않음 | **고쳐짐** | 편집기와 표 시험이 `roomPictureOrder`를 함께 쓴다. `order`가 작은 그림부터 그리고, 동점이면 배치 파일의 순서를 유지한다. 시험은 이 순서를 Godot이 읽은 그림 ID 순서와 대조한다. `map.ts:36`, `RoomEditor.tsx:287`. [app picture rectangles, order and filters agree with the Godot room loader](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/e2e/picture-table.spec.ts:32) |
| Opus P3-2 · 방에서 뺀 그림 PNG가 게임 폴더에 남음 | **고쳐짐** | 그림을 빼고 방을 다시 등록하면, 이전 등록 때 앱이 설치한 PNG와 그 등록 기록을 지운다. 제작 원본은 남고, 게임 쪽 PNG를 따로 수정한 경우에는 등록이 멈춘다. `staticRegistration.ts:724`, `staticRegistration.ts:935`. [recovers room picture removal interrupted at %s](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/unit/room-editor.test.ts:2011) |
| Astra P1 · 방 배치를 다시 요청하면 제작 폴더에서 PNG가 빠짐 | **고쳐짐** | `05-map`을 다시 요청할 때 현재 `pictures/`를 보존한다. 시험은 다시 요청한 뒤 같은 원본으로 `map.py`를 실행하고, 새 미리보기에도 그림이 합성됐는지 검사한다. `status.py:254`, `map.py:598`. [test_map_redo_keeps_picture_sources_and_composites_the_preview](/Users/iyeonghyeon/agent-lab/game-workbench-rev/tools/make/tests/test_map.py:818) |
| Astra P2 · 배경을 선택해도 겹친 전경이 끌림 | **고쳐짐** | 선택한 그림이 드래그 입력을 먼저 받는다. 시험은 겹친 곳을 8px 끈 뒤 저장된 배경 좌표가 `[8, 0]`, 전경 좌표가 `[0, 0]`인지 검사한다. `room.css:153`. [drags the selected background through an overlapping foreground](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/e2e/room-editor.spec.ts:2350) |
| Astra P2 · 등록 미리보기 PNG에 배경·전경이 빠짐 | **고쳐짐** | 앱과 Python 모두 카메라 `(0, 0)`에서 배경을 바닥 뒤에, 전경을 캐릭터·프롭 앞에 합성한다. 두 경로의 미리보기 크기·원점·전체 RGBA 비교가 이번 확인에서 통과했다. 등록 시험도 저장된 `map-preview.png`의 전경 픽셀을 검사한다. `roomEditor.ts:1178`, `map_geometry.py:635`, `room-editor.test.ts:1996`. [composites clipped room pictures at camera zero in the same order in the app and Python previews](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/unit/room-light.test.ts:100) |
| Astra P3 · ‘방 그림’ 도구에 ‘통행 붓’이 표시됨 | **고쳐짐** | ‘통행’에서만 붓을 표시한다. 화면 시험은 ‘통행’에서 붓이 보이고 ‘방 그림’으로 바꾸면 사라지는지 확인한다. `RoomEditor.tsx:1526`. [drags the selected background through an overlapping foreground](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/e2e/room-editor.spec.ts:2354) |

## 수정에서 새로 생긴 P1·P2

`git diff bcfeaa63..965442f2`에서 새 P1·P2는 발견하지 못했다. 이펙트 굽기·재생, 방 그림 합성과 재등록 시 파일 제거, 에셋 개요의 디렉터리 조회 변경을 확인했다.

## 확인한 동작

- **직접 실행한 단위 사례는 16건 통과, 실패 0건, 건너뜀 0건.** 파일을 쓰지 않는 메모리 실행으로 `play-draw.test.ts` 4건과 `room-light.test.ts` 12건을 확인했다. 앱과 Python의 픽셀 비교 2건도 포함한다. Node·웹 TypeScript 검사 2건과 `git diff --check`도 통과했다.
- **표준 Vitest 실행은 1회 시작 실패.** 읽기 전용 환경에서 Vite가 임시 `ssr` 디렉터리를 만들지 못해 해당 명령은 시험 본문에 도달하지 못했다. Playwright·Godot 통합 시험과 Python 전체 묶음은 이번에 재실행하지 않았다.
- **수정 당시 기록**에서 N2 굽기 단위 시험 8건, 해상도 입력 Playwright 2건, Godot 재생 시험 3건의 통과를 확인했다. N3 수정 기록은 관련 앱 단위 시험 120건, Playwright 2건, Python 196건 통과다. [N2 수정 기록](/Users/iyeonghyeon/agent-lab/game-workbench-rev/docs/design/app-update/notes/W10-N2-app.md) · [N3 수정 기록](/Users/iyeonghyeon/agent-lab/game-workbench-rev/docs/design/app-update/notes/W10-N3-app.md)