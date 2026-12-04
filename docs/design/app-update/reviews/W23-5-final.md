막을 것 0, 고칠 것 1, 넘길 것 0

# Wave 23-5 최종 리뷰 (코드 정리)

- 대상: `app/w23-5` d8aad44a, `git diff main...app/w23-5`
- 기준: `plan-wave23-5.md`(agy 검증 반영판), `notes/W23-5.md`, `research/w23-cleanup.md`, `reviews/W23-5-plan-agy.md`
- 방법: diff와 브랜치 파일(`git show app/w23-5:…`)만 읽었습니다. 작업 폴더는 건드리지 않았고, 시험과 앱은 돌리지 않았습니다. 아래 「시험이 … 확인합니다」는 시험 코드를 읽고 무엇을 확인하는지 적은 것입니다.
- 줄 번호는 `app/w23-5` 기준입니다. 항목 번호는 계획과 조사의 번호입니다.

실행 코드의 동작은 10번 안내 글 하나만 바뀌었고, 나머지 정리는 동작을 바꾸지 않았습니다. 고칠 것은 문서 한 곳입니다.

## 고칠 것

### 1. 아키텍처 문서에서 팔레트 검증 설명이 `makerJson` 설명 밑에 붙었습니다

9번은 계획대로 `makerReadPalette` 선언 줄만 지우고 그 아래 설명 세 줄을 남겼습니다. 그런데 이 세 줄은 들여 쓴 주석이라, 선언 줄이 빠지자 바로 위의 `makerJson` 줄에 이어 읽힙니다(`docs/character-maker-architecture.md:316-319`). 지금은 「`makerJson` … 캐릭터 폴더 안 .json만 읽음」 바로 다음 줄이 「게임 폴더 안 .gpl(이름이 transparent인 줄은 뺌) 또는 #rrggbb 글 파일」입니다. 그래서 `makerJson`이 팔레트 파일도 읽는 것처럼 보입니다. 설명이 원래 가리키던 것은 `MakeStore.readPalette`(`store.ts:312`)입니다. 첫 줄 앞에 「팔레트 파일(`MakeStore.readPalette`):」처럼 주어를 붙이거나, 세 줄을 저장소 설명 쪽으로 옮기면 됩니다.

## 리드가 보라고 한 것

| 물은 것 | 결과 | 근거 |
| --- | --- | --- |
| 1번 `status.py` 공용 함수가 참·거짓을 돌려주는지 | 그렇습니다. 새 함수 `can_revisit_review(steps, step, decisions)`는 그 단계가 확인 대기인지, 다른 단계가 모두 done인지, 처리 안 된 결정이 없는지를 한 식으로 보고 참·거짓만 돌려줍니다. 예외는 내지 않습니다 | `status.py:981-985` |
| 06·07의 거절 글과 검사 순서 | 그대로입니다. 반영 명령의 진입 조건을 보는 `reflection_basis`는 06(`poses.py`)과 07(`directions.py`)에 하나씩 있습니다. 둘 다 전에는 네 조건(확인 대기, 앱이 넘긴 시도 번호와 같음, 다른 단계 done, 처리 안 된 결정 없음)을 한 식으로 봤습니다. 지금은 확인 대기와 시도 번호를 본 뒤 나머지를 공용 함수에 맡깁니다. 공용 함수 안의 순서도 같아 계산 순서가 바뀌지 않았고, 어긋나면 전과 같은 글 하나로 거절합니다. 그 뒤의 파일 변경, 기록, 편집본 검사는 호출부에 그대로 있습니다. 07 시험은 시도 번호, 앞 단계, 결정이 어긋난 세 경우에 거절 글이 기대한 글과 글자까지 같은지 봅니다. 06 시험은 시도 번호 경우만 같은 식으로 봅니다 | `directions.py:332-334`, `poses.py:252-254`, `test_directions.py`, `test_poses.py` 추가분 |
| `directions.run`의 `revisiting`이 그대로인지 | 그대로입니다. 전에는 `record.get("state") == "needs_review"`와 나머지 두 조건을 직접 썼고, 지금은 공용 함수가 `steps.get(STEP, {}).get("state")`로 같은 값을 봅니다. 그 뒤의 `changed_inputs`와 `aseprite_edited` 조건은 바뀌지 않았습니다 | `directions.py:390-393` |
| 10번 가드가 상태에 따라 글을 가르는지 | 가릅니다. 기록이 있고 편집본 해시가 기록과 다를 때만 `status.load(d)`로 06의 상태를 읽습니다. 확인 대기면 지금 글(「Aseprite에서 저장한 무기 자세를 먼저 반영하세요.」), 그 밖이면 「무기 자세 편집본이 기록과 다릅니다. 무기 자세를 다시 요청하세요.」로 멈춥니다. W23-4 리뷰의 넘길 것이 이것으로 풀립니다. 그 넘길 것은 06이 `failed`일 때도 「먼저 반영하세요」로 멈추는데, 반영은 확인 대기에서만 되므로 사용자가 따를 수 없는 안내라는 것이었습니다 | `poses.py:85-100` |
| 두 경우 모두 편집본과 기록을 지키는지 | 지킵니다. 가드는 여전히 `run`의 `begin`과 `try`보다 앞, `pose_outline`의 첫 줄에서 돌므로 무엇을 쓰기 전에 멈춥니다. `status.load`는 읽기만 합니다. 시험이 두 상태 모두에서 `run`과 `--outline-accept`가 같은 글로 멈추고 `status.json`, `export.json`, 편집본 바이트가 그대로인지 확인합니다 | `poses.py:95-98`, `test_poses.py` `test_unreflected_pose_save_blocks_run_and_outline_before_changing_review` |
| 3번 새 파일이 순환을 만들지 않는지 | 만들지 않습니다. `editorReflection.ts`는 `usecases`, `store`, `assets/transfer`, `makerMarkup`, `config`, `agents/executable`을 가져오지만, 이 파일을 가져오는 곳은 `ipc.ts`뿐입니다. 계획대로 `usecases.ts`, `store.ts`, `management.ts`에 넣지 않았습니다 | `editorReflection.ts:1-15`, `ipc.ts:10` |
| `pixelSaves` 잠금과 `ctx?.emit`(성공·실패 모두)을 `ipc.ts`에서 받는지 | 받습니다. `ipc.ts`가 자기 `pixelSaves` Map, `pixelBusy`, `makerAgentBusy`, `now`와 `ctx?.emit`을 부르는 `onChanged`를 넘깁니다. 새 파일은 잠금을 따로 갖지 않고, 실행 앞에서 잠금을 걸고 `finally`에서 풀며 `onChanged`를 부릅니다. 그래서 성공과 실패 모두 알리고, 실행 전에 거절하면 알리지 않는 것도 전과 같습니다. 넘기는 값은 모두 `createEditorReflector`를 부르는 `ipc.ts:511`보다 먼저 선언돼 있습니다(`makerAgentBusy` 169, `pixelSaves`와 `pixelBusy` 212-213, `now`는 파일 머리). 그래서 넘길 때 아직 정해지지 않은 값을 읽는 일이 없습니다 | `editorReflection.ts:63-111`, `ipc.ts:511-514` |
| 조회와 확정이 같은 판정을 쓰는지 | 씁니다. 화면 조회(`makerGet`, `ipc.ts:116`), 확정(`makerConfirm`, `302`), 반영 처리(`editorReflection.ts:90`)가 모두 같은 `unexportedEditors`를 부릅니다. 함수 본문, 스크립트 인수, 오류 글은 글자 하나 바뀌지 않고 옮겨졌습니다. 저장소를 `store(gameId)` 대신 `createMakeStore(game)`으로 만드는데, `store`가 같은 호출이라 결과가 같습니다 | `editorReflection.ts:17-53` |
| 5번 옮기기에서 취소 시점과 선택 초기화 | 그대로입니다. 두 컴포넌트 본문은 글자 하나 바뀌지 않고 `progress/RegistrationControls.tsx`로 옮겨졌습니다. 언마운트 때 진행 중인 탐색을 취소하는 효과와 그 의존값(`gameId`, `char`), 파일 선택을 빈 값에서 시작하는 상태가 같습니다. 쓰는 곳(`Progress.tsx`, `RoomEditor.tsx`)의 JSX도 바뀌지 않아 마운트와 언마운트 시점이 같습니다 | `RegistrationControls.tsx:6-90`, `Progress.tsx:46`, `RoomEditor.tsx:23` |
| 9번 남은 참조 | 없습니다. `makerReadPalette`와 `wb:maker-read-palette`는 계약, preload, 채널, 핸들러, 시험 주석에서 모두 빠졌습니다. `app`, `docs`, `tools`에서 검색하면 지난 설계 기록(`docs/design/app-update/`)에만 남습니다. `readPaletteFile`과 `PaletteReadResult`는 저장소(`store.ts:312`)와 방 편집기(`roomEditor.ts:350`)가 계속 쓰므로 남은 것이 맞습니다 | `git grep` 결과 |
| 아키텍처 문서의 검증 규칙 설명 | 남았습니다. 다만 붙는 자리가 위 고칠 것 1처럼 바뀌었습니다 | `character-maker-architecture.md:316-319` |
| 6·7·8이 실행 코드를 바꾸지 않았는지 | 바꾸지 않았습니다. 6은 쓰는 곳이 없는 `ASSET_KIND_IDS`와 `STATE_LABELS`만 지웠고, 검색해도 남은 참조가 없습니다. 7은 주석 네 곳(`ipc.ts`의 메서드 목록, `Progress.tsx`와 `StepDetails.tsx`의 옛 화면 설명, `ports.ts`)만 고쳤습니다. 8은 단계 지침 두 파일만 고쳤습니다. 06 지침의 「반영할 원본 판 번호는 `export.json`에서 읽습니다」와 「종료 코드 0」은 `poses.py`의 `reflect`가 기록의 `version`을 쓰고 반환값을 버리는 코드와 맞습니다. 07 지침의 「종료 코드 0」도 `directions.py` `__main__`과 맞습니다 | `kinds.ts`, `steps.ts`, `06-poses.md`, `07-directions.md` diff |

## 그 밖에 확인한 것

- **06 지침의 `--version` 문장:** 「모든 `poses.py` 실행에 같은 `--version N`」이 「원본을 읽는 준비·손질·검사 명령에 같은 `--version N`」으로 바뀌었습니다. 반영 명령은 `--version` 대신 기록의 판을 쓰므로 바뀐 글이 맞습니다.
- **코드 규칙:** 더한 TS 줄에 `any`와 중첩 if는 없습니다.
