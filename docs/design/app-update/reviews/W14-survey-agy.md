검수 · 틀린 곳 5, 빠진 것 6, 제안 5

# Wave 14 조사 검수 (시험 · 코드 품질과 구조 · 설계와 구현 대조)

2026-12-02 · 대상 `W14-1-tests.md`, `W14-2-quality.md`, `W14-3-design.md` · 코드 기준 `main` (`72992aac` / 앱·도구 `d60daa21`)

세 조사의 표본(큰 항목과 노트별 우선순위 셋)을 코드와 대조한 결과, 개별 버그 재현과 코드 줄 인용은 대부분 정확했습니다. 다만 **우선순위와 범위 배분, 그리고 지시서 누락 항목을 손질한 뒤 업무를 나눠야 합니다.** 지금 `npm run test:all`을 확정적으로 깨는 시험 두 건(W14-1 #6·#12)이 우선 1–3에서 빠져 있고, 공용 `writeJsonAtomic`의 임시 파일 충돌이나 `docs/asset-layout.md`의 실제 계약 불일치처럼 세 노트 모두 놓친 위험도 남아 있습니다. 등록 코드(`transfer.ts`, `staticRegistration.ts`, `registrationTransaction.ts`)와 `request.py`가 여러 갈래에 걸쳐 겹치므로, 아래 3절의 파일 기준 5개 묶음으로 나눠야 두 사람이 같은 파일을 건드리지 않습니다.

## 1. 검증

1. **`W14-1-tests.md` #1(Godot 첫 가져오기 충돌)의 우선 1 판정과 `override.cfg` 우회책 근거가 약합니다 (`W14-1-tests.md:30-46`).**
   - 노트 스스로 현재 코드에서 76회 실행(전체 2회, 첫 가져오기 12회, 기본·단일 스레드 각 20회, WAV 64개 프로젝트 24회) 동안 0건 실패해 단일 스레드 설정의 예방 효과를 실측하지 못했고, 과거 충돌 보고서 4건과 개별 시험 호출의 대응도 확인하지 못했다고 적었습니다.
   - 반면 #6(`app/tests/unit/play-addon.test.ts:163`, 5초 초과 2/2 실패)과 #12(`app/tests/e2e/user-guide.spec.ts:87`, 목차 7→8개 2/2 실패)는 지금 전체 시험을 100% 실패시키고 있는데 우선 1–3에 들지 못했습니다. 당장 깨진 시험 복구를 1순위로 올려야 합니다.
   - 또한 `override.cfg`를 시험 사본에 넣는 안은 주의가 필요합니다. `app/tests/godot/registration-export.test.ts`는 `snapshot(game)`(70·83·94·109줄)으로 이전·재등록 전후 파일 변화를 대조한 뒤 129줄에서 `--import`, 130줄에서 `--export-pack`을 실행합니다. `override.cfg`는 반드시 `snapshot` 이후(`--import` 직전)에 쓰고 `--export-pack` 전에 지워야 스냅숏 비교와 PCK 구성을 오염시키지 않습니다.

2. **`W14-1-tests.md` #2(`W14-1-tests.md:48-56`)는 서로 다른 두 경로를 한 항목에 섞었고, #8(`W14-1-tests.md:112`)은 근거 줄 번호가 틀립니다.**
   - #2는 `registrationTransaction.ts`의 준비 도중 강제 종료(C6)와 `animation.ts`의 동작 동시 발행(C4)을 하나의 ‘큼’ 항목으로 묶었습니다. 파일, 원인, 구현 단계가 모두 다르므로 둘을 떼어내야 하고, 같은 `asset.json`을 잠금 없이 덮는 `hurtboxes.ts`(W14-2 #1)도 동시 발행 시험 쪽에 포함해야 합니다.
   - #8은 선택 규칙의 근거로 `app/tests/run-all.mjs:39`를 가리켰지만, 39줄은 `stopStage` 함수입니다. 실제 묶음별 제외·선택 규칙은 `app/tests/run-all.mjs:139-148`에 있습니다(`passWithNoTests: true`는 `app/vitest.godot.config.ts:9`에서 확인했습니다).

3. **`W14-2-quality.md` #3(`W14-2-quality.md:21-25`)은 같은 파일의 더 무거운 동기 PNG 읽기 경로를 놓쳐 크기를 ‘작음’으로 좁혔습니다.**
   - `registeredAssets`(`app/src/main/assets/scan.ts:389-403`)가 `pngSize`(375줄)로 PNG 전체를 읽고 앞 24바이트만 쓰는 문제는 정확합니다.
   - 하지만 같은 파일의 `listCharacters`(`scan.ts:272-285`)는 목록을 읽을 때마다 `readMotions` → `readMotion` → `readPng`(170–182줄)를 거쳐 모든 캐릭터의 모든 동작 PNG와 노멀맵 PNG를 동기로 통째 읽고 픽셀 디코딩과 팔레트 분석까지 수행합니다. `registeredAssets`만 고치면 ‘에셋 목록’의 일부만 빨라지고 ‘캐릭터 목록’의 병목은 그대로 남습니다.

4. **`W14-2-quality.md` #9·#10(`W14-2-quality.md:61-71`)은 큰 파일 조사에서 주요 파일이 빠졌고, #10의 분해 시점이 위험합니다.**
   - `RoomEditor.tsx`(2,070줄), `roomEditor.ts`(1,493줄), `staticRegistration.ts`(1,150줄)와 맞먹는 `godot/addons/workbench_play/map.gd`(2,065줄), `app/src/main/assets/registrationTransaction.ts`(1,041줄), `app/src/renderer/assets/maker/Progress.tsx`(953줄), `app/src/main/maker/usecases.ts`(926줄), `app/src/main/assets/animation.ts`(902줄)가 구조 조사에서 빠졌습니다.
   - #10은 `staticRegistration.ts`의 867줄 함수(`buildStaticRegistration`) 분해를 C 1–3단계 기능 구현과 같이 하자고 제안했습니다. 새 소유권 규칙 구현과 대규모 구조 분해를 한 번에 섞으면 리뷰와 회귀 추적 비용이 급격히 커집니다.

5. **`W14-3-design.md`는 절반(6/12건, ‘큼’ 4건 전부)이 이미 확정된 `W13-C.md`의 재서술이고, #2·#3의 문서 근거도 일부 빠졌습니다 (`W14-3-design.md:1-28`).**
   - C1–C6 여섯 건은 `W13-C.md`에서 사용자 결정까지 마친 구현 대기 항목입니다. 정작 지시서(`brief-w14-survey.md:37-39`)가 요구한 기존 설계 문서 6종과 코드의 차이는 6건(작음 4, 중간 2)뿐이고 우선순위 셋에도 하나도 오르지 않았습니다.
   - #2(`W14-3-design.md:12`)는 `ownership.md:23`의 문구만 짚고 `docs/character-maker-architecture.md:1003`(“엔진 가져오기·장면 생성·충돌·Godot 안의 배치는 구현하지 않습니다”)이 실제 구현(`app/src/main/maker/roomEditor.ts:1469`의 `generated/rooms/.../room.tscn` 생성)과 정면으로 모순되는 점을 놓쳤습니다.
   - #3(`W14-3-design.md:13`)은 `tools/make/RUNBOOK.md:54`만 인용했지만, 같은 문서의 5·27·32·36·92·101줄에도 `wall`이 빠져 있고 `docs/character-maker-architecture.md:128-131`에도 `wall`과 `tileset`/`map` 타입 정의가 빠져 있습니다.

> 표본 코드 대조에서 근거와 설명이 실제와 일치한 항목: W14-1의 #3(`watch.ts:92, 180`), #4(`playConnection.ts:59-79`), #5(`agents/runner.ts:457-462`), #6(`play-addon.test.ts:163-173`), #9(`maker-imports.test.ts:24` vs `architecture-cycles.test.ts:21`), #10(`registration-output.test.ts:120-165`), #12(`GuideDialog.tsx:9-18` vs `user-guide.spec.ts:87`); W14-2의 #1(`hurtboxes.ts:11-44`, `RangeEditor.tsx:358`), #2(`config.ts:36-52, 206`, `index.ts:78`), #4(`context.ts:24-29`, `scan.ts:236, 365`), #5(`request.py:21`), #6(`map.gd:147-160`), #7(`prop.ts:81-96` vs `prop_geometry.py:91-106`), #8(`tileset.ts:49` vs `tileset_geometry.py:17`), #11(`playAssets.ts:335`, `RunPanel.tsx:16`); W14-3의 #1(`roomEditor.ts:212`), #4(`character-maker-architecture.md:137` vs `registrationState.ts:17`), #5(`asset-production-guide.md:94` vs `20`·`ipc.ts:156`), #6(`asset-production-guide.md:100` vs `request.py:69`).

## 2. 빠진 것

1. **공용 `writeJsonAtomic`의 같은 밀리초 임시 파일 충돌과 실패 시 잔여 파일 (`app/src/main/infra/jsonStore.ts:8-13` — 세 노트 모두 누락).**
   - W14-2 #5는 Python `request.py:21`의 고정 `status.tmp`만 찾았지만, 메인 프로세스 전역(`config.ts`, `hurtboxes.ts`, `animation.ts`, `workbench.ts`, `roomEditor.ts`, `playConnection.ts`)이 쓰는 `writeJsonAtomic`도 `${file}.${process.pid}.${Date.now()}.tmp`를 배타 플래그(`wx`) 없이 씁니다.
   - 같은 프로세스에서 1밀리초 안에 두 번 저장하면 같은 임시 파일을 덮어쓰고, `renameSync`가 실패하면 `.tmp` 파일이 디스크에 남습니다. 반면 `app/src/main/assets/assetEffects.ts:58-79`는 `randomBytes(6)`과 `wx`, 실패 시 `rmSync`를 따로 구현해 안전 기준이 파일마다 다릅니다.

2. **IPC 경계 전체의 런타임 타입 검증과 `as unknown as` 캐스팅·오류 삼킴 조사 누락 (`brief-w14-survey.md:27, 29` — W14-2 누락).**
   - 지시서는 모듈 경계와 IPC 타입 느슨함(`any`, 넓은 `unknown` 캐스팅)을 요구했지만, W14-2는 `wb:set-fps`(#4) 한 곳만 다뤘습니다.
   - `app/src/main/context.ts:28`은 모든 IPC 핸들러의 인자를 `args as InvokeArgs<M>`로 그대로 캐스팅해 넘기며, `app/src/`에는 `as unknown as` 캐스팅이 12곳(`registrationTransaction.ts:739`, `registrationState.ts:165`, `animation.ts:76`, `agents/runner.ts:151` 등) 있습니다. 또한 `app/src/main/maker/asepriteBridge.ts:311`과 `app/src/main/mcp/bridge.ts:117`의 오류 삼킴(`.catch(() => undefined)`)도 오류 처리 조사에서 빠졌습니다.

3. **`docs/asset-layout.md`의 실제 계약 불일치 세 건 (`brief-w14-survey.md:37-39` — W14-3 누락).**
   - `docs/asset-layout.md:45`는 `.workbench/settings.json`이 “캐릭터 폴더·기준 팔레트·기본 FPS만 관리한다”고 적었지만, 실제 `app/src/main/workbench.ts:44-50`은 `defaultFps`를 저장하지 않고 `characterDir`, `palette`, `view`를 관리합니다(`scan.ts:236`은 `judgments.fps`만 사용).
   - `docs/asset-layout.md:1-53`의 `asset.json` 계약에 실제 코드가 읽고 쓰는 `kind`, `displayName`, `motions.<m>.hurtboxes`가 빠져 있어 `ownership.md:78`, `staticRegistration.ts:653`, `hurtboxes.ts:42`와 어긋납니다.
   - `docs/asset-layout.md:47`은 “캐릭터를 등록하면 마지막 확정 단계의 결과를 복사한다”고 옛 1판 폴더 복사 규칙을 그대로 적어 `ownership.md`(계약 파일만 개별 복사)와 문서끼리 충돌합니다.

4. **문서끼리 어긋나는 항목의 교차 정리 누락 (`brief-w14-survey.md:39` — W14-3 누락).**
   - 지시서가 따로 요구한 “문서끼리 어긋나는 곳”이 W14-3에서 #4·#5·#6에 흩어져 일부만 다뤄졌습니다. 위 `asset-layout.md` vs `ownership.md` 외에도 `character-maker-architecture.md:1003`(Godot 장면 미생성) vs `ownership.md:23`(`generated/rooms/` 확인 장면), `asset-production-guide.md:84`(벽 세트 누락) vs `tools/make/steps/05-wall.md` 같은 문서 간 충돌을 한 목록으로 묶어 고쳐야 합니다.

5. **`W14-1-tests.md`의 중복·빈껍데기·누락 경로 조사 범위 부족 (`brief-w14-survey.md:18-19`).**
   - `app/tests/unit` 172개 파일 가운데 중복·무의미 시험은 9번·10번만 짚었고, `asset-effects`(에셋 폴더에 `asset-effects.json` 저장), `sounds`, `cleanup` 경로의 회귀 공백과 동시 쓰기 여부는 기능별 표에 요약만 되고 빠진 경로 검토에서 빠졌습니다.

6. **C6 `probing` 일지 도입 시 `transfer.ts:222`의 하드코딩 분기와 C1 이동 후 `effectMaterial.ts` 연계 누락.**
   - `registrationState.ts:192`와 `tools/animate/clip_pkg/request.py:187`은 `state !== 'complete' && state !== 'restored'`로 미완료 일지를 판정하지만, 앱 시작 복구 진입점인 `app/src/main/assets/transfer.ts:222`(`recoverAssetRegistrations`)는 `raw.state !== 'prepared'`를 직접 검사합니다. C6에서 `probing` 상태를 넣을 때 `transfer.ts:222`를 함께 고치지 않으면 앱 재시작 자동 복구가 `probing` 일지를 건너뜁니다.
   - 또한 C1에서 등록 폴더를 옮겼을 때 `app/src/main/assets/effectMaterial.ts:84-97`(`protectRegisteredAssets`)이 갱신된 `record.dir`을 기준으로 머티리얼 출력 충돌을 막는지 시험 항목에 빠져 있습니다.

## 3. 겹침과 순서 · 파일 기준 묶음 제안

### 세 노트와 Wave 13 C의 겹침

| 주제 | W14-1 (시험) | W14-2 (품질) | W14-3 (설계) | W13-C 단계 | 공통 핵심 파일 |
|---|---|---|---|---|---|
| 등록 중단 복구·검사 링크·빈 폴더 | #2(전반), #11(C6) | — | C6 | C6 | `registrationTransaction.ts`, `transfer.ts:222`, `material-registration.test.ts` |
| 동작 게시·피격 영역·재등록 동시 쓰기 | #2(후반), #11(C4) | #1 | C4 | C4 | `animation.ts`, `hurtboxes.ts`, `RangeEditor.tsx` |
| 무기록·이동 연결 | #11(C1) | #10 | C1 | C1 | `registrationState.ts`, `staticRegistration.ts`, `transfer.ts`, `Progress.tsx` |
| 파일별 승인·벽 판독·맵 호환 | #11(C2) | #9, #10 | C2 | C2 | `staticRegistration.ts`, `registrationState.ts`, `RoomEditor.tsx`, `roomEditor.ts`, `maker/ipc.ts`, `request.py` |
| 동작 짝 그림 보호·재질 검토 분리 | #10, #11(C3) | #10 | C3 | C3 | `registrationOutput.ts`, `staticRegistration.ts`, `material_tile.py`, `StepDetails.tsx`, `registration-output.test.ts` |
| 옛 작업물 배포 제외·Godot 시험 | #1, #11(C5) | — | C5 | C5 | `registration-export.test.ts`, 새 진단 모듈·화면 |
| `request.py` 임시 파일·벽 판독 | #11(C2) | #5 | C2 | C2 | `tools/animate/clip_pkg/request.py`, `tools/animate/test_registration.py` |

### 파일 기준 5개 묶음 제안 (codex-a · codex-b 병렬 분배)

같은 차수 안에서 두 팀원이 같은 파일을 고치지 않도록 파일 소유권을 분리했습니다.

1. **제안 1 · 묶음 1A (`codex-a`, 1차 병렬) — 깨진 시험 즉시 복구 + 비등록 품질 결함.**
   - **대상:** W14-1 #6·#12, 빠진 것 1(`jsonStore.ts`), W14-2 #2·#3·#4·#6·#7·#8·#11.
   - **소유 파일:** `app/tests/unit/play-addon.test.ts`, `app/tests/e2e/user-guide.spec.ts`, `app/src/main/infra/jsonStore.ts`, `app/src/main/config.ts`, `app/src/main/index.ts`, `app/src/main/assets/scan.ts`, `app/src/renderer/assets/AssetsTab.tsx`, `godot/addons/workbench_play/map.gd`, `app/src/shared/maker/prop.ts`, `tools/make/prop_geometry.py`, `app/src/shared/maker/tileset.ts`, `app/src/renderer/assets/maker/TilesetSetup.tsx`, `tools/make/tileset_geometry.py`, `app/src/main/assets/playAssets.ts`, `app/src/renderer/assets/maker/RunPanel.tsx`.
   - **이유:** 현재 전체 시험의 확정 실패 2건을 먼저 해결해 초록 기준선을 세우고, 등록 코어와 파일이 전혀 겹치지 않는 품질 결함을 한 번에 처리합니다.

2. **제안 2 · 묶음 1B (`codex-b`, 1차 병렬) — 등록 동시 쓰기(C4 + 피격 영역), `request.py`, 감시·에이전트·씬 연결 시험.**
   - **대상:** W13-C 4단계(C4), W14-2 #1·#5, W13-C 2단계의 Python `wall` 판독, W14-1 #2(후반)·#3·#4·#5·#7·#9.
   - **소유 파일:** `app/src/main/assets/animation.ts`, `app/src/main/assets/hurtboxes.ts`, `app/src/renderer/skills/RangeEditor.tsx`, `tools/animate/clip_pkg/request.py`, `tools/animate/test_registration.py`, `app/src/main/watch.ts`, `app/tests/unit/watch*.test.ts`, `app/tests/unit/codex-assets-watch.test.ts`, `app/tests/unit/codex-skills-watch.test.ts`, `app/tests/unit/codex-agent-process.test.ts`, `app/tests/unit/codex-agent-output.test.ts`, `app/tests/unit/maker-imports.test.ts`, `app/tests/e2e/logic-setup.spec.ts`.
   - **이유:** 1A와 겹치는 파일이 0개입니다. `withRegistrationLock`은 호출만 하고 `registrationTransaction.ts`는 수정하지 않으므로 뒤의 C6과도 충돌하지 않습니다.

3. **제안 3 · 묶음 2A (`codex-a`, 2차 병렬 · 1차 합침 뒤) — Wave 13 C 등록 코어(C3 → C1 → C2) + 방 편집 호환성 오류 표시.**
   - **대상:** W13-C 3·1·2단계, W14-1 #10·#11(C1–C3), W14-2 #9(호환성 조회 오류 표시만)·#10(C2에 필요한 최소 분리만).
   - **소유 파일:** `app/src/main/assets/registrationOutput.ts`, `registrationState.ts`, `staticRegistration.ts`, `transfer.ts`(C6용 `transfer.ts:222` `probing` 허용 1줄 포함), `app/src/main/maker/ipc.ts`, `app/src/main/maker/roomEditor.ts`, `app/src/renderer/assets/maker/Progress.tsx`, `app/src/renderer/assets/maker/RoomEditor.tsx`, `app/src/renderer/assets/maker/progress/StepDetails.tsx`, `tools/make/material_tile.py`, 관련 등록 단위 시험(`registration-output.test.ts`, `registration-state.test.ts`, `static-registration.test.ts`, `map-registration.test.ts`, `character-registration.test.ts`).
   - **이유:** C1·C2·C3가 모두 `staticRegistration.ts`와 `registrationState.ts`를 만지므로 한 사람이 C3(경로 보호·재질 분리) → C1(무기록·이동) → C2(파일별 승인) 순서로 차례대로 구현해야 충돌이 없습니다.

4. **제안 4 · 묶음 2B (`codex-b`, 2차 병렬 · 1차 합침 뒤) — C6(디스크 거절·`probing` 일지·빈 폴더) + C5(배포 제외 진단·PCK 시험) + `run-all.mjs`.**
   - **대상:** W13-C 6·5단계, W14-1 #1(진단 로그·`override.cfg` 격리)·#2(전반)·#8(요약·실행 모드)·#11(C5·C6).
   - **소유 파일:** `app/src/main/assets/registrationTransaction.ts`, `app/tests/unit/material-registration.test.ts`, `app/tests/godot/registration-export.test.ts`, 새 배포 제외 진단 모듈(별도 파일), `app/tests/run-all.mjs`, `app/tests/unit/run-all.test.ts`.
   - **이유:** `transfer.ts:222`의 `probing` 허용만 2A에 두거나 2A 합침 직후 1줄을 추가하면 2A와 2B의 파일 겹침이 0개입니다. `registrationState.ts:192`와 `request.py:187`은 이미 `complete`·`restored` 외의 모든 상태를 미완료로 판정하므로 수정할 필요가 없습니다.

5. **제안 5 · 묶음 3 (`codex-a` 또는 `codex-b`, 2차 합침 뒤) — 설계·운영 문서 6종 일괄 동기화.**
   - **대상:** W14-3 #1–#6, 빠진 것 3(`asset-layout.md` 3건)·4(문서 간 불일치), W13-C C1–C6 확정 결과 반영.
   - **소유 파일:** `docs/character-maker-architecture.md`, `docs/asset-layout.md`, `docs/design/registration/ownership.md`, `docs/asset-production-guide.md`, `tools/make/RUNBOOK.md`, `tools/animate/RUNBOOK.md`.
   - **이유:** C1–C6 코드가 확정된 뒤 한 번에 문서를 맞춰야 같은 문서를 두 번 고치지 않습니다.

## 4. 하지 말 것 (이번 범위에서 빼고 `followups.md`로)

- **`RoomEditor.tsx`(2,070줄)·`roomEditor.ts`(1,493줄) 전면 분해 (W14-2 #9 후반):** E2E 60건(262초)이 걸린 가장 복잡한 편집 화면이고 C2 승인과 맞물립니다. 이번에는 `RoomEditor.tsx:264`의 호환성 갱신 실패 표시와 재시도만 고치고, 구조 분해는 별도 Wave로 넘깁니다.
- **`staticRegistration.ts`(1,150줄) 전면 리팩터링 (W14-2 #10)과 `map.gd`(2,065줄) 분해:** C1–C3 신규 규칙과 전면 리팩터링을 동시에 하면 회귀 원인을 가르기 어렵습니다. C2에서 필요한 선택 적용 함수만 최소 추출하고 전면 정리는 뒤로 미룹니다.
- **`listCharacters`(`scan.ts:272`) 비동기화·캐시 개편:** `registeredAssets`(`scan.ts:375`)의 24바이트 헤더 읽기(W14-2 #3)만 이번에 고치고, 캐릭터 목록 전체의 픽셀 디코딩 캐시 구조 개편은 별도 성능 과제로 넘깁니다.
- **Godot 4.8 RC1(.NET 10) 업그레이드 강제와 Playwright E2E 병렬화 (W14-1 #1·#8 후반):** 4.8은 아직 출시 후보판이고 .NET 10 런타임 의존이 새로 생깁니다. 이번에는 실패 진단 로그 보강과 `override.cfg` 격리 적용까지만 하고, 엔진 업그레이드와 E2E 병렬화(게임 사본·유저 데이터 격리 검증 필요)는 다음으로 미룹니다.
- **IPC 핸들러 전체 런타임 스키마 검증 도입 (W14-2 #4 확장):** `context.ts:28` 전체에 일괄 검증기를 붙이는 작업은 범위가 큽니다. 이번에는 실제 결함이 확인된 `setFps`, `config.ts`, `hurtboxes.ts`만 고치고 전체 IPC 검증은 후속으로 남깁니다.
- **에이전트 출력 실행기(`agents/runner.ts:249`) 동기 I/O 개편 (W14-1 #7 후반)과 완료 보관본 정리 탭 연동 (W13-C 13번):** 출력 저장 구조 변경은 로그 무결성 위험이 있으므로 이번에는 짧은 기본 시험과 별도 3만 줄 부하 시험 분리까지만 합니다. C 13번(보관본 정리)은 이미 후속으로 합의된 범위대로 뺍니다.
