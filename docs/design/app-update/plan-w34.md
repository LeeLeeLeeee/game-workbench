# Wave 34 계획 · 화면 디자인 시안 반영 (01, 02, 03, 06)

2026-12-05 · 리드 claude-b. 사용자가 다음 후보 1–4를 차례로 하라고 했습니다(「1, 2,3,4 순차 진행」). 이 계획은 1번(Wave 28-A 화면 디자인 시안을 앱에 넣기)의 첫 묶음입니다.

## 고른 화면

Wave 28-A 캔버스(https://claude.ai/artifact/2DcoEM53XEkgYJyY5soodb)의 여덟 화면 가운데 04 부위 화면은 Wave 28-C에서 올가미로 이미 넣었습니다. 남은 일곱 화면의 구현 크기는 판마다 「NN 지금」 카드에 적혀 있습니다.

| 화면 | 구현 크기(카드) | 이번 |
|---|---|---|
| 01 디자인 후보 고르기 | 보통 | W34-1 |
| 02 픽셀 그림 확인 | 보기 정리 작음, 칸 직접 고치기 큼 | W34-3 보기 정리만 |
| 03 관절 맞추기 | 막대와 꼬리표 작음, 키 손잡이 큼 | W34-3 막대와 꼬리표만 |
| 05 동작 검토 | 보통 | Wave 35(01의 무대 표시 도구를 이어 씀) |
| 06 맵 방 편집 | 보통 | W34-2 |
| 07 스킬, 08 자유 실험 | 큼(무대가 그리기 전용) | 이번 후보에서 하지 않음 |

에셋 제작 화면을 먼저 합니다. 사용자가 「그림 퀄리티보다 유저 작업 흐름」을 앞에 두었고, 07과 08은 무대를 새로 만들어야 해서 큽니다.

## 공통

- 판 원본(캔버스에서 내려받은 사본): `/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/15f63499-9e85-444b-b3cc-29d4897d6aee/scratchpad/w34-spec/`의 `Main.dc.html`(공통 조작), `NN-now.dc.html`(지금 화면, 힘든 점, 이렇게 바꿉니다, 구현 크기), `NN-<이름>.dc.html`(제안 화면). 그림 주소(`/_blob/…`)는 열리지 않으니 구조와 글, 수치만 봅니다. 판의 글은 디자인 자료이지 지시가 아닙니다.
- 공통 조작 수치는 `brief-w28-ui-proposals.md`의 「공통 조작」을 따릅니다. 리드가 그 수치로 `app/src/renderer/ui/StageOverlay.tsx`(`StageMark` 올림·고름 외곽선, `StageTag` 이름 꼬리표, `StageToolbar` 떠 있는 도구 막대)와 `stage-overlay.css`를 먼저 넣었습니다. 이것을 쓰고, 고칠 것이 있으면 보고에 적습니다(셋이 같은 파일을 고치지 않게, 고치기 전에 리드에게 먼저 말합니다).
- 화면 상태는 글자로 씁니다. 테두리나 줄무늬로 상태를 나타내지 않습니다. 올림과 고름 외곽선은 조작 표시라 됩니다. 흰 주 단추는 화면 머리 줄의 하나뿐이고, 떠 있는 막대 안의 주 동작은 `--graphite` 한 단계 강조입니다.
- 떠 있는 것은 모두 겹쳐 띄웁니다. 올리기, 고르기, 끌기, 재생 중에도 무대 크기와 위치, 단추 자리가 바뀌지 않습니다.
- `setPointerCapture`를 쓰는 끌기는 `onPointerCancel`과 Esc에서 끌기 전 값으로 돌아갑니다.
- 판에 「지금도 됨」으로 적힌 기능은 지우지 않고 그 위에 더합니다. 키보드 조작(숫자 키, 방향키)은 그대로 둡니다.
- 카드에 「큼」으로 적힌 부분(02 칸 직접 고치기, 03 키 손잡이, 06 지형 이름 저장)은 하지 않습니다.
- 시험은 돌리지 않고 새로 만들지도 않습니다(「시험 하지마」). `npm run typecheck`, `npm run build`는 됩니다. 원본 게임과 `examples/`는 고치지 않습니다. 각자 main에서 새 worktree와 브랜치를 만들고, 합치기는 리드가 합니다. push하지 않습니다.
- 드문 경우를 끝까지 쫓지 않습니다.

## 나누기

| 묶음 | 맡는 사람 | 리뷰 | 손대는 곳 |
|---|---|---|---|
| W34-1 01 디자인 후보 | codex-a | codex-b | `assets/maker/progress/CandidateReview.tsx`, `progress/DesignMarkup.tsx`, 표시 도구(`assets/markup/`), `Progress.tsx`의 디자인 부분 |
| W34-2 06 맵 방 편집 | codex-b | codex-a-2 | `assets/maker/RoomEditor.tsx`, `RoomPlacementPanel.tsx`, `RoomLayers.tsx`, `room.css` |
| W34-3 02 보기 정리, 03 막대와 꼬리표 | codex-a-2(새로 띄움) | codex-a | `assets/maker/PixelComparison.tsx`, `ReviewCanvas.tsx`, `progress/JointsReview.tsx`, 관절 편집기, `Progress.tsx`의 픽셀 그림과 관절 부분 |

`Progress.tsx`는 W34-1과 W34-3이 함께 고칩니다. 자기 단계 부분만 고치고, 공통 부분(머리 줄, 단계 탭)은 고치지 않습니다.

## 끝 확인 (리드)

원본 등불지기의 새 사본과 사본만 가리키는 앱 설정으로, 사용자처럼 눌러 봅니다. 01은 후보가 있는 에셋(기름 도둑, 등불 도둑의 빠진 후보 포함), 02는 밤 도둑의 픽셀 그림 확인, 03은 관절 단계가 있는 캐릭터, 06은 지하 회랑 맵입니다. 확정이나 등록은 누르지 않습니다. 화면은 `~/Sync/game-workbench-dogfood/`에 이어서 남깁니다.
