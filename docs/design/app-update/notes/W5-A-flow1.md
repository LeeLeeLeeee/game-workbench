# 방 편집 작업 흐름

수정 전에는 실제 확인 담당이 먹물 서고에서 찍은 화면을 사용했습니다. 벽과 출구의 수정 전 화면은 `20f4099`의 Electron 앱을 띄워 찍었습니다. 수정 후 화면은 방·에셋 시험 데이터를 불러온 Electron 앱에서 Playwright가 찍었습니다. [수정 전 리뷰](https://github.com/LeeLeeLeeee/game-workbench/blob/a44a5ab/docs/design/app-update/reviews/W5-flow1.md)

| # | 화면에서 확인한 동작 | 전 | 후 |
|---|---|---|---|
| 1 | 등록된 방을 열면 다시 넣을 수 없다는 안내가 머리 줄에 바로 보입니다. | [방 열기](W5-A-flow1/flow1-02-room-editor.png) | [등록 상태](W5-A-flow1/after-registered.png) |
| 2 | 놓기 화면에서 게임에 넣기 버튼 옆의 통행 확인을 누릅니다. 확인 뒤에는 게임에 넣을 수 있습니다. | [새 방](W5-A-flow1/flow1-21-new-room.png) | [통행 확인](W5-A-flow1/after-pass.png) |
| 3 | 방 ID와 화면 이름을 따로 적습니다. 한글을 방 ID에 적으면 입력칸 아래에 허용하는 문자가 표시됩니다. | [이름 오류](W5-A-flow1/flow1-20-name-korean.png) | [방 ID 안내](W5-A-flow1/after-form.png) |
| 4 | 등록 캐릭터를 고르면 무대에서 놓을 칸을 누르라는 안내가 나옵니다. | [캐릭터 고르기](W5-A-flow1/flow1-04-picked-hero.png) | [놓을 칸 안내](W5-A-flow1/after-picked.png) |
| 5 | 빈 칸을 누르면 선택이 풀리고 배치는 그대로 남습니다. 배치를 끌거나 발밑 좌표를 바꿔 옮깁니다. | [선택된 배치](W5-A-flow1/flow1-07-placed-prop.png) | [선택 해제](W5-A-flow1/after-deselected.png) |
| 6 | `player`와 `spawn`을 고르거나 직접 적습니다. 저장한 꼬리표가 목록에 표시됩니다. | [꼬리표 입력](W5-A-flow1/flow1-12-tag-player.png) | [꼬리표와 목록](W5-A-flow1/after-tag-order.png) |
| 7 | 앱을 다시 켠 뒤 작업 파일이 있는 방을 열면 방 편집이 먼저 보입니다. 게임에 넣은 직후에도 편집 화면에서 결과를 봅니다. | [재실행](W5-A-flow1/flow1-16-after-restart.png) | [다시 연 방](W5-A-flow1/after-reopened.png) · [등록 직후](W5-A-flow1/after-published.png) |
| 8 | 새 방 입력 화면에 이어받을 지형과 타일셋, 비워 두는 배치를 적었습니다. | [새 방 입력](W5-A-flow1/flow1-19-new-room-dialog.png) | [이어받는 내용](W5-A-flow1/after-form.png) |
| 9 | 프롭과 인물 위치를 목록에서 칸 좌표로 읽습니다. 선택한 항목의 발밑 좌표는 px로 편집합니다. | [서로 다른 좌표 단위](W5-A-flow1/flow1-07-placed-prop.png) | [목록과 상세 좌표](W5-A-flow1/after-tag-order.png) |
| 10 | Godot 장면 버튼과 여는 중 표시가 머리 줄 바로 아래에 보입니다. 화면 시험은 장면 파일을 실제로 만들고, 캡처할 때는 Godot 열기 응답을 대체했습니다. 별도 시험에서 Godot으로 장면을 그려 픽셀을 비교했습니다. | [장면 버튼](W5-A-flow1/flow1-14-open-godot.png) | [Godot을 여는 중](W5-A-flow1/after-godot.png) |
| 11 | 목록에서 Delete 또는 Backspace로 빼고, ⌘Z와 ⇧⌘Z로 되돌리거나 다시 합니다. Windows와 Linux에서는 Ctrl을 씁니다. 입력칸에서는 글자 편집 키로 동작합니다. | [되돌리기 버튼](W5-A-flow1/flow1-10-undo.png) | [편집 단축키](W5-A-flow1/after-keyboard.png) |
| 12 | 인물을 끌어 옮겨도 프롭과 인물이 놓은 순서대로 남습니다. | [이동 뒤 순서](W5-A-flow1/flow1-08-dragged.png) | [놓은 순서](W5-A-flow1/after-tag-order.png) |
| 13 | 한글 화면 이름이 목록 카드에 표시됩니다. 이름을 비우면 원래 방 이름 다음에 번호를 붙입니다. | [영문 ID 카드](W5-A-flow1/flow1-26-map-filter.png) | [한글 이름 카드](W5-A-flow1/after-card.png) |

벽 도구에서 벽 세트가 필요한 이유와 칠할 칸을 고르는 방법을 읽을 수 있습니다. 무대에서 방향키로 칸을 옮기고 Enter로 칠하거나 지웠습니다. [전](W5-A-flow1/before-wall.png) · [세트가 없을 때](W5-A-flow1/after-wall-disabled.png) · [칠할 때](W5-A-flow1/after-wall.png)

출구 추가와 이동은 버튼을 누른 뒤 칸을 고릅니다. Esc로 취소하고 방향키와 Enter로 칸을 정했습니다. 출구를 옮겨도 목록의 순서는 유지됐습니다. [전](W5-A-flow1/before-exit.png) · [후](W5-A-flow1/after-exit.png)
