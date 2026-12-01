P1 0건, P2 3건, P3 3건

### P2 · 한 게임만 필요한 등록 시험이 다른 게임까지 없으면 건너뛴다

먹물 서고의 고정 커밋만 있는 환경에서는 방 등록에 승인이 필요한지 확인하는 시험이 잿불 광부가 없다는 이유로 건너뛴다. 이 시험의 `fixture()`는 먹물 서고만 읽는다. Godot 시험도 게임별로 8개 에셋을 내보내지만, 공통 `skipIf` 때문에 두 게임 모두 건너뛴다. 각 사례가 읽는 게임만 검사하고, 두 게임의 등록 16건을 합산하는 시험에서만 둘 다 요구하도록 고쳐야 한다. [map-registration.test.ts:79](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/unit/map-registration.test.ts:79) · [material-registration.test.ts:136](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/unit/material-registration.test.ts:136) · [registration-export.test.ts:64](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/godot/registration-export.test.ts:64)

### P2 · E2E가 재시도 끝에 통과하면 첫 실패를 통과로 집계한다

Playwright가 `flaky` 1건을 보고하고 종료 코드 0을 반환하는 경우를 실제 집계 함수에 넣었다. 결과는 **통과 1, 실패 0, `test:all` 종료 코드 0**이었다. 현재 E2E 설정의 재시도 횟수는 0이지만, 개별 시험에 재시도를 설정하면 이 경로가 열린다. `stats.flaky`를 실패에 합산하면 기존 종료 코드 판정도 1을 반환한다. [run-all.mjs:22](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/run-all.mjs:22)

### P2 · 자식 종료에 회귀가 생기면 회귀 시험도 `sleep`을 남긴다

가짜 에이전트가 자식에게 보내는 종료 신호만 무효화하고 호스트를 강제 종료했다. 에이전트는 사라졌고 `sleep 600`은 살아 있었다. 이때 시험의 `finally`는 이미 사라진 에이전트 PID를 검사하므로 살아 있는 자식에게 그룹 종료 신호를 보내지 않는다. 기록한 프로세스 그룹에 `SIGKILL`을 보내고, 그룹이 이미 사라졌다는 `ESRCH`만 무시하도록 고쳐야 한다. 재현에 사용한 자식은 별도로 정리했다. [agent-runner.test.ts:245](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/unit/agent-runner.test.ts:245)

### P3 · Homebrew 실행 파일이 nvm보다 먼저 선택되는지 확인하던 단언이 빠졌다

기존 시험은 Homebrew와 nvm 양쪽에 `claude`가 있으면 Homebrew 경로를 기대했다. 새 시험은 Homebrew 경로를 항상 없는 것으로 처리해 두 경로의 탐색 순서를 뒤집어도 통과한다. 실제 설치 상태에 의존하지 않도록 두 위치에 실행 파일이 있는 경우를 모의하고, Homebrew 경로가 선택되는지 확인하는 사례를 복원해야 한다. [agent-launch.test.ts:17](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/unit/agent-launch.test.ts:17)

### P3 · 재질 하나를 재등록할 때 이웃 에셋이 보존되는지 확인하는 범위가 줄었다

기존 시험은 전체 게임을 복사해 재질 하나만 v2로 이전한 뒤, 같은 재질을 다시 등록해도 모든 파일의 내용과 수정 시각이 그대로인지 확인했다. 새 복사본에는 다른 에셋이 없다. 따라서 재등록 과정에서 아직 v1인 이웃 에셋을 건드려도 단언이 통과한다. 전체 게임을 쓰는 Godot 시험은 8개 모두를 v2로 이전한 뒤 재등록한다. 이 단위 시험에 v1 이웃 에셋 하나를 포함하면 기존 검사를 복원할 수 있다. [material-registration.test.ts:87](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/unit/material-registration.test.ts:87) · [registration-export.test.ts:89](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/godot/registration-export.test.ts:89)

### P3 · 옛 등록기 비교가 `.import` 파일을 잘못된 키로 조회한다

v1의 `files`는 단계 폴더를 기준으로 `base.png`처럼 경로를 저장한다. 새 필터는 단계 폴더를 다시 붙인다. 예를 들어 `rock_crab`의 v1 기록에 `base.png.import`가 있어도 `04-touch/base.png.import`를 조회해 미등록 파일로 센다. 고정 커밋의 세 사례에는 해당 키가 없어 현재 시험은 통과한다. 기존처럼 `name in v1.files`로 조회하고, 이미 기록된 `.import`가 집계에서 빠지는 사례를 확인해야 한다. [registration-state.test.ts:183](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/unit/registration-state.test.ts:183)

### 확인한 동작

- 부위 시험은 **13 통과, 0 실패, 0 건너뜀**이었다. 고정 리그와 공격 계획으로 팔의 앞뒤 순서와 가려짐을 판정하는 시험 메서드 3개도 직접 실행해 **3 통과, 0 실패, 0 건너뜀**을 확인했다. 리그·계획·기준 그림 15개 파일은 기존 입력과 바이트가 같았다.
- 고정 커밋에서 구성되는 v1 등록 기록은 먹물 서고 8개, 잿불 광부 8개였다. 별도로 보관한 먹물 서고 타일셋 등록 기록도 원본과 바이트가 같았다. T2에서 시간 제한을 늘리거나 재시도를 추가한 변경은 없었다.
- 정상 감시기에서는 호스트를 강제 종료한 뒤 가짜 에이전트와 실제 `sleep` 자식의 PID가 모두 사라졌다. 집계기에 넣은 다섯 사례 중 일반 통과·건너뜀·시험 실패·실행기 비정상 종료는 기대대로 집계됐고, 재시도 통과 한 건에서만 첫 실패가 숨었다.
- 요청에 따라 전체 `test:all`은 실행하지 않았다. T4 노트에는 두 번 모두 종료 코드 0으로 기록돼 있다. 다만 첫 실행 중 선택 시험인 옛 등록기 비교를 수정했으므로, 노트에서 최종 코드로 확인되는 전체 통과는 두 번째 한 번이다. [W8-T4.md:9](/Users/iyeonghyeon/agent-lab/game-workbench-rev/docs/design/app-update/notes/W8-T4.md:9)