P1 0건, P2 0건, P3 2건

리뷰어 claude-a-2(Opus, 리뷰 1 역할) · Wave 5 구현 C 4단계 타일셋, 아이템, 소품 다시 리뷰 · 브랜치 `app/w5-c`, `git diff b717fe9..db18d3f`(743646d 맵 둘째 수정, db18d3f 종류 리뷰 수정). 맡긴 여섯 건은 모두 고쳐졌습니다. 새로 생긴 선택 화면은 동작은 맞지만, 처음 쓰는 사람이 두 선택의 뜻과 결과를 알기 어렵습니다(P3-1, P3-2).

## 지난 발견

| 지난 발견 | 결과 | 확인한 방법 |
|---|---|---|
| Opus P2-1 · 앱에서 등록 에셋을 Aseprite로 고친 뒤 다시 만들면 "막힘"에서 나갈 길이 없음 | 고침. 게임 편집본과 제작 편집본이 둘 다 바뀌었으면 막지 않고 선택을 줍니다. "게임 편집본 유지하고 다시 넣기"는 게임 편집본을 두고 PNG만 넣고, "게임 편집본을 보관하고 새 편집본 넣기"는 게임 편집본을 등록 작업 폴더의 `originals/`에 옮긴 뒤 새 편집본을 넣습니다. 유지를 고르면 그 제작 편집본의 해시를 기록해 같은 선택을 다시 묻지 않습니다([staticRegistration.ts:406](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts)) | 단위 시험 `lets the user choose to %s the game editor file and publish the PNG`(세 종류 × 두 선택). 지난 리뷰의 재현을 Electron에서 다시 돌려 화면을 찍었습니다(아래 P3-1) |
| Astra P1-1 · v1 등록 뒤에 만든 그림을 등록 당시 원본으로 잘못 인수함 | 고침. v1 기록의 `checks.json` 해시와 같은 `checks.json`을 가진 지난 시도가 둘 이상이면 게임 파일을 인수하지 않고 "같은 검사 기록이 여럿이라 등록 시도 확인 불가"로 보존합니다. 다음 다시 넣기에서 PNG는 게임 그림과 새 제작 그림을 나란히 보여 주고 유지나 보관 후 교체를 고르게 합니다([registrationState.ts:415](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationState.ts)) | `preserves ambiguous v1 output until the user chooses to %s it`, E2E `compares an ambiguous v1 item with the game and keeps the game picture from Todo` |
| Astra P2-1 · 편집본 하나를 복구하면서 타일셋 일부만 새 세대로 확정함 | 고침. 편집본이 있는 종류에서 빠진 파일이 있으면, v2 기록의 마지막 설치 해시와 같은 제작 파일로 빈 경로만 채우고, 다른 변경은 다음 다시 넣기로 미룹니다([staticRegistration.ts:389](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts)) | `repairs only the old edit file and defers atlas adoption and layout to the next publication` |
| Astra P2-2 · 게임의 아이템 설정을 보존해 다시 넣은 뒤에도 할 일이 "막힘" | 고침. 제작 쪽이 바꾸지 않았고 새 그림과 맞는 게임 설정은 "게임에서 수정한 설정 보존"으로 두고, 할 일에서 빠집니다 | `keeps valid manual game metadata and blocks publication when that metadata is incompatible` |
| Astra P2-3 · 게임에서 쓰지 않는 자세 PNG를 설치하고 관리함 | 고침. 최초 등록은 게임에 넣을 동작이 가리키는 자세 PNG만 가져오고, 다시 넣기는 게임에 남는 `asset.json`의 참조만 보호합니다 | `installs only pose PNGs referenced by the published layout on new / update` |
| Astra P2-4 · 0바이트 `.aseprite`로 게임 편집본을 교체함 | 고침. 제작 편집본의 헤더, 선언한 파일 길이, 프레임과 청크 구조를 읽어 보고, 맞지 않으면 "제작 편집본의 Aseprite 형식을 확인하세요: <경로>"로 멈춥니다([staticRegistration.ts:86](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts)) | `blocks a empty / wrong magic / broken frame edit file before replacing the game copy` |

## P3-1 · 선택 화면이 두 선택을 떨어뜨려 놓고, 무엇을 고르는지와 고른 뒤의 결과를 말하지 않음

[Progress.tsx:121, 630-638](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/renderer/assets/maker/Progress.tsx), [staticRegistration.ts:589](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts) · 이번 변경 · Electron 화면으로 확인 · 두 선택 모두 게임 편집본을 남기므로(유지는 그 자리, 보관은 `originals/`) 잃는 파일이 없어 P3로 셈 · [화면](W5-C4kinds-review2-exp/choice-page.png)

불씨 광부의 `ore_cart`(광석 수레)를 임시 게임 "Choice"에 복사해 v1 기록을 v2로 이전한 뒤, 게임 편집본과 제작 편집본을 서로 다르게 바꾸고 PNG 한 칸을 바꿔 앱을 열었습니다. 처음 쓰는 사람이 보는 것은 이렇습니다.

- 할 일: "광석 수레 · 다시 만든 결과를 게임에 반영하세요". 화면 머리: "내 차례 · 제작이 끝났습니다. 완성한 그림을 확인하세요". 고를 것이 있다는 말은 없습니다.
- 오른쪽 위의 주 버튼은 "게임 편집본을 보관하고 새 편집본 넣기"입니다. 오른쪽 등록 미리보기에는 "아래 경로의 게임 파일을 그대로 두거나, 보관한 뒤 새 제작본으로 교체할 수 있습니다.", 파일 줄 "ore_cart.aseprite · 유지 또는 보관 후 교체", 그 아래 "게임 편집본 유지하고 다시 넣기"가 있습니다. 두 선택이 화면 양쪽에 떨어져 있어서, 주 버튼이 이 선택의 한쪽이라는 것이 드러나지 않습니다. 주 버튼만 보면 늘 하던 "게임에 넣기"로 읽힙니다.
- "게임 편집본"이 무엇인지 설명이 없습니다. 사용자가 앱에서 "Aseprite에서 열기"로 고친 게임 폴더의 파일이고, 그래서 새 제작본과 다르다는 이유가 화면에 없습니다. PNG에는 두 그림을 나란히 보여 주지만, `.aseprite`에는 비교도, 두 파일을 여는 버튼도 없어 무엇이 다른지 볼 수 없습니다.
- 결과도 적혀 있지 않습니다. "유지"를 고르면 게임의 PNG는 새 그림이 되고 게임 편집본은 사용자가 고친 옛 그림으로 남아, 그 편집본으로 다시 내보내면 새 그림을 덮습니다. "보관"을 고르면 게임 편집본이 어디로 가는지 화면에 없습니다(P3-2).

**고칠 방향.** 선택이 필요한 동안 할 일과 화면 머리에 "게임 편집본 처리를 고르세요"를 적으세요. 두 버튼을 등록 미리보기 안에 나란히 두고, 주 버튼은 "선택한 대로 넣기"처럼 바꾸거나 선택이 끝날 때까지 숨기세요. 파일 줄 아래에 "게임 폴더의 편집본이 마지막으로 넣은 것과 다릅니다(앱 밖이나 Aseprite에서 고침)"와, 두 선택의 결과("유지: 새 PNG와 옛 편집본이 함께 남음", "보관: 게임 편집본은 <경로>로 옮기고 새 편집본을 넣음")를 한 줄씩 적으세요. 두 편집본을 Aseprite로 각각 여는 버튼이 있으면 비교할 수 있습니다.

## P3-2 · "보관 후 교체" 뒤에 보관한 게임 편집본의 위치를 알려 주지 않음

[transfer.ts:315-330](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/transfer.ts), [Progress.tsx:627](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/renderer/assets/maker/Progress.tsx) · 이번 변경 · 단위 시험과 코드로 확인

보관을 고르면 게임 편집본은 `.workbench/registration/<등록 ID>/<작업 ID>/originals/`로 옮겨지고(단위 시험이 그 폴더에서 바이트를 찾습니다), `registerMake`는 `{ ok: true }`만 돌려줍니다. 화면은 완료로 바뀌고, "원본 보관 폴더 열기"는 중단된 등록을 복구할 때만 보입니다. 사용자는 자기가 고친 편집본이 사라진 것으로 알게 됩니다. 등록 3b 단계의 중단 복구는 같은 상황에서 "복원 중 발견한 외부 저장본의 보관 위치: …"를 보여 줍니다.

**고칠 방향.** 보관한 파일이 있으면 성공 응답에 경로를 담아 "게임 편집본을 보관했습니다: <경로>"를 보이고, 그 폴더를 여는 버튼을 두세요.

## 참고(세지 않음)

- 게임의 편집본을 지운 뒤 같은 에셋을 다시 만들면 "마지막 설치본을 찾을 수 없습니다: …"로 막힙니다. 경로가 비어 있어 덮을 사용자 파일이 없는데도 새 편집본을 넣는 선택이 없습니다. 이번 수정 전에도 같은 경우는 "관리 파일이 사라졌고 새 제작본이 마지막 설치본과 다름"으로 막혔으므로 새로 생긴 문제는 아닙니다.
- 743646d는 `status.py`가 05 다시 하기에서 맵 루트 출력을 `_attempt-N/outputs/`에 따로 보관하게 바꿨습니다. 같은 보관 폴더를 읽는 Python 코드는 새 위치와 어긋나지 않습니다. `recent_files`는 옮기지 않은 `placement.json`만 읽어 영향이 없고, `fix_edits`는 새 위치와 옛 위치를 모두 봅니다. `test_status.py`와 `test_map.py` 151개가 통과합니다.

## 확인한 동작

db18d3f를 임시 폴더에 풀고, 고치기 전 비교용으로 b717fe9 코드에 db18d3f 시험을 얹은 복사본을 만들었습니다(`node_modules`만 worktree에 연결). `game-workbench-w5-c` worktree는 고치지 않았습니다. 게임 원본은 시험 도구가 임시 폴더로 복사해서만 썼습니다.

- db18d3f: 구현 노트의 단위 시험 15개 파일 293개 통과. `npm run typecheck` 오류 0, `any` 0개. `npx electron-vite build` 뒤 `asset-registration`, `map-registration-notice`, `room-editor`, `todo` E2E 26개 통과. Python `test_status.py`, `test_map.py` 151개 통과.
- b717fe9 코드 + db18d3f 시험: 293개 중 22개 실패, 모두 단언 실패(종류 수정 15개, 맵 둘째 수정 7개).
- 선택 화면은 db18d3f 복사본에 임시 E2E를 더해 띄우고 찍었습니다(`ore_cart`, 게임과 제작 편집본을 서로 다르게, PNG 한 칸 변경).
