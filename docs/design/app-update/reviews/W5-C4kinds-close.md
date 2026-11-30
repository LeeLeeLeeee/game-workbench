P1 0건, P2 0건, P3 0건

리뷰어 claude-a-2(Opus, 리뷰 1 역할) · 타일셋, 아이템, 소품 등록을 닫는 확인 · 브랜치 `app/w5-c`, `git diff 95eb6f4..dddea7e`. 줄 번호는 모두 dddea7e 기준입니다. Astra 둘째 판([W5-C4kinds-review2-astra.md](W5-C4kinds-review2-astra.md))의 P2 여섯 건과 제 둘째 판([W5-C4kinds-review2.md](W5-C4kinds-review2.md))의 P3 두 건이 모두 고쳐졌고, 이번 수정이 만든 새 문제는 찾지 못했습니다. 지난 맵 닫는 확인(`W5-C4map-close.md`)에서 적은 병합 위험도 해소됐습니다. 맵만 받던 보관 위치 기록(`preservedBackups`) 검사가 이제 종류별 계약 파일을 받으므로, 소품 편집본을 보관 후 교체해도 v2 기록을 읽을 수 있습니다(아래 Opus P3-2 줄).

## 화면 승인값 대조가 막다른 곳을 만드는지

만들지 않습니다. 등록 API는 화면에서 승인값을 받았을 때만 다시 계산한 계획과 대조하고, 다르면 쓰기 전에 "등록 미리보기가 바뀌었습니다. 갱신된 경로와 변경 내용을 확인하세요."로 멈춥니다([transfer.ts:314-317](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/transfer.ts)). 화면은 실패하면 미리보기를 다시 읽으므로, 사용자는 새 승인값으로 다시 누를 수 있습니다. 승인이 필요 없는 일반 다시 넣기는 승인값을 보내지 않으므로 대조하지 않습니다. 캐릭터처럼 옛 등록기로 가는 종류는 화면이 승인값을 보낼 일이 없습니다([transfer.ts:339](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/transfer.ts)).

다섯 정적 종류를 실제 게임 복사본에서 등록 함수로 직접 돌려 봤습니다.

| 종류(에셋) | 같은 상태에서 미리보기를 두 번 읽은 승인값 | 첫 승인으로 이전 | 다시 넣기를 승인하기 직전에 제작 PNG를 또 바꿈(타일셋, 아이템, 소품은 편집본 선택이 필요한 상태) |
|---|---|---|---|
| 재질 `archive_floor` | 같음 | 성공 | 재질은 계약에 편집본이 없어 선택이 생기지 않고, 승인 없는 일반 다시 넣기라 대조하지 않음. 성공 |
| 맵 `archive_room` | 같음 | 성공 | (맵은 이번 선택 화면이 없음) |
| 타일셋 `archive_tiles` | 같음(교체, 유지 둘 다) | 성공 | 옛 승인값은 "미리보기가 바뀌었습니다"로 거절, 다시 읽은 승인값으로 성공 |
| 아이템 `stamp_icon` | 같음 | 성공 | 타일셋과 같음(거절 뒤 다시 읽은 승인값으로 성공) |
| 소품 `ore_cart` | 같음 | 성공 | 타일셋과 같음(거절 뒤 다시 읽은 승인값으로 성공) |

승인값을 다시 계산해도 같은 값이 나오므로, 아무것도 바뀌지 않았는데 계속 거절되는 일은 없습니다. 맵의 통행 확인, 기록 인수, 보관 후 교체도 같은 승인 경로를 쓰고, `map-registration-notice.spec.ts`가 그 흐름을 끝까지 통과합니다.

## 지난 발견

| 지난 발견 | 결과 | 확인한 방법 |
|---|---|---|
| Astra P2-1 · "게임 편집본 유지"를 눌러도 제작 편집본으로 교체됨 | 고침. 위의 승인값 대조 | `second review: rejects a stale %s approval after an editor conflict disappears`, 위 표 |
| Astra P2-2 · v1 이전 뒤 아이템 크기가 달라지면 유지와 교체가 모두 막힘 | 고침. 유지할 때는 게임에 남을 PNG와 `item.json`끼리 크기와 손잡이를 맞춰 봅니다([staticRegistration.ts:556](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts)). 교체가 안 되면 유지만 보이고 "교체할 수 없습니다. <이유>"를 적습니다([staticRegistration.ts:137](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts)) | `second review: can %s an ambiguous v1 item after its picture grows` |
| Astra P2-3 · 새 타일셋을 골라도 게임에 옛 프레임 높이가 남음 | 고침. 교체하는 그림의 크기가 바뀌면 기존 게임 그림과 프레임 값으로 자동 설정이었는지 다시 확인합니다. 자동이었으면 "자동 프레임 설정 갱신"으로 새 크기를 넣고, 근거가 없으면 새 그림 전체를 한 프레임으로 바꾸면서 미리보기에 "프레임 설정 변경 · tiles 256×64 → 256×192 · 프레임 수 …"처럼 적어 함께 승인받습니다([staticRegistration.ts:586](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts)) | `second review: publishes the full resized atlas with automatic / unproven old frames` |
| Astra P2-4 · 게임에서 쓰는 자세 PNG가 없어져도 복구가 안 나옴 | 고침. 게임 `asset.json`이 참조하고 설치 기록이 있는 자세 PNG가 비었고 제작 원본이 마지막 설치값과 같으면 "누락 파일 복구"에 넣습니다([staticRegistration.ts:412](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts)) | `second review: repairs a game-selected pose from the exact last publication` |
| Astra P2-5 · 픽셀 데이터가 깨진 제작본으로 교체할 수 있음 | 고침. 셀 청크의 압축 픽셀을 실제로 풀어 선언한 크기와 색 깊이의 바이트 수인지 봅니다([staticRegistration.ts:86](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts)) | `second review: rejects a cel with an invalid zlib header / decoded length`. 이 검사가 정상 파일을 막지 않는지 보려고, 두 실제 게임과 예시 폴더의 `.aseprite` 3308개에 같은 검사(`validAseprite`와 그 안의 `validCel`)를 돌렸습니다. 3306개 통과, 거절된 2개는 시험이 남긴 23바이트 글자 파일("user file, any content")이었습니다 |
| Astra P2-6 · 새 편집본을 인수한 뒤에도 옛 유지 선택이 남음 | 고침. 인수나 설치로 마지막 설치값이 바뀌면 그 경로의 유지 기록을 지웁니다([staticRegistration.ts:504, 528](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts)) | `second review: forgets a retention choice when adopting a newer editor file` |
| Opus P3-1 · 선택 화면이 두 선택을 떨어뜨려 놓고 뜻과 결과를 말하지 않음 | 고침. 할 일과 화면 머리에 "게임 편집본 처리를 고르세요"가 나옵니다. 주 버튼은 숨고, 두 버튼이 등록 미리보기의 한 묶음 안에 나란히 있습니다. 편집본 줄 아래에 왜 다른지, 두 편집본을 각각 Aseprite로 여는 버튼, 유지와 교체의 결과가 한 줄씩 있습니다([Progress.tsx:654](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/renderer/assets/maker/Progress.tsx)) | 지난번과 같은 `ore_cart` 장면을 Electron에서 다시 찍었습니다. [화면](W5-C4kinds-close-exp/choice-page.png) |
| Opus P3-2 · 보관 후 교체 뒤 보관 위치를 알려 주지 않음 | 고침. 종류의 편집본도 `preservedBackups`에 기록되고([registrationState.ts:126](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationState.ts)), 맵과 같은 "게임 원본 보관본" 칸과 열기 버튼이 완료 화면과 다시 연 미리보기에 나옵니다 | `lets the user choose to replace the game editor file and publish the PNG`(세 종류), E2E `asset-registration.spec.ts` |

## 확인한 동작

dddea7e와, 고치기 전 비교용으로 95eb6f4 코드에 dddea7e 시험을 얹은 복사본을 `git archive`로 임시 폴더에 풀었습니다(`node_modules`만 worktree에 연결). `game-workbench-w5-c` worktree는 고치지 않았습니다. 게임 원본은 시험 도구와 제 임시 시험이 임시 폴더로 복사해서만 썼습니다.

- dddea7e: 등록 단위 시험 15개 파일 305개 통과. `npm run typecheck` 오류 0, `any` 0개. `npx electron-vite build` 뒤 `asset-registration`, `map-registration-notice`, `room-editor`, `todo` E2E 27개 통과.
- 95eb6f4 코드 + dddea7e 시험: 305개 중 14개 실패, 모두 단언 실패입니다. 위 표 "확인한 방법" 열의 새 시험들이 실패한 것이고, 그중 세 종류의 "보관 후 교체" 시험 셋(Opus P3-2)은 95eb6f4가 종류 편집본의 보관 위치를 기록하지 않아(`backups`가 없음) 실패했습니다.
- 승인값 표는 복사본에 임시 단위 시험을 더해 돌렸습니다. Aseprite 검사는 dddea7e의 `validAseprite`와 `validCel`을 떼어 실제 파일에 돌렸습니다.
