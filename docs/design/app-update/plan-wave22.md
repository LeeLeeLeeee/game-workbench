# Wave 22 계획: 실행 중 프레임, 빠진 방향 한 번에, 손수정 되돌리기, 방향 그림과 무기 자세 손수정 반영

2026-12-04 · 리드·계획 claude-b. Wave 21 보고의 다음 후보 넷을 사용자가 모두 골랐습니다("1, 2, 3, 4 ㄱㄱ"). 사용자 지시는 그대로입니다: "완벽 말고 어느 정도까지만, UI/UX와 제작 흐름 개선에 집중". 그림 품질과 검사 기준은 올리지 않습니다.

재료는 리드가 시킨 코드 조사 셋입니다. 파일:줄은 이 조사에 있고, 이 계획은 무엇을 어디까지 할지만 정합니다.
- `research/w22-frames.md`: 실행 중 요청 폴더에 생기는 파일, 앱이 변화를 아는 방법, 무대 설계
- `research/w22-directions-undo.md`: 방향 요청 경로와 대기열, 손수정 판정과 봉인본
- `research/w22-reflect.md`: 07 방향 그림과 06 무기 자세의 손수정 반영, 07의 막다른 길

agy 검증(`reviews/W22-plan-agy.md`: 틀린 곳 6, 빠진 것 5, 겹침 5, 줄일 것 4)을 반영한 판입니다. 줄일 것 넷을 모두 받아들였습니다: 실행 중 프레임은 작업본(`draft.aseprite`) 하나만 보이고, 배율은 간단한 규칙으로, 06 무기 자세는 확정 막기(기록 파일과 확인)까지만 하고 반영은 넘기며, 옛 요청의 사본 보충은 뺍니다. 06 확정 막기는 07과 같은 자리(`makerConfirm`)라 22-3에 합쳤습니다.

## 팀과 흐름

| 역할 | 담당 |
| --- | --- |
| 계획 | claude-b(리드) |
| 계획 검증 | agy |
| 구현 | codex-a, codex-b |
| 최종 리뷰 | claude-a: 묶음을 main에 합치기 전 |

묶음마다 구현 → claude-a 최종 리뷰 → 리드 실제 앱 확인 → main 순서입니다. 리드 확인은 흐름이 끝까지 이어지는지까지만 봅니다. 남은 작은 흠은 `followups.md`로 넘깁니다. 시험은 묶음에 걸린 것만 돌리고, 모든 묶음이 끝난 뒤 리드가 `npm run test:all`을 한 번 돌립니다.

| 묶음 | 담당 · 작업 폴더 · 브랜치(main에서 새로) | 내용 |
| --- | --- | --- |
| 22-1 실행 중 프레임 보기 | codex-a · `~/agent-lab/game-workbench-w14-a` · `app/w22-1` | F1–F3 |
| 22-2 빠진 방향 한 번에 요청 | codex-a, 22-1 다음 · `app/w22-2` | B1–B4 |
| 22-3 방향 그림 손수정 반영, 무기 자세 확정 막기 | codex-b · `~/agent-lab/game-workbench-w13-a` · `app/w22-3` | R1–R5 (07, 06) |
| 22-4 손으로 고친 동작 되돌리기 | codex-b, 22-3 다음 · `app/w22-4` | U1–U3 |

06 무기 자세의 반영(내보낸 네 프레임을 자세마다 패치로 넣기)은 이번에 하지 않습니다. 네 프레임 자르기, `poses.run`의 확인 대기 중단(`require_pose_step`)과 실패 때 status 덮기 분리, 앱에서 고칠 수 없는 끝점 실패가 얽혀 있어서입니다. 대신 고친 편집본이 고치기 전 그림과 함께 조용히 게임에 들어가는 것을 R5로 막습니다.

## 22-1 실행 중 프레임 보기 (codex-a)

애니메이션 하나에 10분 넘게 걸리는데 실행 중 무대에는 기준 프레임과 안내 한 줄만 있습니다. 에이전트가 지금까지 만든 컷을 무대에 늘어놓아, 끝나기 전에 틀린 것을 보고 멈출 수 있게 합니다. 조사로 바로잡은 점: 전체 요청의 `import`, `hold`, `rigbuild`는 모두 요청 폴더 루트에 `frame-0..N-1.png`를 쓰고, `anim_*` 손질과 부분 수정 요청은 `draft.aseprite`만 바꿉니다(`research/w22-frames.md` 0–1절).

### F1 메인: 작업본 내보내기

- 요청 폴더의 `draft.aseprite`만 씁니다. `import`, `hold`, `rigbuild`는 프레임 PNG를 쓰고 곧바로 작업본을 만들고(`rigbuild`는 리그 검사가 끝난 직후), 손질과 부분 수정 요청도 결국 이 파일을 바꾸므로 이것 하나로 충분합니다. 루트 `frame-*.png`나 하위 폴더 그림은 읽지 않습니다. 작업본이 아직 없으면 빈칸입니다.
- 내보내기는 `getAnimationScopeBaseline`과 같은 방식(바이트 복사 → 임시 폴더 → `exportAnimationSheet` → 크기가 `frameWidth*frameCount × frameHeight`인지 확인)이고, 요청마다 draft sha256별로 캐시하며 한 요청의 내보내기는 한 번에 하나만 돌립니다.
- 다시 요청한 폴더는 처음부터 이전 draft를 가집니다. draft sha가 `previous.json`의 `asepriteSha256`과 같으면 `inherited`로 알립니다.

### F2 전달

- `AnimationView`(`shared/animation.ts`)에 `liveStamp?: string`을 더합니다. 실행 중이고(`requested`나 `working`) `sheet`가 없을 때만 채우고, 값은 `draft.aseprite`의 stat(ino, size, mtime)입니다. `listAnimations`에는 stat만 넣고 그림 읽기나 Aseprite 실행은 넣지 않습니다(이벤트마다 모든 요청을 동기로 다시 만들기 때문).
- 새 async IPC `animationLiveFrames(gameId, asset, id)` → `{ sheet: SpriteSheet | null; inherited: boolean }`. 손질 횟수는 세지 않습니다(`anim_*`가 draft를 바꾼 뒤에 기록을 써서 하나씩 밀림).
- 실행 중 무대는 `[gameId, asset, id, liveStamp]`가 바뀔 때만 부르고, 다른 요청의 늦은 응답은 버립니다(`ClipReference` 방식).
- 감시는 이미 `draft.aseprite`를 알리므로 바꾸지 않습니다.

### F3 무대

- 실행 중 무대가 처음 그려질 때부터 N칸을 모두 둡니다. 칸 크기는 spec과 무대 크기로만 정하므로 그림이 와도 화면이 밀리지 않습니다. 기준 프레임은 지금 자리에 두고 같은 배율로 프레임 띠를 둡니다. 8컷을 넘으면 두 줄로 나누고, 배율은 기존 `fitScale` 계산을 씁니다.
- 칸 아래 글: 「3」, 부분 수정 요청의 대상 컷은 「3 · 수정 대상」, 빈칸은 「3 · 아직」. 상태는 테두리나 색이 아니라 글자로 보입니다.
- 상태 한 줄(넘치면 말줄임): 「아직 만든 프레임이 없습니다」, 「지금까지 만든 프레임 8컷」, 「이어받은 작업본 · 아직 바뀐 컷 없음」. 장 수를 하나씩 세지 않습니다(`import`, `rigbuild`가 N장을 한꺼번에 써서 늘 0 아니면 N이기 때문).
- 지금 안내 「에이전트가 동작을 만드는 중입니다. 다른 에셋을 작업해도 됩니다.」는 그대로 둡니다.
- 넘기는 것: 작업본이 생기기 전의 프레임 PNG, 아직 작업본에 넣지 않은 후보(`fix-v2/`), 띠 재생.

시험: 단위(`tests/unit/animation.test.ts` 끝에 새 describe: `liveStamp`, 작업본 내보내기와 `inherited`, `exportAnimationSheet` mock). E2E(`tests/e2e/animation.spec.ts` 161–178줄 실행 중 무대의 빈칸과 상태 글, `clip.py import` 뒤 8칸과 기준 그림 위치가 그대로인지, 1100과 1440 폭에서 넘치지 않음, 부분 수정 요청의 「이어받은 작업본」과 「수정 대상」).

## 22-2 빠진 방향 한 번에 요청 (codex-a, 22-1 다음)

방향 세트 캐릭터는 동작마다 목록의 「오른쪽 위 방향 요청」을 눌러 폼을 열고 「제작 요청 만들기」를 눌러야 합니다. 폼 없이도 요청을 만들 수 있습니다: main의 `createAnimation`이 방향 요청의 `of`, 컷 수와 시간, 반복, 기준 프레임을 다시 채우고, 화면이 정할 값은 동작 방식, 목적, 설명뿐입니다(`research/w22-directions-undo.md` (가) 1절).

### B1 방향 요청 값을 정하는 순수 함수

- 폼의 `openDirection`(AnimationPanel.tsx)에서 값을 정하는 부분을 `directionRequest(character, jobs, motion, dir)` 같은 순수 함수로 빼서 폼과 묶음 단추가 함께 씁니다. 새 파일 `renderer/assets/directionRequest.ts`에 둡니다(`shared/animation.ts`는 22-1과 22-4가 고침). 같은 이름으로 게임에 넣은 요청의 `style`, `purpose`, `styleHint`를 잇는 지금 규칙 그대로입니다.
- 정하지 못하면 이유와 함께 `null`을 돌려주고, 그 동작은 묶음에서 빼고 지금처럼 하나씩 요청합니다. 이유: 게임에 넣은 요청이 없음, 동작 방식이 프리셋과 다름, `purpose`와 `brief`가 모두 비어 있음, `${of}-${dir}`가 48자를 넘음(main이 거절하는 조건과 같게).

### B2 같은 방향 중복 요청 막기

- `createAnimation`이 같은 `of`와 `direction`으로 낸 요청 가운데 게임에 넣지 않았고 대체되지 않은 것이 있으면, 다시 요청(`parent` 있음)이 아닐 때 거절합니다: 「오른쪽 위 걷기 요청이 이미 있습니다.」. 두 번 누르기, 목록을 다시 읽기 전 누르기, 폼에서 같은 방향 고르기를 함께 막습니다.

### B3 단추와 확인 창

- 동작 목록 머리에 「빠진 방향 모두 요청 (n건)」을 둡니다. n은 지금 목록에 줄 단추가 나오는 방향(`unrequested`이고 기준 그림이 있고 16프레임 이하) 가운데 B1 함수가 값을 정한 것의 수이고, n이 2 이상일 때만 보입니다. 하나뿐이면 지금 줄 단추로 충분합니다.
- 누르면 확인 창이 뜹니다. 창을 열 때 대상 목록을 고정해 두어, 보내는 도중 목록을 다시 읽어도 창의 대상과 수가 바뀌지 않게 합니다. 창에는 동작마다 요청할 방향(「walk · 오른쪽 위, 위」), 뺀 동작과 이유(「idle · 동작 방식을 정할 수 없어 목록에서 하나씩 요청하세요」), 그리고 「에이전트는 한 번에 3건까지 돌고 나머지는 차례를 기다립니다.」가 있습니다. 단추는 「n건 요청」과 「취소」.
- 보내기는 새 IPC 없이 `animationCreate`를 방향마다 차례로(`await` 순서) 부릅니다. 끝나면 목록을 한 번 다시 읽고 목록 화면에 머뭅니다. 결과는 한 줄로 모읍니다: 「3건 요청함 · 오른쪽 위 실패: <이유>」. 앞에서 만든 요청은 되돌리지 않습니다. 등록 복구가 남아 모든 요청이 실패할 이유면 첫 실패에서 멈춥니다.
- 보내는 동안 단추를 끕니다. 확인 창과 결과 줄 때문에 목록이 밀리지 않게 합니다.

### B4 무기를 드는지 잇기

- 지금 폼의 방향 요청은 `hand`를 넘기지 않아, 기준 동작이 무기를 들지 않아도 방향 요청은 `hand = true`가 됩니다. B1 함수가 게임에 넣은 요청의 `hand`를 잇습니다.

시험: `tests/e2e/animation.spec.ts`의 방향 요청 E2E(1615–1690줄) 옆에 묶음 요청(확인 창, 여러 건 생성, 중복 거절), 단위 시험으로 B1 함수(새 시험 파일)와 B2 거절(`animation.test.ts` 끝에 새 describe).

## 22-3 방향 그림 손수정 반영 (codex-b)

07 확인 대기에서 `<방향>.aseprite`를 고친 뒤 바로 「확정」을 누르면 `status.py prepare`가 「이전 결과는 확정할 수 없습니다」로 매번 같은 곳에서 멈추고, 처리되지 않은 결정이 남아 앱이 확정, 다시 요청, 고치기를 모두 막습니다(임시 폴더에서 재현, `research/w22-reflect.md` 1절). 이 막다른 길을 먼저 막고, 04와 같은 「Aseprite에서 고친 것 반영」 길을 07에 둡니다.

### R1 확정 막기 (막다른 길)

- `makerConfirm`(main/maker/ipc.ts)이 07 확정 전에 방향마다 `<d>.aseprite` 해시를 status.json inputs의 기록과 비교하고, 다르면 결정을 저장하지 않고 거절합니다: 「Aseprite에서 고친 방향 그림이 아직 반영되지 않았습니다. 「Aseprite에서 고친 것 반영」을 누르세요.」. 05-tileset이 같은 자리에서 작업 PNG 해시를 보는 선례가 있습니다.
- inputs에 aseprite 해시가 없는 경우(어느 방향이든 막는 검사가 실패한 상태)는 지금과 같습니다.

### R2 `directions.py --reflect-aseprite ATTEMPT`

- 들어가는 조건: 확인 대기, 명령의 ATTEMPT가 지금 시도와 같음, 앞 단계 모두 done, 처리 안 된 결정 없음, status inputs에 방향 `.aseprite` 해시 기록이 있음, 바뀐 inputs가 `07-directions/<d>.aseprite`뿐. 검사 통과 여부는 prepare가 붙인 `inputs` 실패 검사를 빼고 봅니다.
- 바뀐 방향마다 Aseprite에서 내보내고(04와 같은 `aseprite_io.export`, 내보내기 전후 해시 확인), `working_picture`와의 차이를 `patches/<d>/patches.json`에 「Aseprite에서 손질」로 덧붙입니다. 패치를 적용한 그림이 내보낸 그림과 같은지(`np.array_equal`, `touch.py`의 04 확인과 같음) 다시 확인해, 반투명 칸이 불투명으로 뭉개지는 수정은 거절합니다. 캔버스 크기가 다르면 거절합니다. 차이 계산과 이 확인은 새 모듈 `tools/make/reflect.py`에 두어 나중에 06 반영이 함께 씁니다.
- 검사는 `check_all`에 "이 방향들의 `.aseprite`는 새로 만들지 않고 비교만" 인자를 두어 다시 계산하고, `status.start` 없이 `finish`로 끝냅니다. 반영 경로에서는 검사가 실패해도 방향 `.aseprite`와 png 해시를 inputs에 기록합니다. 그래야 반영 뒤 검사가 실패해도 다시 고쳐 저장한 것을 알아채고 다시 반영할 수 있습니다. 명령이 중간에 실패하면 status를 건드리지 않습니다. 다른 모델 보기는 다시 묻지 않습니다(바뀐 방향만 「다른 모델 검사 안 함」 알림으로 돌아감).
- 사용자의 `.aseprite`는 다시 쓰지 않습니다.

### R3 앱

- IPC 하나 `makerReflectAseprite(gameId, char, step, attempt)`를 둡니다. 지금은 step `07-directions`만 받습니다(06 반영은 넘김). 04 반영과 같은 잠금(pixelSaves)과 에이전트 실행·대기 중 거절을 씁니다. 결과 줄은 04와 같게 「다시 검사했습니다 · 안 맞음 n · 주의 n」.
- 반영 안 된 저장 표시: 공통 필드(예: `asepriteUnexported?: { step; files }`)를 `MakerView`에 두고, 07은 status.json inputs의 해시와 비교합니다(`JobStep`에 inputs가 없으므로 main이 status.json을 읽음). 04의 `touchAsepriteUnexported`는 그대로 둡니다.
- 반영 줄과 단추는 04처럼 `Progress.tsx`의 옆 패널(04 반영 줄 근처)에 두고, 07이 확인 대기(`needs_review`)일 때만 보입니다: 「Aseprite에서 저장한 방향 그림이 반영되지 않았습니다.」와 「Aseprite에서 고친 것 반영」. 반영 안 된 저장이 있으면 확정 단추를 끄고 그 줄이 이유가 됩니다. R1은 그래도 남는 뒷문입니다.
- 방향마다 「Aseprite로 열기」: `DirectionsOutput`의 방향 줄에 두되, 확인 대기일 때만 보이도록 `FinalOutput`에 상태를 내려 줍니다. 07 단계에서는 머리의 「Aseprite로 열기」(첫 방향만 엶)를 숨깁니다(`Progress.tsx`의 `reviewAseprite`, `touchFile`처럼). 파일 고르기는 `makerAsepriteFile`의 motion에 `07-directions/<d>`를 허용하고, 방향 이름은 spec의 방향 목록으로 검증합니다(`makerAsepriteFile`은 `job`과 `dir`만 받으므로 spec을 인자로 더하거나 호출하는 쪽에서 검증).
- `watch.ts`: `<asset>/07-directions/<d>.aseprite`를 파일 단위로 더합니다(`_attempt-*` 제외). 폴더째 감시하지 않습니다(2026-11-24 열린 파일 수 문제).

### R4 지침

- `tools/make/steps/07-directions.md`: 사람이 방향 그림을 고쳤으면 `--check`나 `--from`으로 덮지 않고 앱의 반영을 기다린다는 Wave 21 규칙에, 반영 명령을 한 줄 더합니다.

### R5 무기 자세(06) 확정 막기

- `poses.py`가 `<char>-poses.aseprite`를 만들 때 `06-poses/export.json`(편집본 해시)을 씁니다.
- `makerConfirm`이 06 확정 전에 편집본 해시를 기록과 비교하고, 다르면 결정을 저장하지 않고 거절합니다: 「Aseprite에서 고친 무기 자세는 아직 반영할 수 없습니다. 다시 요청하면 고친 편집본은 이전 시도에 보관됩니다.」(Aseprite에서 고친 것을 되돌려 저장해도 파일 바이트가 달라 해시가 맞지 않으므로 그 길은 안내하지 않습니다). 기록 파일이 없는 옛 작업은 지금처럼 통과합니다.
- 화면은 07과 같은 `asepriteUnexported` 필드로 확정 단추를 끄고 이 글을 보입니다.

시험: `tools/make/tests/test_directions.py`(반영: 패치 덧붙임, 반투명 거절, 실패 뒤에도 해시 기록, 거절 조건; 이 파일은 `roundtrip_aseprite`를 바꿔 끼우므로 `export`도 바꿔 끼움), `test_touch_markup.py`의 04 반영 시험을 본보기로, `test_poses.py`(기록 파일). 앱: `watch-open-files.test.ts`, `asset-transfer.test.ts`(motion으로 파일 고르기), `maker-preview.spec.ts`의 04 반영 E2E 옆에 07 반영과 07, 06 확정 거절.

## 22-4 손으로 고친 동작 되돌리기 (codex-b, 22-3 다음)

Wave 21-2에서 애니메이션 확인 화면의 draft를 Aseprite로 고치면 「손으로 고친 뒤 아직 검사하지 않음」이 됩니다. 되돌리는 길은 요청 삭제뿐이고, 검사를 통과한(봉인된) draft의 사본은 지금 어디에도 없습니다(`result.json`에는 sha만, `sheet.png`는 레이어가 빠진 PNG, recheck는 옛 결과를 지움; `research/w22-directions-undo.md` (나) 2절).

### U1 봉인할 때 사본 남기기

- `clip.py`의 `_review_export`(review.py)가 봉인할 때 `.sealed/<sha>.aseprite`로 원자 복사하고 sha를 확인합니다. 내용 주소라 여러 번 봉인해도 겹치지 않습니다.
- 이번 변경 전에 봉인된 요청에는 사본이 없으므로 「고치기 전으로」가 나오지 않습니다(보충하지 않음).

### U2 되돌리기

- 새 IPC `animationRevert`(assets/ipc.ts의 `animationRecheck` 옆): recheck와 같은 잠금과 에이전트 실행·대기 중 거절. 상태가 `edited`이고 stale이 아닐 때만. `.sealed/<result.asepriteSha256>.aseprite`의 sha를 확인합니다.
- 지금의 손수정 draft는 지우지 않고 `.sealed/undone-<시각>.aseprite`로 옮겨 남깁니다(손수정을 지우는 길을 만들지 않는다는 공통 규칙). 그다음 폴더 안 임시 파일 → rename으로 draft를 바꿉니다. status.json에 `recheck-scope`가 남아 있으면 review로 정리합니다.
- 목적지는 마지막 봉인본입니다. recheck를 거쳤으면 마지막 recheck까지 갑니다. `sheet.png`와 `result.json`은 이미 그 그림을 설명하므로 바꾸지 않습니다.

### U3 화면

- `AnimationView`(`shared/animation.ts`)에 `revertable`(사본 있음)을 더합니다. edited 상태 머리의 「고친 그림 다시 검사」 옆에 보조 단추 「고치기 전으로」를 둡니다. 보이는 조건은 「고친 그림 다시 검사」와 같고(`edited && !stale && !running && !finishing && known`) 거기에 `revertable`을 더합니다.
- 되돌린 뒤 한 줄: 「고치기 전 그림으로 되돌렸습니다. Aseprite에 열어 둔 창은 저장하지 말고 닫으세요.」(Aseprite는 바뀐 파일을 다시 읽지 않아, 열린 창에서 저장하면 되돌린 그림을 덮습니다.) 상태가 edited에서 review로 바뀔 때 지워지는 안내(`recheckError`, `perform`의 `setNotice(undefined)`)에 이 줄이 함께 지워지지 않게, 되돌리기가 끝난 뒤 남깁니다.
- 넘기는 것: 에이전트가 만든 첫 결과로 되돌리기(셋을 함께 보관하고 바꿔 끼우는 2단계).

시험: `tools/animate/test_clip.py`(봉인 때 사본), `tests/unit/animation.test.ts`(edited fixture → 되돌린 뒤 review, `canPublish`, undone 사본 남음), `tests/e2e/animation.spec.ts`의 다시 검사 흐름 옆에 「고치기 전으로」.

## 묶음 사이에 겹치는 파일

22-1과 22-3이 동시에 돕니다. 22-2는 22-1 다음, 22-4는 22-3 다음입니다.

| 파일 | 나눈 구역 |
| --- | --- |
| `main/assets/animation.ts` | 22-1: `liveStamp`(jobState 근처)와 새 `animationLiveFrames`. 22-2: `createAnimation`의 중복 거절. 22-4: 사본과 되돌리기, `revertable`(reviewedSource 근처) |
| `renderer/assets/AnimationPanel.tsx` | 22-1: 실행 중 무대. 22-2: `openDirection` → B1 함수. 22-4: edited 머리 단추 |
| `shared/animation.ts` | 22-1: `AnimationView.liveStamp`와 IPC 반환 형식. 22-4: `AnimationView.revertable`. 둘 다 새 필드만 더함. 22-2는 고치지 않음(B1은 새 파일) |
| `renderer/assets/AssetsTab.tsx`, `renderer/assets/directionRequest.ts` | 22-2만 |
| `main/assets/ipc.ts`, `shared/ipc.ts`, `preload/index.ts`, `shared/contracts/api.ts` | 각 묶음이 채널과 처리기를 끝에 더함 |
| `main/maker/ipc.ts`, `shared/contracts/maker.ts`, `renderer/assets/maker/Progress.tsx`, `FinalOutput.tsx`, `DirectionsOutput.tsx` | 22-3만 |
| `main/watch.ts`, `main/assets/aseprite.ts` | 22-3만(07 파일, motion `07-directions/<d>`) |
| `tools/animate/clip_pkg/*` | 22-4만(review.py) |
| `tools/make/directions.py`, `tools/make/reflect.py`, `tools/make/poses.py`, `steps/07-directions.md` | 22-3만 |
| `tests/unit/animation.test.ts` | 22-1, 22-2, 22-4가 각자 파일 끝에 새 describe를 더함. 위쪽의 공통 mock을 바꾸면 노트에 적음 |
| E2E 시험 | 바꾼 문구를 쓰는 시험은 각 묶음이 고칩니다 |

합치는 순서는 먼저 끝난 묶음부터입니다. 뒤 묶음은 최종 리뷰 전에 main 위로 다시 맞춥니다. 목록에 없는 파일이 다른 묶음과 겹치면 고치지 말고 리드에게 알립니다.

## 공통 규칙

- 원본 게임(`~/agent-lab/games/*`)과 `examples/`는 고치지 않습니다. 실제 앱으로 확인할 때는 `~/agent-lab/games/.wb-overnight/` 아래 복사본을 쓰고, 확인용 앱 설정에는 복사본만 넣습니다. 앱은 한 번에 하나만 띄웁니다(`app.lock`).
- 화면 규칙: 상태는 글자로 보이고 테두리나 줄무늬로 표시하지 않습니다. 재생하거나 고르거나 펼칠 때, 그리고 실행 중 작업 줄이나 무대가 바뀔 때 화면의 다른 부분이 움직이지 않습니다. 사용자에게 보이는 글은 한국어로 짧게 쓰고 내부 파일 이름, 영어 ID, 도구 이름을 쓰지 않습니다.
- 확정한 기준 그림과 사람의 Aseprite 손수정을 보존합니다(CLAUDE.md). 손수정을 지우는 길을 새로 만들지 않습니다. 되돌리기도 손수정을 옮겨 남깁니다.
- 시험은 묶음에 걸린 단위 시험, Python 시험, E2E 파일만 돌리고 결과 숫자를 노트에 적습니다. 버그를 고칠 때는 실패하는 시험을 먼저 만듭니다. TypeScript에 `any`를 쓰지 않습니다. 중첩 if 대신 early return.
- 작업(번호)마다 커밋합니다. push하지 않습니다. 작업 노트 `docs/design/app-update/notes/W22-<묶음>.md`(한 일, 바꾼 파일, 시험 숫자, 남은 것)를 쓰고 커밋합니다. 끝나거나 막히면 `agent-team send claude-b`로 브랜치, 커밋, 시험 숫자를 보고합니다.
- 드문 경우는 쫓지 않고 노트의 남은 것에 적습니다.

## 넘기는 것

- 작업본이 생기기 전의 프레임 PNG, 실행 중 후보 컷(`fix-v2/`) 보여 주기, 실행 중 띠 재생(22-1).
- 캐릭터 전체가 아니라 동작 하나의 빠진 방향만 한 번에 요청하는 단추(22-2: 목록 줄 단추가 이미 있음).
- 에이전트가 만든 첫 결과로 되돌리기(22-4 2단계).
- 07에서 처음부터 검사가 실패해 방향 `.aseprite` 해시 기록이 없는 상태의 손수정 반영(22-3).
- 06 무기 자세의 손수정 반영(내보낸 네 프레임을 자세마다 패치로 넣기). 이번에는 확정만 막습니다(R5).
