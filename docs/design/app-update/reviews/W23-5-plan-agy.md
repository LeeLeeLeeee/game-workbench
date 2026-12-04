틀린 곳 2, 빠진 것 5, 겹침 2, 줄일 것 4

# Wave 23-5 코드 정리 계획 검증

대상: `docs/design/app-update/plan-wave23-5.md` (`main` `daa69fe1`) 및 근거 조사 `research/w23-cleanup.md`.

핵심 판단 요약:
- **10번(안내 문구로 축소):** 타당하다. 확인 대기가 아닌 상태에서도 가드가 계속 `status.Stop`으로 막아 사용자 저장과 기록을 지킨다. 다만 `require_pose_step`이 현재 단계 `state`를 읽도록 보강이 필요하다(2절 1번).
- **9번(`makerReadPalette` IPC 삭제):** 저장소 전체에 호출처가 0건이라 안전하다. 미사용 import 2곳과 문서 설명만 함께 정리하면 된다(2절 2번).
- **23-2와 파일 겹침:** `shared/ipc.ts`, `preload/index.ts`, `shared/contracts/api.ts` 3개 파일뿐이며 서로 다른 줄이라 충돌 위험이 낮다.

## 1. 틀린 곳

1. **항목 4: 04와 06·07 반영 줄의 DOM 순서와 `done` 상태 차이를 놓침** (`plan-wave23-5.md:34`, `research/w23-cleanup.md:31`, `app/src/renderer/assets/maker/Progress.tsx:1148-1164`)
   - 계획과 조사는 04와 06·07에 반복되는 반영 상태 줄과 단추를 작은 컴포넌트 하나로 꺼내되 "여는 단추와 단계별 표시 조건은 호출부에 둡니다"라고 적었다.
   - 실제 `Progress.tsx:1148-1156`에서 04(`touchFile`)는 `<p role="status">`와 반영 `<Button>` **사이**에 `<AsepriteButton motion="04-touch" />`가 끼어 있고, 확정 완료(`step.state === 'done'`) 뒤에도 `<p>`와 `<AsepriteButton>`은 남아 있고 반영 `<Button>`만 숨겨진다(`1153행`). 반면 06·07(`1157-1164행`)은 둘이 붙어 있고 `needs_review`일 때만 보인다. 여는 단추를 호출부에 두면 04의 DOM 순서(화면 배치·탭 순서)나 확정 뒤 상태 줄 표시가 바뀐다.

2. **항목 5: 조사 위치 `Progress.tsx:110-156`에 `RegistrationPictures`가 섞여 있음** (`research/w23-cleanup.md:37-38`, `app/src/renderer/assets/maker/Progress.tsx:110-130, 1113`)
   - 조사는 옮길 위치로 `Progress.tsx:110-156`을 적었지만 `110-130행`은 `RegistrationFileChoiceForm`이 아니라 등록 미리보기(`1113행`)에서만 쓰는 `RegistrationPictures`다. 등록 미리보기를 `Progress.tsx`에 남기면 옮길 대상은 `132-156행`과 `1210-1268행`이다.

## 2. 빠진 것

1. **항목 10(줄임): `require_pose_step`이 현재 단계 `state`를 읽지 않음** (`plan-wave23-5.md:29`, `tools/make/poses.py:85-97`)
   - `poses.py:86`은 `status.prepare(d)`만 호출하며 `prepare`는 `next`/`stop`만 돌려주므로 `06-poses`의 현재 `state`를 알지 못한다. 확인 대기일 때와 아닐 때의 안내 문구를 가르려면 `export.is_file()` 분기 안에서 `status.load(d)`로 `progress["steps"][STEP]["state"] == "needs_review"`를 확인해야 한다(`status.read_status`는 파일이 없을 때 예외를 내므로 `status.load` 사용).

2. **항목 9: `makerReadPalette` 제거 시 미사용 import와 아키텍처 문서 설명 보존** (`plan-wave23-5.md:23`, `app/src/shared/contracts/api.ts:35`, `app/src/main/maker/ipc.ts:24`, `docs/character-maker-architecture.md:317-320`)
   - `app/src/shared/contracts/api.ts:35`의 `PaletteReadResult` import와 `app/src/main/maker/ipc.ts:24`의 `readPaletteFile` import는 `makerReadPalette` 한 곳에서만 쓰이므로 함께 지워야 한다.
   - 또 `docs/character-maker-architecture.md:317-320`에는 `makerReadPalette` 아래에 `MakeStore.readPalette`의 팔레트 파일 검증 규칙(318-320행)이 이어져 있다. 317행의 IPC 선언만 지우고 검증 규칙 설명은 남기거나 `makerPickPalette` 쪽으로 옮겨야 한다.

3. **항목 3: `pixelSaves` 단일 잠금 주입과 `transfer.ts` 순환 의존 방지** (`plan-wave23-5.md:33`, `app/src/main/maker/ipc.ts:257-259, 590-603`, `app/src/main/assets/transfer.ts:8-14`)
   - `pixelSaves`는 `makerConfirm`, `makerRedo`, `makerAttach` 등 10여 개 핸들러가 공유하는 단일 `Map`이다. 새 모듈이 별도 `Map`을 갖지 않게 `ipc.ts`에서 잠금과 `ctx?.emit`(성공·실패 모두 `finally`에서 알림)을 주입해야 한다.
   - `unexportedEditors`는 `../assets/transfer`의 `assetFile`을 부르고, `transfer.ts:8-14`는 `../maker/{management,store,usecases}`를 import한다. 따라서 새 코드를 `usecases.ts`·`store.ts`·`management.ts`에 넣으면 순환 의존이 생겨 `architecture-cycles.test.ts`가 실패한다. 독립 파일(예: `main/maker/editorReflection.ts`)로 분리해야 한다.

4. **묶음 끝 시험 목록에 6번·9번 시험과 10번 회귀 시험 누락** (`plan-wave23-5.md:54-58`, `research/w23-cleanup.md:47, 70`)
   - 묶음 끝 시험 목록에 6번의 `app/tests/unit/maker-spec.test.ts`, `maker-stages.test.ts`와 9번의 `app/tests/unit/maker-palette.test.ts`, `app/tests/e2e/maker.spec.ts`(791-802행 팔레트 선택)가 빠져 있다.
   - 10번 단위 시험은 `failed` 상태의 새 문구뿐 아니라 `needs_review` 상태에서 기존 문구(「먼저 반영하세요」)가 유지되는지도 함께 확인해야 분기가 검증된다.

5. **항목 1: `status.py` 공용 함수의 반환 형태 명시** (`plan-wave23-5.md:27`, `tools/make/poses.py:249-252`, `tools/make/directions.py:332-335, 393-396`)
   - 세 호출부 가운데 `poses.py`와 `directions.py`는 서로 다른 단계 거절 문구를 내고, `directions.run`은 boolean `revisiting`이 필요하다. `status.py` 함수가 예외 대신 boolean을 돌려주어야 거절 문구와 동작을 바꾸지 않고 세 곳에서 함께 쓸 수 있다.

## 3. 겹침

1. **23-2와의 일정·브랜치 겹침: 「23-2가 main에 들어간 뒤 이 브랜치에 덧붙임」** (`plan-wave23-5.md:10, 39`)
   - 23-2와 겹치는 파일은 표대로 `shared/ipc.ts`, `preload/index.ts`, `shared/contracts/api.ts` 3개뿐이고 서로 다른 줄이라 코드 충돌은 없다. 다만 39행대로 23-2 병합 뒤에 23-1·23-2 구역 정리를 같은 `app/w23-5` 브랜치에 덧붙이면 23-5 완료와 리뷰가 23-2 완료에 묶인다.

2. **23-2 겹침 표에 `app/tests/e2e/maker.spec.ts` 누락** (`plan-wave23-5.md:48`, `research/w23-cleanup.md:70`)
   - 9번 시험에 `maker.spec.ts`가 포함되지만 48행 표의 `app/tests/e2e/` 칸에는 `maker-preview, asset-registration, room-editor`만 적혀 있다(23-2의 `animation.spec.ts`와는 안 겹침).

## 4. 줄일 것

1. **항목 2 (`reflect.py` 내보내기 전후 해시 대조 공유)** (`plan-wave23-5.md:28`)
   - `poses.py:289-293`과 `directions.py:368-372`는 각각 5줄짜리 단순 해시 비교다. 내보내기 콜백과 전·후 오류 문구를 넘기는 헬퍼로 빼면 호출부가 오히려 길어지고 간접 층만 는다. 지금 그대로 두는 편이 읽기 쉽다.

2. **항목 4 (`Progress.tsx`의 04와 06·07 반영 줄 통합)** (`plan-wave23-5.md:34`)
   - 06·07은 이미 23-4에서 `outputReview` 한 블록(`Progress.tsx:1157-1164`)으로 합쳐져 있다. 04(`1148-1156행`)와는 `<AsepriteButton>` 위치, `done` 상태 노출, `view.stale` 조건이 모두 달라 억지로 하나로 묶으면 분기 props만 늘고 화면 배치 회귀 위험이 생긴다. 17줄을 그대로 두는 편이 안전하다.

3. **항목 5 중 「등록 미리보기」 분리 선택지** (`plan-wave23-5.md:35`, `Progress.tsx:1068-1133`)
   - `RegistrationFinder`와 `RegistrationFileChoiceForm`은 외부 상태 의존이 없어 바로 `progress/`로 옮기기 좋다. 반면 등록 미리보기(`1068-1133행`)는 `Progress` 지역 변수 20여 개를 직접 쓰므로 옮기면 props가 비대해지고 실수 위험이 크다. 두 독립 컴포넌트만 옮기고 등록 미리보기는 남기는 편이 낫다.

4. **23-2 병합 뒤 같은 브랜치(`app/w23-5`)에 23-1·23-2 정리 덧붙이기** (`plan-wave23-5.md:39`)
   - 23-5는 지금 범위로 끝내고 합친 뒤, 23-1·23-2 쪽 정리가 필요하면 별도 작은 작업으로 분리하는 편이 리뷰와 병합 흐름이 꼬이지 않는다.
