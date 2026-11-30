P1 0건, P2 1건, P3 0건

리뷰어 claude-a-2(Opus, 리뷰 1 역할) · 벽 세트 v2 등록 다시 리뷰 · 브랜치 `app/w5-c-wall`, `git diff 39cbd6b..ea48baa`(ab39ab5, 5385c07, ea48baa)와, A 병합 뒤 적용할 시험 125def5(`app/w5-c-wall-room-test`). 줄 번호는 ea48baa 기준입니다. Astra 첫 판([W5-C-wall-review-astra.md](W5-C-wall-review-astra.md))의 일곱 건과 제 P3-1은 모두 고쳐졌습니다. 리드가 특히 물은 "비교 기록이 없는 기존 방" 한계는 사용자에게 아무 표시 없이 지나가므로 P2-1로 적었습니다.

## 지난 발견

| 지난 발견 | 결과 | 확인한 방법 |
|---|---|---|
| Astra P1 · v1에서 이전한 뒤 게임에서 손질한 벽을 확인 없이 덮어씀 | 고침. 벽은 이제 v1 기록에 그 파일 자체의 해시가 있을 때만 인수하고, 이음 검사 기록(`seams.json`)이 같다는 것은 근거로 쓰지 않습니다([registrationState.ts:436](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationState.ts)). 입증하지 못한 파일은 "사용자 파일 보존 · 등록 당시 출력임을 확인할 수 없음"으로 남고, 다시 넣을 때 유지나 보관 후 교체를 고릅니다 | `preserves hand-edited v1 walls even when they match an archived atlas and seam report`. 흐름 확인 넷째 판의 실제 상태 복사본에서도 같은 길로 갑니다(아래) |
| Astra P2-2 · 벽을 다시 넣어도 기존 방에 "재료가 바뀜"이 안 뜸 | 이 브랜치만으로는 아직 아님. A를 병합한 뒤 돌릴 시험(125def5)을 따로 만들어 두었습니다. 첫 시험은 높은 벽 방과 낮은 벽 방에만 뜨고, 벽 없는 방에는 안 뜨며, 한 방을 다시 넣으면 그 방만 사라지는지 봅니다. 둘째 시험은 비교 기록이 없는 기존 방을 방 편집에서 한 번 다시 넣으면 기록이 생기는지 봅니다. A의 지금 머리(a03dd9f)는 기록이 없으면 "그대로라 넣을 것 없음"으로 건너뛰지 않고 실제로 다시 넣으므로, 둘째 시험도 병합 뒤 성립합니다. 다만 그 전까지는 아무 표시가 없습니다. 아래 P2-1 | 125def5의 시험 두 개를 코드로 읽음. A 코드가 이 브랜치에 없어 돌리지는 않았습니다 |
| Astra P2-3 · 게임 쪽 PNG만 손질하면 "막힘" | 고침. 제작본이 그대로여도 게임의 벽 PNG가 바뀌었으면 유지와 보관 후 교체를 고르게 하고, 유지를 고르면 다시 묻지 않습니다([staticRegistration.ts:473](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts)) | `lets a valid game-only wall edit be kept without repeating the task` |
| Astra P2-4 · 게임 PNG가 손상되면 교체할 수 없음 | 고침. 읽을 수 없는 게임 PNG도 원래 바이트를 보관하고 교체하며, 새 그림의 프레임은 새 PNG와 설정으로 검사합니다 | `backs up unreadable game PNG bytes and validates replacement frames`(두 경우) |
| Astra P2-5 · 보관된 마지막 설치본으로 누락 파일을 복구하지 못함 | 고침. 제작본이 바뀌었으면 지난 시도 보관본 가운데 마지막 설치 해시와 같은 파일로 빈 경로를 채웁니다 | `repairs a missing PNG using only the archived bytes that match the last installation` |
| Astra P2-6 · 견본 방 PNG를 게임에 쓰고 복구 때 지움 | 고침. 벽은 선택 자세 참조를 계약에 넣지 않고, 최초 등록 미리보기에 "제작용 선택 자세 · 게임에 복사하지 않음"으로 보입니다 | `keeps maker wall review images out of both the installation and its motion references` |
| Astra P2-7 · 이번 확정 출력에서 빠진 PNG도 게임에 넣음 | 고침. 세 파일이 이번 `05-wall` 출력에 없으면 "05-wall에서 다시 확정할 파일: <이름>"으로 멈춥니다([registrationOutput.ts:147](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationOutput.ts)) | `blocks a stale <파일> left outside the current confirmed output list`(세 파일) |
| Opus P3-1 · v1 벽의 옛 `walls.aseprite`를 "Aseprite로 열기"가 엶 | 고침. 등록된 벽 세트의 "Aseprite로 열기"는 이제 게임의 `walls.png`(또는 `walls-low.png`)를 엽니다([aseprite.ts:41](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/aseprite.ts)). 이전 미리보기에 "walls.aseprite · 기존 편집본 보존 · Aseprite로 열면 게임의 현재 PNG가 열림"이 나옵니다(staticRegistration.ts:395) | 흐름 확인 상태 복사본의 미리보기에서 확인 |

흐름 확인 넷째 판의 실제 상태(`~/agent-lab/games/.wb-overnight/w5f6/ink-archive`)를 다시 복사해 ea48baa로 돌렸습니다. 이전 미리보기는 세 파일을 모두 "사용자 파일 보존"으로 보였습니다. 이어지는 다시 넣기는 `walls.png`와 `walls-low.png`에 "게임 파일 보관 후 교체"와 유지 선택을, `wall.json`에 "제작본과 같은 게임 파일 보존"을 보였습니다. 교체를 고르자 두 PNG의 옛 바이트가 `originals/0`, `originals/1`에 남고 게임 파일이 새 벽이 됐습니다. 지난 판은 보관본을 근거로 바로 인수했지만, 이번에는 입증하지 못한 두 PNG를 유지할지 교체할지 한 번 더 고릅니다. 막다른 곳은 없습니다.

## P2-1 · 비교 기록이 없는 기존 방은 재료가 바뀌어도 아무 표시가 없음

A의 [roomMaterialRevisions.ts:91](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/maker/roomMaterialRevisions.ts)(a03dd9f), [staticRegistration.ts:323](/Users/iyeonghyeon/agent-lab/game-workbench-w5-a/app/src/main/assets/staticRegistration.ts)(a03dd9f), 이번 브랜치의 125def5 · 두 브랜치를 합친 동작 · 코드로 확인

"재료가 바뀜"은 방을 넣을 때 남긴 재료 해시(`roomMaterials`)와 지금 등록본을 비교합니다. 기록이 없으면 비교 함수는 빈 목록을 돌려주고, 목록 카드, 할 일, 방 편집 어디에도 "아직 비교할 기록이 없다"는 말이 없습니다. 기록은 방을 새로 넣거나 다시 넣을 때(`new`, `reinstall`, `update`)만 생기고, v1 방의 기록 이전(`migrate`)에서는 생기지 않습니다. 그래서 병합 직후에는 A 10단계의 재료 기록(ae96e2b)이 들어오기 전에 넣은 방과 v1에서 옮긴 방에 기록이 없습니다. 두 실제 게임의 방(먹물 서고 `archive_room`, 불씨 광부 `mine_room`)이 모두 여기에 듭니다. 이 방들이 쓰는 벽 세트나 타일셋을 다시 넣어도 화면은 조용하고, 사용자는 어느 방을 다시 넣어야 하는지 알 수 없습니다.

결과는 재료마다 다릅니다. Godot 로더는 벽을 실행할 때 등록 폴더의 `wall.json`과 그림으로 그리므로, 게임 안의 벽은 새 그림이 됩니다. 남는 것은 방의 `map-preview.png`와, 조각 구성(6장, 10장)이 바뀐 경우의 조각 번호입니다. 조각 번호가 낡으면 그 칸에 다른 모양의 조각(예: 곧은 벽 자리에 모서리)이 그려집니다. 타일셋은 방을 넣을 때 바닥 그림(`map-ground.png`)에 구워 넣으므로, 다시 넣기 전까지 게임에는 옛 바닥이 그대로 남습니다.

**고칠 방향.** 셋 중 하나 이상을 하세요.
- v1 기록 이전과 같은 등록 작업에서도 그 방이 쓰는 재료의 지금 해시를 기록하세요. 옮긴 직후부터 이후 변경은 잡힙니다.
- 기록이 없는 방에는 카드와 방 편집 머리에 "재료 변경을 아직 추적하지 않음 · 한 번 다시 넣으면 추적합니다"를 보이세요.
- 재료의 v2 기록 `updatedAt`이 방의 마지막 등록보다 늦으면, 기록이 없어도 "재료가 바뀌었을 수 있음"으로 알리세요.

어느 쪽이든 기록 없는 방에서 재료를 다시 넣었을 때 표시가 나오는지 시험으로 확인하세요.

## 참고(세지 않음)

- 흐름 확인 상태의 벽처럼 게임 쪽을 고친 적이 없는 v1 벽도(흐름 확인 보고서는 처음 넣은 뒤 게임 파일을 손대지 않았다고 적음), 입증할 수 없으므로 다시 넣을 때 "게임 파일 처리를 고르세요"를 거칩니다. 비교 그림이 나오므로 고를 수는 있지만, 처음 쓰는 사람은 "내가 고친 적이 없는데"라고 의아해할 수 있습니다. 이유 줄에 "옛 등록 방식은 이 파일을 확인할 기록을 남기지 않았습니다"를 더하면 덜 헷갈립니다.
- `todo-review.test.ts`의 `asks for 실행, not a copied command …`는 39cbd6b와 ea48baa 모두에서, 따로 돌려도 실패합니다(기대 "직접 실행하기", 실제 "실행을 눌러"). 지난 판에 적은 시간 관련 시험과 같은 무리로, 이번 변경과 관계없습니다.

## 확인한 동작

ea48baa와, 고치기 전 비교용으로 39cbd6b 코드에 ea48baa 시험을 얹은 복사본을 `git archive`로 임시 폴더에 풀었습니다(`node_modules`만 worktree에 연결). `game-workbench-w5-c` worktree는 고치지 않았습니다. 실제 게임과 흐름 확인 폴더는 임시 폴더로 복사해서만 썼습니다.

- ea48baa: 등록과 할 일 단위 시험 10개 파일 240개 중 239개 통과(실패 1개는 위 참고). `npm run typecheck` 오류 0, `any` 0개. `npx electron-vite build` 뒤 `maker-wall`, `asset-registration`, `map-registration-notice` E2E 14개 통과.
- 39cbd6b 코드 + ea48baa 시험: 같은 묶음 240개 중 벽 수정 시험 10개가 단언에서 실패했고(위 참고의 1개는 따로), E2E는 4개가 실패했습니다(`maker-wall`의 벽 세트 흐름 하나와, ab39ab5가 바꾼 기록 이전 안내를 보는 `asset-registration` 하나, `map-registration-notice` 둘).
- 125def5는 A 코드가 필요해 돌리지 않았습니다. A의 a03dd9f에서 `publishRoom`이 기록 없는 방을 건너뛰지 않는 것을 코드로 확인했습니다.
