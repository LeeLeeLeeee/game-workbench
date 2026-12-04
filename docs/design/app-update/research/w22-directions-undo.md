# W22 조사: (가) 빠진 방향 한 번에 요청 · (나) 손으로 고친 동작 되돌리기

읽기 전용 조사(2026-12-04). 저장소 기준 경로. 코드에서 확인한 사실은 `파일:줄`로 적었고, 설계 제안은 **【제안】** 표시를 붙여 따로 적었다.

---

## (가) 빠진 방향 한 번에 요청

### 1. 방향 요청이 만들어지는 경로

**지금 흐름**
- 목록 줄: 캐릭터에 방향 세트가 있을 때, 기준 방향으로 등록된(`of` 없는) 2프레임 이상 동작 줄에만 방향 요약과 단추를 붙인다. `present`는 기준 방향과 이미 등록된 방향이다. `unrequested`는 그 밖의 방향 가운데 같은 `of`와 `direction`으로 낸 요청(superseded 제외)이 없는 방향이다 (`app/src/renderer/assets/AssetsTab.tsx:603-613`). 단추는 `frameCount <= 16`이고 `directionReference`가 있는 방향에만 나온다 (`AssetsTab.tsx:617-618`). `pending`은 published가 아닌 모든 요청이고, superseded도 포함한다 (`AssetsTab.tsx:369`).
- `openDirection` → `openRequest()` + `form.openDirection(base, dir)` (`AssetsTab.tsx:467-470`).
- 폼 `openDirection`: 같은 이름으로 등록한(published) 요청의 `style`·`purpose`·`styleHint`를 잇는다. 프리셋과 `title`·`flow`가 같으면 그 스타일, `style === null`이면 `'agent'`, 둘 다 아니면 `styleId = null` (`app/src/renderer/assets/AnimationPanel.tsx:216-236`). published 요청이 없으면 "동작 방식 고르기"에서 막힌다. e2e가 이 상태를 확인한다 (`app/tests/e2e/animation.spec.ts:1632`, "설명에서 동작 방식을 고르지 못했습니다").
- 폼의 방향·기준·시간: `base` = 이름이 같은 2–16프레임 등록 동작, `reference` = `fixedDirectionReference`, `directionTiming` = `motionDurations(base)` (`AnimationPanel.tsx:151-160`). 요청 객체는 기준 프레임 = 방향 기준 그림 0번, `frameCount`·`durationMs`·`loop`는 base에서 가져온다 (`AnimationPanel.tsx:163-166`). "기준 동작의 컷 수와 시간" 표시는 `AnimationPanel.tsx:342-343`.
- 「제작 요청 만들기」 → `window.wb.animationCreate(gameId, asset, {...request, style, styleHint, attachments})` (`AnimationPanel.tsx:200-212`) → IPC `animationCreate` → `createAnimation` 다음에 `thenAgent`(자동 이어 가기) (`app/src/main/assets/ipc.ts:57-59`).

**main(`createAnimation`)이 request.json에 다시 채우는 값** (`app/src/main/assets/animation.ts:409-539`)
- 먼저 입력을 검사한다: 이름 정규식, `frameCount` 2–16, `durationMs` 20–60000, `sourceFrame`, `loop`, `direction`, `brief` 또는 `purpose` 중 하나는 필수, `style` 형식 (`animation.ts:414-420`).
- 방향이 기준 방향이 아니면 아래 값을 main이 다시 정한다 (`animation.ts:434-452`).
  - `of = request.motion`(retry면 `parent.of`) (:441)
  - `durations = motionDurations(base)` (:447)
  - `motion = ${of}-${dir}` (48자 이하, :444-448)
  - `frameCount`·`durationMs`·`loop`를 base에서 (:449-451)
- `fixedReference`가 있으면 `sourceMotion`을 그 기준 그림 이름으로, `sourceFrame = 0`으로 두고 `sourceJob`을 지운다 (`animation.ts:456-460`).
- `of`와 `durations`는 spec에만 들어간다 (`animation.ts:471-476`). 방향 요청은 `rig = false`이므로 그림 생성(draw) 갈래로 간다 (`animation.ts:506`).
- `hand`: retry가 아니면 `swapWeapon ? request.hand !== false : undefined` (`animation.ts:481`). 폼의 `openDirection`은 `hand`를 넘기지 않으므로(`blank()`, `AnimationPanel.tsx:130-131,223`), 기준 동작이 "무기를 들지 않음"이어도 방향 요청은 `hand = true`가 된다. 지금도 있는 빈틈이다.

**폼 없이 값을 채울 수 있는가: 가능하다.** 아래 둘만 정하면 된다.
- `style`·`styleHint`·`purpose`: 폼 `openDirection`과 같은 규칙. published 요청이 없거나 스타일이 프리셋과 다르면 정할 수 없다.
- `frameCount`, `durationMs`, `loop`, `sourceMotion`, `sourceFrame`: main이 덮어쓰므로 입력 검사만 통과하면 된다. base 값과 `reference.name`, 0을 넣는다.

### 2. 요청이 여러 개일 때 실행
- 요청 하나가 에이전트 대상 하나다. 키는 `[animation, gameId, asset, id]`이고, 대상마다 한 번에 하나씩, 서로 다른 대상은 나란히 돈다 (`app/src/shared/agents.ts:26-34`).
- 자동 실행은 앱 전체(make·실험 포함)에서 `AUTO_RUN_LIMIT = 3`건까지만 동시에 돈다 (`agents.ts:192`). 그 이상은 대기열에 들어가고, 오래된 것부터 시작한다. 새 요청이 줄을 앞지르지 않는다 (`app/src/main/agents/orchestrator.ts:183-195, 222-236, 247-270`). 실행이 끝나면 `drainQueue` (`orchestrator.ts:310-318`).
- 그래서 **같은 캐릭터의 방향 요청 여러 개도 차례로가 아니라 동시에**(최대 3건) 돈다. 나머지는 할 일에서 「새 동작 · 대기 · 앞에 n건」으로 보인다 (`app/src/main/assets/animationTarget.ts:61-62`). 같은 에셋끼리 묶어 막는 장치는 없다 (`orchestrator.ts`, `runner.ts`에 에셋 단위 잠금 없음).
- 자동 이어 가기의 기본값은 켜짐 (`agents.ts:124`, `app/src/main/config.ts:105`). 꺼져 있으면 요청마다 「실행 전」으로 남아 하나씩 「실행」을 눌러야 한다 (`orchestrator.ts:249`, `animationTarget.ts:63`).
- 만든 직후 안내 문구는 `autoRunNotice` (`agents.ts:194-200`). 화면은 요청 하나(`created.id`)의 결과만 들고 있다 (`AssetsTab.tsx:322, 458, 648`).

### 3. 제외 조건
| 조건 | 화면 | main / clip |
|---|---|---|
| 기준 방향이거나 이미 등록된 방향 | `present` (`AssetsTab.tsx:604`) | `animation.ts:443` "이미 등록" |
| 진행 중·멈춘·실패한 같은 방향 요청 | `unrequested`에서 빠짐 (`AssetsTab.tsx:606-611`) | **main은 막지 않는다** (등록 동작과 이름만 검사: `animation.ts:443, 344-349, 461`) |
| 1프레임, `of` 있는 변형 | 줄 자체에 단추 없음 (`AssetsTab.tsx:603`) | — |
| 17프레임 이상 | 단추 숨김 (`AssetsTab.tsx:617`), 안내문 (`app/src/shared/animation.ts:117-129`) | `animation.ts:442`, `tools/animate/clip_pkg/request.py:82` |
| 방향 기준 그림 없음(`directionReference` null) | 단추 숨김 (`AssetsTab.tsx:617`) | `animation.ts:437` "이 방향의 기준 그림을 먼저 등록" |
| `drawn`에 없는 방향(뒤집어 쓰는 방향) | 대상 아님 (`AssetsTab.tsx:604-606`) | `animation.ts:436` |
| `${of}-${dir}`가 48자 초과 | 폼 `nameTooLong` (`AnimationPanel.tsx:186-189`) | `animation.ts:445` |
| 중단된 에셋 등록이 남음 | — | `animation.ts:426` (모든 요청이 실패) |
| published 요청이 없어 스타일을 못 정함 | 폼이 막힘 (`AnimationPanel.tsx:228, 199`) | — |
| 직접 적은 동작인데 `purpose`가 비어 있음 | 폼 `needsPurpose` (`AnimationPanel.tsx:190`) | `animation.ts:420` |

### 4. 【제안】가장 작은 설계와 위험
- **범위**: 동작 줄마다 「빠진 방향 모두 요청 (n)」 하나. `unrequested.filter(directionReference)`가 2개 이상이고 `frameCount <= 16`일 때만 보인다 (`AssetsTab.tsx:617` 옆). 캐릭터 전체를 한 번에 요청하는 단추는 요청이 한꺼번에 쏟아지므로(동작 6 × 방향 4 = 24건) 사용자에게 먼저 확인한다.
- **값 채우기**: `openDirection`의 결정 부분(`AnimationPanel.tsx:216-228`)을 순수 함수 `directionRequest(character, jobs, motion, dir)`로 빼서 폼과 같이 쓴다. 이 함수가 `styleId`를 정하지 못하거나 `purpose`가 비면 묶음 단추를 내지 않고 기존 방향별 단추만 둔다. 폼에 없는 결정을 새로 만들지 않는다. published의 `hand`를 넘길지는 따로 정한다(지금의 빈틈).
- **보내기**: 새 IPC 없이 `window.wb.animationCreate`를 방향마다 **차례로**(`await` 순서대로) 부른다. 등록 잠금(`animation.ts:424`)과 대기열 순서가 예측 가능해지고, 어디서 실패했는지 알 수 있다. 다 보낸 뒤 `animations.reload()`를 한 번 부르고, 선택 화면은 목록에 머문다.
- **안내**: 결과를 한 줄로 모은다. 예: 「위·왼쪽 위 요청함 · 2건 실행, 1건 대기 · 오른쪽 위 실패: <이유>」. 나중에 실행이 실패한 방향은 이미 방향 요약의 「요청 멈춤」(`AssetsTab.tsx:256-262`)과 할 일 항목으로 보인다.
- **위험 1 (중복)**: main은 같은 `of`·`direction`의 진행 중 요청을 막지 않는다. 두 번 누르기, 목록을 다시 읽기 전 클릭, 폼에서 같은 방향 고르기(폼의 `directions`도 진행 중 요청을 빼지 않음, `AnimationPanel.tsx:152-153`) 모두 중복을 만든다. 등록하면 같은 이름의 다른 요청은 휴지통으로 가지만(`app/src/main/assets/ipc.ts:82-93`, `animation.ts:1442-1452`) 에이전트 실행은 이미 낭비된 뒤다. 단추를 `busy` 동안 끄는 것과 함께, `createAnimation`에 "`parent`가 없고 published·superseded가 아닌 같은 `of`+`direction` 요청이 있으면 거절"하는 검사를 넣는 것을 권한다. 이 검사는 폼 경로도 같이 고친다.
- **위험 2 (일부 실패)**: 앞의 요청은 이미 만들어져 돌고 있을 수 있다. 되돌리지 말고 만든 것과 실패한 것을 나눠 알린다. 등록 복구처럼 모든 요청이 실패할 이유(`animation.ts:426`)라면 첫 실패에서 멈춘다.
- **위험 3 (한꺼번에 도는 비용)**: 방향 요청은 그림 생성 갈래라 3건이 동시에 그림을 생성하고 다른 모델에게 보인다(look). 사용자 메모리의 "작업 흐름 우선" 방침에는 맞지만 토큰이 한꺼번에 든다.
- **시험 시작점**: `app/tests/e2e/animation.spec.ts:1615-1690` (방향 요청 e2e). 시험 범위는 먼저 사용자에게 묻는다(메모리 "Test scope: ask first").

---

## (나) 손으로 고친 동작 되돌리기

### 1. edited 판정, recheck가 바꾸는 파일, 시트 내보내기
- **edited 판정**: `reviewedSource`가 다음을 확인한다 (`app/src/main/assets/animation.ts:593-608`).
  - `result.json`의 `requestSha256`·`pngSha256`가 지금 `request.json`·`sheet.png`와 같아야 한다.
  - `edited = result.asepriteSha256 !== hash(draft.aseprite)` (:607).
  - `output(..., allowEdited=true)`가 지난 검사의 `sheet.png`를 그대로 보여 준다 (`animation.ts:623-673`). 화면에도 "지난 검사에서 확인한 그림과 시간을 보여 주고 있습니다"라고 나온다 (`app/src/renderer/assets/AnimationPanel.tsx:750-753`).
  - `jobState`는 status가 review이고 edited면 `state = 'edited'`, 문구는 "손으로 고친 뒤 아직 검사하지 않음" (`animation.ts:755-770`). `canPublish`는 review일 때만 true (`animation.ts:858`).
  - 같은 비교를 쓰는 곳이 더 있다: `hasUnreviewedSave` (`animation.ts:587-591`). 이 값이 참이면 실행이 거절되고(:718), 다시 요청이 거절되고(:1287), 등록할 때 휴지통으로 보내는 대상에서 빠진다(:1448).
- **변화 감지**: 요청 폴더의 `draft.aseprite`를 감시한다 (`app/src/main/watch.ts:152,161`).
- **「Aseprite로 열기」**: `animationWorkFile` → `launchAseprite` (`app/src/main/assets/ipc.ts:95-100`, `animation.ts:1454-1461`). macOS에서는 `open -a`로 띄우고 손을 뗀다. 앱은 창이 열려 있는지 모른다 (`app/src/main/assets/aseprite.ts:66-77`).
- **recheck** (`app/src/main/assets/ipc.ts:101-131` → `clip.py recheck`)
  - 에셋 단위 잠금 `rechecks`(`ipc.ts:41-43`)를 걸고, 에이전트가 돌거나 대기 중이면 거절한다.
  - `tools/animate/clip_pkg/review.py:380-403`: status가 review인지, 지난 `result.json`이 유효한지, draft가 바뀌었는지 확인한다. verdict는 `'draft'`로 두고 open에 "손으로 고친 그림을 재생해서 확인하세요."를 더한다.
  - `_review_export(previous=...)` (`review.py:406-521`): draft를 **읽기만** 해서 내보낸다(:413-416). 컷 시간이 바뀌었으면 거절한다(:419-421). `sheet.png`와 `result.json`은 같은 폴더의 임시 폴더에서 준비한 뒤 바꿔 끼운다(:497-521). 옛 `sheet.png`·`result.json` 사본(`old-*`)은 임시 폴더와 함께 지워진다.
  - 범위 밖 컷이 바뀌었으면 status를 `review` + `cause: recheck-scope`로 쓴다 (`tools/animate/clip_pkg/cli.py:130-136`).
- **앱의 시트 내보내기(`exportAnimationSheet`)** (`app/src/main/maker/asepriteBridge.ts:130-152`): 쓰는 곳은 `getAnimationScopeBaseline` 하나뿐이다(`animation.ts:1184-1202`, 부분 수정의 `.baseline` 미리보기). 손으로 고친 그림의 미리보기·검사에는 쓰지 않는다. 검사용 내보내기는 clip.py가 맡는다.

### 2. 검사를 통과한(봉인된) 그림이 지금 어디에 남는가
- `result.json`: 봉인된 draft의 sha(`asepriteSha256`)만 있고 바이트는 없다. `sheet.png`: 봉인된 draft를 **내보낸 PNG** 한 장. 레이어(`fx.*`)와 Aseprite 구조가 없다.
- `draft.aseprite`: 사람이 저장하면 그대로 덮인다. **봉인 시점의 사본은 어디에도 없다.**
- 쓸 수 없는 후보
  - `frame-N.png`: 가져오기나 hold 출력이다(`clip_pkg/frame_import.py:177`, `hold.py:173`). 그 뒤의 anim_* 손질과 rigoutline이 빠져 있다.
  - `raw-v*.png`: 생성 원본.
  - `.partrig-anim/history/`: 에이전트가 고치기 **전** 파일만 남는다(`tools/partrig/partrig/anim.py:7, 251-257`). 마지막 손질 결과, 즉 봉인본은 없다.
  - `draft-previous-N.aseprite`: `--restart`가 이어받은 작업본(`clip_pkg/request.py:91-110`).
  - `.baseline/draft.aseprite`: 부분 수정 요청에서 **부모** 작업본(`animation.ts:1140-1151, 1343-1349`).
  - superseded 부모 폴더의 draft: 다시 요청하기 전 그림이고, 등록할 때 휴지통으로 갈 수 있다(`ipc.ts:82-93`).
- `sheet.png`로 다시 만드는 길(PNG → .aseprite)은 레이어를 잃는다. 등록할 때 `draft.aseprite`를 그대로 복사하고 sha를 확인하므로(`animation.ts:1416-1421`) 레이어 손실이 게임 쪽 `.aseprite`로 그대로 간다. 권하지 않는다.
- **결론**: 되돌릴 원본으로 쓸 것이 없다. **봉인할 때 사본을 떠야 한다.** `_review_export`에서 `digest(draft) == before`를 확인한 직후(`review.py:416` 다음, 첫 봉인은 :493-496, recheck는 :511 다음)가 그 자리다. edited를 처음 알아챈 때는 이미 덮인 뒤라 늦다.
  - 【제안·보조】이번 변경 전에 봉인된 요청을 위해, 앱의 `animationOpen`(`ipc.ts:95-100`)에서 Aseprite를 띄우기 전에 `hash(draft) === result.asepriteSha256`이면 사본을 뜬다. 앱 단추를 거치지 않는 편집(Finder 등)은 놓친다.

### 3. recheck 뒤에는 어디로 되돌리는가
- recheck가 끝나면 `result.json`·`sheet.png`가 **손수정본**을 가리키고(verdict `draft`), 상태는 review로 돌아간다. 에이전트 결과의 `sheet.png`·`result.json`은 지워진다(`review.py:497-521`). 다시 요청하면 손수정 draft를 이어받는다(`animation.ts:1332-1341`). 그래서 지금은 에이전트 결과로 돌아갈 길이 요청 삭제뿐이다.
- 【제안】1단계에서 「고치기 전으로」의 목적지는 **마지막 봉인본**, 즉 지금 `result.asepriteSha256`이 가리키는 draft로 둔다.
  - `result.json`·`sheet.png`는 이미 그 그림을 설명하므로 draft만 바꿔 끼우면 바로 review로 돌아간다. 다시 내보내거나 Aseprite를 실행할 필요가 없다.
  - 여러 번 저장해도 검사하기 전이면 한 번에 마지막 봉인본으로 간다.
  - recheck를 여러 번 했으면 마지막 recheck까지만 간다. 되돌리기 단추는 edited일 때만 보인다.
- 【제안·2단계】「에이전트가 만든 그림으로」가 필요하면 첫 `review` 봉인 때 `draft.aseprite`·`sheet.png`·`result.json` 세 개를 함께 보관해 두고, recheck처럼 준비한 뒤 바꿔 끼우는 방식으로 셋을 함께 되돌린다. verdict·open·look·humanCheck도 에이전트의 것으로 돌아온다. 손수정 recheck가 여러 번이어도 목적지는 하나(에이전트 결과)로 둔다. 단계마다 되돌리는 스택은 만들지 않는다.

### 4. 【제안】가장 작은 설계와 위험
- **사본**: `_review_export`에서 봉인할 때 `.sealed/<sha>.aseprite`로 `copy_atomic`하고 sha를 확인한다(내용 주소라 여러 번 봉인돼도 겹치지 않는다). 보조로 위의 `animationOpen` 사본.
- **IPC `animationRevert`** (`ipc.ts` `animationRecheck` 옆)
  1. recheck와 같은 `rechecks` 잠금과 `busy(agents)` 검사를 건다.
  2. `getAnimation`의 상태가 `edited`이고 stale이 아닐 때만 진행한다.
  3. `.sealed/<result.asepriteSha256>.aseprite`의 sha를 확인한다.
  4. 지금의 손수정 draft를 `.sealed/undone-<시각>.aseprite`로 옮겨 남긴다. 되돌리기를 다시 되돌릴 수 있게 하고, 확인 질문을 생략하기 위해서다.
  5. 폴더 안 임시 파일 → rename으로 `draft.aseprite`를 바꾼다.
  6. status.json이 `recheck-scope`면 review와 결과 문구로 다시 쓴다.
- **화면**: `AnimationView`에 `revertable`(사본 있음)을 추가한다. edited일 때 head의 「고친 그림 다시 검사」(`AnimationPanel.tsx:730-731`) 옆에 보조 단추 「고치기 전으로」를 둔다. 사본이 없는 옛 요청에는 단추를 내지 않는다.
- **위험 1 (Aseprite 창이 열린 채 되돌리기)**: 앱은 창이 열려 있는지 모르고(`aseprite.ts:66-77`), Aseprite는 바뀐 파일을 다시 읽지 않는다. 열린 창에서 다시 저장하면 되돌린 파일을 덮고 edited로 돌아간다. sha로 감지하므로 깨지지는 않지만 헷갈린다. 되돌린 뒤 "Aseprite에 열어 둔 창은 저장하지 말고 닫으세요"를 알리고, 다시 고치려면 「Aseprite로 열기」로 새로 연다.
- **위험 2 (status 찌꺼기)**: `recheck-scope` status가 남으면 실행이 거절되고(`animation.ts:720`) 다시 요청이 범위 충돌 흐름을 탄다(`animation.ts:1296`). 되돌릴 때 함께 정리해야 한다.
- **위험 3 (경쟁)**: recheck 도중, 에이전트 실행이나 대기 중, 등록 도중. recheck와 같은 잠금으로 막는다(`ipc.ts:41-43, 80, 109-112, 136`). 에이전트는 요청 폴더 전체에 쓸 수 있으므로(`animation.ts:706`) 사본도 sha를 확인하고 나서 쓴다.
- **위험 4 (표시·지난 검사)**: 1단계는 `sheet.png`·`result.json`을 건드리지 않아 저장된 표시(markup)의 `sheetSha256`이 그대로 맞는다. 2단계(에이전트 결과로)는 시트가 바뀌므로 손수정 뒤 저장한 표시가 "결과가 바뀌었다"로 막힌다(`animation.ts:154, 1233, 1318`).
- **시험 시작점**
  - python: `tools/animate/test_clip.py:345` (recheck 봉인) → 봉인 때 사본 생성.
  - unit: `app/tests/unit/animation.test.ts:568` (edited fixture) → 되돌린 뒤 review, `canPublish`.
  - e2e: `app/tests/e2e/animation.spec.ts:282-308` (다시 검사 흐름) → 「고치기 전으로」.
  - 시험 범위는 먼저 사용자에게 묻는다.
