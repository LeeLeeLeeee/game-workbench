P1 0건, P2 3건, P3 3건

### P2 · 동작 재생 검토와 아이템 마무리는 첫 번째 끊김에 종료됩니다

**재현**　가4가 인용한 G-020과 G-027은 `clip.py review`가 `draft.aseprite`를 내보내던 사례입니다. 이 경로에서는 브리지가 PNG를 쓴 뒤 완료 응답 없이 끊기면 재시도 없이 `failed`를 기록합니다. 아이템 마무리도 내보내기 한 번이 실패하면 `cause` 없이 끝납니다. 이번 재시도는 `touch.py`를 통해 실행한 04 손질에만 적용됩니다. [실측 기록 gaps.md:171](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/docs/game-cycles/gaps.md:171) · [review.py:311](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/tools/animate/clip_pkg/review.py:311) · [cli.py:113](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/tools/animate/clip_pkg/cli.py:113) · [finalize.py:59](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/tools/make/kinds/finalize.py:59)

**고칠 방향**　두 경로에서도 끊긴 저장 또는 내보내기만 같은 입력으로 한 번 더 실행하고, 다시 끊기면 도구 실패를 기록하세요. 프레임 수·캔버스·팔레트 검사는 재시도 범위 밖에 두면 그림 문제를 구분할 수 있습니다.

### P2 · 브리지와 CLI를 모두 찾지 못하면 04가 성공을 반환합니다

**재현**　브리지로 사전 검사를 통과한 뒤 연결이 사라지고 에이전트가 로컬 CLI도 찾지 못하는 경우입니다. `touch.py`는 기존 `base.aseprite`의 손수정을 읽지 않고 03 그림과 패치만으로 `base.png`를 다시 씁니다. 파일 쓰기를 메모리로 대체해 실행한 결과, 종료 코드는 `0`, `checks.json`의 `aseprite.ok`는 `true`였고 `status.finish`는 호출되지 않았습니다. 지침에는 에이전트가 검사 설명을 읽고 실패를 따로 기록하라고 되어 있습니다. [touch.py:528](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/tools/make/touch.py:528) · [touch.py:587](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/tools/make/touch.py:587) · [04-touch.md:87](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/tools/make/steps/04-touch.md:87)

**고칠 방향**　실행 경로를 한 번 더 확인한 뒤에도 둘 다 없으면, PNG를 쓰기 전에 기존 도구 실패 처리로 보내 `failed`와 `cause: tool`을 기록하세요.

### P2 · 할 일에서 다시 요청하면 실패 직전의 손수정을 이어받지 못합니다

**재현**　아이템의 `04-touch/base.aseprite`를 손으로 고친 뒤 내보내기를 두 번 실패시킵니다. 할 일은 올바르게 ‘막힘’을 표시하고, ‘다시 요청’도 04부터 시작합니다. 다만 이 버튼은 작업본과 `patches.json`을 `_attempt-<n>`으로 옮깁니다. 02·03은 보존되지만 새 시도의 그림에는 04 손수정이 빠집니다. Python 시험은 같은 폴더에 `status.start`를 직접 호출하므로 앱에서 누른 ‘다시 요청’과 경로가 다릅니다. [Progress.tsx:469](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/assets/maker/Progress.tsx:469) · [status.py:251](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/tools/make/status.py:251) · [test_touch.py:242](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/tools/make/tests/test_touch.py:242)

**고칠 방향**　`04-touch`가 `tool`로 멈췄을 때는 ‘현재 손질 파일로 재시도’를 제공하세요. 이 동작으로 저장·내보내기를 마친 뒤 손수정이 정확히 한 번 반영되는지 앱 경로에서 검사할 수 있습니다.

### P3 · 필수 사전 검사는 한 번만 끊겨도 제작을 중단합니다

**재현**　04를 시작하기 전 실행하는 작은 왕복 검사에서 저장 호출에 SIGTERM 오류를 주자 첫 호출에서 종료됐습니다. RUNBOOK은 이때 제작을 중단하도록 지시하므로 `touch.py`의 재시도에 도달하지 않습니다. [aseprite_io.py:199](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/tools/make/aseprite_io.py:199) · [RUNBOOK.md:48](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/tools/make/RUNBOOK.md:48)

**고칠 방향**　사전 검사에서도 끊긴 저장·내보내기를 한 번 더 실행하세요. 두 번 실패하면 사전 검사에서 막혔다는 기존 안내를 유지하면 됩니다.

### P3 · 내보낸 픽셀이 달라도 기존 손질 파일을 교체합니다

**재현**　임시 Aseprite 파일에서 내보낸 PNG의 한 픽셀만 기대값과 다르게 돌려줬습니다. `aseprite.ok`는 `false`였지만, `touch.py`는 임시 파일로 `base.aseprite`를 교체하고 달라진 픽셀을 `base.png`에 쓴 뒤 `0`을 반환했습니다. 출력 크기를 다르게 주면 이번에는 사용자가 캔버스 변경을 되돌리라는 메시지로 끝나고 단계 실패도 기록하지 않았습니다. [touch.py:145](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/tools/make/touch.py:145) · [touch.py:543](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/tools/make/touch.py:543)

**고칠 방향**　임시 파일의 출력 크기와 픽셀이 `03 + 패치`와 일치한 뒤에만 작업본을 교체하세요. 사용자가 편집한 원본을 읽을 때와 도구가 방금 만든 임시 파일을 검증할 때의 오류 안내도 구분해야 합니다.

### P3 · CLI로 전환하면 다른 Aseprite 설치본이 선택될 수 있습니다

**재현**　앱과 에이전트의 `PATH`에서 서로 다른 Aseprite가 먼저 잡히는 환경에서 첫 시도 뒤 브리지를 끊습니다. 재시도는 같은 대상 파일을 사용하지만, Python이 실행 파일을 다시 검색하므로 앱이 쓴 설치본과 다른 버전으로 저장하거나 내보낼 수 있습니다. [asepriteBridge.ts:84](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/maker/asepriteBridge.ts:84) · [executable.ts:110](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/agents/executable.ts:110) · [aseprite_io.py:37](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/tools/make/aseprite_io.py:37)

**고칠 방향**　앱이 선택한 실행 파일 경로를 에이전트에 전달해 CLI 재시도에서도 사용하세요. 같은 설치본을 실행할 수 없으면 그 경로와 실패 이유를 진단에 남기세요.

### 확인한 동작

- 셸 자식 프로세스에 실제 SIGTERM을 보냈습니다. 04 재시도 함수는 첫 호출만 끊기면 두 번째 호출에서 성공했고, 두 호출 모두 끊기면 두 번에서 멈춰 `exit=-15`를 전달했습니다.
- 04의 일반 저장·내보내기 예외 경로는 임시 파일에서 작업하므로 두 번 모두 예외가 나면 기존 `base.aseprite`를 교체하지 않습니다. 팔레트 밖 색·외곽선·외톨이 점 검사는 이 예외 처리 밖에 있습니다. 할 일은 기록된 `tool` 원인을 실행 중에는 ‘주의’, 종료 후에는 ‘막힘’으로 표시합니다. [touch.py:539](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/tools/make/touch.py:539) · [agentTarget.ts:151](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/maker/agentTarget.ts:151)
- `tools/agent/run`으로 허용 폴더를 지정해 `touch.py --help`가 실행되는 것을 확인했습니다. 래퍼는 `touch.py`와 `clip.py`를 허용하고, 그 Python 도구가 자식 프로세스로 실행하는 CLI에는 별도 명령 필터를 적용하지 않습니다. [tools/agent/run:24](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/tools/agent/run:24) · [tools/agent/run:69](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/tools/agent/run:69)
- 읽기 전용으로 기존 Python 진단 시험 1건을 실행해 통과했습니다. 커밋에 추가된 Python 시험은 PNG를 `.aseprite` 대역으로 쓴 뒤 예외를 주입합니다. 새 앱 시험은 요청 문구를 검사하고, 기존 할 일 시험은 `cause: tool`을 직접 넣습니다. 실제 Workbench의 120초 종료부터 앱의 재시도까지 이어지는 통합 동작은 검증되지 않았습니다. [test_touch.py:210](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/tools/make/tests/test_touch.py:210) · [maker-requests.test.ts:216](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/tests/unit/maker-requests.test.ts:216) · [todo-review.test.ts:147](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/tests/unit/todo-review.test.ts:147)