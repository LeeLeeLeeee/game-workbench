# Wave 14 개선: 고칠 목록과 묶음

2026-12-02 · 리드 claude-a. 조사 노트 `notes/W14-1-tests.md`(시험, 이하 T), `notes/W14-2-quality.md`(품질, 이하 Q), `notes/W14-3-design.md`(설계, 이하 D)와 agy 검수 `reviews/W14-survey-agy.md`(이하 검수)를 반영했습니다. 묶음은 검수 3절의 파일 기준 제안을 그대로 씁니다. 같은 차수 안에서 두 사람이 같은 파일을 고치지 않습니다. Wave 13 C(등록 소유권, `notes/W13-C.md` "권하는 안의 구현 순서", 사용자가 고른 것은 `brief-w13-C.md` 끝)의 구현도 여기 들어갑니다.

## 공통

- 원본 게임(`~/agent-lab/games/*`)과 `examples/`는 고치지 않습니다. 재현은 복사본이나 임시 폴더로 합니다. push하지 않습니다.
- 각자의 worktree에서 main을 받아 묶음 브랜치를 만듭니다. 아래 "소유 파일" 밖을 고쳐야 하면 먼저 리드에게 묻습니다(다른 묶음과 겹치지 않게).
- 결함을 고칠 때는 먼저 실패하는 시험을 쓰고 통과시킵니다. 발견 번호(T3, Q1, C4 등)를 커밋 메시지와 노트에 적습니다.
- 시험: 묶음에 걸린 단위 시험과 E2E 파일만 돌리고 결과 숫자를 노트에 적습니다. 전체 시험(`npm run test:all`)은 모든 묶음을 합친 뒤 리드가 한 번만 돌립니다(2026-12-02 사용자 지시로 바꿈).
- 끝나면 노트 `notes/W14-fix-<묶음>.md`(고친 것, 고치지 않은 것과 이유, 시험 결과, 화면이 바뀐 곳)를 커밋하고 `agent-team send claude-a`로 커밋과 한 줄 답을 보냅니다. 리드가 astra 리뷰와 실제 확인을 거쳐 합칩니다.

## 1차 (병렬)

### 1A · codex-a · 브랜치 `app/w14-1a` · 깨진 시험과 등록 밖 품질 결함

- T6: `play-addon.test.ts`의 Git 이력 대조가 5초 제한에 걸림.
- T12: `user-guide.spec.ts`의 목차 개수(7 → 지금 8). 개수를 하드코딩하지 말고 가이드 정의에서 셉니다.
- 검수 빠진 것 1: `infra/jsonStore.ts`의 `writeJsonAtomic` 임시 이름 충돌과 실패 시 `.tmp` 잔여. `assetEffects.ts`의 안전한 방식(무작위 이름, `wx`, 실패 시 지움)으로 맞추고 `assetEffects.ts`도 공용 함수를 쓰게 합니다.
- Q2: 설정의 게임 목록 형식이 틀리면 첫 창 전에 멈춤.
- Q3: `scan.ts`의 `registeredAssets`가 PNG 전체를 읽음 → 헤더만. (`listCharacters` 개편은 followups.)
- Q4: 재생 속도 범위를 메인 프로세스에서도 검사.
- Q6: Godot이 잘못된 방 크기를 읽을 때 미리보기 실패 이유.
- Q7: 소품 조명 설정을 앱과 Python이 같게 복원.
- Q8: 타일셋 재질 설명 200자를 같게 셈.
- Q11: 호출자 없는 이펙트 시트 경로 함수와 옛 명령 복사 버튼 제거.
- 검수 빠진 것 2 중 오류 삼킴: `maker/asepriteBridge.ts:311`, `mcp/bridge.ts:117`의 `.catch(() => undefined)`가 무엇을 삼키는지 보고, 사용자에게 필요하면 기록이나 안내로 바꿉니다(필요 없으면 이유를 주석으로).
- 소유 파일: `tests/unit/play-addon.test.ts`, `tests/e2e/user-guide.spec.ts`, `src/main/infra/jsonStore.ts`, `src/main/assets/assetEffects.ts`, `src/main/config.ts`, `src/main/index.ts`, `src/main/assets/scan.ts`, `src/renderer/assets/AssetsTab.tsx`, `godot/addons/workbench_play/map.gd`, `src/shared/maker/prop.ts`, `tools/make/prop_geometry.py`, `src/shared/maker/tileset.ts`, `src/renderer/assets/maker/TilesetSetup.tsx`, `tools/make/tileset_geometry.py`, `src/main/assets/playAssets.ts`, `src/renderer/assets/maker/RunPanel.tsx`, `src/main/maker/asepriteBridge.ts`, `src/main/mcp/bridge.ts`, 재생 속도 IPC 처리 파일, 위에 딸린 시험.

### 1B · codex-b · 브랜치 `app/w14-1b` · 동작 게시 동시 쓰기(C4), 피격 영역, 감시와 연결 시험

- C4(`W13-C.md` 4단계): 동작 게시가 재등록과 같은 등록 잠금을 씁니다. `withRegistrationLock`은 호출만 하고 `registrationTransaction.ts`는 고치지 않습니다(2B 소유).
- Q1: 피격 영역 저장끼리 서로 덮음(걷기 영역 1 → 0 재현). C4와 같은 `asset.json` 쓰기 규칙으로.
- Q5와 C2의 Python 쪽: `request.py`의 고정 `status.tmp`, 앱이 허용하는 2판 벽 기록을 Python이 거절함.
- T2 후반: 동작 동시 게시 시험(피격 영역 포함).
- T3: 첫 파일 감시가 기존 파일 덮어쓰기를 놓침(6/6 재현) — 코드 결함으로 고칩니다.
- T4: 새 Godot 씬 연결의 성공과 거절 시험.
- T5: 에이전트 자연 종료 뒤 남은 자식 프로세스.
- T7: 출력 3만 줄 시험을 짧은 기본 시험과 별도 부하 시험으로 나눔(실행기 동기 I/O 개편은 followups).
- T9: 같은 이벤트 두 번 검사와 옛 순환 검사 정리.
- 소유 파일: `src/main/assets/animation.ts`, `src/main/assets/hurtboxes.ts`, `src/renderer/skills/RangeEditor.tsx`, `tools/animate/clip_pkg/request.py`, `tools/animate/test_registration.py`, `src/main/watch.ts`, `src/main/playConnection.ts`, `src/main/agents/runner.ts`, `tests/unit/watch*.test.ts`, `tests/unit/codex-*.test.ts`(T5·T7·T9에 걸린 것), `tests/unit/maker-imports.test.ts`, `tests/unit/architecture-cycles.test.ts`, `tests/e2e/logic-setup.spec.ts`, 새로 만드는 시험.

## 2차 (병렬, 1차 합친 뒤)

### 2A · codex-a · 등록 코어 C3 → C1 → C2

- `W13-C.md` 3·1·2단계를 이 순서로, 단계마다 커밋.
- T10: 등록 출력 시험이 시험 데이터만 세는 부분을 실제 경로로.
- T11 중 C1–C3 시험. 검수 빠진 것 6 후반: C1 이동 뒤 `effectMaterial.ts`의 보호가 새 `record.dir`을 쓰는지 시험.
- Q9 중 `RoomEditor.tsx:264` 호환성 조회 실패 표시와 다시 시도만. Q10은 C2에 필요한 선택 적용 함수만 떼어냅니다(전면 분해는 followups).
- 검수 빠진 것 6 전반: `transfer.ts:222`의 `raw.state !== 'prepared'`를 `complete`·`restored`가 아닌 상태 전부로 넓힘(2B의 `probing`을 위해).
- 소유 파일: `registrationOutput.ts`, `registrationState.ts`, `staticRegistration.ts`, `transfer.ts`, `effectMaterial.ts`, `maker/ipc.ts`, `maker/roomEditor.ts`, `Progress.tsx`, `RoomEditor.tsx`, `progress/StepDetails.tsx`, `tools/make/material_tile.py`, 관련 등록 시험.

### 2B · codex-b · 중단 복구 C6, 배포 제외 진단 C5, 시험 실행 구성

- `W13-C.md` 6·5단계.
- T1: Godot 첫 가져오기 충돌의 진단 로그. `override.cfg`(단일 스레드 가져오기)는 스냅숏 뒤 `--import` 직전에 쓰고 `--export-pack` 전에 지웁니다(검수 1-1). 효과를 실측하지 못하면 그렇게 적습니다.
- T2 전반, T11 중 C5·C6 시험.
- T8: `run-all.mjs`가 무엇을 돌리고 빼는지, 걸리는 시간을 출력에 보이기.
- 소유 파일: `registrationTransaction.ts`, `tests/unit/material-registration.test.ts`, `tests/godot/registration-export.test.ts`, 새 배포 제외 진단 모듈과 화면(새 파일), `tests/run-all.mjs`, `tests/unit/run-all.test.ts`.

## 3차 · 문서 (2차 합친 뒤, 한 사람)

D1–D6, 검수 빠진 것 3(`asset-layout.md` 세 건)과 4(문서끼리 어긋남), C1–C6 결과를 `character-maker-architecture.md`, `asset-layout.md`, `registration/ownership.md`, `asset-production-guide.md`, `tools/make/RUNBOOK.md`, `tools/animate/RUNBOOK.md`에 한 번에 맞춥니다.

## 이번에 하지 않음 (followups로)

검수 4절 그대로: `RoomEditor.tsx`·`roomEditor.ts`·`staticRegistration.ts`·`map.gd` 전면 분해, `listCharacters` 비동기화와 캐시, Godot 4.8 올리기와 E2E 병렬화, IPC 전체 런타임 검증, 에이전트 실행기 동기 I/O 개편, 등록 보관본 정리 탭(W13-C 13번). 그리고 검수 빠진 것 5(`asset-effects`, `sounds`, `cleanup` 시험 공백).

## 검증

모든 묶음을 합친 뒤 Claude(Opus)가 이 문서와 노트대로 고쳐졌는지, 동작이 바뀌지 않았는지 봅니다. 그 뒤 전체 시험.
