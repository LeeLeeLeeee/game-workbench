# W22 조사: 07 방향 그림과 06 무기 자세에 Aseprite 손수정 반영

- 07은 지금 막다른 길이 있습니다. 확인 대기에서 `<방향>.aseprite`를 고친 뒤 바로 [확정]을 누르면 결정이 처리되지 않은 채 남고, 앱은 모든 버튼을 끕니다(임시 폴더에서 재현).
- 06은 손수정을 전혀 감지하지 못합니다. 확정하면 고친 편집본과 고치기 전 PNG가 함께 게임에 들어갑니다.
- 먼저 할 쪽은 07입니다. 04와 같은 한 장짜리 파일이고, 해시 기록과 다른 모델 결과 무효화가 이미 있습니다.

표기: 사실은 `파일:줄`, 제안은 **[제안]**.

## 1. 두 단계가 만드는 파일, 확인 대기에서 고치면 깨지는 곳

### 07-directions

만드는 파일(`directions.py` `check_all` 276-313):
- 방향마다 `07-directions/<d>.png`(289). 그 방향의 막는 검사가 모두 통과하면 `<d>.aseprite`도 만듭니다(291-301). `roundtrip_aseprite`가 build 뒤 export로 확인합니다(`kinds/finalize.py:59-61`).
- 손질 원본은 `work/<d>.png`와 `patches/<d>/patches.json`이고, `working_picture`가 둘을 합칩니다(206-216).
- `review/directions.png`(303-305), `checks.json`(308), 다른 모델 답 `review/<d>-look.json`(200-201).
- status.json에는 `needs_review`와 checks를 씁니다. 모든 검사가 통과했을 때만 출력 전체(png, aseprite, review 시트)의 해시를 inputs에 넣습니다(309-311). 기본 inputs는 기준 그림, `requests/directions.json`, `ref-<d>.png`입니다(`status.py:954-957`).
- 확정 막는 검사는 `gateChecks: "all"`입니다(`app/src/shared/rules/workflowRules.json:75-80`). 외곽선 검사와 `directionLook`은 ok:true 알림이라 막지 않습니다(`directions.py:83-91`, 122).

모든 검사가 통과한 확인 대기에서 `<d>.aseprite`를 고치면(probe로 재현):
- `status.py prepare`가 "입력이 바뀌었습니다"로 멈추고 `inputs` 실패 검사를 status.json에 덧붙입니다(`status.py:1040-1052`). 앱은 이 검사를 보고 확정을 끕니다(`app/src/shared/maker/job.ts:118`). 남는 길은 다시 요청뿐이고, 다시 요청은 손수정을 `_attempt-<n>/`으로 보관합니다(`status.py:403-422`).
- **막다른 길:** prepare가 돌기 전에 사용자가 [확정]을 누르는 경우입니다. 앱은 해시 변화를 모르므로 확정 버튼이 켜져 있습니다. `finishMake`가 prepare를 실행하고(`app/src/main/maker/finish.ts:26-35`), confirm 처리 중 `changed_inputs`가 "이전 결과는 확정할 수 없습니다"로 멈춥니다(`status.py:749-752`). 이 멈춤은 `inputs` 검사를 쓰기 전(1026, 루프는 1036)에 일어나서 매번 같은 곳에서 끝나고, 결정은 처리되지 않은 채 남습니다. 앱은 처리 안 된 결정이 있으면 확정, 다시 요청, 고치기를 모두 막습니다(`job.ts:78`). 결정을 취소하는 IPC는 없습니다.
- `directions.py --check/--from/--outline`은 `run()`의 revisiting 조건이 `changed_inputs` 때문에 거짓이 되어 Stop합니다(323-329). 통과 상태에서는 도구가 덮어쓰기를 우연히 막는 셈입니다.
- 어느 방향이든 막는 검사가 실패한 상태라면 inputs에 aseprite 해시가 없습니다. 그래서 손수정을 감지하지 못하고, `--check`가 통과한 방향의 `<d>.aseprite`를 새로 만들어 덮습니다(292-294).

### 06-poses

만드는 파일(`poses.py` `run` 139-220):
- 자세마다 `sources/<pose>-v<N>.png`를 변환한 뒤 `patches/<pose>/patches.json`을 적용합니다(62-81). 검토용 `review/<pose>.png`, `review/<pose>-grid.png`(148-152).
- 등록 후보: 가로 네 칸 `<char>.poses.png`(176-177), `06-poses/item.json`의 poseSet(179-181). 모든 검사가 통과하면 네 프레임 `<char>-poses.aseprite`를 만듭니다(189-203). `build_animation`은 대상 파일을 바로 덮어씁니다(`aseprite_io.py:145-161`).
- `review/look.json`은 `--look`을 줄 때만 쓰고 그림 해시를 기록하지 않습니다(241).
- status.json은 `record_checks`가 씁니다(`kinds/finalize.py:89-93`). `extra_inputs`가 없어서 inputs는 `04-touch/base.png`와 `item.json`뿐입니다(`status.py:79`, 1166). `.aseprite` 해시도, 쓴 판 번호(`--version`, `poses.py:249`)도 어디에도 기록하지 않습니다.
- 다시 실행 막힘: `require_pose_step`(84-87)은 prepare의 next가 06-poses일 때만 허용합니다. next가 06-poses가 되는 경우는 확인 대기이면서 실패 검사가 있을 때뿐입니다(`status.py:917-919`). 모두 통과하면 poses.py 전체가 Stop합니다(`tests/test_poses.py:199-200`).

확인 대기에서 `<char>-poses.aseprite`를 고치면:
- 아무것도 감지하지 않습니다. prepare와 확정이 그대로 통과합니다.
- 확정하면 등록은 고친 `.aseprite`를 편집본으로, 고치기 전 `<char>.poses.png`와 item.json을 그림으로 게임에 넣습니다(`app/src/main/assets/registrationOutput.ts:291-298`). 등록은 편집본의 형식만 봅니다(`staticRegistration.ts:436-438`).
- 앱의 잡는 점 고치기(fix)는 시도를 보관하고 `sources`, `patches`, `poses.json`만 새 시도로 복사합니다(`status.py:869-881`). `.aseprite` 손수정은 사라집니다. 실패 상태에서 에이전트가 poses.py를 다시 돌려도 덮입니다.

## 2. 04 반영 패턴을 07과 06에 옮길 때 필요한 것

04가 하는 일:
- `touch.py` `reflection_basis`(522-546): 확인 대기, 같은 시도, 처리 안 된 결정 없음, running 없음을 확인합니다. 입력 해시를 `touch.json` 기록과 비교하고, aseprite 해시가 기록과 같으면 "이미 반영"으로 거절합니다.
- `touch.py` `run(reflect_attempt)`(549-675): 03+패치가 지난 base.png와 같은지 확인(564-567), Aseprite에서 내보내기(579), 차이를 "Aseprite에서 손질"(`EDITED`, 57)로 patches에 덧붙이기(580-581). 패치로 표현할 수 없거나(585-587) 내보내는 동안 파일이 바뀌면(588-590) 거절합니다. 사용자 `.aseprite`는 새로 만들지 않습니다(593). status는 checks와 endedAt만 바꾸고 state와 inputs는 그대로 둡니다(669-672).
- 앱: `app/src/main/maker/ipc.ts:502-532`(pixelSaves 잠금, 에이전트 실행·대기 중 거절, 시도 번호 확인, `touch.py --reflect-aseprite`). 반영 안 된 저장은 `touch.json`의 aseprite 해시와 현재 해시를 비교해 판단합니다(`characterEditTransaction.ts:53-63`, `makerMarkup.ts:55-66`).

### 07에 옮기기
- **내보내기:** 한 레이어 파일이라 04와 같은 `aseprite_io.export`(129-142)를 방향마다 쓰면 됩니다.
- **검사 다시 계산:** `picture_checks`(70-92)와 `look_check`(120-149)는 그대로 쓸 수 있습니다. `check_all`은 그대로 쓸 수 없습니다. `status.start`로 state를 running으로 바꾸며 inputs를 지우고(284, `status.py:1103-1110`), `.aseprite`를 새로 만들기 때문입니다(292-294). **[제안]** `check_all`에 "이 방향들의 `.aseprite`는 새로 만들지 말고 내보낸 그림과 비교만" 인자를 둡니다. 반영 경로는 start 없이 `finish`만 부릅니다(`finish`는 running을 요구하지 않음, `status.py:1129-1172`). 실패하면 04처럼 status를 건드리지 않습니다.
- **입력 해시와 확정 막힘:** 반영 끝의 `finish(extra_inputs=출력 전체)`가 png, aseprite, review 시트 해시를 새로 기록합니다. checks도 통째로 바뀌어 prepare가 넣은 `inputs` 실패 검사가 사라지므로 우회 없이 맞춰집니다. 진입 조건은 `run()`의 revisiting 대신 따로 둡니다. **[제안]** 조건: 확인 대기, 앞 단계 모두 done, 처리 안 된 결정 없음, `aseprite_edited`(04) 아님, 그리고 `changed_inputs`가 `07-directions/<d>.aseprite`만 가리킬 것.
- **검사 실패 상태:** inputs에 aseprite 해시가 없어 반영 대상을 알 수 없습니다. **[제안]** 처음에는 "모든 검사 통과 상태에서만 반영"으로 범위를 줄입니다. 실패 상태까지 다루려면 `check_all`이 방향별 aseprite 해시를 항상 따로 기록해야 합니다(04의 `touch.json`에 해당하는 파일, 예: `07-directions/exports.json`).
- **다른 모델 보기:** `directionLook`은 `pngSha256`에 묶여 있습니다(126-129). 그래서 그림이 바뀐 방향만 "다른 모델 검사 안 함" 알림으로 돌아가고, 안 바뀐 방향의 결과는 남습니다. 확정은 막지 않습니다. **[제안]** 앱 반영에서는 다시 묻지 않습니다. 애니메이션 recheck도 다른 모델 결과를 새로 붙이지 않고 "손으로 고친 그림을 재생해서 확인하세요"만 남깁니다(`tools/animate/clip_pkg/review.py:398-403`, 464).
- **손질 기록:** `patches/<d>/patches.json`에 `EDITED`로 덧붙입니다. 그러면 뒤에 `--check`가 돌아도 work와 patches에서 같은 그림이 나와 손수정이 남습니다.

### 06에 옮기기
- **내보내기:** 네 프레임 파일이라 `export_animation`(`aseprite_io.py:245-256`)으로 가로 시트를 받고 `size` 칸씩 넷으로 자릅니다. 프레임 수가 4가 아니거나 캔버스가 `(size×4)×size`가 아니면 거절합니다. 애니메이션 recheck의 `split_export`가 같은 일을 합니다(`review.py:415-418`).
- **검사 다시 계산:** `poses.run`이 검사, 시트, item.json, 손에 쥔 미리보기를 모두 다시 만듭니다. 다만 `begin`이 `status.start`를 부르고(`kinds/finalize.py:15-23`) `.aseprite`를 다시 만듭니다(189-197). **[제안]** `run`에 "편집본 유지" 인자를 두어 `build_animation`을 건너뛰고 내보낸 그림과 비교만 합니다.
- **판 번호:** `converted_pose`는 `--version`으로 원본을 고릅니다(62-64). 반영할 때는 몇 판이었는지 알 수 없습니다. **[제안]** 내보낼 때 기록 파일(예: `06-poses/export.json`: aseprite 해시, 시트 해시, version, 자세별 patches 해시)을 씁니다. 이 파일이 "반영 안 된 저장" 판단의 근거도 됩니다.
- **입력 해시:** inputs에 `.aseprite`가 없어 prepare는 막히지 않습니다. 진입 조건은 `require_pose_step` 대신 따로 둡니다(확인 대기, 같은 시도, 결정 처리됨, 기록 해시와 현재 해시가 다름).
- **다른 모델 보기:** `look.json`은 `--look`일 때만 outputs에 들어갑니다(205-211). review_by 없이 다시 돌면 outputs에서 빠집니다. **[제안]** 다시 묻지 않습니다.
- **잡는 점과 끝점:** 손수정으로 날의 위치나 길이가 바뀌면 `poses.json`의 grip, tip과 어긋나 points, length, angle 검사(모두 막음)가 실패할 수 있습니다(26-45). 앱은 잡는 점만 고칠 수 있습니다(`status.py:539-547`, `PosesOutput.tsx:33-38`). 잡는 점 고치기는 patches를 새 시도로 복사하므로(`status.py:875-880`) 반영한 손수정은 남습니다. 끝점이 틀어지면 앱에서 풀 수 없습니다.

## 3. 앱 쪽

- **확인 화면:** 07은 `app/src/renderer/assets/maker/DirectionsOutput.tsx:8-45`(비교 시트 한 장과 방향별 다른 모델 줄), 06은 `PosesOutput.tsx:12-66`(네 칸과 잡는 점 끌기)입니다. `FinalOutput.tsx:95-96`이 둘 중 하나를 고릅니다. 04의 반영 줄과 버튼은 `Progress.tsx:1140-1148`입니다.
- **Aseprite로 열기:** 07과 06 화면에는 머리글 버튼만 있습니다(`Progress.tsx:917-918` → `MakerActions.tsx:68`, motion 없음). `makerAsepriteFile`(`app/src/main/assets/aseprite.ts:11-28`)은 마지막 단계 outputs에서 첫 `.aseprite`를 고릅니다. 07은 outputs 순서상 첫 방향만 열리고, 06은 `<char>-poses.aseprite`가 열려 이미 맞습니다. motion은 `'04-touch'`와 `'06-parts'`만 받습니다(`aseprite.ts:36`, `AsepriteButton.tsx:24`). **[제안]** motion에 `07-directions/<d>`를 허용하고 spec의 방향 목록(`directionInfo`)으로 검증합니다. `DirectionsOutput`의 방향 줄마다 버튼을 두고, 06은 `PosesOutput` 아래에 버튼 하나를 둡니다(파일 하나에 네 프레임).
- **watch.ts:** art/make 안에서는 `.json`, `04-touch/base.aseprite`, 애니메이션 `draft.aseprite`만 감시합니다(156-165). 시작할 때 놓친 저장을 잡는 폴더도 `01-design`과 `04-touch`뿐입니다(181). **[제안]** `<asset>/07-directions/<d>.aseprite`와 `<asset>/06-poses/<asset>-poses.aseprite`를 더합니다(`_attempt-*` 제외). 열린 파일 수 때문에 Aseprite 실행이 실패한 일(154, 2026-11-24 EBADF)이 있어 폴더가 아니라 파일 단위로 넣습니다.
- **반영 안 된 저장 표시:** 04는 `MakerView.touchAsepriteUnexported`(`contracts/maker.ts:123`, `ipc.ts:92-96`)를 씁니다. **[제안]** 공통 필드(예: `asepriteUnexported?: { step; files[] }`)를 둡니다. 07은 status.json inputs의 해시와 비교합니다. `JobStep`에 inputs가 없으므로 main에서 status.json을 직접 읽습니다(`staticRegistration.ts:388-389`처럼). 06은 새 기록 파일과 비교합니다.
- **확정 막기:** 반영 기능 전이라도 07의 막다른 길은 막을 수 있습니다. **[제안]** `makerConfirm`(`ipc.ts:276-330`)이 07 aseprite 해시가 inputs와 다르면 결정을 저장하지 않고 거절합니다. 05-tileset이 같은 자리에서 작업 PNG 해시를 보고 `--recheck`를 돌리는 선례가 있습니다(`ipc.ts:304-322`).

## 4. 설계 제안

**[제안] 앱은 하나로 묶고, 도구 명령은 단계별로 따로 둡니다.**

공통으로 묶을 것:
- 앱 쪽 전부: IPC 하나 `makerReflectAseprite(gameId, char, step, attempt)`가 단계별 도구를 부릅니다. pixelSaves 잠금, 에이전트 실행·대기 중 거절, 상태 줄과 버튼 문구 "Aseprite에서 고친 것 반영", watch 판정 함수를 함께 씁니다.
- 파이썬의 "내보낸 그림과 지금 그림의 차이를 patches에 덧붙이고, 패치로 표현되는지 확인"하는 작은 함수. `touch.edits`와 `apply_patches`를 그대로 씁니다. 07과 06은 patches 형식과 경로 모양(`patches/<방향|자세>/patches.json`)이 같습니다.

따로 둘 것: 진입 조건, 내보내기(한 장과 네 프레임), 검사 다시 계산(`check_all`과 `poses.run`), 해시 기록 위치(07은 status inputs, 06은 새 기록 파일). 명령은 `directions.py D --reflect-aseprite ATTEMPT`와 `poses.py D --reflect-aseprite ATTEMPT`입니다.

**먼저 할 쪽은 07입니다.**
- 07에는 지금 막다른 길(확정을 누르면 결정이 풀리지 않음)이 있습니다.
- 07은 한 레이어 파일이라 04와 같은 내보내기를 씁니다. 다른 모델 결과 무효화는 이미 해시로 되어 있고, 등록도 inputs 해시를 이미 봅니다.
- 06은 판 번호 기록, 새 기록 파일, 네 프레임 자르기, 잡는 점과 끝점 재검사를 새로 만들어야 합니다. 지금은 조용히 어긋날 뿐 막히지는 않습니다.
- 가장 작은 첫 판: 07은 "모든 검사 통과 상태에서 바뀐 방향만" 반영합니다. 06은 확정할 때 편집본 해시가 기록과 다르면 막는 가드만 둡니다(기록 파일이 먼저 필요).

## 5. 위험

- **다시 실행이 손수정을 덮음:** 07 `--check/--from`(`directions.py:292-294`). `--outline-accept`는 `status.start`로 inputs를 지워 감지 근거를 없앱니다(255). 06은 실패 상태에서 에이전트가 돌리는 `poses.run`(189-197)이 덮고, 잡는 점 고치기와 다시 요청은 `.aseprite`를 보관 폴더로 보냅니다(`status.py:403-422`, 869-881). 07 지침은 "고쳤으면 --check와 --from을 하지 말고 멈춤"이라고 적었지만(`steps/07-directions.md:5`), 도구가 막는 건 통과 상태뿐입니다. 반영으로 patches에 넣어 두면 뒤의 재실행과 잡는 점 고치기에서도 손수정이 남습니다.
- **확정이 곧 등록:** 07과 06은 마지막 단계라 확정하면 `finishMake`가 게임에 넣습니다. 반영 안 된 저장이 있으면 확정 전에 막아야 합니다.
- **Aseprite 창과 CLI 동시 실행:** CLI가 같은 경로에 새 `.aseprite`를 쓰면, 열린 창은 옛 문서를 들고 있다가 저장할 때 되돌려 씁니다. 04는 내보내기 전후로 해시를 두 번 확인하고(`touch.py:575-576`, 588-590), 애니메이션 recheck도 같습니다(`review.py:412-417`). 반영은 04처럼 사용자 파일을 다시 쓰지 않아야 합니다.
- **확정 뒤 손수정:** 07은 prepare(`status.py:1040-1052`)와 등록(`staticRegistration.ts:431-434`)이 막습니다. 06은 감지 없이 편집본만 바뀐 채 등록됩니다. 04는 "확정한 그림 뒤에 Aseprite가 저장되었습니다"로 안내합니다(`makerMarkup.ts:77-78`).
- **패치로 표현할 수 없는 수정:** 반투명 칸, 레이어 추가, 캔버스 크기 변경(`touch.edits`가 `sys.exit`, `touch.py:139-141`), 06의 프레임 수나 순서 변경. 팔레트 밖 색은 patches로 들어가고 palette 검사(막음)가 잡습니다.

관련 시험:
- `tools/make/tests/test_directions.py` 56-77(patches 재검사), 79-170(확정과 look 해시), 184-(outline-accept). 이 파일은 `roundtrip_aseprite`를 monkeypatch하므로 반영 시험은 `export`도 바꿔 끼워야 합니다.
- `tools/make/tests/test_poses.py` 83-139, 162-200. Aseprite가 없으면 skip합니다(99-100).
- `tools/make/tests/test_touch_markup.py` 116-133(04 반영 시험, 본보기).
- `tools/make/tests/test_status.py`(prepare inputs).
- `app/tests/unit/asset-transfer.test.ts` 281-305(maker motion으로 파일 고르기).
- `app/tests/unit/watch-open-files.test.ts` 80-118(감시 파일 목록).
- `app/tests/e2e/maker-preview.spec.ts` 670-715(04 반영 버튼 e2e).
- 07과 06 단계를 다루는 `character-registration.test.ts`, `maker-usecases.test.ts`, `maker-stages.test.ts`.

재현 스크립트(임시 폴더에서 돌림, 저장소 파일은 그대로): `(리드 scratchpad, 저장소 밖) probe/test_probe_07.py`, `(리드 scratchpad, 저장소 밖) probe/test_probe_07b.py`. 06 쪽은 Aseprite가 필요해 돌리지 않았고 코드로만 확인했습니다.
