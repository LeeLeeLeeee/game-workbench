P1 0건, P2 0건, P3 1건

리뷰어 claude-a-2(Opus, 리뷰 1 역할) · Wave 7 C2 리뷰 반영 닫는 확인 · 브랜치 `app/w7-c` 7d10aee0(654eed84 위, 이전 확인 3e1fdafd) · 노트 `notes/W7-C2-review.md`. 기준은 [astra C2 리뷰](W7-C2-review-astra.md)의 P2-1, P2-2, P2-3, P3-1, P3-3과 [내 C2 리뷰](W7-C2-review.md)의 P3-1입니다.

"2판", "3판"은 방 맵 형식(`map.json`의 `version`)이고 3판은 높이가 있는 방입니다. "작업 배치"는 방 편집이 저장하는 `05-map/placement.json`, "제작본"은 배치 초안 단계(05)가 만든 `map.json`입니다.

고치기로 한 다섯 항목(astra P2-1, P2-2, P2-3, P3-1, P3-3)은 모두 풀렸습니다. C 줄 회귀였던 `codex-todo-continuation`과 `codex-assets-page` 시험도 12개 모두 통과합니다. 남은 것은 하나입니다. astra P2-1(일반 등록이 높이 변경을 놓침)의 고침에는 그 경우를 잡는 시험이 저장소에 없습니다(P3-1). 고침 자체는 제가 astra의 재현대로 돌려 확인했습니다. 동작은 맞으므로 C2는 닫고, 시험은 C 줄 구현자가 다음 커밋에 더하면 됩니다(리뷰어는 저장소 코드를 고치지 않으므로 제 재현은 임시 복제본에만 있습니다).

## P3

### P3-1. 일반 등록이 높이와 밝기 변경을 잡는 고침에 시험이 없습니다

[staticRegistration.ts](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/assets/staticRegistration.ts) (작업 배치 대조의 "방의 높이와 밝기" 갈래)

7d10aee0은 일반 등록에서 작업 배치와 제작본의 판, 단 높이, 높이 칸, 계단, 옆면, 밝기를 대조합니다. 다르면 "제작 화면에서 05를 다시 실행해 방의 높이와 밝기를 제작본에 반영하세요."로 멈춥니다. 그런데 이 문장이나 이 갈래를 확인하는 시험이 `app/tests` 어디에도 없습니다. astra가 고칠 방향에 적은 시험("이미 제작한 3판 방에서 높이 한 칸만 바꾼 뒤 `registerMake`를 호출해 이전 제작본이 설치되지 않는지")이 빠졌습니다. 이 갈래가 다시 빠지면 통행이 같은 높이 변경을 옛 방으로 덮어 넣던 문제가 아무 시험도 깨지 않고 돌아옵니다.

**고칠 방향.** 아래 "확인한 동작"의 재현을 단위 시험으로 넣습니다. 통행은 그대로 두고 높이 한 칸만 바꾼 경우와, 밝기만 바꾼 경우를 각각 봅니다.

## 리뷰 항목

| 리뷰 | 항목 | 결과 |
|---|---|---|
| astra P2-1 | 일반 등록이 저장한 높이 변경을 빠뜨림 | 풀림(시험은 P3-1). astra의 재현을 그대로 돌렸습니다. Python이 그린 3판 방에서 통행은 같고 높이 한 칸만 바꾼 작업 배치를 `registerMake`하면 "05를 다시 실행해 방의 높이와 밝기…"로 거절됩니다. 밝기만 바꾼 경우도 같고, 두 경우 모두 게임에 아무것도 생기지 않았습니다 |
| astra P2-2 | Python으로 만든 3판 방의 프롭 빛 해시 | 풀림. `map.py`가 놓인 프롭과 문틀의 빛 해시(`propLights`)를 적습니다. 반경을 앱과 같은 숫자 글자로 적어(`16.5`, 지수 표기) 해시가 같게 나옵니다. 새 단위 시험은 실제 `map.py`로 그린 3판 방에서 빛 반경을 바꾸면 "방을 다시 그리세요"로 거절되고, 되돌리면 등록되는지 봅니다. 이 시험이 통과하므로 타일셋, 벽 세트, 프롭 빛 세 해시가 Python과 앱에서 모두 맞습니다. 해시가 어긋났다면 Python이 그린 3판 방은 재료가 그대로여도 늘 "방을 다시 그리세요"로 막혔을 것입니다 |
| astra P2-3, 내 P3-1 | 높이를 지운 방이 옛 3판으로 막힘 | 풀림. 방 편집은 이번에 넣을 작업 배치의 판만 보고(`requireRegistrableRoom(game, room.placement)`), 일반 등록은 읽을 수 있는 첫 파일(작업 배치 우선)의 판을 봅니다. 내 C2 리뷰의 재현을 다시 돌렸습니다. 3판으로 넣은 방에서 표시 파일을 `[2]`로 바꾸고 높이를 지운 2판을 넣으니 통과했고, 게임의 `map.json`이 2판이 됐습니다. 게임에 든 3판을 복구(repair)할 때는 여전히 3을 요구합니다(새 단위 시험) |
| astra P3-1 | 열린 확인창의 확인 단추 | 풀림. 확인창 안에도 같은 이유를 두고, 확인 단추가 그 문장을 설명으로 가리키며, 3판이 막히면 단추가 꺼집니다. E2E가 확인창을 연 채 표시 파일을 깨뜨리고 포커스를 주어 단추가 꺼지고 두 이유가 단추 옆에 보이는지 봅니다 |
| astra P3-3 | 일반 재등록 시험이 안내 위치를 보지 않음 | 풀림. 그 E2E가 `expectPublishNotice(republish, compatibility)`로 바뀌어, 안내가 단추 옆에 있고 단추가 그 안내를 가리키는지 봅니다 |
| astra P3-2 | 마지막 확정 직후 중단된 등록의 재시도 | 노트대로 후속으로 남김(세지 않음). 등록이 중단된 드문 상태에서 단추가 켜져 있다가 누른 뒤 거절되는 것이라, 게임 파일이 잘못 바뀌지는 않습니다 |

## 함께 바뀐 것

654eed84(C3 작업)가 같은 범위에 들어 있어 C2와 겹치는 곳만 봤습니다. 일반 등록은 작업 배치가 깨졌으면 "작업 배치 파일(placement.json)을 읽을 수 없습니다"로 멈추고, 할 일이 제작 화면의 배치 복구로 안내합니다(`recover-room-placement`, E2E). 이 길은 위 판 판정과 같은 함수(`readMapRegistrationVersions`)를 지나므로 함께 돌렸습니다.

## 확인한 동작

7d10aee0을 main 저장소의 `git clone --shared` 임시 복제본에서 꺼냈습니다. `node_modules`만 `game-workbench-w6-c` worktree의 것을 연결했고, worktree는 고치지 않았습니다.

- vitest `room-editor`, `map-compatibility`, `map-registration`, `map-registration-notice`, `map-materials`, `codex-todo-continuation`, `codex-assets-page`를 `WB_REGISTRATION_GAMES=1`로 돌렸고 164개 모두 통과했습니다. C2 리뷰 때 바탕과 C2 모두에서 실패하던 19개도 이제 통과합니다.
- `codex-todo-continuation`, `codex-assets-page`만 따로 돌려도 12개 통과. `npm run typecheck` 오류 0.
- E2E `map-registration-notice.spec.ts`, `room-editor.spec.ts`(`--grep '맵|map|marker|paints room height|height'`) 17개 통과.
- 재현 둘(높이만 또는 밝기만 바꾼 일반 등록, 3판으로 넣은 방을 평평하게 다시 넣기)은 임시 복제본의 시험 파일에 넣어 돌렸고, 저장소에는 넣지 않았습니다.
