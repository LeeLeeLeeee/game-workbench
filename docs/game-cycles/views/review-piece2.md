# 조각 2 리뷰: 161a0cac (A3, A4, A6)

2026-12-07 · 리뷰 claude-a · 갈래 `fix/views-guides`(`~/agent-lab/gw-guides`), 읽기만 함

고쳐야 할 것 1건, 사소한 것 4건입니다. 미리 표시가 사용자 표시를 덮어쓰지 않는 것과 A6의 등록본 비교는 실제 방 세 개로 확인했고 문제가 없었습니다.

## 고쳐야 함

### 1. A4: 땅이 방 안쪽의 절반 이상인 옆뷰 방에서 땅이 「걸음」이 됨

- **곳:** `tools/make/map_terrain.py` 291–293행(`open_terrain`), 329행(`blocking`)
- **무엇이 문제인가:** 방 안쪽에서 가장 넓은 지형을 무조건 빈 곳(걸음)으로 봅니다. 그래서 땅이 안쪽의 절반 이상을 차지하는 방에서는 땅이 빈 곳으로 뽑히고 「걸음」이 됩니다. 반반일 때는 지형 목록 순서로 정해집니다. 고치기 전 규칙(맨 아래 줄에 있고 맨 위 줄에 없으면 막힘)은 이런 방을 맞게 막았으므로, 원래 되던 방이 새로 깨집니다.
- **재현:** 옛 코드(`game-workbench/tools/make`)와 새 코드(`gw-guides/tools/make`)의 `suggested_styles`에 같은 8×8 옆뷰 격자를 넣었습니다. 스크립트는 `/private/tmp/claude-501/s/354375036961/scratchpad/rv/a4.py`입니다.

| 경우 | 옛 결과 | 새 결과 |
|---|---|---|
| 위 4줄 하늘, 아래 4줄 바위(목록 순서 바위, 하늘) | 바위 block, 하늘 walk | 바위 **walk**, 하늘 walk |
| 위 3줄 하늘, 아래 5줄 바위 | 바위 block | 바위 **walk** |
| tide-cliffs `gauge_room`(1차에서 막힌 방) | 바위 walk(문제) | 바위 block(고쳐짐) |
| 하늘이 바닥 줄까지 닿는 구덩이 | 바위 block, 하늘 walk | 같음 |

  새 결과처럼 모든 지형이 걸음이 되면 「발 디딜 곳이 없습니다」가 그대로 다시 뜹니다.
- **고칠 방법 제안:** 옛 규칙과 새 규칙을 함께 씁니다. `blocking = terrain_id in bottom and (terrain_id not in top or terrain_id != open_terrain)`. 손으로 따져 본 결과는 이렇습니다(실행해 보지는 않음).
  - 위 표의 두 경우: 바위가 맨 위 줄에 없으므로 막힘입니다.
  - `gauge_room`과 커밋에 들어 있는 새 시험(천장까지 닿는 바위): 바위가 맨 위·맨 아래 줄 모두에 있고 빈 곳 지형이 아니므로 막힘입니다.
  - 구덩이: 하늘이 빈 곳 지형이므로 걸음입니다.
  - 위 두 경우를 시험으로 넣기를 권합니다.

## 사소

### 2. A4: 위에서 아래까지 닿는 두 번째 배경 지형이 「막힘」으로 바뀜

- **곳:** `tools/make/map_terrain.py` 329행
- **재현:** 하늘 사이에 맨 위부터 맨 아래까지 이어지는 폭포 기둥(별도 지형)이 있는 방에서, 폭포가 옛 코드에서는 walk, 새 코드에서는 block이 됩니다(위 스크립트의 마지막 경우).
- 배경 기둥보다 양옆 절벽처럼 정말 막힌 지형이 이런 모양이 되는 경우가 더 흔할 것 같아, 지금 동작도 받아들일 만합니다. 1번 제안으로 고쳐도 이 경우는 그대로 막힘입니다. 기록만 해 둡니다.

### 3. A3: 다시 요청을 누르는 순간 「타일 모음」 화면이 「섬」 화면으로 바뀜

- **곳:** `app/src/renderer/assets/maker/TilesetOutput.tsx` 68행 `mode = chosenMode ?? (marking && suggestMarks ? 'sheet' : 'island')`
- **무엇이 문제인가:** `marking`은 `editable`에서 오고, `editable`은 `!frozen`(`busy` 포함, `Progress.tsx` 385행)입니다. 사용자가 보기 방식을 직접 고르지 않은 채 「표시한 타일 다시 요청」을 누르면 `busy`가 되면서 화면이 「타일 모음」에서 「섬」으로 바뀝니다. 실패 결과를 다시 열 때도 수정할 수 없는 상태면 섬으로 열립니다. 「재생·선택 중 화면이 움직이면 안 된다」는 사용자 기준에 걸립니다. 코드를 읽고 판단했고 화면에서 직접 보지는 않았습니다.
- **고칠 방법:** 기본 보기 방식을 정할 때 `marking` 대신 `step.canFix`처럼 `busy`와 무관한 값을 씁니다. 또는 처음 정한 보기 방식을 그 결과(version) 동안 유지합니다.

### 4. A6: 방 그림만 바뀐 작업본은 「(확정 예정)」이 붙지 않음

- **곳:** `app/src/main/assets/gameCodeHandoff.ts` 74–75행
- **무엇이 문제인가:** 방 편집의 `inGame`(`roomEditor.ts` 427행)은 `sameRegisteredRoom` 외에도 방 그림 해시(`samePictures`)와 옆뷰 바닥 크기 변경(`resizedGround`)을 봅니다. 코드 AI에게 보낼 글은 `sameRegisteredRoom`만 봅니다. 그래서 방 그림 파일만 바꾸고 아직 게임에 다시 넣지 않은 방은, 방 편집에서는 「다시 넣어야 함」인데 글에서는 등록본으로 나옵니다.
- 글에 적히는 경로는 같고 「(확정 예정)」 표시만 다르므로 영향은 작습니다.

### 5. A6: 벽·높이 설명이 빠진 경우가 있음

- **곳:** `gameCodeHandoff.ts` 28–30행
- **무엇이 빠졌나:** `walls[y][x]`가 `null`이거나 `wallPieces[y][x]`가 `-1`이면 그 칸에 벽이 없다는 뜻인데, 이 설명이 없습니다(`shared/maker/map.ts` 322행 초기값 -1). v3 방의 높이 필드(`heights`, `stairs`)도 설명하지 않습니다. 계획(A6) 범위 밖일 수 있어 사소로 둡니다.

## 확인했고 문제없는 것

- **A3, 미리 표시가 사용자 표시를 덮어쓰지 않음:** `fix = … stepFix ?? suggestedTileFix`(`Progress.tsx` 358행)라서 사용자가 한 번이라도 표시를 바꾸면 그 표시가 쓰입니다.
  - 「표시 지우기」나 마지막 표시 끄기는 `{ tiles: [] }`로 남아서 미리 표시가 다시 살아나지 않습니다.
  - 이 상태는 결과(reviewVersion)가 바뀔 때 비워집니다(709–714행).
  - 미리 표시는 보내지 않은 수정으로 치지 않습니다(`hasUnsentEdits`, 647행).
  - 재질 검사의 `issues.tile`은 실제 타일 번호만 나옵니다(`tileset.py` 364행). 보정의 `transforms`는 늘 타일 하나를 갖습니다(`shared/maker/tileset.ts` 80행). 그래서 빈 `tiles` 규칙과 부딪히지 않습니다.
- **A6, 등록본 비교:** 세 게임의 등록 방(lantern-yard `yard`, tide-cliffs `gauge_room`, glass-cellar `cellar_room`)으로 확인했습니다.
  - 글을 만드는 길(등록 map.json은 `readMapOutput`, 작업본은 `draftMap`의 `readRoomMapOutput`)대로 정규화하면 `sameRegisteredRoom`이 보는 모든 필드가 같습니다. 즉 「(확정 예정)」이 붙지 않습니다.
  - 비교 방식이 `JSON.stringify`에서 `isDeepStrictEqual`로 바뀌었고 `size`·`tileSize`·`view`도 새로 비교합니다. 방 편집의 `inGame` 판단까지 달라지는지 보려고 정규화한 작업본에 `undefined` 값이 남는지, 필드 차이가 있는지 봤습니다. 둘 다 없었습니다(`/private/tmp/claude-501/s/354375036961/scratchpad/rv/*.test.ts`).
- **A4 기존 시험:** `python3 -m pytest tools/make/tests/test_map.py -k side`에서 10개 통과했습니다.
- **A6 단위 시험:** `npx vitest run tests/unit/game-code-handoff.test.ts`에서 3개 통과했습니다.
