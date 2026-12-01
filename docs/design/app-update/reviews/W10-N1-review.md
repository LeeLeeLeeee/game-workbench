P1 0건, P2 2건, P3 2건

# W10-N1 리뷰 (Opus 리뷰 팀원 claude-b-3)

2026-12-01 · 커밋 `968f8cbf`, 기준 `76cd863f` · 설계 `notes/W10-N0.md`, 노트 `W10-N1-addon.md`, `W10-N1-app.md`

리드가 특히 물은 두 가지는 둘 다 지켜졌습니다.

- **기존 이펙트와 화면은 그대로입니다.** 예제와 게임 복사본의 이펙트 11개를 기준 코드와 새 코드로 각각 구웠더니 `sourceHash`, 구운 PNG, `.tres`, manifest(`bakedAt` 제외)가 모두 같았습니다. v2 이펙트 7개는 다시 저장해도 `effect.json`이 바이트까지 같습니다. 창 모드 캡처는 다시 돌리지 않았고, 애드온 노트의 결과(먹물 서고 23장, 불씨 광부 21장 바이트 동일)를 따릅니다.
- **앱과 Godot의 표시 식이 같고, 표 시험은 한쪽만 바꿔도 실패합니다.** 표 시험(`display-table.spec.ts`, 432경우)은 통과합니다. 임시 복사본에서 한쪽 식만 일부러 틀리게 바꾼 12가지(Godot 쪽 7, 앱 쪽 5)에서는 표 시험이 모두 실패했습니다.

남은 문제는 표 시험 밖에 있습니다. 앱에서 고른 "매끄러움"이 굽기와 MCP 저장에서 사라집니다.

## P2-1. 매끄러운 층을 구우면 게임에서는 픽셀 그림으로, 원래 크기로 나옵니다

- 파일: `app/src/main/assets/effectBake.ts:122-185`(`rasterLayer`), `:206`(기록의 `resolution: 1`)
- 앱의 굽기는 시트 층의 `display`와 `resolution`을 읽지 않습니다. 그래서 칸 크기를 `frameWidth × scale`로 정하고, manifest의 층 기록에도 두 필드를 넣지 않습니다. Godot의 `_read_bake`는 필드가 없는 층을 픽셀·1로 읽으므로(`baked_effects.gd:138`), 앱 미리 보기는 `÷ resolution` 크기의 매끄러운 그림을, 게임은 원래 크기의 최근접 그림을 그립니다. N1 끝 기준("앱의 미리 보기와 Godot이 같은 방식으로 그립니다")이 이 경로에서는 깨집니다.
- 재현(임시 복사본): 불씨 광부 복사본의 `sheet-1`(33×9 프레임 15장)을 `display: "smooth", resolution: 2`로 저장하고 `bakeEffect(seed 1234, sampleMs 16)`를 실행합니다. 층 기록은 `cellWidth 33, cellHeight 9, anchor (15,6)`이고 `display` 필드가 없습니다. 픽셀로 구운 것과 같은 값이고 경고도 없습니다. 앱 미리 보기는 33×9 ÷ 2 = 16.5×4.5로 그립니다.
- 고칠 방향: N2가 굽기를 고치기 전까지 N1만 쓰이는 일이 없게 합니다. 둘을 함께 내보내지 못하면 `skipReason`이 매끄러운 시트 층을 "N2 전에는 구울 수 없음"으로 건너뛰게 합니다. 그러면 게임은 틀린 크기로 그리는 대신 `구운 이펙트 없음`을 남기므로 사용자가 다시 구울 필요를 알 수 있습니다. N2의 시험에는 매끄러운 층을 구웠을 때 manifest에 `display`와 `resolution`이 들어가는지와, 그 기록으로 Godot이 앱과 같은 사각형을 그리는지를 넣습니다.

## P2-2. MCP `save_effect`가 매끄러움 설정을 말없이 지웁니다

- 파일: `app/src/shared/mcpSchemas.ts:57-64`(`sheet` 스키마)
- `sheet` 스키마는 `z.object`라서 모르는 키를 버리고, 프레임 폭과 높이를 1024 이하로 묶습니다. `list_effects_skills`는 두 필드를 내려주므로(`parseEffect` 결과), 에이전트가 받은 매끄러운 층을 그대로 `save_effect`에 돌려보내면 `display`와 `resolution`이 빠진 채 저장됩니다. 사용자가 앱에서 고른 "매끄러움"이 에이전트의 다른 수정(예: 지연 시간) 한 번에 픽셀로 돌아갑니다. 에이전트는 매끄러운 층을 만들 수도 없고, 1024px보다 큰 매끄러운 프레임은 거절됩니다.
- 재현: `parseToolArgs('save_effect', …)`에 `sheet: {…, display: 'smooth', resolution: 2.5}`를 넣으면 결과의 `sheet`에 두 필드가 없습니다. `frameWidth: 2048, display: 'smooth'`는 "1024 이하여야 합니다"로 거절됩니다.
- 고칠 방향: `sheet` 스키마에 `display`(`'pixel' | 'smooth'`, 생략 가능)와 `resolution`(1–16, 생략 가능)을 넣고, 프레임 상한은 매끄러운 시트의 한도인 4096으로 두고, 픽셀 시트의 1024 제한은 이미 같은 검사를 하는 `parseEffect`(`readSheet`)에 맡깁니다. 에이전트가 읽은 층을 그대로 저장해도 두 필드가 남는지 시험을 하나 둡니다. `TOOL_TEXT.save_effect` 설명에도 두 필드를 적습니다.

## P3-1. 그리는 자리가 공유 식을 쓰는지는 시험이 보지 않습니다

- 파일: `app/src/renderer/gym/playDraw.ts:101`, `godot/addons/workbench_play/baked_effects.gd:138`
- 표 시험은 `displayRect`와 `place_display` 두 도우미만 비교합니다. 임시 복사본에서 `playDraw.ts:101`의 `resolution`을 빼 봤습니다(매끄러운 층을 원래 크기로 그림). 그래도 단위 시험 2399건과 표 시험이 모두 통과했습니다. `play-draw.test.ts`는 픽셀 경로만 고정합니다. Godot 쪽 `step()`의 호출을 바꾸면 `play-addon.test.ts`가 실패하지만, 이 시험은 파일 해시(`playAddonVersions.json`)만 봅니다. 어떤 수정이든 실패하므로 동작을 지켜 주지는 못합니다.
- 고칠 방향: `play-draw.test.ts`에 매끄러운 경우를 하나 넣습니다(`getTransform`을 흉내 내고, 72×64·`resolution` 2.5에서 버퍼에 그리는 크기가 72 ÷ 2.5 × 64 ÷ 2.5 = 28.8×25.6인지 확인). Godot 쪽은 N2에서 구운 매끄러운 층을 실제로 재생해 노드의 사각형을 보는 시험이 맡습니다.

## P3-2. Godot `display_of`가 문자열이 아닌 `display`에서 스크립트 오류를 냅니다

- 파일: `godot/addons/workbench_play/baked_effects.gd:156`
- `display_of({"display": 5})`는 `SCRIPT ERROR: Invalid operands 'int' and 'String' in operator '=='`가 찍힙니다. 결과는 `{}`라서 층을 건너뛰는 동작은 맞습니다. manifest는 앱이 쓰므로 드문 경우입니다.
- 고칠 방향: 비교하기 전에 `if not display is String: return {}`. N3에서 `map.gd` 해시를 바꿀 때 같이 넣으면 애드온 해시를 한 번만 바꿉니다.

## 확인한 동작

모두 리뷰 worktree를 `968f8cbf`로 복제한 임시 폴더(기준은 `76cd863f` 복제)에서 돌렸습니다. worktree와 게임 복사본은 고치지 않았습니다.

| 무엇 | 결과 |
|---|---|
| `npm run typecheck` | 통과 |
| `vitest` 4파일(play-assets, play-draw, effect-bake, play-addon) | 40건 통과 |
| `vitest run tests/unit` 전체(P3-1 실험 중) | 2399건 통과, 5건 건너뜀 |
| `playwright display-table.spec.ts`(Godot 4 헤드리스) | 1건 통과 |
| `electron-vite build` 뒤 `skills.spec.ts`의 표시 방식 2건 | 2건 통과 |
| 한쪽만 바꾸기, Godot 7가지: 뒤집기 무시, 오프셋 +0.5, `resolution` 무시, 매끄러운 층 필터 최근접, 픽셀에 `resolution` 2 허용, 상한 32, 하한 0.25 | 7가지 모두 표 시험 실패 |
| 한쪽만 바꾸기, 앱 5가지: 뒤집기 무시, `resolution` 무시, 상한 32, y만 `resolution` 무시, 높이 +0.001 | 5가지 모두 표 시험 실패 |
| 굽기 비교: 예제 sprite-lab 4개, 불씨 광부 복사본 4개, 먹물 서고 복사본 3개를 기준 코드와 새 코드로 굽기 | 11개 모두 `sourceHash`와 구운 파일 바이트 같음. 11개 중 시트 층이 있는 것은 불씨 광부 `sheet-1` 하나 |
| 위 11개 다시 저장 | 복사본의 v2 이펙트 7개는 `effect.json` 바이트 같음. sprite-lab 4개는 옛 형식이라 기준 코드와 똑같이 저장을 거절함 |
| 매끄러운 층 굽기(P2-1 재현) | 칸 크기와 기록이 픽셀과 같음 |
| MCP 스키마(P2-2 재현) | 두 필드가 빠지고 2048 폭 거절 |
| Godot `display_of`에 숫자, `null`, 문자열 `"2"`(P3-2) | 셋 다 `{}`. 숫자에서는 스크립트 오류가 찍힘 |
| 창 모드 캡처 | 건너뜀(애드온 노트의 바이트 비교를 따름) |

시험 명령 기준으로 통과 5(typecheck, vitest 4파일, vitest 전체, 표 시험, skills 2건), 실패 0, 건너뜀 1(창 모드 캡처)입니다. 나머지 행은 비교와 재현 실험입니다. 한쪽만 바꾼 실험의 실패 12건은 시험이 제대로 잡은 결과라 실패 수에 넣지 않았습니다.
