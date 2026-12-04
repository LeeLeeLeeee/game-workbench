# Wave 22 계획: 실행 중 프레임, 빠진 방향 한 번에, 손수정 되돌리기, 방향 그림과 무기 자세 손수정 반영

2026-12-04 · 리드·계획 claude-b. Wave 21 보고의 다음 후보 넷을 사용자가 모두 골랐습니다("1, 2, 3, 4 ㄱㄱ"). 사용자 지시는 그대로입니다: "완벽 말고 어느 정도까지만, UI/UX와 제작 흐름 개선에 집중". 그림 품질과 검사 기준은 올리지 않습니다.

재료는 리드가 시킨 코드 조사 셋입니다. 파일:줄은 이 조사에 있고, 이 계획은 무엇을 어디까지 할지만 정합니다.
- `research/w22-frames.md`: 실행 중 요청 폴더에 생기는 파일, 앱이 변화를 아는 방법, 무대 설계
- `research/w22-directions-undo.md`: 방향 요청 경로와 대기열, 손수정 판정과 봉인본
- `research/w22-reflect.md`: 07 방향 그림과 06 무기 자세의 손수정 반영, 07의 막다른 길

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
| 22-3 방향 그림 손수정 반영 | codex-b · `~/agent-lab/game-workbench-w13-a` · `app/w22-3` | R1–R4 (07) |
| 22-4 손으로 고친 동작 되돌리기 | codex-b, 22-3 다음 · `app/w22-4` | U1–U3 |
| 22-5 무기 자세 손수정 반영 | 22-2나 22-4를 먼저 끝낸 사람 · `app/w22-5` | P1–P4 (06) |

22-3을 22-5보다 먼저 하는 이유: 07에는 지금 막다른 길이 있고(R1), 07은 04와 같은 한 장짜리 내보내기라 쉽습니다. 06은 기록 파일, 네 프레임 자르기, 잡는 점과 끝점 재검사가 새로 필요합니다(`research/w22-reflect.md` 4절).

## 22-1 실행 중 프레임 보기 (codex-a)

애니메이션 하나에 10분 넘게 걸리는데 실행 중 무대에는 기준 프레임과 안내 한 줄만 있습니다. 에이전트가 지금까지 만든 컷을 무대에 늘어놓아, 끝나기 전에 틀린 것을 보고 멈출 수 있게 합니다. 조사로 바로잡은 점: 전체 요청의 `import`, `hold`, `rigbuild`는 모두 요청 폴더 루트에 `frame-0..N-1.png`를 쓰고, `anim_*` 손질과 부분 수정 요청은 `draft.aseprite`만 바꿉니다(`research/w22-frames.md` 0–1절).

### F1 메인: 지금 프레임 고르기

- `draft.aseprite`가 있으면 그것을 내보낸 시트를 씁니다. 부분 수정 요청도 이 파일 안에 원래 컷과 고친 컷이 섞여 있으므로 따로 섞지 않습니다. 내보내기는 `getAnimationScopeBaseline`과 같은 방식(바이트 복사 → 임시 폴더 → `exportAnimationSheet` → 크기 확인)이고, 요청마다 draft sha256별로 캐시하며 한 요청의 내보내기는 한 번에 하나만 돌립니다.
- draft가 없으면 루트 `frame-0..N-1.png`만 봅니다(N = `spec.frameCount`). 끝까지 읽히고 크기가 `frameWidth × frameHeight`인 칸만 채우고, 읽다 실패하면 그 칸은 비워 둡니다.
- 그 밖의 그림은 이름 허용 목록 밖이라 쓰지 않습니다(`fix-v2/`, `probe/`, `pose/`, `plan-poses.png`, `.frame-sources/`, `raw-v*.png`, `guide.png`, `sheet.png` 등). 크기만으로 거르면 `plan-poses.png`와 `pose/pose-n.png`가 통과합니다.
- 다시 요청한 폴더는 처음부터 이전 draft를 가집니다. draft sha가 `previous.json`의 `asepriteSha256`과 같으면 `inherited`로 알립니다.

### F2 전달

- `AnimationView`에 `liveStamp?: string`을 더합니다. 실행 중이고(`requested`나 `working`) `sheet`가 없을 때만 채우고, 값은 `draft.aseprite`와 루트 `frame-*.png`의 stat(ino, size, mtime)입니다. `listAnimations`에는 stat만 넣고 그림 읽기나 Aseprite 실행은 넣지 않습니다(이벤트마다 모든 요청을 동기로 다시 만들기 때문).
- 새 async IPC `animationLiveFrames(gameId, asset, id)` → `{ sheet: SpriteSheet | null; filled: boolean[]; from: 'draft' | 'frames' | null; inherited: boolean; edits: number }`. `edits`는 `.partrig-anim/log.jsonl`의 편집 수입니다.
- 실행 중 무대는 `[gameId, asset, id, liveStamp]`가 바뀔 때만 부르고, 다른 요청의 늦은 응답은 버립니다(`ClipReference` 방식).
- PNG 쓰기는 감시 이벤트를 내지 않지만 각 경로가 PNG 뒤에 JSON이나 draft를 써서 이벤트를 냅니다. 감시 대상은 바꾸지 않습니다.

### F3 무대

- 실행 중 무대가 처음 그려질 때부터 N칸을 모두 둡니다. 칸 크기는 spec과 무대 크기로만 정하므로 그림이 와도 화면이 밀리지 않습니다. 기준 프레임은 지금 자리에 두고 같은 배율로 프레임 띠를 옆(넓지 않으면 아래)에 둡니다. 16컷처럼 긴 띠는 두 줄로 나눕니다. 배율 계산은 순수 함수로 두고 시험합니다.
- 칸 아래 글: 「3」, 부분 수정 요청의 대상 컷은 「3 · 수정 대상」, 빈칸은 「3 · 아직」. 상태는 테두리나 색이 아니라 글자로 보입니다.
- 상태 한 줄(넘치면 말줄임): 「아직 만든 프레임이 없습니다」, 「가져온 프레임 5/8컷」, 「작업본 8컷 · 손질 3번」, 「이어받은 작업본 · 아직 바뀐 컷 없음」. 작업본에서는 장 수를 세지 않습니다(`import`, `rigbuild`가 N장을 1초 안에 한꺼번에 써서 늘 0 아니면 N이기 때문).
- 지금 안내 「에이전트가 동작을 만드는 중입니다. 다른 에셋을 작업해도 됩니다.」는 그대로 둡니다.
- 넘기는 것: 아직 작업본에 넣지 않은 후보(`fix-v2/`) 보여 주기, 띠 재생.

시험: `research/w22-frames.md` 5절(단위: 프레임 고르기와 허용 목록, `liveStamp`, 배율 함수, 감시; E2E: 실행 중 무대의 빈칸과 상태 글, `clip.py import` 뒤 8칸, 1100·1440 폭에서 넘치지 않음, 부분 수정 요청).

## 22-2 빠진 방향 한 번에 요청 (codex-a, 22-1 다음)

방향 세트 캐릭터는 동작마다 목록의 「오른쪽 위 방향 요청」을 눌러 폼을 열고 「제작 요청 만들기」를 눌러야 합니다. 폼 없이도 요청을 만들 수 있습니다: main의 `createAnimation`이 방향 요청의 `of`, 컷 수와 시간, 반복, 기준 프레임을 다시 채우고, 화면이 정할 값은 동작 방식, 목적, 설명뿐입니다(`research/w22-directions-undo.md` (가) 1절).

### B1 방향 요청 값을 정하는 순수 함수

- 폼의 `openDirection`(AnimationPanel.tsx)에서 값을 정하는 부분을 `directionRequest(character, jobs, motion, dir)` 같은 순수 함수로 빼서 폼과 묶음 단추가 함께 씁니다. 같은 이름으로 게임에 넣은 요청의 `style`, `purpose`, `styleHint`를 잇는 지금 규칙 그대로입니다. 정하지 못하면(게임에 넣은 요청이 없거나 동작 방식이 프리셋과 다름) `null`을 돌려주고, 그 동작은 묶음에서 빼고 지금처럼 하나씩 요청합니다.

### B2 같은 방향 중복 요청 막기

- `createAnimation`이 같은 `of`와 `direction`으로 낸 요청 가운데 게임에 넣지 않았고 대체되지 않은 것이 있으면, 다시 요청(`parent` 있음)이 아닐 때 거절합니다: 「오른쪽 위 걷기 요청이 이미 있습니다.」. 두 번 누르기, 목록을 다시 읽기 전 누르기, 폼에서 같은 방향 고르기를 함께 막습니다.

### B3 단추와 확인 창

- 동작 목록 머리에 「빠진 방향 모두 요청 (n건)」을 둡니다. n은 모든 동작에서 지금 목록에 단추가 나오는 방향(`unrequested`이고 기준 그림이 있고 16프레임 이하)의 합이고, n이 2 이상일 때만 보입니다. 하나뿐이면 지금 줄 단추로 충분합니다.
- 누르면 확인 창이 뜹니다: 동작마다 요청할 방향(「walk · 오른쪽 위, 위」), 뺀 동작과 이유(「idle · 동작 방식을 정할 수 없어 목록에서 하나씩 요청하세요」), 그리고 「에이전트는 한 번에 3건까지 돌고 나머지는 차례를 기다립니다.」. 단추는 「n건 요청」과 「취소」.
- 보내기는 새 IPC 없이 `animationCreate`를 방향마다 차례로(`await` 순서) 부릅니다. 끝나면 목록을 한 번 다시 읽고 목록 화면에 머뭅니다. 결과는 한 줄로 모읍니다: 「3건 요청함 · 오른쪽 위 실패: <이유>」. 앞에서 만든 요청은 되돌리지 않습니다. 등록 복구가 남아 모든 요청이 실패할 이유면 첫 실패에서 멈춥니다.
- 보내는 동안 단추를 끕니다. 확인 창과 결과 줄 때문에 목록이 밀리지 않게 합니다.

### B4 무기를 드는지 잇기

- 지금 폼의 방향 요청은 `hand`를 넘기지 않아, 기준 동작이 무기를 들지 않아도 방향 요청은 `hand = true`가 됩니다. B1 함수가 게임에 넣은 요청의 `hand`를 잇습니다.

시험: `tests/e2e/animation.spec.ts`의 방향 요청 E2E 옆에 묶음 요청(확인 창, 3건 생성, 중복 거절), 단위 시험으로 B1 함수와 B2 거절.

## 22-3 방향 그림 손수정 반영 (codex-b)

07 확인 대기에서 `<방향>.aseprite`를 고친 뒤 바로 「확정」을 누르면 `status.py prepare`가 「이전 결과는 확정할 수 없습니다」로 매번 같은 곳에서 멈추고, 처리되지 않은 결정이 남아 앱이 확정, 다시 요청, 고치기를 모두 막습니다(임시 폴더에서 재현, `research/w22-reflect.md` 1절). 이 막다른 길을 먼저 막고, 04와 같은 「Aseprite에서 고친 것 반영」 길을 07에 둡니다.

### R1 확정 막기 (막다른 길)

- `makerConfirm`(main/maker/ipc.ts)이 07 확정 전에 방향마다 `<d>.aseprite` 해시를 status.json inputs의 기록과 비교하고, 다르면 결정을 저장하지 않고 거절합니다: 「Aseprite에서 고친 방향 그림이 아직 반영되지 않았습니다. 「Aseprite에서 고친 것 반영」을 누르세요.」. 05-tileset이 같은 자리에서 작업 PNG 해시를 보는 선례가 있습니다.
- inputs에 aseprite 해시가 없는 경우(어느 방향이든 막는 검사가 실패한 상태)는 지금과 같습니다.

### R2 `directions.py --reflect-aseprite ATTEMPT`

- 들어가는 조건: 확인 대기, 앞 단계 모두 done, 처리 안 된 결정 없음, 바뀐 inputs가 `07-directions/<d>.aseprite`뿐. 첫 판은 모든 검사가 통과한 상태에서만 반영합니다.
- 바뀐 방향마다 Aseprite에서 내보내고(04와 같은 `aseprite_io.export`, 내보내기 전후 해시 확인), `working_picture`와의 차이를 `patches/<d>/patches.json`에 「Aseprite에서 손질」로 덧붙입니다. 패치로 표현할 수 없으면(반투명, 캔버스 크기) 거절합니다.
- 검사는 `check_all`에 "이 방향들의 `.aseprite`는 새로 만들지 않고 비교만" 인자를 두어 다시 계산하고, `status.start` 없이 `finish(extra_inputs=출력 전체)`로 해시를 새로 기록합니다. 실패하면 status를 건드리지 않습니다. 다른 모델 보기는 다시 묻지 않습니다(바뀐 방향만 「다른 모델 검사 안 함」 알림으로 돌아감).
- 사용자의 `.aseprite`는 다시 쓰지 않습니다.

### R3 앱

- IPC 하나 `makerReflectAseprite(gameId, char, step, attempt)`를 둡니다. 지금은 step `07-directions`만 받고, 22-5가 `06-poses`를 더합니다. 04 반영과 같은 잠금(pixelSaves)과 에이전트 실행·대기 중 거절을 씁니다. 결과 줄은 04와 같게 「다시 검사했습니다 · 안 맞음 n · 주의 n」.
- 반영 안 된 저장 표시: 공통 필드(예: `asepriteUnexported?: { step; files }`)를 `MakerView`에 두고, 07은 status.json inputs의 해시와 비교합니다. 04의 `touchAsepriteUnexported`는 그대로 둡니다.
- `DirectionsOutput`: 방향 줄마다 「Aseprite로 열기」(`makerAsepriteFile`의 motion에 `07-directions/<d>`를 허용하고 spec의 방향 목록으로 검증), 반영 안 된 저장이 있으면 「Aseprite에서 저장한 방향 그림이 반영되지 않았습니다.」와 「Aseprite에서 고친 것 반영」. 머리의 「Aseprite로 열기」가 첫 방향만 여는 문제도 이것으로 풀립니다.
- `watch.ts`: `<asset>/07-directions/<d>.aseprite`를 파일 단위로 더합니다(`_attempt-*` 제외). 폴더째 감시하지 않습니다(2026-11-24 열린 파일 수 문제).

### R4 지침

- `tools/make/steps/07-directions.md`: 사람이 방향 그림을 고쳤으면 `--check`나 `--from`으로 덮지 않고 앱의 반영을 기다린다는 Wave 21 규칙에, 반영 명령을 한 줄 더합니다.

시험: `tools/make/tests/test_directions.py`(반영: 패치 덧붙임, 해시 기록, 거절 조건; 이 파일은 `roundtrip_aseprite`를 바꿔 끼우므로 `export`도 바꿔 끼움), `test_touch_markup.py`의 04 반영 시험을 본보기로. 앱: `watch-open-files.test.ts`, `asset-transfer.test.ts`(motion으로 파일 고르기), `maker-preview.spec.ts`의 04 반영 E2E 옆에 07 반영과 확정 거절.

## 22-4 손으로 고친 동작 되돌리기 (codex-b, 22-3 다음)

Wave 21-2에서 애니메이션 확인 화면의 draft를 Aseprite로 고치면 「손으로 고친 뒤 아직 검사하지 않음」이 됩니다. 되돌리는 길은 요청 삭제뿐이고, 검사를 통과한(봉인된) draft의 사본은 지금 어디에도 없습니다(`result.json`에는 sha만, `sheet.png`는 레이어가 빠진 PNG, recheck는 옛 결과를 지움; `research/w22-directions-undo.md` (나) 2절).

### U1 봉인할 때 사본 남기기

- `clip.py`의 `_review_export`(review.py)가 봉인할 때 `.sealed/<sha>.aseprite`로 원자 복사하고 sha를 확인합니다. 내용 주소라 여러 번 봉인해도 겹치지 않습니다.
- 이번 변경 전에 봉인된 요청을 위해, 앱의 `animationOpen`이 Aseprite를 띄우기 전에 draft 해시가 `result.asepriteSha256`과 같고 사본이 없으면 사본을 뜹니다.

### U2 되돌리기

- 새 IPC `animationRevert`(assets/ipc.ts의 `animationRecheck` 옆): recheck와 같은 잠금과 에이전트 실행·대기 중 거절. 상태가 `edited`이고 stale이 아닐 때만. `.sealed/<result.asepriteSha256>.aseprite`의 sha를 확인합니다.
- 지금의 손수정 draft는 지우지 않고 `.sealed/undone-<시각>.aseprite`로 옮겨 남깁니다(손수정을 지우는 길을 만들지 않는다는 공통 규칙). 그다음 폴더 안 임시 파일 → rename으로 draft를 바꿉니다. status.json에 `recheck-scope`가 남아 있으면 review로 정리합니다.
- 목적지는 마지막 봉인본입니다. recheck를 거쳤으면 마지막 recheck까지 갑니다. `sheet.png`와 `result.json`은 이미 그 그림을 설명하므로 바꾸지 않습니다.

### U3 화면

- `AnimationView`에 `revertable`(사본 있음)을 더합니다. edited 상태 머리의 「고친 그림 다시 검사」 옆에 보조 단추 「고치기 전으로」를 둡니다. 사본이 없는 옛 요청에는 단추가 없습니다.
- 되돌린 뒤 한 줄: 「고치기 전 그림으로 되돌렸습니다. Aseprite에 열어 둔 창은 저장하지 말고 닫으세요.」(Aseprite는 바뀐 파일을 다시 읽지 않아, 열린 창에서 저장하면 되돌린 그림을 덮습니다.)
- 넘기는 것: 에이전트가 만든 첫 결과로 되돌리기(셋을 함께 보관하고 바꿔 끼우는 2단계).

시험: `tools/animate/test_clip.py`(봉인 때 사본), `tests/unit/animation.test.ts`(edited fixture → 되돌린 뒤 review, `canPublish`, undone 사본 남음), `tests/e2e/animation.spec.ts`의 다시 검사 흐름 옆에 「고치기 전으로」.

## 22-5 무기 자세 손수정 반영 (먼저 끝낸 사람)

06은 손수정을 감지하지 못합니다. inputs에 `.aseprite`가 없어 확정이 그대로 통과하고, 고친 편집본과 고치기 전 `<char>.poses.png`, item.json이 함께 게임에 들어갑니다(`research/w22-reflect.md` 1절).

- P1 기록 파일: `poses.py`가 `<char>-poses.aseprite`를 만들 때 `06-poses/export.json`(aseprite 해시, 시트 해시, 쓴 판 번호, 자세별 patches 해시)을 씁니다.
- P2 확정 막기: `makerConfirm`이 06 확정 전에 편집본 해시를 기록과 비교하고, 다르면 R1과 같은 글로 거절합니다. 기록 파일이 없는 옛 작업은 지금처럼 통과합니다.
- P3 `poses.py --reflect-aseprite ATTEMPT`: 네 프레임을 내보내 칸마다 자르고(프레임 수 4, 캔버스 `(size×4)×size`가 아니면 거절), 자세마다 차이를 `patches/<pose>/patches.json`에 덧붙인 뒤, 편집본을 다시 만들지 않는 인자로 `run`을 돌려 검사와 시트, item.json을 새로 만들고 기록을 고칩니다. 손수정으로 날 끝이 움직여 끝점 검사가 실패하면 「끝점이 달라졌습니다. 다시 요청하세요」로 안내합니다(앱은 잡는 점만 고칠 수 있음).
- P4 앱: R3의 `makerReflectAseprite`에 `06-poses`를 더하고, `watch.ts`에 `<asset>/06-poses/<asset>-poses.aseprite`, `PosesOutput` 아래 「Aseprite로 열기」와 반영 줄을 둡니다.
- 무거우면 P1과 P2(확정 막기)까지만 하고 P3, P4는 노트의 남은 것에 적습니다.

시험: `tools/make/tests/test_poses.py`(Aseprite가 없으면 건너뜀; 내보내기를 바꿔 끼워 건너뛰지 않게), 앱 쪽은 R3 시험 옆.

## 묶음 사이에 겹치는 파일

22-1과 22-3이 동시에 돕니다. 22-2는 22-1 다음, 22-4는 22-3 다음, 22-5는 둘 중 먼저 끝난 사람이 main 위에서 시작합니다.

| 파일 | 나눈 구역 |
| --- | --- |
| `main/assets/animation.ts` | 22-1: `liveStamp`(jobState 근처)와 새 `animationLiveFrames`. 22-2: `createAnimation`의 중복 거절. 22-4: 사본과 되돌리기, `revertable`(reviewedSource 근처) |
| `renderer/assets/AnimationPanel.tsx` | 22-1: 실행 중 무대. 22-2: `openDirection` → B1 함수. 22-4: edited 머리 단추 |
| `renderer/assets/AssetsTab.tsx` | 22-2만 |
| `main/assets/ipc.ts`, `main/maker/ipc.ts`, `shared/ipc.ts`, `preload/index.ts`, `shared/contracts/api.ts` | 각 묶음이 채널과 처리기를 끝에 더함. 22-3과 22-5는 `makerReflectAseprite` 하나를 함께 씀(22-5가 step을 더함), R1과 P2는 `makerConfirm`의 07, 06 갈래 |
| `shared/contracts/maker.ts`, `MakerView` | 22-3: `asepriteUnexported`. 22-5는 같은 필드에 06을 더함 |
| `main/watch.ts` | 22-3: 07 파일. 22-5: 06 파일. 22-1은 바꾸지 않음 |
| `main/assets/aseprite.ts` | 22-3: motion `07-directions/<d>`. 22-4: `animationOpen` 사본 |
| `tools/animate/clip_pkg/*` | 22-4만(review.py) |
| `tools/make/directions.py`, `steps/07-directions.md` | 22-3만 |
| `tools/make/poses.py`, `kinds/finalize.py` | 22-5만 |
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

- 실행 중 후보 컷(`fix-v2/`) 보여 주기, 실행 중 띠 재생(22-1).
- 캐릭터 전체가 아니라 동작 하나의 빠진 방향만 한 번에 요청하는 단추(22-2: 목록 줄 단추가 이미 있음).
- 에이전트가 만든 첫 결과로 되돌리기(22-4 2단계).
- 07에서 검사가 실패한 상태의 손수정 반영(22-3 첫 판은 모두 통과한 상태만).
