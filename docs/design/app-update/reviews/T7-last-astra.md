P1 1건, P2 2건, P3 3건

`7576dc1`에서 남은 기존 발견 2건(P1 1건, P2 1건)과 수정으로 새로 생긴 문제 4건(P2 1건, P3 3건)을 합산했습니다.

| 앞 발견 | 판정 | 재현 결과 |
|---|---|---|
| P1-1 설정 경로의 대소문자 | 고쳐짐 | 실제 Mac 볼륨에서 `archive_tiles`를 `ARCHIVE_TILES`로 바꿔도 등록 목록에 `review`가 남았습니다. 두 표기 모두 `_attempt-1`이 정리 후보에서 빠졌고, 이전 목록으로 정리를 요청해도 휴지통 함수 호출은 0회였습니다. |
| P1-2 일괄 정리 도중 보호 대상이 된 폴더 | 덜 고쳐짐 | A를 옮기는 동안 `B/characters`를 캐릭터 폴더로 지정하거나 B의 제작 단계를 `needs_review`로 바꾸면 B를 건너뛰었습니다. 다만 **B의 용량을 재는 동안** 설정을 `B/characters`로 바꾸면 B까지 옮겼습니다. 이동 직전 등록 목록에 보였던 `knight`가 이동 뒤 사라졌습니다. [cleanup.ts:199](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/cleanup.ts:199) |
| P2-1 지난 시도 안의 심볼릭 링크 | 덜 고쳐짐 | 설정이 `_attempt-1/characters` 링크를 직접 가리키면 보호됐습니다. **설정 경로 → `_attempt-1/characters` → `assets/characters`** 순서로 링크를 두 번 거치면 `_attempt-1`이 자동 선택됐습니다. 옮긴 뒤 원본 `knight`는 남았지만 게임의 등록 목록은 비었습니다. [cleanup.ts:146](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/cleanup.ts:146) |
| P3-1 Aseprite의 끝난 작업 일부만 보호 | 고쳐짐 | A만 보호하자 ‘끝난 작업 2개’가 ‘끝난 작업 1개’로 바뀌었고 용량도 B만큼 표시됐습니다. A를 보호하기 전에 받은 목록으로 정리해도 B만 옮겼습니다. |
| P3-2 이전 세션 실행의 종료 중복 통지 | 고쳐짐 | 멈추기 한 번을 요청하고 프로세스가 사라진 직후 상태를 조회했습니다. 조회값은 ‘멈추는 중’이었고, 구독자는 최종 상태로 ‘멈춤’을 한 번만 받았습니다. |
| P3-3 칸 이동 뒤 맵의 비활성 사유가 사라짐 | 고쳐짐 | 타일셋이 둘인 맵과 제작 뒤 프롭 PNG가 바뀐 맵에서 각각 오른쪽 방향키를 눌렀습니다. 두 경우 모두 상태 줄은 `지형 칸 현재 1, 0`으로 바뀌고, 버튼이 꺼진 이유는 별도 문단에 남았습니다. |

### 이번 수정에서 새로 생긴 문제

1. **P2 — 일괄 정리가 폴더 하나를 옮길 때마다 게임 전체를 다시 읽습니다.** 에셋 150개에 확정한 단계의 지난 시도를 하나씩 두고 150개를 모두 정리했습니다. 정리 요청 한 번에 메인 프로세스가 `status.json`을 동기로 읽은 횟수는 `767a444`에서 150회, `7576dc1`에서 **22,650회**였습니다. [cleanup.ts:184](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/cleanup.ts:184)

2. **P3 — Aseprite 작업 묶음에서 건너뛴 폴더가 결과에 누락됩니다.** ‘끝난 작업 2개’를 고르고 A를 옮기는 동안 B를 보호 대상으로 바꿨습니다. B는 남았지만 결과는 `이동 1, 건너뜀 0`이었습니다. 화면에도 한 개를 옮겼다는 문구만 나옵니다. [cleanup.ts:209](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/cleanup.ts:209) · [CleanupTab.tsx:87](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/cleanup/CleanupTab.tsx:87)

3. **P3 — 복구한 실행에 멈추기 요청이 겹치면 ‘멈춤’을 두 번 통지합니다.** 첫 멈추기로 프로세스가 사라진 뒤, 첫 요청이 반환되기 전에 같은 실행에 두 번째 멈추기를 요청했습니다. 이전 커밋은 두 번째 요청을 거절했습니다. 이번 커밋은 두 요청 모두 성공을 반환하고 같은 실행의 ‘멈춤’을 두 번 보냈습니다. [runner.ts:344](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/main/agents/runner.ts:344)

4. **P3 — 맵 버튼이 꺼진 이유가 접근성 상태 알림에서 빠졌습니다.** 제작 뒤 프롭 PNG가 바뀐 맵을 열고 그림 확인이 끝난 뒤 DOM을 검사했습니다. 이전에는 사유가 `role="status"`에 들어갔습니다. 이번에는 일반 문단에만 표시되고 ‘바탕 재질 빼기’ 버튼의 접근성 설명에도 연결되지 않습니다. [MapOutput.tsx:175](/Users/iyeonghyeon/agent-lab/game-workbench-w1-ux/app/src/renderer/assets/maker/MapOutput.tsx:175)

실제 파일은 읽기만 했습니다. 폴더 이동과 설정 변경은 메모리 파일시스템에서, 프로세스 종료는 생존 상태를 모의해 재현했습니다. 맵은 실제 React 컴포넌트를 jsdom에 렌더링해 확인했습니다. Electron 전체 E2E와 화면 읽기 프로그램의 음성 출력은 검증하지 않았습니다.