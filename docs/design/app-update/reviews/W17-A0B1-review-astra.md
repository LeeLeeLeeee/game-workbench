P1 1건, P2 4건, P3 1건

1. **[P1 · D9] 02 일괄 칠하기가 기존 손수정을 지우고 되돌리기까지 막습니다.** 저장된 지형과 낙서가 모두 풀인 칸 하나를 손으로 흙으로 바꾼 뒤 `[낙서 재질로 다른 칸 칠하기]`를 누르면 재현됩니다. 칸이 다시 풀이 되면서 마지막 편집이 초안에서 빠지고 `[수정 되돌리기]`가 비활성화됩니다. 다른 칸에 손수정이 남아 있으면 버튼은 활성화되지만, 누르면 그 수정까지 지웁니다. 일괄 칠하기 직전의 초안을 보관해 한 번에 복원해야 합니다. 현재 E2E는 되돌린 뒤 손으로 칠한 칸까지 사라져야 통과합니다. [MapOutput.tsx:211](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/renderer/assets/maker/MapOutput.tsx:211) · [room-doodle-review.spec.ts:210](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/tests/e2e/room-doodle-review.spec.ts:210)

2. **[P2 · D4/D8] 요청에서 뺀 재질 칸은 02·05에서 ‘목록에 없는 칸’으로도 세지 못합니다.** 풀·흙·돌 중 풀과 흙을 한 칸씩 칠하고, 흙을 재질 목록에서 뺀 뒤 요청하면 재현됩니다. A0는 초안에서 빠진 흙을 1칸으로 세지만 요청용 `cells`에는 풀만 남깁니다. B1은 그 요청용 낙서만 비교하므로 02·05에서 0개를 표시합니다. AI에 보낼 칸은 지금처럼 걸러내고, 검토 화면은 해당 요청을 만들 당시의 제외 좌표도 읽어 집계해야 합니다. [roomDoodle.ts:142](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/shared/maker/roomDoodle.ts:142) · [RoomDoodleOverlay.tsx:16](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/renderer/assets/maker/RoomDoodleOverlay.tsx:16)

3. **[P2 · D8/D10] 05가 등록 프롭과 동명의 제작본을 읽어 겹침을 1개 대신 0개로 표시합니다.** 맵 설정에서 선택하지 않은 등록 프롭을 방 편집에서 추가하는 경우입니다. 등록된 2×1 상자를 `(0,0)`에 놓고 낙서의 `(1,0)`을 벽으로 칠합니다. 같은 이름의 제작본 발판이 1×1이면 맵 합성기는 등록본으로 상자를 그리지만, 05는 제작 폴더의 `prop.json`을 읽어 경고 없이 0개를 표시합니다. 발판도 해당 배치의 미리보기를 합성할 때 사용한 프롭에서 읽어야 합니다. [mapBackdrop.ts:133](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/renderer/assets/maker/mapBackdrop.ts:133) · [map.py:186](/Users/iyeonghyeon/agent-lab/game-workbench-t8/tools/make/map.py:186)

4. **[P2 · D8] 01 기본 보기에서 낙서를 켜도 후보의 방 배치가 보이지 않습니다.** 불투명한 맵 후보를 처음 열고 `[낙서 겹쳐 보기]`를 누르면 기본값인 실루엣 필터가 그대로 남습니다. 바닥과 벽이 같은 색으로 보여 `[원래 그림]`까지 눌러야 낙서와 후보를 비교할 수 있습니다. 맵 후보에서 겹쳐 보기를 켤 때 원래 그림을 함께 표시하면 한 번에 비교할 수 있습니다. [Progress.tsx:844](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/renderer/assets/maker/Progress.tsx:844) · [maker.css:2115](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/renderer/assets/maker/maker.css:2115)

5. **[P2 · D8] 02 실패 화면에서 01 후보를 다시 고를 때 겹쳐 보기 버튼이 빠집니다.** 01 후보를 고른 뒤 02 변환이 실패하면 `[칸 색상표]` 화면에 01 후보가 다시 나옵니다. 이때 현재 단계 ID는 `02-pixel`이어서 후보는 고를 수 있지만 낙서는 볼 수 없습니다. 후보를 그릴 때 쓰는 `pickStep`을 기준으로 겹쳐 보기도 열어야 합니다. [Progress.tsx:322](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/renderer/assets/maker/Progress.tsx:322) · [Progress.tsx:688](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/renderer/assets/maker/Progress.tsx:688)

6. **[P3 · D8] 01 재요청 직후 새 후보에 이전 낙서가 잠시 겹칠 수 있습니다.** 겹쳐 보기를 켠 상태에서 같은 방의 낙서를 고쳐 재요청하고 새 후보 이미지가 새 낙서의 IPC 응답보다 먼저 표시되면 재현됩니다. 훅은 게임과 에셋 이름만 같으면 직전 결과를 반환합니다. 읽은 결과에 요청 버전을 함께 기록하고 현재 버전과 일치할 때 표시해야 합니다. [RoomDoodleOverlay.tsx:22](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/renderer/assets/maker/RoomDoodleOverlay.tsx:22)

## 확인한 동작

- 대상 커밋에서 `npm run typecheck` 통과. 관련 단위 시험은 **43개 중 37개 통과, 6개 실패, 0개 건너뜀**입니다. 실패한 6개는 모두 `maker-maps.test.ts`에서 시험용 임시 폴더를 만드는 중 `EPERM`으로 멈췄습니다.
- 메모리에서 실제 컴포넌트와 비교 함수를 호출해 **4개 조건**을 재현했습니다. 손수정 후 되돌리기 비활성화, 요청 전후 누락 수 1→0, 발판 크기에 따른 겹침 수 1→0, 새 요청을 읽는 동안 이전 판 반환입니다. 01 실루엣과 02 실패 화면은 렌더링 조건과 CSS로 확인했습니다.
- 읽기 전용 환경이라 Electron E2E 4개는 실행하지 않았고, 리뷰 파일은 저장하지 못했습니다.