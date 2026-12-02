검토 · 틀린 곳 6, 빠진 것 6, 제안 4

# Wave 13 C 등록 소유권 설계 노트 검토

2026-12-02 · 대상 `~/agent-lab/game-workbench-w13-b/docs/design/app-update/notes/W13-C.md` (`docs/w13-ownership`, `00493a8f`) · 코드 기준 `main` (`e817b9aa`, 앱·도구 코드 `33b6fd53`)

노트는 기존 T2·D1 리뷰 사례를 `main` 코드와 대조해 남은 9건과 6가지 선택으로 잘 압축했습니다. 다만 **6가지 권함이 9건을 모두 막지는 못합니다.** 7번(미지원 디스크)과 9번(게시 중 외부 도구 가시성)은 해결이 아니라 범위 밖으로 수용하는 선택이고, 1·2·3·5·6·8번의 권함에도 현재 코드 구조와 어긋나는 전제나 빈틈이 있습니다. 사용자에게 고르게 하기 전에 아래 여섯 가지 사실 오류와 설계 충돌을 먼저 정리해야 합니다.

## 1. 검증

1. **선택 1의 “사용자가 고른 빈 경로 등록”과 “임의 폴더 이동 연결”이 현재 단일 `characterDir` 구조와 충돌합니다 (`W13-C.md:52, 63`).**
   - 노트는 기록이 없는 옛 등록본(1번)을 두고 “사용자가 고른 빈 경로에 새 식별자로 등록한다”고 권하고, 2판 이동 연결(2번)에서도 “같은 게임 안의 다른 후보까지 찾고 … 경로 연결만 승인받는다”고 적었습니다.
   - 하지만 현재 앱과 보조 도구는 게임 전체의 `characterDir` 설정 하나와 `<characterDir>/<에셋 ID>` 규칙에 고정돼 있습니다(`app/src/main/assets/registeredDirectory.ts:6-22`, `scan.ts:54, 303, 391`, `hurtboxes.ts:15`, `watch.ts:67-71`, `cleanup.ts:174`, `tools/animate/clip_pkg/request.py:199-211`, `tools/make/status.py:88`, `tools/gym/gym.py:194`).
   - 에셋별 임의 경로를 둘 수 없으므로, 1번에서 전역 `characterDir`을 바꾸면 다른 2판 등록본 전체가 `moved`나 `link-check`로 막힙니다. 2번에서도 `characterDir`은 그대로 두고 개별 에셋만 다른 부모로 옮긴 뒤 `record.dir`만 고쳐 연결하면, `scan.ts`와 `request.py`가 그 폴더를 찾지 못하고 다음 `readRegistration`(`registrationState.ts:230`)에서 다시 경로 불일치로 멈춥니다.

2. **선택 2와 2단계 통과 조건에 서로 다른 두 규칙이 섞여 있고, 현재 `map.json` 코드와도 어긋납니다 (`W13-C.md:53, 64`).**
   - 선택 2는 “게임에서 계속 관리”를 권하면서 “그대로 두는 경로도 게임본과 제작본의 당시 해시를 기억해야 재등록마다 묻지 않고, 이후 변경을 놓치지 않는다”고 적었습니다. 그런데 2단계 통과 조건(`W13-C.md:64`)은 “다음 제작 변경에서 이 파일은 그대로 남는다”와 “승인 뒤 양쪽 중 한쪽이 바뀌면 다시 확인한다”를 한 칸에 함께 적었습니다.
   - “다음 제작 변경에서 그대로 남음”(영구 제외)과 “양쪽 중 한쪽이 바뀌면 다시 확인”(현재 해시 쌍만 유지)은 서로 다른 동작입니다. 현재 `staticRegistration.ts:825-828`의 `retained` 판정은 후자이고, 게다가 `staticRegistration.ts:844-850`의 `editedRoomMap`은 제작본이 바뀌어 `file.next !== file.current`가 된 `map.json`을 자동으로 `replacements`(“게임 파일 보관 후 교체”)에 넣습니다.
   - 현재 스키마와 UI 비용도 과소평가됐습니다. `parseV2`(`registrationState.ts:137-152`)는 `retainedMakerHashes`에서 `map`과 `material`을 거부하고 `retainedGameHashes`는 `wall` PNG만 허용합니다. `planStaticRegistration`(`staticRegistration.ts:229-243`)도 등록 전체 2지선다(`approval`과 `keepApproval`)만 지원하므로 경로별 선택을 넣으려면 IPC, 승인 토큰, `parseV2`, `Progress.tsx`, `RoomEditor.tsx`를 함께 바꿔야 합니다.

3. **선택 3의 짝 그림(`_n`, `_albedo`) 보호를 더해도 5번 사례의 구멍 두 곳이 남습니다 (`W13-C.md:19, 54, 65`).**
   - 현재 `otherMotionSheets`(`registrationOutput.ts:145-150`)는 `asset.json`의 `motions`에 적힌 이름 중 `makeMotions`를 뺀 나머지만 모읍니다.
   - 첫째, `scan.ts:147-150, 266-268`은 `asset.json`에 없더라도 폴더에 있는 모든 PNG를 동작으로 인식하고 `<동작>_n.png`를 노멀맵으로 읽습니다(`scan.ts:185-187`). `asset.json`만 보면 폴더에만 있는 동작의 본체와 빈 노멀맵 자리를 놓칩니다.
   - 둘째, `otherMotionSheets`는 제작기 자신의 동작(`makeMotions`: `tiles`, `기준그림`, `lower` 등)을 제외하므로, 재질의 `tiles.keyPoses.file`이나 추가 PNG로 `tiles_n.png`를 지정하면 자기 동작의 빈 노멀맵 자리를 차지합니다. 최초 등록 분기(`staticRegistration.ts:635-665`)는 `checkSharedPath`를 호출하지도 않습니다.

4. **6번(PCK 잔여 기록) 집계에서 `04-touch/base.png` 같은 비-JSON 파일이 빠졌고, `export_presets.cfg` 수정 주체가 기존 설계와 어긋납니다 (`W13-C.md:20, 55, 66`).**
   - 노트가 인용한 먹물 서고 16개, 잉걸 광부 10개는 `registration-export.test.ts:134`가 `*.json`만 걸러 센 수입니다. 그러나 두 게임의 `04-touch/`에는 `base.png`도 있고(`ownership.md:17`, `D1-review.md:40`), 두 프리셋 모두 `export_filter="all_resources"`이면서 `04-touch`를 제외하지 않으므로(`ink-archive/export_presets.cfg:6-8`, `ember-miner/export_presets.cfg:6-8`) 임포트된 `04-touch/base.png`의 `.ctex`도 PCK에 함께 들어갑니다.
   - 승인된 설계(`ownership.md:59`, `D1-review.md:17`)는 `export_presets.cfg`가 게임 소유 파일이라 앱이 수정하지 않는다고 정했습니다. 그런데 4단계(`W13-C.md:66`)는 “대상 경로와 이유를 프리셋별로 보여 준다”고만 적어, 앱이 `export_presets.cfg`를 직접 고치는지, 안내만 하고 사용자가 고치는지, 두 게임 저장소만 손으로 고치는지 불분명합니다.

5. **선택 6의 “검사 파일 사전 일지 기록”이 현재 복구 전제(`staged/record`)와 루트 `.` 경로 검증에 부딪힙니다 (`W13-C.md:57, 67`).**
   - 현재 `executeRegistration`은 `preflight`(502줄)와 파일 준비(`staged/record`)가 끝난 뒤 526줄에서 일지를 쓰고, `recoverLocked`(`registrationTransaction.ts:755-769`)는 `staged/record`가 있고 `parseV2`를 통과해야 복구를 진행합니다. `preflight` 전에 일지를 쓰려면 전용 상태나 별도 복구 분기가 필요합니다.
   - 특히 일지가 먼저 생긴 상태에서 미지원 디스크 때문에 `preflight`가 `ENOTSUP`로 실패하면, 현재 `catch`(`registrationTransaction.ts:528`)는 일지가 이미 존재해 작업 폴더를 지우지 못합니다. 그 결과 미지원 디스크에서 시도할 때마다 에셋이 `복구 필요`에 갇히고 기존 시험(`material-registration.test.ts:966`)과도 충돌합니다.
   - 또한 최초 등록 시 `assets/` 폴더가 아직 없으면 `preflight`(`registrationTransaction.ts:273-277`)는 게임 루트 `'.'`에 검사 파일을 만듭니다. 하지만 `safeRegistrationPath('.')`는 `false`를 반환하고(`registrationOutput.ts:21`) `recoverRegistration`(`registrationTransaction.ts:736`)은 `journal.parents`의 모든 키에 `safeRegistrationPath`를 요구하므로, 루트 `.`를 일지에 적으면 복구가 일지 형식 오류로 멈춥니다.

6. **“이미 바뀜” 표와 5단계 시험의 근거 세 곳이 현재 코드와 맞지 않습니다 (`W13-C.md:41, 67`).**
   - `W13-C.md:41`은 “보통의 사전 검사 실패는 전용 준비본을 치운다”며 `material-registration.test.ts:1235`를 근거로 들었지만, 이 시험은 `migrate` 뒤 **재등록**만 실행합니다. **최초 등록**에서는 매번 새 `registrationId`가 생기고(`staticRegistration.ts:479`), `registrationTransaction.ts:478`이 만든 빈 `.workbench/registration/<registrationId>/` 폴더는 `catch`(528줄)에서 지워지지 않아 계속 쌓입니다(`D1-recheck-astra.md:49` P3 미해결).
   - `W13-C.md:41`은 앱과 Python이 2판 기록을 같은 기준으로 검증한다고 적었지만, `tools/animate/clip_pkg/request.py:133`의 허용 종류 튜플에는 `wall`이 빠져 있습니다(`registrationState.ts:27`, `kinds.ts:55`는 7종 모두 허용).
   - `W13-C.md:67`(5단계 시험)은 “실제 미지원 디스크에서 최초 등록·재등록·복구를 시험한다”고 적었습니다. 선택 5의 권함대로 미지원 디스크를 쓰기 전에 거부한다면, 그 디스크에서는 복구할 중간 상태 자체가 생기지 않으므로 ‘쓰기 전 거부, 원본 보존, 잔여 폴더 0개’만 시험할 수 있습니다.

## 2. 빠진 것

1. **`publishAnimation`의 등록 잠금 누락 (`app/src/main/assets/animation.ts:832-879`).**
   - `createAnimation`(`animation.ts:190`)은 `withRegistrationLock`을 잡지만, 게임 폴더에 동작 PNG·Aseprite와 `asset.json`을 쓰는 `publishAnimation`은 잠금 없이 `pendingRegistration`만 확인하고(`843줄`) `writeJsonAtomic`으로 `asset.json`을 덮어씁니다(`866줄`). `ownership.md:85`가 요구한 동작 게시 직렬화가 빠져 있어, 재등록의 `asset.json` 병합과 겹치면 한쪽 변경이 덮일 수 있습니다.

2. **완료된 등록 원본 보관본(`.workbench/registration/`) 정리 경로 누락 (`app/src/main/cleanup.ts`, `ownership.md:93`).**
   - `ownership.md:93`은 등록 성공 후에도 원본을 유지하고 앱의 `정리` 탭에서 사용자가 확인한 보관본만 휴지통으로 보내게 정했습니다. 그러나 `cleanup.ts`는 `.animations`, `_attempt-*`, `.aseprite-bridge`만 훑고 `.workbench/registration/`은 다루지 않아 `staged/`와 `originals/`가 계속 쌓입니다.

3. **선택 1의 전체 게임 표식 검색 경계와 개별 이동 차단 뒤 사용자 동선.**
   - `readRegistration`은 `할 일` 목록과 미리보기마다 동기로 실행됩니다. 게임 전체에서 `.workbench-registration`을 찾으려면 제외 디렉터리(`.godot`, `.git`, `.workbench`, `art/make`, `node_modules`), 심볼릭 링크 차단, 대량 파일 탐색 비용 제한을 먼저 정해야 합니다.
   - `characterDir`은 그대로 두고 개별 에셋만 다른 부모로 옮겼을 때 재설치를 막은 뒤, 사용자가 앱 안에서 무엇을 해야 풀리는지(원래 경로로 되돌리기, `characterDir` 변경, 또는 새 이름으로 복사) 안내 동선이 빠져 있습니다.

4. **선택 2의 `material` 적용 여부와 `map.json` 유지 시 출력 간 정합성 규칙.**
   - `staticRegistration.ts:326, 888-889`에서 `material`은 `usesOutputChoices`가 거짓이라 양쪽을 똑같이 고치면 `인수`가 아니라 `게임에서 변경`으로 막힙니다. 선택 2를 `material`까지 통일할지 정해야 합니다.
   - 맵에서 `map.json`을 게임 관리로 두고 `map-ground.png`, `map-preview.png`, `pictures/`만 제작본으로 반영할 때, 유지하는 게임 `map.json`의 판·크기·그림 목록과 새 PNG가 맞는지 검사하는 규칙이 빠져 있습니다(`staticRegistration.ts:449-466`은 제작 `map.json` 기준으로만 검증).

5. **선택 3의 확정 전 저장 위치, '게임에 넣기 → 검토용' 전환, 재질 외 종류 범위.**
   - `신규`와 `1판`에서는 아직 `registered-v2.json`이 없으므로, 미리보기에서 고른 '제작 검토용' 결정을 등록 확정 전에 닫았다 열어도 보존할지, 등록 확정 시 `registered-v2.json`에 적을지 저장 위치가 빠져 있습니다.
   - 이전에 '게임에 넣기'로 설치한 추가 PNG가 바뀐 뒤 다시 물었을 때, 일반 `keyPoses` 참조와 어떻게 구분할지(`D1-recheck-astra.md:29` 재발 방지)와 사용자가 '제작 검토용'으로 바꿨을 때 기존 게임 파일을 남길지 회수할지를 정해야 합니다.
   - `unexpectedMaterialPng`(`staticRegistration.ts:171, 337`)는 현재 `material`만 검사합니다. `item`, `prop`, `tileset`, `wall` 완료 목록에 계약 밖 PNG가 들어온 경우도 같이 막을지 정해야 합니다.

6. **9건 중 '해결'과 '범위 수용'의 명확한 구분.**
   - 노트 첫 줄(“남은 경우는 9건, 사용자가 고를 것은 6가지다”)과 표만 보면 6가지 권함이 9건을 모두 해결하는 것처럼 읽힙니다. 실제로는 **7번(미지원 디스크)과 9번(게시 중 외부 도구 가시성)을 해결하지 않고 지원 범위 밖으로 수용하는 선택**입니다. 사용자가 고를 때 어느 제약이 남는지 바로 읽히게 분리해야 합니다.

## 3. 고를 것에 대한 의견

1. **고를 것 1 (1·2번: 무기록 옛 등록본과 이동·복사) — 수정 권고.**
   - 근거 없는 폴더를 자동 인수하지 않는 원칙에는 동의합니다. 하지만 “사용자가 고른 빈 경로”와 “임의 위치 이동 연결”은 단일 `characterDir` 구조를 전제로 한 앱 전체(`scan.ts`, `hurtboxes.ts`, `watch.ts`, `request.py`)와 충돌합니다.
   - **더 나은 후보:** 1번(무기록 폴더)은 기존 폴더를 보존한 채 이미 앱에 있는 `새 이름으로 복사`(`Progress.tsx:714`)로 새 에셋 ID를 만들어 `<characterDir>/<새 이름>`에 등록하게 안내합니다. 2번은 `characterDir` 설정이 바뀐 실제 이동(`state: 'moved'`)만 `record.dir` 연결 승인 UI로 풀고, 설정은 그대로인데 다른 부모에서 같은 표식이 발견된 경우는 재설치 차단과 함께 발견 경로와 해결 방법(원래 폴더로 되돌리기 또는 설정 변경)을 보여 주는 선에서 닫는 편이 단순하고 일관됩니다.

2. **고를 것 2 (3번: 양쪽에서 같은 내용이 된 파일의 편집권) — 조건부 동의.**
   - 기본값을 '게임에서 계속 관리'로 두고 경로별로 '다음부터 제작본으로 교체(인수)'를 고르게 하는 방향에 동의합니다. 무관한 파일 갱신 때문에 편집권이 함께 넘어가는 문제를 막을 수 있습니다.
   - **반드시 정할 조건:** '게임에서 계속 관리'의 뜻을 **(가) 현재 해시 쌍만 기억하고 다음 변경 때 다시 묻기**(`retainedMakerHashes`와 `retainedGameHashes` 일반화)와 **(나) 제작 관리에서 영구 제외** 중 하나로 고정해야 합니다. `map.json`처럼 다른 출력 PNG와 크기가 맞물린 파일은 (가)로 두어야 다음 제작 변경 때 불일치를 놓치지 않고 다시 판단할 수 있습니다. `map.json` 유지 시 게임 `map.json`과 새 PNG의 정합성 검사, 그리고 `material` 통일도 함께 포함해야 합니다.

3. **고를 것 3 (4·5번: 추가 PNG 용도와 설치 위치 보호) — 5번 동의(보완 필요), 4번 대안 권고.**
   - **5번(경로 보호):** `otherMotionSheets`에 `_n`, `_albedo` 짝 그림과 빈 노멀맵 자리를 포함하는 방향에 동의합니다. 단, 검증 3항대로 `asset.json`에 없는 디스크 PNG와 제작기 자기 동작(`makeMotions`)의 짝 그림까지 포함하고 최초 등록 경로에도 적용해야 5번을 완전히 막습니다.
   - **4번(추가 PNG 선택 UI):** 노트가 권하는 ‘경로별 검토용/게임에 넣기 선택 저장’은 `D1-recheck`에서 P2 네 건을 낳았던 복잡한 상태(확정 전 저장 위치, 새 해시 재질문, `keyPoses` 구분, 검토용 전환 시 기존 게임 파일 처리)를 다시 끌어들입니다. **더 나은 후보(노트의 다른 안):** 출력 규격과 `keyPoses`만 허용하는 현재 차단 규칙을 유지하고, 제작 도구(`tools/make`)가 검토용 PNG는 `review/` 아래에 두고 완료 목록(`outputs`)에 넣지 않게 계약을 고정하는 편이 훨씬 단순합니다. 그래도 앱 내 선택이 꼭 필요하면 저장 위치와 '게임에 넣기 → 검토용' 전환 규칙을 구현 전에 확정해야 합니다.

4. **고를 것 4 (6번: 옛 제작 기록의 배포 제외) — 조건부 동의.**
   - 게임 원본 파일을 지우지 않고 배포 설정에서 거르는 방향에 동의합니다.
   - **보완 조건:** `ownership.md:59`에 따라 앱이 게임의 `export_presets.cfg`를 직접 고치지 않도록 경계를 지켜야 합니다. 앱에는 프리셋별 진단과 복사 가능한 `exclude_filter` 제안만 두고 실제 프리셋 수정은 두 게임 저장소에서 확인 후 적용합니다. 또한 검토 대상에 `04-touch/*.json`(16개·10개)뿐 아니라 PCK에 함께 들어가는 `04-touch/base.png` 등 임포트 리소스도 포함해야 합니다.

5. **고를 것 5 (7번: 지원 디스크 범위) — 동의(보완 조건 있음).**
   - 배타적 하드 링크와 복원이 검증된 같은 파일시스템만 우선 지원하는 판단이 현실적입니다.
   - **보완 조건:** ① 7번은 미해결·범위 제외 결정임을 사용자에게 분명히 알리고, ② `preflight`의 `ENOTSUP`·`EXDEV` 오류를 원시 메시지 대신 원인과 대처 문구로 바꾸며, ③ 최초 등록 사전 검사 실패 시 빈 `<registrationId>/` 폴더가 남지 않게 고쳐야 합니다.

6. **고를 것 6 (8·9번: 중단 복구와 확정 전 파일 공개) — 동의(8번 설계 보완 필수).**
   - 9번(게시 중 외부 도구에 일부 파일이 잠시 보임)을 수용하고 기존 Godot 경로 구조를 유지하는 판단에 동의합니다(`ownership.md:93`과 일치).
   - **8번 보완 조건:** 검사 파일을 생성 전에 일지에 올리되, `staged/record` 없이도 복구할 수 있는 `probing` 상태 분리, 미지원 디스크의 정상 실패(`ENOTSUP`) 시 일지·작업 폴더 동기 정리, 그리고 게임 루트 `.`를 검사 부모로 허용하는 검증 보완이 함께 들어가야 합니다.

## 4. 개선점과 추가로 고려할 방향

### 이번 범위 (사용자 결정 직후 구현에 넣을 것)

1. **9건 ↔ 6선택 대응 정리와 선택 1·3 단순화.**
   - 사용자에게 선택지를 건넬 때 1~6·8번(해결 대상)과 7·9번(현재 한계 수용)을 표로 분리해 오해를 없앱니다.
   - 선택 1은 단일 `characterDir` 전제(`새 이름으로 복사` + `characterDir` 이동 연결)로 좁히고, 선택 3은 5번 보호 보강(`makeMotions`·디스크 PNG·최초 등록 포함)을 추가 PNG 선택 UI와 분리해 먼저 적용합니다.

2. **등록 경계 구멍 세 곳 동시 수정.**
   - `app/src/main/assets/animation.ts:832`(`publishAnimation`)에 `withRegistrationLock`을 추가해 `asset.json` 동시 덮어쓰기를 막습니다.
   - `tools/animate/clip_pkg/request.py:133`에 `'wall'`을 추가하고, 앞으로 `registered-v2.json`에 새 필드를 넣을 때 앱과 Python 판독 시험을 함께 갱신합니다.
   - `app/src/main/assets/registrationTransaction.ts:528`에서 최초 등록 사전 검사 실패 때 비어 있는 `.workbench/registration/<registrationId>/` 부모 폴더까지 함께 정리하고, 최초 등록 실패 시험을 추가합니다.

3. **검사 파일(`preflight`)의 `probing` 일지 분리와 `hdiutil` 기반 미지원 디스크 시험.**
   - `preflight`는 `state: 'probing'`(또는 별도 probe 항목)과 루트 `.` 허용 규칙으로 분리해, 정상 `ENOTSUP` 실패는 즉시 정리하고 강제 종료 때만 자동 복구가 검사 파일을 회수하게 만듭니다.
   - 5단계의 미지원 디스크 시험은 실제 외장 디스크 대신 macOS `hdiutil`로 만든 ExFAT/FAT32 이미지에서 ‘쓰기 전 거부, 원시 오류 대신 안내 문구, 원본·잔여 폴더 변화 0개’를 자동 검증합니다.

4. **PCK 검증 대상을 `04-touch/` 전체 리소스로 확장.**
   - `app/tests/godot/registration-export.test.ts`가 `*.json`뿐 아니라 `04-touch/base.png`의 임포트 텍스처(`.ctex`)까지 포함해 PCK 잔여물을 검사하게 확장하고, `export_presets.cfg`는 앱이 자동 수정하지 않는 경계를 유지합니다.

### 다음으로 넘길 것

- **완료된 등록 보관본(`.workbench/registration/`)의 `정리` 탭 연동:** `cleanup.ts`에 `withRegistrationLock`과 미완료 일지 보호를 붙여 사용자가 완료된 원본 보관본을 휴지통으로 비우게 합니다(`ownership.md:93`).
- **에셋별 임의 등록 경로 지원:** `characterDir` 단일 루트 가정을 깨는 큰 변경이므로, 실제 요구가 생길 때 `scan.ts`, `hurtboxes.ts`, `watch.ts`, `cleanup.ts`, `request.py`, `status.py`, `gym.py` 전체를 함께 설계합니다.
- **하드 링크 미지원 디스크 쓰기·복원 지원(D1 3c):** ExFAT·SMB·다중 볼륨 지원 요구가 확정된 뒤 대상 파일시스템을 정해 별도 검증합니다.
- **비-macOS(Windows·Linux) 등록 잠금:** 현재 `O_EXLOCK`과 `/bin/ps`는 macOS 전제(`registrationTransaction.ts:199, 231`)이므로 타 OS 지원 시 별도 구현합니다.
