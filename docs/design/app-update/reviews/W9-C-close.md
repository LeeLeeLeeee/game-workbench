닫는 확인 · 안 고쳐짐 0건, 새 P1 0건, 새 P2 1건

## 기존 지적

| 지적 | 판정 | 근거 |
|---|---|---|
| Astra P1 · 바위 경계 픽셀 | 고쳐짐 | C6 노트에 현재 게임과 그림을 일치시키기 위해 숨긴 갱도 70칸에 걸친 바위 경계 1,407픽셀을 남긴다고 기록했다. 리드의 결정대로 기록만 확인했다. [W9-C6.md:7](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/docs/design/app-update/notes/W9-C6.md:7) |
| Astra P2-1 · 타일 미연결 방의 바닥 보존 | 고쳐짐 | 등록된 바닥에서 빈 땅만 숨기자 그 칸의 알파는 0이 됐고, 옆 바위의 RGB는 원본 `(11, 22, 33)`을 유지했다. [roomGround.ts:24](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/shared/maker/roomGround.ts:24) |
| Astra P2-2 · 멈춘 Python 시험 이름 | 고쳐짐 | 시험 준비 단계에서 시간 초과를 재현하자 로그에 `tools/make/tests/test_pipeline.py::test_design_to_parts`가 찍혔고 종료 코드는 1이었다. [run-all.mjs:84](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/tests/run-all.mjs:84) |
| Astra P2-3 · ‘문제 있음’ 카드의 표시 파일 누락 안내 | 고쳐짐 | 3판 방의 등록 검사는 “벽·빛·통행이 나오지 않습니다”를 먼저 알리고, 이어서 게임 폴더에 `workbench-map.json`이 없다고 설명한다. E2E에도 ‘문제 있음’ 카드를 눌러 이 문구를 확인하는 절차가 있다. [map.ts:189](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/shared/maker/map.ts:189) · [map-registration-notice.spec.ts:216](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/tests/e2e/map-registration-notice.spec.ts:216) |
| Astra P3 · 강제 종료를 빠뜨려도 통과하던 시험 | 고쳐짐 | 시간 초과 뒤 다음 단계가 실행됐고, 자식이 스스로 끝날 때 찍는 문구는 없었다. 강제 종료 호출만 메모리에서 빼자 그 문구가 출력돼 새 검사가 결함을 잡는다. [run-all.test.ts:24](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/tests/unit/run-all.test.ts:24) |
| Opus P3-1 · 심볼릭 링크로 실행하면 시험 생략 | 고쳐짐 | 실제 심볼릭 링크가 포함된 경로로 실행해 `main()`의 첫 작업까지 진입하는 것을 확인했다. 실행기는 링크를 푼 경로로 직접 실행 여부를 판별한다. [run-all.mjs:156](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/tests/run-all.mjs:156) |
| Opus P3-2 · E2E 시간 초과 뒤 Electron 창이 남음 | 고쳐짐 | 실행기가 먼저 프로세스 그룹에 `SIGTERM`을 보내 Playwright가 Electron을 닫을 시간을 2초 준다. 신호를 받고도 계속 도는 시험용 프로세스가 이후 강제 종료되는 것까지 확인했다. [run-all.mjs:56](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/tests/run-all.mjs:56) |
| Opus P3-3 · ‘발 디딜 곳’ 맞춤법 | 고쳐짐 | 편집 화면과 E2E가 모두 “발 디딜 곳이 없습니다”를 쓴다. [RoomEditor.tsx:1112](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/renderer/assets/maker/RoomEditor.tsx:1112) · [room-editor.spec.ts:1217](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/tests/e2e/room-editor.spec.ts:1217) |

## 새 P2 · 마지막 타일셋을 ‘쓰지 않음’으로 바꿔도 바닥에 그 타일이 남는다

타일셋 하나를 연결해 등록한 옆모습 방에서 ‘쓰지 않음’을 선택하고, 지형을 바꾸지 않은 채 저장한 뒤 방을 다시 연다. 타일 연결은 사라지지만 편집기는 이전에 등록한 바닥 PNG를 다시 고른다. Godot 확인 장면과 게임 등록도 이 그림을 사용한다. [RoomEditor.tsx:1405](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/renderer/assets/maker/RoomEditor.tsx:1405) · [roomEditor.ts:279](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/main/maker/roomEditor.ts:279) · [확인 장면:1206](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/main/maker/roomEditor.ts:1206) · [게임 등록:1057](/Users/iyeonghyeon/agent-lab/game-workbench-rev2/app/src/main/maker/roomEditor.ts:1057)

두 커밋의 바닥 선택 코드를 같은 입력으로 실행했다. 같은 바위 픽셀에 `c82e5188`은 지형 대표색 `(68, 85, 102)`을 썼고, `116ced50`은 해제한 타일의 색 `(11, 22, 33)`을 썼다. 등록본에서 쓰던 마지막 타일셋을 사용자가 명시적으로 끄면 바닥을 다시 그려야 한다. 회귀 시험은 ‘쓰지 않음’으로 저장한 뒤 방을 다시 열었을 때와 게임에 넣었을 때의 바닥 픽셀을 확인하면 된다.

## 확인한 동작

- 직접 실행한 기능 검사 7건 중 6건 통과, 1건 실패, 0건 건너뜀. 실패는 위 새 P2의 바닥 픽셀 비교다.
- Node·웹 TypeScript 검사 2건 통과, 실패 0건, 건너뜀 0건. `git diff --check c82e5188..116ced50`도 통과했다.
- 읽기 전용으로 검토했다. 전체 `test:all`, 실제 Electron·Godot 창, 게임 폴더에 등록하는 절차는 실행하지 않았다.