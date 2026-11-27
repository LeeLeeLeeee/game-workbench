P1 1건, P2 4건, P3 1건

### 1. [P1] 검토 중인 타일셋을 지난 수정 요청으로 다시 덮어쓸 수 있습니다

[tileset_edit.py:51](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/tools/make/tileset_edit.py:51) · [tileset_edit.py:94](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/tools/make/tileset_edit.py:94)

**재현** — 임시 복사본에서 05 단계가 `needs_review`인 상태로, 직전 요청이 표시한 타일에 다른 패치를 전달했습니다. 새 수정 요청을 받지 않았는데도 검사를 통과해 첫 PNG 저장 지점에 도달했습니다. 이 지점에서 쓰기를 가로챘습니다. 그대로 진행하면 작업 PNG, `tiles.aseprite`, 검토 이미지가 다시 생성되어 사용자가 검토하던 결과나 손수정이 바뀔 수 있습니다.

**고칠 방향** — 현재 수정 요청의 `pending`·`running` 단계에서만 패치를 적용하고, `needs_review`에서는 조회만 허용합니다. 이미 적용한 패치를 재시도하면 기존 검사 결과를 반환하고, 다른 패치는 앱에서 새 수정 요청을 받은 뒤 적용합니다.

### 2. [P2] 정상 수정 중에도 표시하지 않은 타일의 손수정을 잃을 수 있습니다

[tileset_edit.py:68](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/tools/make/tileset_edit.py:68) · [tileset_edit.py:91](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/tools/make/tileset_edit.py:91)

**재현** — `running` 상태에서 편집기가 시트를 읽은 직후, 메모리로 대체한 원본 파일에서 표시 대상 밖인 첫 번째 타일의 픽셀 하나를 바꿨습니다. 편집기는 처음 읽은 시트로 전체 PNG를 저장해 그 픽셀을 옛 색으로 되돌렸습니다. 표시한 타일에 이미 적용된 패치를 다시 전달했을 때도 같은 결과였습니다.

**고칠 방향** — 읽은 뒤 원본이 바뀌면 저장을 중단하고 다시 읽게 합니다. 변경 확인과 파일 교체 사이에도 다른 저장이 끼어들지 않도록 보호하고, 바뀐 픽셀이 0개면 저장을 건너뜁니다.

### 3. [P2] 명령 거부 한 번이 이후의 정상 진행과 실제 실패 사유를 가립니다

[runner.ts:411](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/agents/runner.ts:411) · [agentTarget.ts:92](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/maker/agentTarget.ts:92)

**재현** — 명령 거부 뒤 허용된 `--read`가 성공한 출력을 파서에 넣었습니다. 이어 거부 시점보다 나중에 기록된 `running` 상태로 앱의 단계 표시 함수를 실행했는데도 화면 문구는 `막힘`이었습니다. 단계가 이후 `cause: design`으로 실패한 경우에도 앞선 명령 거부가 표시됐습니다.

**고칠 방향** — 거부가 발생한 단계와 시각을 기록합니다. 조회 성공만으로 막힘을 해제하지 말고, 이후 단계 진행이 확인되면 거부 기록을 이력으로 옮깁니다. 더 최근에 기록된 실패 사유는 화면에 우선 표시합니다.

### 4. [P2] 편집 도구가 없어 작업을 멈춰도 실행 성공으로 처리합니다

[activity.ts:140](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/agents/activity.ts:140) · [activity.ts:162](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/agents/activity.ts:162)

**재현** — Codex 파서에 `status: "failed"`와 `tool unavailable` 오류가 있는 MCP 호출 완료 이벤트를 넣었지만 막힘 기록이 생기지 않았습니다. 이어 “타일 그림을 편집할 허용 도구가 없어 여기서 멈춥니다”라는 응답 뒤 정상 종료 이벤트를 넣으면 성공으로 끝났습니다. Claude도 같은 응답 뒤 `result`가 `success`이면 성공으로 처리했습니다. 별도로 단계 실패를 기록하지 못한 경우에 G-077의 막힘이 누락됩니다.

**고칠 방향** — 구조화된 도구 실패를 기록하고, 두 에이전트 모두 단계 상태 파일을 쓸 수 없는 경우에도 앱에 `blocked` 종료 결과를 전달할 수 있게 합니다. 앱은 이 결과로 작업 완료 여부를 판단해야 합니다.

### 5. [P2] U4 노트의 성공 수치가 원본에서 재현되지 않고 테스트도 성공 경로를 검증하지 않습니다

[U4.md:19](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/docs/design/app-update/notes/U4.md:19) · [test_tileset_edit.py:57](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/tools/make/test_tileset_edit.py:57)

**재현** — 게임의 보존본과 픽셀이 일치하는 `_attempt-1`에 기록된 패치를 적용했습니다. 3개 타일에서 25·22·154픽셀이 바뀌고 마스크 검사는 통과했지만, 이웃 경계 검사는 적용 전 128쌍 모두 통과에서 적용 후 6쌍 실패로 바뀌었습니다. 같은 패치로 128쌍이 모두 통과한 입력은 `_attempt-2`였습니다. 현재 테스트는 종료 코드 `1`과 경계 실패를 기대하므로 Aseprite 검사까지 함께 실패해도 통과합니다.

**고칠 방향** — 노트에 사용한 입력을 명시하고 실패 사례와 별도로 성공 테스트를 추가합니다. `_attempt-1`에서는 경계를 건드리는 패치 항목 4개를 뺀 197픽셀 수정으로 마스크와 이웃 128쌍이 모두 통과했습니다. 이 입력으로 종료 코드 `0`과 Aseprite 저장·재검사 성공까지 검증할 수 있습니다.

### 6. [P3] ‘직접 실행하기’에서 복사한 지침대로는 타일 조회도 실행되지 않습니다

[05-tileset.md:13](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/tools/make/steps/05-tileset.md:13) · [commands.ts:14](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/maker/commands.ts:14)

**재현** — 앱이 설정하는 `WB_AGENT_SCOPE`가 없는 터미널에서 지침의 `tools/agent/run … --read 3`을 실행하면 종료 코드 `126`으로 거부됩니다. 같은 지침의 실패 기록 명령도 이 래퍼를 사용합니다.

**고칠 방향** — 공통 RUNBOOK처럼 앱이 시작한 실행에는 `tools/agent/run`을, 사용자가 직접 연 터미널에는 `python3 tools/make/tileset_edit.py …`를 안내합니다. 실패 기록 예시에도 같은 구분을 적용합니다.

### 기존 문제 · 건수에서 제외

[tileset.py:261](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/tools/make/tileset.py:261) · [tileset_edit.py:60](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/tools/make/tileset_edit.py:60)

부모 커밋의 허용 명령부터 PNG 저장 코드까지 추적했습니다. 최종 출력 파일이 심볼릭 링크이면 저장 대상이 에셋 폴더 밖이나 확정한 그림으로 이어질 수 있습니다. 새 편집기도 같은 저장 함수를 호출합니다. 실제 외부 파일 쓰기는 수행하지 않았습니다. 각 출력의 최종 목적지를 검사하고 보호 대상이나 폴더 밖으로 이어지는 저장을 거부해야 합니다.

### 확인한 동작

- 실제 래퍼에서 표시된 타일 인덱스 `3`, `14`, `15`의 조회는 성공했고, 표시되지 않은 `2`의 조회는 종료 코드 `2`로 거부됐습니다.
- 기존 `/tmp` 복사본을 입력으로 사용해 실제 픽셀 수정 함수와 마스크·이웃 검사를 실행했습니다. 패치 자체가 바꾼 픽셀은 표시된 세 타일 안에 있었습니다.
- 게임 폴더, 임시 복사본, 작업 트리의 파일은 수정하지 않았습니다. 쓰기 경합은 메모리에서 재현했습니다. Aseprite의 실제 저장·재열기는 검증하지 못했고, 임시 복사본에 남아 있던 검사 결과에서도 Aseprite 항목은 실패 상태였습니다.