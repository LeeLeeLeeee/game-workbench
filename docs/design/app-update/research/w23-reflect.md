# W23 조사: 06 무기 자세 손수정 반영, 검사에 걸린 07 방향 그림 반영

- 07의 실패한 방향을 반영하려면 `directions.py` 두 줄만 바꾸면 됩니다. 실패한 방향에도 `<방향>.aseprite`를 만들고(301), 검사 결과와 상관없이 출력 해시를 status.json의 inputs에 남기면(322) 됩니다. 그러면 W22의 `--reflect-aseprite`, 앱의 저장 감지, 확정 조건이 고치지 않은 채로 동작합니다.
- 06은 07 반영을 거의 그대로 옮깁니다. 새로 필요한 것은 셋입니다: `export.json`에 원본 판 번호 기록, 네 프레임을 자세별로 잘라 `reflect.reflected_patches`에 넘기기, `poses.run`에서 상태 시작과 편집본 재생성을 건너뛰는 갈래.
- 06에는 함정이 하나 있습니다. `export_animation`은 투명 칸의 RGB를 0으로 맞추지 않습니다. 그대로 넘기면 `reflected_patches`의 픽셀 일치 비교가 투명 칸에서 어긋나, 반영이 늘 「반투명 칸을 확인하세요」 거절로 끝납니다.
- 두 일이 함께 고칠 파일은 `app/tests/e2e/maker-preview.spec.ts` 하나입니다(06 E2E가 「반영 단추 없음」을 확인하므로 06 쪽이 바꿔야 함).

표기: 사실은 `파일:줄`, 제안은 **[제안]**. 줄 번호는 지금 main(`37fd2b0b`) 기준입니다.

## 1. 06이 만드는 파일과 관계

모든 줄은 `tools/make/poses.py`입니다(다른 파일은 따로 적음).

| 파일 | 만드는 곳 | 내용 |
| --- | --- | --- |
| `sources/<자세>-v<N>.png` | 에이전트(gen.sh) | 생성 원본. 판 번호 N은 `--version`(252)으로만 들어오고 어디에도 기록되지 않음 |
| `patches/<자세>/patches.json` | 에이전트 손질, `--outline-accept`(111) | 자세 그림 = 원본 변환(`converted_pose` 62-71) + 패치(`patched_pose` 74-81) |
| `review/<자세>.png`, `review/<자세>-grid.png` | `run` 148-152 | 검토용 |
| `<char>.poses.png` | 175-177 | 가로 네 칸. 순서는 `ANGLES`(`status.py:57`): held, raised, swing_a, swing_b |
| `06-poses/item.json`의 `poseSet` | 179-181 | 시트 이름, 자세별 칸 번호, grip(`grips.json`이 `poses.json`보다 우선, 164), tip, 각도 |
| `review/held-character.png` | 184-187 | 캐릭터 손에 쥐어 본 그림 |
| `<char>-poses.aseprite` | 189-197 | 모든 검사가 통과할 때만 만듦. 레이어 하나(`body`), 프레임 넷, 100ms, RGB(`parts.lua:7`, 16-24) |
| `export.json` | 205 | `{asepriteSha256}`뿐. Aseprite 왕복(편집본을 만들고 다시 내보내 PNG와 같은지 보는 검사)이 통과할 때만 씀 |
| `review/look.json` | 207-214 | `--look`일 때만 씀. 그림 해시는 기록하지 않음 |

- status.json은 `record_checks` → `status.finish`가 씁니다(`kinds/finalize.py:89-93`). inputs는 `04-touch/base.png`와 05의 `item.json`뿐입니다(`status.py:79`). 그래서 prepare는 편집본 손수정을 모르고, 앱만 `export.json`으로 알아챕니다(`app/src/main/maker/ipc.ts:106-112`, 확정 거절 345-354).
- 등록은 `06-poses/item.json`, `<char>.poses.png`, `<char>-poses.aseprite`가 마지막 단계 outputs에 있어야 진행합니다(`app/src/main/assets/registrationOutput.ts:291-298`).

## 2. 06 반영: `poses.py D --reflect-aseprite ATTEMPT` [제안]

1. **진입 조건.** `poses.py`에 `reflection_basis`(`directions.py:328-349`)를 본뜬 함수를 둡니다. 조건은 다음과 같습니다: 06이 확인 대기, 시도 번호 일치, 앞 단계 모두 done, 처리 안 된 결정 없음, `changed_inputs`가 비고 `aseprite_edited`가 거짓, `export.json`을 읽을 수 있고 기록 해시가 지금 편집본과 다름, 편집본이 바로가기가 아님. `require_pose_step`(84-87)은 쓰지 않습니다. 이 함수는 prepare의 next가 06일 때만 통과시키는데, next가 06이 되는 것은 실패한 검사가 있을 때뿐입니다(`status.py:918`). 그래서 모두 통과한 확인 대기에서는 반영이 이 함수에서 막힙니다.
2. **판 번호.** 205에서 `export.json`을 쓸 때 `version`을 함께 씁니다. 반영은 이 값으로 원본을 고릅니다. `version`이 없는 옛 기록은 「다시 요청」 안내로 거절합니다. `tests/test_poses.py:119`가 `export.json` 내용을 통째로 비교하므로 함께 고칩니다.
3. **지금 그림 확인.** 자세마다 `patched_pose`의 결과가 `<char>.poses.png`의 해당 칸과 같은지 봅니다. 07의 `directions.py:362`와 같은 확인입니다.
4. **내보내기.** 해시를 확인하고 `retry_aseprite(export_animation, ase)`로 내보낸 뒤 해시를 다시 확인합니다(07의 368-372). 프레임 수가 4인지, 시트 크기가 `(size×4, size)`인지, 각 프레임이 자르기나 회전 없이 `i×size` 자리에 있는지 봅니다. 애니메이션의 `split_export`(`tools/animate/clip_pkg/scope.py:95-106`)가 같은 확인을 하지만, `tools/animate`에서 가져오지 말고 `reflect.py`에 작은 함수로 둡니다.
5. **투명 칸 맞추기(함정).** `export`는 알파 0인 칸의 RGB를 0으로 바꾸지만(`aseprite_io.py:141`) `export_animation`(245-256)은 그러지 않습니다. `reflected_patches`는 `np.array_equal`로 비교하므로(`reflect.py:11`) 먼저 `a[a[..., 3] == 0] = 0`을 해야 합니다.
6. **패치 덧붙이기.** 자세마다 `reflected_patches(지금 그림, 내보낸 칸)`을 부릅니다. 쓰기 직전에 진입 조건을 한 번 더 비교하고 `patches/<자세>/patches.json`에 덧붙입니다(07의 376-381).
7. **다시 검사.** `run`의 157-216을 `require_pose_step`과 `begin`(`status.start`, `kinds/finalize.py:21`) 없이 부르는 갈래를 만듭니다. 이 갈래는 편집본을 다시 만들지 않습니다(189-197). 대신 `aseprite` 행을 ok로 넣고, 편집본을 outputs에 넣고, 내보내기 전 해시와 `version`으로 `export.json`을 씁니다. 세 가지 모두 검사 결과와 상관없이 합니다. `begin`을 빼도 되는 것은 마지막에 쓰는 `finish`가 running 상태를 요구하지 않기 때문입니다(`status.py:1129`).

다시 검사에서 도는 것은 자세별 `pose_checks`(fits, palette, alpha, points, length, angle, 알림인 outlineGaps와 outlineClumps), `lengthSpread`입니다. 시트, `item.json`, review 그림, 손에 쥔 그림도 다시 만듭니다. 건너뛰는 것은 Aseprite 왕복과 다른 모델 보기입니다. Aseprite 왕복은 5–6에서 이미 같은 그림임을 확인했습니다. `look.json`은 그림 해시가 없어 어느 그림을 본 판단인지 알 수 없습니다. `review_by` 없이 돌면 outputs에서 빠지므로(208-214) 07의 「다른 모델 검사 안 함」과 같은 효과이고, 06 확정은 이 판단을 요구하지 않습니다.

07에서 그대로 쓰는 것: `reflected_patches`(캔버스 크기와 반투명 거절), 내보내기 전후 해시 확인, 쓰기 직전 진입 조건 재확인, 사용자 `.aseprite`를 다시 쓰지 않기, 실패해도 해시 기록하기(07은 status inputs, 06은 `export.json`).

06에서 다른 점:
- 파일 하나에 프레임 넷입니다. 무기 레이어나 부위는 없고 `body` 레이어 하나뿐입니다. 사용자가 레이어를 더해도 보이는 레이어를 합친 그림만 들어옵니다(숨긴 레이어는 빠짐, `docs/asset-rules.md` 5절).
- 프레임 순서를 바꾼 것은 따로 알아채지 못합니다. angle 검사(막음, 35)가 실패로 잡습니다.
- 날의 위치나 길이를 바꾸면 tip은 `poses.json` 그대로라서 points, length, angle 검사(33-35)가 실패할 수 있습니다. 앱은 잡는 점만 고칠 수 있습니다(`PosesOutput.tsx:33-38`, `status.py:539-547`). 잡는 점 고치기는 `sources`, `patches`, `poses.json`을 새 시도로 복사하므로(`status.py:872-881`) 반영한 손수정은 남습니다. 끝점이 틀어지면 다시 요청해야 합니다.
- 06은 검사가 실패한 확인 대기가 에이전트 차례입니다(`status.py:918`). 반영 뒤 실패한 상태에서 사용자가 「실행」을 누르면 `poses.run`이 편집본을 새로 만듭니다(189-197). 반영한 것은 패치에 있어 남지만, 반영하지 않은 두 번째 저장은 덮입니다. **[제안]** 반영 갈래와 별도로, 보통 `run`의 시작에서 `export.json` 해시와 편집본이 다르면 「Aseprite 저장을 먼저 반영하세요」로 Stop합니다.

### 앱 쪽 (06)

- `ipc.ts:557` 단계 타입에 `'06-poses'`를 더하고, 565의 스크립트를 `poses.py`로 고릅니다. 573-582 확인 분기에서 06은 확인 대기, 시도 번호, `unexportedEditors(...)?.step === '06-poses'`를 봅니다. 622-624는 06도 받습니다.
- `shared/contracts/maker.ts:113`의 `poseAsepriteUnexportedMessage`는 확정 거절(`ipc.ts:348`)과 옆 패널(`Progress.tsx:1163`)이 함께 씁니다. 「아직 반영할 수 없습니다」를 07처럼 반영 안내로 바꿉니다.
- `Progress.tsx:435-446`: `directionReview` 대신 「07이나 06의 확인 대기」로 넓힙니다. 04만 `makerReflectTouchAseprite`, 나머지는 `makerReflectAseprite(step.id)`를 부릅니다. 1155-1164는 06 글 줄을 07과 같은 글과 단추 묶음으로 바꿉니다.
- `watch.ts`는 고칠 것이 없습니다. 06 편집본은 이미 감시합니다(168, 193).
- 열기: 06에서는 머리의 「Aseprite로 열기」가 보입니다(`Progress.tsx:924`). `makerAsepriteFile`이 마지막 단계 outputs에서 첫 `.aseprite`를 고릅니다(`main/assets/aseprite.ts:21-28`). 에이전트 검사가 실패해 편집본이 outputs에 없으면 `<char>.poses.png`가 열리고, 이 PNG를 고쳐도 아무 데도 반영되지 않습니다. 반영 경로는 편집본을 늘 outputs에 넣으므로 이 경우는 에이전트 실패 직후뿐입니다. **[제안]** followups로 넘깁니다.
- E2E `maker-preview.spec.ts:843-880`은 옛 문구와 「반영 단추 0개」를 확인합니다. 반영 흐름 시험으로 바꿉니다.

## 3. 07 실패 방향

### 지금 동작과 이유

- `directions.py:301` `elif all(c["ok"] for c in measured)`: 그 방향의 막는 검사가 모두 통과해야 편집본을 만듭니다. 322는 모든 방향이 통과했거나 반영 경로일 때만 출력 해시를 inputs에 넣습니다.
- 그래서 실패한 방향은 편집본이 없고 방향 줄에 열기 단추도 없습니다(`DirectionsOutput.tsx:39`, 44). 한 방향이라도 실패하면 어느 편집본의 해시도 inputs에 없습니다. 이 상태에서 `reflection_basis`는 「편집본을 검사한 기록이 없습니다」로 거절하고(338), 앱의 `changedDirectionEditors`는 빈 목록을 돌려줍니다(`ipc.ts:78-89`).
- 같은 시도에서 통과했다가 실패로 바뀐 방향은 옛 `<방향>.aseprite`가 폴더에 남지만 outputs에는 없습니다.
- 이유를 적은 주석이나 커밋 메시지는 없습니다. 두 조건 모두 처음 커밋 `478c1d2b`(「create and register character direction sprites」)부터 있었습니다. W19-3e 리뷰는 이 흐름을 「모두 통과하면 왕복하고 출력 해시를 남긴다」는 등록 준비로 설명합니다(`reviews/W19-3e-final.md:43`, 46). 추정하면, 편집본을 등록할 산출물로 보았고, inputs는 확정(`status.py:743`)과 등록(`staticRegistration.ts:431-433`)의 근거이니 확정할 수 없는 실패 상태에서는 필요 없다고 본 것입니다. 실패 상태에서는 편집본 해시가 없어 손수정을 알아챌 수 없다는 점은 W22 계획 검증이 짚었고(`reviews/W22-plan-agy.md:38`), W22-3은 반영 경로만 열었습니다(322의 `or editor_hashes is not None`).

### 실패한 방향에도 편집본을 만들 때의 위험

- 크기: 작업 그림은 늘 기준 그림 캔버스에 놓입니다(`normalize` 66). 편집본 캔버스도 같습니다. canvas 검사가 실패하는 경우는 투명 여백(`fits`) 문제라서 Aseprite에서 고칠 수 있습니다.
- 팔레트: 편집본은 RGB라서(`parts.lua:7`) 팔레트 밖 색도 그대로 들어가고, 왕복해도 같은 그림이 나옵니다. 팔레트 창에는 기준 색만 있어서 고칠 때 오히려 편합니다.
- 투명: 작업 그림의 알파는 0과 255뿐입니다(`pixel.py`의 `to_palette`, `touch.apply_patches`). 왕복에서 잃는 칸이 없습니다.
- 실제 비용은 둘입니다. 첫째, `--check`마다 실패한 방향도 Aseprite를 띄웁니다(방향은 최대 셋). 둘째, `--check`는 모든 편집본을 새로 만듭니다(302-304). 다만 해시를 남기면 prepare가 바뀐 편집본을 잡아 `run()`이 Stop하므로(393-398) 지금보다 손수정이 안전해집니다.
- 실패한 그림이 등록될 위험은 없습니다. 확정하려면 모든 검사 통과(`gateChecks: "all"`)와 inputs 전체(`status.py:743`)가 필요합니다.

### 가장 작은 변경 [제안]

1. `directions.py:301`의 `elif all(...)`을 `else`로 바꿉니다.
2. `directions.py:322`를 조건 없이 `extra_inputs=[o["file"] for o in outputs]`로 바꿉니다.
3. `steps/07-directions.md:16`의 「막는 검사를 통과하면 방향마다 `<방향>.png`와 `<방향>.aseprite`가 나옵니다」를 검사 결과와 상관없이 나온다고 고칩니다.
4. 시험(`test_directions.py`): 실패한 방향에도 편집본과 해시가 생기는지 봅니다. 그 편집본을 고쳐 반영하면 통과하고, `decisions.json`에 confirm 결정(앱의 확정)을 넣은 뒤 prepare가 done으로 만드는지 봅니다. 반영 뒤에도 실패하는 경우는 기존 `test_reflect_records_failed_checks_and_accepts_a_second_save`가 확인합니다.

앱은 기능상 고칠 것이 없습니다(5절의 방향 줄 표시는 선택). `changedDirectionEditors`는 inputs를, `DirectionsOutput`은 outputs를 보므로 방향별 열기 단추, 반영 안내, 확정 끄기가 그대로 켜집니다. W22-3 리뷰가 제안한 「반영할 수 있는지」 필드도 필요 없어집니다.

### 반영 뒤

- **통과하면 확정이 열립니다.** `finish`가 checks를 새로 써서 prepare가 붙인 `inputs` 실패 검사가 사라지고, 기록 해시가 지금 파일과 같아집니다. 그래서 확정 길의 확인을 모두 지납니다.
  - 앱: `confirmCheckRefusal`(`job.ts:116-121`)이 null이고 `asepriteUnexported`가 비어 확정 단추가 켜집니다(`Progress.tsx:525`). `makerConfirm`의 편집본 대조(`ipc.ts:345-354`)도 통과합니다.
  - `status.py`: 막는 검사, inputs 전체, local 조건(739-752)을 통과해 done이 되고, 이어서 앱이 등록합니다.
- **여전히 실패하면** 옆 패널에 「다시 검사했습니다 · 안 맞음 n · 주의 n」이 나옵니다(`Progress.tsx:459`, 1156). 확정 단추는 아예 그려지지 않습니다(`gateStep`이 null, 368, 930). 무엇이 틀렸는지는 접힌 「자세히」 목록에만 「위 · 뒷모습 · 팔레트 밖 3칸」처럼 나옵니다(`StepDetails.tsx:14-18`, `directions.py:312`). 반영한 방향의 다른 모델 줄은 「다른 모델 검사 안 함」이 됩니다(317-318). 해시는 남으므로 다시 고쳐 저장하면 다시 반영할 수 있습니다.

## 4. 두 사람이 나눌 때 겹치는 파일

| 파일 | 06 반영 | 07 실패 방향 |
| --- | --- | --- |
| `tools/make/poses.py`, `tests/test_poses.py`, `steps/06-poses.md` | 고침 | — |
| `tools/make/reflect.py` | 프레임 나누기 함수 추가 | — |
| `tools/make/directions.py`, `tests/test_directions.py`, `steps/07-directions.md` | — | 고침 |
| `main/maker/ipc.ts`, `shared/contracts/maker.ts`, `renderer/assets/maker/Progress.tsx` | 고침 | 고치지 않음 |
| `renderer/assets/maker/DirectionsOutput.tsx` | — | 5절의 선택 제안을 받을 때만 |
| `app/tests/e2e/maker-preview.spec.ts` | 843-880 06 시험 다시 씀 | 07 실패 방향 반영 시험을 파일 끝에 추가 |

E2E 파일만 겹칩니다. 각자 다른 `test` 블록을 고치므로, 07 쪽은 새 시험을 파일 끝에 더하면 충돌이 나지 않습니다.

## 5. 화면 배치 [제안]

규칙: 상태는 글자로 보이고(테두리나 줄무늬 금지), 누르거나 펼칠 때 화면이 밀리지 않아야 합니다.

- **06 반영 줄**은 지금 06 글 줄 자리(`Progress.tsx:1162-1164`)에 07과 같은 모양으로 넣습니다. 글 줄은 늘 그리고(할 말이 없으면 07처럼 빈칸 한 글자), 단추도 확인 대기 내내 그리되 반영할 것이 없으면 끕니다. 줄이 나타났다 사라지지 않으므로 아래가 밀리지 않습니다. 글 예: 「Aseprite에서 저장한 무기 자세가 반영되지 않았습니다.」
- **반영 중**에는 단추 글자를 바꾸지 않고 끄기만 합니다(지금 `setBusy`). 글자가 바뀌면 단추 폭이 변합니다.
- **07 방향 줄**: 편집본이 모든 방향에 생기므로 열기 단추가 줄마다 늘 있어 줄 높이가 같습니다. 막는 검사 실패는 그 방향 줄의 배지 글자(「안 맞음」)와 기존 `check-detail` 칸에 적습니다(`DirectionsOutput.tsx:42-43`). 실패할 때만 새 줄을 끼우지 않습니다. 글자 든 배지는 허용된 표시입니다. 그러면 「자세히」를 펼치지 않아도 어느 방향을 고칠지 보입니다.
- **남는 밀림**: 확정 단추는 검사가 통과할 때만 머리에 나타납니다(`Progress.tsx:930`). 머리의 오른쪽 단추 줄만 바뀌는지, 본문까지 밀리는지는 실제 앱에서 확인합니다. 본문이 밀리면 followups로 넘깁니다(모든 단계가 같은 방식이라 이번 범위 밖).
