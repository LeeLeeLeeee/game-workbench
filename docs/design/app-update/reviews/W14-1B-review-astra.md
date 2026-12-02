P1 0건, P2 2건, P3 2건

### P2-1. 감시기 교체 중 한 번 저장한 파일을 두 번 알립니다

첫 스캔 중 `gym`에 폴더가 생겨 새 감시기가 시작된 직후, 기존 `asset.json`을 한 번 덮어썼습니다. 재현 시험에서 이전 감시기는 200ms에 `assets` 변경 알림을 보냈습니다. 새 감시기를 300ms에 준비시키자, 이전 감시기가 보낸 기록을 알지 못해 500ms에 같은 알림을 다시 보냈습니다. 같은 순서에서 `main`은 1건, `0706c18e`는 2건이었습니다. [watch.ts:223](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/main/watch.ts:223)

두 감시기가 겹쳐 동작하는 동안에는 어느 쪽이 어떤 파일 상태를 이미 알렸는지 공유해야 합니다. 현재 시험은 기대한 알림 수에 도달하자마자 끝나므로, 새 감시기의 알림 대기 시간까지 지난 뒤에도 총횟수가 그대로인지 검사해야 합니다. [watch.test.ts:113](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/tests/unit/watch.test.ts:113)

### P2-2. 심볼릭 링크로 지정한 캐릭터 폴더에서는 첫 변경을 놓칩니다

게임의 `assets/characters`가 같은 게임 안의 `shared/characters`를 가리킬 때, 첫 감시가 준비되기 전에 `hero/asset.json`을 제자리에서 덮어쓰면 화면에 갱신 알림이 가지 않습니다. 캐릭터 목록은 링크를 따라 읽지만, 최초 파일 상태를 수집하는 `folders()`는 링크에서 멈춥니다. 감시 라이브러리가 바뀐 파일을 처음 발견해 초기 이벤트를 생략하면, `ready`에서도 대조할 기록이 없습니다. 같은 순서를 재현했을 때 일반 폴더는 1건, 링크 폴더는 0건이었습니다. [watch.ts:105](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/main/watch.ts:105) · [scan.ts:112](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/main/assets/scan.ts:112)

설정한 캐릭터 폴더를 파일 상태 수집의 시작점으로도 사용하고, 링크로 지정한 폴더에서 첫 변경 알림이 한 번 오는지 시험에 넣는 편이 좋습니다.

### P3-1. 피격 영역을 다시 편집하면 ‘저장 전’과 ‘저장함’이 함께 보입니다

같은 동작의 피격 영역 너비를 11로 저장한 뒤 12로 바꾸고 저장하지 않았습니다. `main`은 `저장 전`만 표시했지만, 이번 브랜치는 이전의 `맞는 범위 저장함`도 함께 표시했습니다. 새 편집을 시작하면 이전 성공 문구를 숨기고, 저장에 실패했을 때는 오류와 재시도 버튼을 함께 유지해야 합니다. [RangeEditor.tsx:381](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/renderer/skills/RangeEditor.tsx:381)

### P3-2. 자연 종료 시험은 완료를 알린 순간의 자식 생존 여부를 확인하지 않습니다

부모가 자연 종료한 뒤에도 자식은 20ms마다 파일을 씁니다. 시험은 작업 완료를 관찰한 뒤 180ms 동안 파일이 그대로인지 검사합니다. 실행기가 완료를 먼저 알리고 자식이 다음 쓰기를 하기 전에 정리해도 이 검사는 통과할 수 있습니다. 재실행 역시 180ms 뒤에 시도합니다. 완료 콜백에서 자식 PID가 사라졌는지 확인하고 곧바로 같은 작업을 시작해야, 완료 표시와 정리 순서가 뒤집힌 결함을 잡을 수 있습니다. [codex-agent-process.test.ts:115](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/tests/unit/codex-agent-process.test.ts:115)

### 확인한 동작

- **등록 잠금.** 동작 게시와 피격 영역 저장의 호출 경로를 추적했습니다. 두 경로 모두 잠금을 얻은 뒤 설정과 미완료 등록 일지를 다시 읽습니다. 새 호출에서 같은 잠금을 중첩 획득하거나 조기 반환·예외가 해제를 건너뛰는 경로는 찾지 못했습니다. 프로세스 간 경합 시험은 읽기 전용 환경에서 재실행하지 못했습니다. [animation.ts:840](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/main/assets/animation.ts:840) · [hurtboxes.ts:20](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/main/assets/hurtboxes.ts:20) · [registrationTransaction.ts:241](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/main/assets/registrationTransaction.ts:241)
- **Python 원자 쓰기.** `request.py`는 대상과 같은 폴더에 호출별 임시 파일을 만들고, 쓰기를 마쳐 닫은 뒤 교체합니다. 새 시험 2건을 메모리 파일시스템에서 대조했습니다. `main`에서는 동시 교체 시 `FileNotFoundError`, 교체 실패 시 임시 파일 잔류로 둘 다 실패했고, `0706c18e`에서는 둘 다 통과했습니다. 실제 파일시스템을 쓰는 Python 등록 시험 4건은 임시 폴더 생성 단계에서 오류가 나 본문을 실행하지 못했습니다. [request.py:22](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/tools/animate/clip_pkg/request.py:22) · [test_registration.py:23](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/tools/animate/test_registration.py:23)
- **직접 실행한 검사.** TypeScript 타입 검사 2건 통과. Vitest 3개 파일에서 9건 통과, 실패 0건, 건너뜀 0건. 감시기 재현은 실제 `watch.ts`에 메모리 파일시스템과 고정된 이벤트 시각을 사용했고, 피격 영역 문구는 `RangeCard`의 저장 후 재렌더링으로 확인했습니다. Electron·Godot E2E는 재실행하지 않았습니다.
- 검토 범위는 `038299e0..0706c18e`입니다. 작업 공간이 읽기 전용이어서 지정된 리뷰 파일은 생성하지 못했으며, 코드 변경은 없습니다.