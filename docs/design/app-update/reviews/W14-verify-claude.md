검증 · 반영 34, 일부 2, 안 됨 2, 새 결함 4 (막을 것 0)

# Wave 14 개선 검증

2026-12-02 · Claude(Opus) · 대상 `038299e0..fb862c9f`의 `app`, `godot`, `tools` · 계획 [plan-wave14-fix.md](../plan-wave14-fix.md)

첫 줄의 반영, 일부, 안 됨은 1절 표의 행 수입니다. 새 결함은 5절의 수이고, 막을 것은 그중 합치기 전에 고쳐야 할 P1과 P2의 수입니다. P1은 사용자 데이터를 잃거나 승인 없이 바꾸는 결함, P2는 틀린 동작, P3은 다듬을 곳입니다.

## 결론

합쳐 둬도 됩니다. 사용자 데이터를 잃거나 승인 없이 게임 파일을 바꾸는 결함(P1)과 틀린 동작(P2)은 찾지 못했습니다.

2A 리뷰의 P1 두 건은 고쳐졌습니다. 경로마다 고르는 승인에서는 `staticRegistration.ts` 1286–1291행이 확정 직전에 쓰기 목록 전체를 다시 검사합니다. 사용자가 그 경로에서 '교체'나 '보관 후 삭제'를 고른 파일, 그리고 승인 화면에 쓰기로 보인 파일만 통과합니다. 지우는 쓰기는 사용자가 '게임 파일 보관 후 삭제'를 고른 경로만 통과합니다. 나머지는 쓰기 전에 "등록 미리보기에 없는 파일 변경입니다"로 멈춥니다. 자세한 추적은 아래 2절에 있습니다.

남은 일은 세 가지입니다.

- 3차 문서 정리(D1–D6, 검수 빠진 것 3·4)는 아직 하지 않았습니다. 계획상 2차를 합친 뒤에 하는 일입니다.
- 계획의 "이번에 하지 않음" 목록과 리뷰에서 미룬 세 건이 `followups.md`에 없습니다. 미룬 세 건은 2A P2-6(콜론이 든 폴더), 2A P3-1(Python의 옛 벽 기록 검사), 2B P3-1(지원 한계로 받아들인 늦은 저장)입니다.
- 새로 찾은 결함 네 건은 모두 P3입니다.

## 1. 계획 항목

| 묶음 | 번호 | 판정 | 근거 |
|---|---|---|---|
| 1A | T6 애드온 이력 5초 | 반영 | 고유 Git 객체를 한 번에 읽음. 1A 노트 112ms |
| 1A | T12 가이드 목차 개수 | 반영 | 화면과 같은 주제 목록에서 셈. 실제 확인 5번 통과 |
| 1A | 검수 빠진 것 1 `writeJsonAtomic` | 반영 | `jsonStore.ts` 무작위 이름, `wx`, 실패 시 지움. `assetEffects.ts`의 자체 구현을 지우고 공용 함수 사용(`createParent=false`로 기존 동작 유지) |
| 1A | Q2 설정 복구 | 반영 | `config.ts` 항목별 복구, 중복 ID 분리, 추가 필드 보존, 저장 성공 뒤 메모리 반영. 시작 경고는 `index.ts`. 앱의 탭 목록과 `last.tab` 허용값이 같음(`shell.ts:32`) |
| 1A | Q3 PNG 헤더만 | 반영 | `scan.ts` `pngSize`가 24바이트만 읽고 캐릭터는 PNG를 열지 않음. `listCharacters`는 계획대로 제외 |
| 1A | Q4 재생 속도 | 반영 | `setFps`가 `isAssetFps`로 거절, 저장된 잘못된 값은 기본 속도 |
| 1A | Q6 방 크기 실패 이유 | 반영 | `map.gd` 파일 없음, 읽기 실패, JSON 오류, 크기 오류를 따로 안내. 애드온 해시 목록도 갱신 |
| 1A | Q7 소품 조명 | 반영 | 앱 `prop.ts`와 Python `prop_geometry.py`가 같은 반경 상한(2^53−1)과 프리셋 밖 반경 보존 규칙을 씀 |
| 1A | Q8 재질 설명 200자 | 반영 | 앱은 `[...str]`, Python은 `len`으로 둘 다 코드 포인트를 셈 |
| 1A | Q11 호출자 없는 코드 | 반영 | `effectSheetPath`, `CopyCommandButton` 참조가 `app`, `tools`, `godot` 어디에도 없음 |
| 1A | 검수 빠진 것 2 오류 삼킴 | 반영 | `asepriteBridge.ts`, `mcp/bridge.ts`가 로그를 남김. Aseprite 감시는 `add`, `change` 때만 작업을 처리하도록 바뀜(지운 요청 파일은 처리하지 않음) |
| 1B | C4 동작 게시 잠금 | 반영 | `publishAnimation`이 `withRegistrationLock` 안에서 설정, 일지, 검토를 다시 읽음. 성공하면 `created`를 비워 `finally`가 설치본을 지우지 않음 |
| 1B | Q1 피격 영역 | 반영 | `hurtboxes.ts`가 같은 잠금 안에서 최신 `asset.json`의 해당 동작만 바꿈 |
| 1B | Q5 Python 임시 파일 | 반영 | `request.py` `NamedTemporaryFile`, 실패 시 지움 |
| 1B | C2 중 Python의 벽 기록 판독 | 반영 | `_valid_registration` 종류 목록에 `wall` |
| 1B | T2 후반 동시 게시 시험 | 반영 | 1B 노트의 프로세스 간 시험 |
| 1B | T3 첫 감시 덮어쓰기 | 반영 | `watch.ts` 파일 상태 대조, 교체 중 두 감시기가 알린 상태 공유, 링크로 지정한 캐릭터 폴더도 수집 |
| 1B | T4, T5, T7, T9 | 반영 | 시험 추가와 분리. 코드 변경 없음 |
| 2A | C3 동작 경로 보호, 재질 검토 그림 | 반영 | `registrationMotionPaths`, `referenceMotionConflict`를 첫 등록, 재설치, 복구, 벽 첫 등록에 적용. `material_tile.py`가 검토 그림을 완료 목록에서 뺌 |
| 2A | C1 무기록 폴더, 이동한 등록본 | **일부** | '새 에셋'(`makerCreateAlternative`), 탐색, 연결, 재설치 검증(`verifyReinstallationSearch`)은 있음. 이름에 콜론이 든 폴더는 탐색하지도, 확인하지 못한 위치로 표시하지도 않아 재설치를 허용함(2A P2-6, 미룸) |
| 2A | C2 파일별 승인(앱) | **일부** | 경로마다 유지와 교체, 해시 쌍, 세대 묶음, 남을 맵과 재질 규격 검사가 있음. 두 가지가 덜 됨: Python이 옛 벽 기록의 해시 쌍을 앱과 같게 검사하지 않음(2A P3-1, 미룸). 설계는 '지금 게임 파일 유지'를 기본으로 두라고 했지만 화면은 기본값 없이 '선택하세요'로 시작함(`Progress.tsx:139`). 기본값이 없는 쪽이 더 안전해서 결함으로 세지 않음 |
| 2A | T10 실제 출력 경로 | 반영 | 2A 노트 |
| 2A | T11 C1–C3 시험 | 반영 | `registration-search`, `map-registration`, `wall-registration` 등 |
| 2A | 검수 빠진 것 6 후반 `effectMaterial` | 반영 | `registration-search.test.ts` 117행, 연결 뒤 새 경로 보호 |
| 2A | 검수 빠진 것 6 전반 `transfer.ts` | 반영 | `complete`, `restored`가 아닌 일지를 모두 자동 복구 |
| 2A | Q9 방 호환성 조회 실패 | 반영 | `RoomEditor.tsx` 오류 문구와 '호환성 다시 확인' |
| 2A | Q10 선택 적용 함수 분리 | 반영(최소) | `approvedFileChoices`, `applyFileChoices`, 공용 `RegistrationFileChoiceForm` |
| 2B | C6 검사 일지와 복구 | 반영 | `probing` 일지, 앱과 Python 모두 미완료로 판정(`request.py:246`) |
| 2B | C5 배포 제외 진단 | 반영 | 읽기 전용. `export_presets.cfg`를 쓰지 않고 복사만 함 |
| 2B | T1 Godot 첫 가져오기 | 반영 | 진단 로그, `override.cfg`를 스냅숏 뒤에 쓰고 내보내기 전에 지움. 단일 스레드 설정의 효과는 실측하지 못했다고 2B 노트에 적음. 계획이 "실측하지 못하면 그렇게 적습니다"로 허용한 경우 |
| 2B | T2 전반, T11 C5·C6 | 반영 | 실제 ExFAT, FAT32, 별도 APFS 시험 포함 |
| 2B | T8 `run-all` 출력 | 반영 | 2B 리뷰가 실행 인자와 대조함 |
| 3차 | D1–D6, 검수 빠진 것 3·4 | **안 됨** | 계획상 2차 합친 뒤. 문서 커밋 없음. `followups.md` 29행의 "등록 폴더가 비었으면 다시 넣을 수 있다"는 이제 탐색이 먼저라 낡음 |
| 공통 | "이번에 하지 않음"을 `followups.md`로 | **안 됨** | 해당 목록이 `followups.md`에 없음. Wave 14 절에는 실제 확인의 피격자 동작 선택 한 건만 있음 |

## 2. 리뷰 지적의 처리

| 리뷰 | 지적 | 처리 |
|---|---|---|
| 1A | P1-1 소품 색 바뀜, P1-2 200자 중간 입력, P2-3 저장 실패 뒤 메모리, P2-4 중복 ID, P2-5 추가 필드, P3-6 방 파일 오류 구분, P3-7 `GODOT_BIN` | 모두 고침. 코드와 실제 확인 1–3번으로 확인 |
| 1B | P2-1 중복 알림, P2-2 링크 폴더, P3-1 '저장함' 문구, P3-2 자연 종료 시험 | 모두 고침 |
| 2A | P1-1, P1-2 | 고침. 아래에서 직접 추적 |
| 2A | P2-1 은퇴한 편집본, P2-2 옛 벽 두 장, P2-3 복구가 노멀맵 자리에 씀, P2-4 벽 자세가 다른 동작 본체, P2-5 한글 자모 분해 | 고침(`retiredEditors`, 벽 해시 쌍의 경로별 선택, 복구 경로의 `referenceMotionConflict`, 735행, `sameConfiguredDirectory`) |
| 2A | P2-6 콜론 폴더, P3-1 Python 옛 벽 해시 | 미룸. 노트에만 있고 `followups.md`에 없음 |
| 2B | P2-1 상대 경로, P2-2 JSON·CSV 참조, P3-2 검사 링크 한쪽 저장, P3-3 첫 일지 전과 `restored` 뒤, P3-4 05·06단계 JSON 시험 | 고침 |
| 2B | P3-1 마지막 해시 뒤 편집기 저장 | 사용자 선택 6의 지원 한계로 받아들임. 노트에 적었지만 `followups.md`에는 없음 |
| 1fix | P1 한글 조합, P3 Python이 잘못된 반경을 씀, P3 큰 정수 반경 | 고침 |
| 실제 확인 | 헷갈림 2(200자 안내 없음), 다듬기 1(경로 잘림), 다듬기 2(반경 75 표시) | 1fix에서 고침. 헷갈림 1(피격자 동작 선택)은 `followups.md`에 넘김 |

### 2A P1 두 건: 쓰기와 삭제 목록 추적

P1-1은 `map.json` 유지만 승인했는데 1판에서 보존한 `map-preview.png`까지 교체한 문제입니다. P1-2는 승인 화면에 '보존'으로 보인 방 그림을 승인 뒤 지운 문제입니다. 지금 코드에서 두 파일은 이렇게 처리됩니다.

1. **선택 목록에 넣기.** `pairPaths`는 사용자가 경로마다 유지나 교체를 고를 파일의 집합입니다. 1판 기록을 이전하며 사용자 파일로 남긴 맵 출력(`preservedLegacyPaths`)은 872–877행에서 `legacyMapOutputs`에 들어갑니다. `pairPaths`에 파일이 하나라도 있으면 901–903행이 이 출력도 `pairPaths`에 넣습니다. 새 맵에서 빠진 방 그림(`unusedPictures`)은 게임에 파일이 남아 있으면 898–900행에서 항상 `pairPaths`에 들어갑니다. 그래서 두 파일 모두 선택 목록(`fileChoices.files`)에 나오고, 방 그림에는 `removes: true`가 붙습니다(998–1002행).
2. **승인 화면.** 1004–1023행이 선택 목록의 파일을 '게임 파일 유지 또는 보관 후 교체'나 '게임 파일 유지 또는 보관 후 삭제'로 표시합니다. 선택 목록 밖의 파일은 쓰기가 예정된 경로만 `reviewedWrites`에 넣습니다. 승인 토큰(1039–1040행)에는 이 표시 목록까지 들어갑니다. `approvedFileChoices`는 모든 경로에 값이 있고 각 값이 허용된 선택일 때만 받습니다(290–299행).
3. **교체.** `applyFileChoices`(301–316행)는 '교체'를 고른 경로만 교체 목록에 넣습니다. 보존한 맵 출력이 선택 목록에 있으면 1049–1050행의 자동 교체 대상에서 빠집니다.
4. **삭제.** 1148–1158행은 방 그림을 '교체'(화면 문구 '게임 파일 보관 후 삭제')로 고른 경우에만 지우고 보관본을 기록합니다. '유지'를 고르면 파일은 두고 등록 관리만 끝냅니다.
5. **마지막 검사.** 1286–1291행이 모든 쓰기를 다시 봅니다. 선택 목록의 경로는 '교체'를 골랐고 삭제 여부가 `removes`와 맞아야 통과합니다. 그 밖의 경로는 지우지 않는 쓰기이면서 `reviewedWrites`에 있어야 통과합니다. 업데이트 경로에서 지우는 쓰기는 1150행 하나뿐이라 다른 삭제는 이 검사를 통과할 수 없습니다. 프레임 설정을 바꾸는 `asset.json` 쓰기도 1024–1038행이 승인 화면에 미리 표시한 경우에만 통과합니다. 1024–1038행은 사용자가 '교체'를 고른다고 가정하고 프레임 변경을 계산하므로, 표시 목록은 실제 쓰기보다 넓거나 같습니다. 넓으면 표시만 남고 쓰지 않을 뿐이라 안전합니다. 좁으면 정상 등록이 이 검사에서 막히는데, 그런 경우는 찾지 못했습니다.

유지한 맵 설정이 지운 그림을 계속 가리키면 `finish()`(610행)가 그 그림을 읽다가 멈춥니다. 남을 맵과 PNG의 크기가 맞지 않을 때도 603–609행이 멈춥니다. 한꺼번에 승인하는 경로는 예전처럼 쓰기 목록의 경로, 이전 해시, 새 해시를 승인 토큰에 묶습니다(651–652행).

## 3. 사용자 선택 1–6

| 선택 | 판정 | 코드 |
|---|---|---|
| 1 기록 없는 옛 폴더는 두고 '새 에셋'. 루트를 옮기고 설정도 바꿨을 때만 연결 | 지킴 | `staticRegistration.ts:337` `new-asset-name`, `maker/ipc.ts` `makerCreateAlternative`가 잠금 안에서 두 폴더가 없는지 확인. 연결은 찾은 표식이 정확히 한 곳이고 그곳이 현재 설정 경로이며 옛 자리가 비었을 때만(`registrationSearch.ts:205`). 콜론 폴더는 위 C1 '일부' 참고 |
| 2 파일마다 게임본 유지, 어느 쪽이든 바뀌면 그 파일만 다시 물음 | 지킴 | 해시 쌍이 둘 다 같으면 유지(879행), 하나라도 다르면 다시 선택(880행). 맵과 재질 포함 |
| 3 동작 본체와 짝 그림 자리 보호, 재질 검토 그림은 `review/`에만 | 지킴 | 1절 C3 |
| 4 배포 제외는 앱이 보여 주고 게임 담당자가 적용 | 지킴 | `exportExclusions.ts`는 읽기만 함. 화면은 클립보드 복사만 함 |
| 5 하드 링크가 되는 같은 파일시스템만 | 지킴 | 2B 디스크 시험. 정상 거절 뒤 검사 링크, 일지, 빈 ID 폴더 정리 |
| 6 다시 열 때 중단된 등록과 검사 파일 복구 | 지킴 | `transfer.ts:223`, `registrationTransaction.ts:952` |

## 4. 의도하지 않은 변화

- **재설치 전에 탐색이 필요해졌습니다.** 등록 폴더가 비면 미리보기가 "기존 등록 폴더가 비었습니다. 이동한 등록본이 있는지 먼저 찾으세요."와 '이동한 등록본 찾기'를 보여 줍니다. 제작 화면(`Progress.tsx:890`)과 방 편집(`RoomEditor.tsx:1477`) 모두 안내합니다. 에셋 화면은 이 상태의 맵을 방 편집 대신 제작 화면으로 엽니다(`AssetPage.tsx:64`). 탐색 결과는 앱 메모리에만 있어서 앱을 다시 열면 다시 찾아야 합니다.
- **방 그림을 빼고 다시 넣을 때 경로별 선택이 하나 늘었습니다.** 예전에는 한 번의 승인으로 지웠습니다. 이제는 그림마다 '유지'나 '보관 후 삭제'를 고릅니다. 2A 노트에 적힌 의도한 변화이고 방 편집 화면에도 같은 선택 화면이 있습니다.
- **지운 코드의 호출자.** `effectSheetPath`, `CopyCommandButton`, 방 편집의 옛 '게임 파일 유지' 버튼을 지웠습니다. 앞의 둘은 남은 참조가 없습니다. 버튼이 읽던 `replacesEditedRoomMap`은 아래 P3-4처럼 읽는 곳 없이 남았습니다.
- **앱과 Python의 규칙.** 2판 종류 목록(`wall`), 경로별 선택 경로(`registrationChoicePath`와 `_registration_choice_path`, 방 그림 이름 규칙 `^[a-z][a-z0-9-]{0,47}$` 포함), 미완료 일지 판정, 소품 빛 반경, 재질 설명 글자 수가 같습니다. 옛 벽 해시 쌍의 검사만 다릅니다(2A P3-1, 미룸).

## 5. 새 결함

P1과 P2는 없습니다.

### P3-1. 방 편집에서 중단된 등록 복구보다 통행 확인을 먼저 요구합니다

`roomEditor.ts:1194-1199`. 예전에는 `publishRoom`이 '복구 필요' 상태를 출구 중복과 통행 확인보다 먼저 돌려줬습니다. 이번 변경으로 순서가 바뀌었습니다.

재현 순서는 다음과 같습니다.

1. 등록 일지가 충돌 상태로 남은 방이 있습니다. 앱 시작 때의 자동 복구는 이 경우 사용자 선택을 기다립니다.
2. 그 방은 방 편집의 지형 통행 확인을 마치지 않은 상태입니다(배치 파일의 `passCheck`가 남음).
3. 방 편집에서 '다시 넣기'를 누릅니다.
4. 화면에 복구 선택 대신 "지형의 통행을 먼저 확인하세요."가 나옵니다.

통행을 확인하면 복구 화면에 닿으므로 막히지는 않습니다. 복구와 탐색 안내를 통행 확인 앞으로 돌리면 예전 순서가 됩니다.

### P3-2. 배포 제외 진단이 판단을 포기한 이유를 보여 주지 않습니다

`exportExclusions.ts:150-153, 158`. 게임 폴더 어디든 심볼릭 링크나 `.dll`, `.dylib`, `.so`, `.res`, `.scn`, `.gdc`가 하나라도 있으면 진단은 후보를 하나도 내지 않습니다. 화면은 "추가로 제외할 작업 파일을 확인하지 못했습니다."만 표시합니다(`ExportExclusions.tsx:44`). 그래서 제외할 파일이 없는 경우와 진단이 참조를 읽지 못한 경우를 구별할 수 없습니다.

재현: 1판 `04-touch` 기록이 있는 게임 복사본의 `addons/x/bin/`에 빈 `lib.dylib`를 두고 진단합니다. C#이나 GDExtension을 쓰는 게임이면 흔히 생기는 상황입니다. 결과에 이유와 걸린 경로를 함께 돌려주면 됩니다.

### P3-3. 보존한 맵 출력을 유지할 수 있는지가 다른 파일에 따라 달라집니다

`staticRegistration.ts:901-903, 1049-1050`. 1판에서 보존한 `map-preview.png`가 제작본과 다를 때의 동작입니다.

- 게임에서 고친 `map.json`처럼 경로별로 고를 파일이 함께 있으면 이 PNG도 '유지'를 고를 수 있습니다.
- 그런 파일이 없으면 경로별 선택 화면이 나오지 않습니다. 등록 전체를 승인하는 버튼 하나로 '게임 파일 보관 후 교체'만 할 수 있습니다.

교체할 때 보관본이 남으므로 데이터는 잃지 않습니다. 다만 같은 파일의 선택지가 다른 파일 상태에 따라 바뀝니다.

### P3-4. 읽는 곳 없는 미리보기 필드

`replacesEditedRoomMap`을 `staticRegistration.ts:1169`가 쓰고 `shared/contracts/maker.ts:96`이 선언합니다. 방 편집의 옛 '게임 파일 유지' 버튼을 지운 뒤로 이 필드를 읽는 화면이 없습니다.

## 확인한 방법

- `git diff 038299e0 fb862c9f -- app godot tools`를 읽었습니다. 등록 코어(`staticRegistration.ts`, `registrationSearch.ts`, `registrationState.ts`, `transfer.ts`, `roomEditor.ts`, `maker/ipc.ts`), 화면(`Progress.tsx`, `RoomEditor.tsx`, `AssetPage.tsx`, `ExportExclusions.tsx`), 1A·1B 파일(`config.ts`, `index.ts`, `jsonStore.ts`, `assetEffects.ts`, `scan.ts`, `animation.ts`, `hurtboxes.ts`, `watch.ts`, `asepriteBridge.ts`, `mcp/bridge.ts`, `map.gd`, `prop.ts`, `tileset.ts`), Python(`request.py`, `prop_geometry.py`, `prop.py`, `tileset_geometry.py`, `material_tile.py`)을 봤습니다. `registrationTransaction.ts`의 `probing` 복구는 진입점과 상태 판정만 봤고, 세부는 2B 리뷰와 노트의 디스크 시험을 따랐습니다.
- 단위 시험을 돌렸습니다. `map-registration`과 `registration-search`는 50건 통과했습니다. `wall-registration`, `static-registration`, `registration-state`, `registration-output`, `registration-file-choices`는 118건 통과, 1건 건너뜀이었습니다. Python `tools/animate/test_registration.py`는 4건과 하위 시험 25건이 통과했습니다. 2A P1 두 건의 회귀 시험(`map-registration.test.ts`의 'requires a separate decision to … the legacy preview PNG / an unused room picture')이 이 실행에 들어 있습니다.
- 전체 시험, E2E, Godot 시험은 돌리지 않았습니다. 코드와 원본 게임, `examples/`는 고치지 않았습니다.
