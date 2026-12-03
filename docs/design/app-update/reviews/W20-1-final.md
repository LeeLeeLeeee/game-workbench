막을 것 0, 고칠 것 0, 넘길 것 2

# Wave 20-1 최종 리뷰

- 대상: `app/w20-1` 1b6d2bf2 (`git diff 495e2be5...app/w20-1`, F1 78da377a부터 notes 1b6d2bf2까지 커밋 여섯)
- 기준: `plan-wave20.md` 「20-1」 F1–F5와 겹침 표, `notes/W20-1.md`
- 리뷰어: claude-a, 2026-12-04
- 방법: diff와 브랜치에서 꺼낸 파일만 읽었고, 다른 묶음과의 충돌은 `git merge-tree`로만 확인했습니다. 시험은 돌리지 않았고, 시험을 말할 때는 시험 코드를 읽은 것입니다. 줄 번호는 모두 브랜치 기준입니다.

## 리드가 짚은 곳

- **F1, 공통 함수:** 바꾸지 않았습니다. 도구 쪽 diff는 `poses.py`, `directions.py`, RUNBOOK, 단계 지침 둘, 시험 둘뿐입니다. `kinds/finalize.py`의 `picture_checks`, `touch.py`의 `outline_pixel_checks`, `quality.py`에는 변경이 없습니다.
  - 06: `pose_checks`(`poses.py:41-44`)가 공통 `picture_checks`가 돌려준 `outlineGaps`와 자기 `outlineClumps` 중 실패한 것만 `ok: true, severity: "warning"`, `detail: "남은 흠 n칸"`, `count`로 바꿉니다. 공통 함수는 부를 때마다 새 사전을 만들어 돌려주므로, 그 사전을 고쳐도 04와 05의 결과에는 번지지 않습니다.
  - 07: `directions.py` 안의 자기 `picture_checks`(81-92줄)가 같은 일을 합니다. 대상은 `outline_pixel_checks`의 `outline2px`, `outlineGaps`와 `quality.outline_checks`의 알림(`outlineMix`, `outlineClumps`)입니다. `quality.check`는 경고가 아니면 `severity: "pass"`를 주므로 통과한 알림은 바뀌지 않습니다. 개수는 각각 `inner_doubles`, `outline_gaps`, `outline_mix`의 안쪽 칸, `cellCount`에서 가져옵니다.
- **F1, `c["ok"]`를 보던 곳:** 모두 맞춰졌습니다. 변환이 검사를 만드는 함수 안에서 일어나므로, 뒤에서 `c["ok"]`를 보는 곳은 고치지 않아도 다듬기 알림을 통과로 봅니다.
  - Aseprite 만들기: `poses.py:189`, `directions.py:291`
  - 종료 코드와 `--look` 실행: `poses.py:204-215`, `directions.py:306-313`
  - 07 `--look` 단독 실행의 조건: `directions.py:338`
  - 07의 `extra_inputs`: `directions.py:311`
  - Python 시험: 다듬기 알림만 남은 06이 0으로 끝나고 Aseprite 파일을 만들고 `--look`을 부르며 `status.prepare`가 다음 단계 없이 사용자 확인을 기다리는지 봅니다. 07은 같은 경우에 `n.aseprite`가 생기고 `inputs`에 들어가는지 봅니다.
- **F1, 막는 검사:** 여전히 막습니다. 바꾸는 조건이 다듬기 검사 id로 한정되어 있습니다. 시험도 막는 검사를 봅니다. 07은 `height`, `ground`, `palette`가 실패로 남는지 보고, 06은 기존 시험(`test_pose_geometry_flags_length_angle_and_transparent_grip`)이 `points`, `angle`, `length`가 실패하는지 봅니다. 앱의 확정 판정(`gateChecks: "all"`, `confirmCheckRefusal`)과 `status.py`는 고치지 않았습니다.
- **F2, 「픽셀 그림 처음부터 다시 요청」:** `02-pixel` 다시 요청으로 가고, 손질은 보관됩니다.
  - 앱: 04가 도구 문제로 실패한 화면(`canRetryTouch`)에서 이 단추는 `redo('02-pixel')`를 부르고, 고칠 점이 비면 꺼집니다. `requestRedo`는 대상이 04일 때만 `resumeTouch`(지금 손질 파일로 이어서 하기)를 붙이므로, 이 02 다시 요청 결정에는 붙지 않습니다. 머리 줄의 「현재 손질 파일로 재시도」(`Progress.tsx:892`)는 그대로입니다.
  - 도구: `status.py`는 다시 요청한 단계와 그 뒤 단계를 모두 `archive`로 `<단계>/_attempt-<n>/`에 옮기므로, 04 손질도 이전 시도로 보관됩니다. 이 경로는 이번에 바뀌지 않았습니다.
  - E2E가 단추가 처음엔 꺼져 있는지, 「같은 손질 파일로 다시 시도하면 같은 이유로 멈출 수 있습니다」 글, 결정 파일의 `step: '02-pixel'`과 `resumeTouch`가 없는지를 봅니다.
- **F3, 첫 등록의 영수증:** 뜹니다. `showRegistrationReceipt`는 할 일에서 연 화면(`onRegistrationReceipt`가 있는 쪽)이면 백업이나 알림이 없어도 영수증을 띄우고, 기록 옮기기(`migration`)만 뺍니다. `onRegistrationReceipt`를 넘기는 곳은 할 일뿐이라 에셋 탭의 등록 흐름은 그대로입니다. E2E가 아이템 첫 등록 뒤 「게임에 넣었습니다」, 그림, 「에셋에서 보기」, 「첫 동작 요청」이 없는 것(아이템이라서), 「다음 내 차례」로 다음 항목이 열리는 것을 봅니다.
- **F3, 막힘 항목 저절로 열기:** 열지 않습니다. 저절로 고르는 항목이 `nextReview(items, null)`로 바뀌었고, 이 함수는 내 차례 항목만 돌려줍니다. 내 차례가 없으면 「확인할 것 없음」 화면입니다. 영수증의 「다음 내 차례」도 같은 함수로 고릅니다.
- **20-2와의 충돌:** `git merge-tree --write-tree app/w20-1 app/w20-2`는 충돌 없이 끝납니다.

## 막을 것

없습니다.

## 고칠 것

없습니다.

## 넘길 것

### 1. 20-1 전에 끝난 06·07 결과는 다시 검사해야 확정이 열림

외곽선 흠 때문에 `needs_review`로 남아 있던 06·07 결과의 `status.json`에는 옛 형식(`ok: false`)이 그대로 있습니다. 그래서 그 결과는 사용자가 실행을 다시 눌러 에이전트가 `--check`(07)나 검사(06)를 새로 쓸 때까지 지금처럼 확정되지 않습니다. 이미 막혀 있던 작업에만 해당하므로 넘깁니다.

### 2. 「관절을 끌어 옮기면 켜집니다」가 관절을 옮긴 뒤에도 보임

`app/src/renderer/assets/maker/progress/RedoRequest.tsx:93`

계획(F4)은 관절을 옮기지 않았을 때 「옮긴 관절 위치로 다시 요청」을 끄고 이 글을 적으라고 합니다. 지금은 관절을 옮겨 단추가 켜진 뒤에도 글이 남습니다. 글을 없애면 그 아래 단추들이 한 줄 올라가므로, 단추가 켜지면 글만 비우고 자리는 남기는 쪽을 권합니다.

## 확인했지만 문제없던 것

- **F1 화면과 할 일**
  - `remainingFlawCount`(`stages.ts`)는 06과 07에서만 `severity: "warning"`인 줄의 `count`를 더합니다. 07의 다른 모델 보기(`--look`) 결과 줄은 흠 수가 아니라 알림이라 `count`가 없고, 그래서 더해지지 않습니다.
  - 확정 단추 아래에 「남은 흠 n칸 · 그림이 괜찮으면 그대로 확정하세요. 고치려면 고칠 점을 적어 다시 요청합니다.」가 나오고, 단추의 `aria-describedby`에 이어집니다. 할 일 줄은 `stageTask`가 「… 확인하고 확정하거나 다시 요청하세요 · 남은 흠 n칸」으로 씁니다. 06·07에는 `reviewTask`가 없어 이 줄이 고정 문구에 가려지지 않습니다.
  - `files.ts`는 `count`를 0 이상의 안전한 정수일 때만 받습니다.
  - 단계 지침 06의 3번과 07의 4–5번에 「외곽선 손질안은 한 번 보고 맞으면 적용, 알림만 남으면 손질을 되풀이하지 않고 확인 대기, 막는 검사가 실패하면 같은 실행에서 고침」이 들어갔습니다.
- **F2 RUNBOOK:** 「실패로 끝낼 때」에 `--message`와 진단 파일은 앱에서 할 수 있는 일만 권하고, 도구나 검사 기준을 바꿔야 하면 "도구를 고쳐야 합니다"라고 쓰라는 문장이 더해졌습니다.
- **F3 영수증 나머지**
  - 머리 줄은 재질이면 「등록했습니다」, 그 밖은 「게임에 넣었습니다」, 할 일에서 넣은 동작은 「<동작 이름> 동작을 게임에 넣었습니다」입니다.
  - 단추는 캐릭터면 「첫 동작 요청」(`idle`), 모든 종류에 「에셋에서 보기」, 백업이나 알림이 있으면 「제작 화면 열기」, 그리고 「닫기」입니다.
  - 그림 파일은 종류별 최종 결과입니다. 부위가 있는 캐릭터는 `06-parts/recompose.png`, 없는 캐릭터는 `04-touch/base.png`, 아이템과 프롭은 `<이름>.png`, 벽은 `walls.png`, 재질과 타일셋은 `tiles.png`, 맵은 `map-preview.png`입니다. 각각 `split.py`, `finalize.py`, `wall.py`, `material_tile.py`, `tileset.py`, `map.py`가 제작 폴더에 쓰는 이름과 같습니다.
  - 할 일 화면은 게임에 넣은 항목을 목록을 다시 읽는 동안 옛 목록에서 가립니다. 그래서 영수증을 닫은 뒤 방금 넣은 항목이 잠깐 다시 열리지 않습니다.
- **F4:** 04의 두 단추는 「고칠 곳 표시 · 손질 유지」와 「글로 다시 요청 · 손질 처음부터」입니다. 관절 단추는 「옮긴 관절 위치로 다시 요청」(`steps.ts`의 `fixLabel`)과 「글로만 다시 요청」이고, 앞 단추는 관절을 옮기기 전에는 꺼져 있습니다(`hasFix`). 「고칠 점」 예시는 단계별 예시를 먼저 쓰고, 없으면 무기 아이템은 "예. 칼날을 조금 더 길게", 그 밖은 종류별 예시를 씁니다.
- **F5:** 중간 확정 단추는 자동 실행이 켜져 있으면 「확정하고 이어서 실행」, 꺼져 있으면 「확정」입니다. 마지막 단계의 글은 그대로입니다. `Progress`를 부르는 두 곳(할 일, 에셋 화면)이 모두 `autoContinue`를 넘깁니다.
- **겹침**
  - 겹침 표 밖에서 바꾼 파일은 `shared/maker/files.ts`(`count` 필드)와 `todo.css`입니다. 둘 다 `app/w20-2`와 `app/w20-4`에서는 바뀌지 않았습니다.
  - 참고로 `app/w20-4`와는 `Progress.tsx`의 import 한 줄(`remainingFlawCount`와 `finishReviewNote`)과 `maker.spec.ts` 두 곳에서 충돌합니다. 계획대로 20-4가 main 위로 다시 맞출 때 풀면 됩니다.
- **공통:** 추가된 TS 줄에 `any`와 중첩 if는 없습니다.
