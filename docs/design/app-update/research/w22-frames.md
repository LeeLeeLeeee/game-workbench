# W22 조사: 실행 중 무대에 만든 프레임 늘어놓기

읽는 사람: game-workbench 앱과 `tools/animate`를 아는 개발자. 경로는 저장소 기준이고, `[제안]`이 붙지 않은 문장은 코드에서 확인한 사실입니다.

이 글에서 쓰는 말 셋:
- **부분 수정 요청**: `request.json`에 `targetFrames`가 있는 다시 요청입니다. 고른 컷만 고치고 나머지는 이전 작업본 그대로 둡니다. `targetFrames`가 없으면 **전체 요청**입니다.
- **작업본**: 요청 폴더의 `draft.aseprite`입니다. `review`가 이것을 내보내 `sheet.png`를 만듭니다.
- **draw 갈래**: 부위 리그 없이 그림 AI로 시트를 받아 `import`로 가져오는 길입니다. 다른 갈래는 `hold`(등록 원본 옮기기)와 `rig`(부위 리그로 짓기)입니다(`RUNBOOK.md:59-62`).

## 0. 먼저 바로잡을 점

Wave 21 메모(`docs/design/app-update/plan-wave21.md:169`, `reviews/W21-4-plan-agy.md:21`)의 "import는 frame-1..N.png"는 틀렸습니다. 전체 `import`도 요청 폴더 바로 아래에 `frame-0..N-1.png`(0부터)를 씁니다(`tools/animate/clip_pkg/frame_import.py:175-179`). 1부터 번호를 매기는 것은 `import --only … --out <폴더>`가 만드는 후보뿐입니다. 후보는 고칠 컷만 새로 가져와 아직 작업본에 넣지 않은 그림이고, 그 하위 폴더에 들어갑니다(`frame_import.py:166-174`). 그래서 전체 요청에서는 `import`, `hold`, `rigbuild`가 모두 같은 이름 `frame-0..N-1.png`을 씁니다.

## 1. 요청 폴더에 생기는 그림 파일

아래에서 "폴더"는 `<game>/art/make/.animations/<hash>/<id>/`입니다. 루트는 이 폴더 바로 아래를 뜻합니다.

| 명령 | 쓰는 그림과 순서 | 근거 |
|---|---|---|
| `clip.py import` (전체) | 루트 `frame-0..N-1.png`를 한 장씩 `Image.save`로 바로 씀 → `status.json` → `draft.aseprite`(임시 파일 뒤 교체) → `import.json` → `status.json`. 생성 원본 시트는 `.frame-sources/<sha>.png`로 복사됨 | `frame_import.py:175-184`, `scope.py:124-132`, `tools/make/aseprite_io.py:90-99, 145-161` |
| `import --only 3 6 --out X` | `X/frame-3.png`, `X/frame-6.png`(1부터, 루트 이름으로는 `frame-2`, `frame-5`인 컷) → `X/import.json`. draft는 그대로 | `frame_import.py:166-174`. RUNBOOK이 쓰는 이름은 `fix-v2`(`RUNBOOK.md:93, 201`)와 시험 가져오기 `probe`(`RUNBOOK.md:208`) |
| `clip.py patch-frames X` | 임시 폴더에서 후보 draft를 만들어 `draft.aseprite`를 원자 교체 → `import.json` → `status.json`. 루트 PNG는 바뀌지 않음 | `scope.py:135-192, 195-210` |
| `clip.py hold` (전체) | 루트 `frame-0..N-1.png` 바로 씀 → `import.json` → `status.json` → draft → `status.json` | `hold.py:170-182` |
| `hold` (부분) | 폴더 안 임시 폴더 `tmp…/frame-n.png`, `before-n.png` → draft에 적용 → 임시 폴더 삭제 | `hold.py:146-166` |
| `clip.py rigbuild` (전체) | 기존 draft 삭제 → partrig 미리보기 `parts-rig/<char>/build/preview/frames/<tag>-<n>.png`(1부터) → 루트 `frame-0..N-1.png`(`write_bytes`로 바로 씀) → 리그 검사(`rig-check/`, 제한 600초) → `plan-poses.png` → `status.json` → draft → `import.json` → `status.json` | `rig_ops.py:218-219, 221, 237-244, 253-257, 281-290`, `tools/partrig/partrig/tools.py:680-686`, `rig_ops.py:58` |
| `rigbuild` (부분) | 프레임을 요청 폴더 안 임시 폴더에 쓰고 draft에 적용. 루트 PNG 없음. 코드의 `root`는 그 임시 폴더 안의 `parts-rig`라서 `build_dir = root.parent`가 임시 폴더입니다 | `rig_ops.py:185-189, 237, 262-279` |
| partrig `anim_*` | `draft.aseprite`만 `os.replace`로 교체. 그 밖에는 `.partrig-anim/history/*.aseprite`, `.partrig-anim/render/{read,render,compare}.png`(번호와 기준 그림이 붙은 확대 시트), `.partrig-anim/log.jsonl` | `tools/partrig/partrig/anim.py:236-270`(교체는 261행), `141-151`, `177-212`, `272-280`. `anim_undo`도 draft만 바꿈(`anim.py:332-364`) |
| `clip.py look frames` | `look/frames-n/strip.png`, `onion.png`(잘라서 확대하고 번호를 쓴 그림) | `review.py:55-89, 170-213` |
| `clip.py review` | `sheet.png`, `result.json`, `status.json`(review) | `review.py:494-496` |
| 앱의 다시 요청 | 새 폴더에 이전 `draft.aseprite`를 복사하고 그 sha를 `previous.json`에 적음. 루트 `frame-*.png`는 복사하지 않음 | `app/src/main/assets/animation.ts:1338-1343`, `inheritWork` `animation.ts:1074-1137` |

**PNG 없이 `draft.aseprite`만 바뀌는 경로가 있습니다.**

- `anim_*` 손질 전부. 작은 수정 요청은 이것만 씁니다(`RUNBOOK.md:84`).
- 부분 수정 요청의 `hold`, `rigbuild`, `patch-frames`. 부분 수정 요청에서는 루트 PNG가 아예 생기지 않고, draw 갈래에서만 후보 폴더(`fix-v2/`)가 생깁니다.
- 전체 다시 요청에서 이어받은 작업본을 손질만 하는 경우. draft는 폴더를 만들 때부터 있습니다.
- 전체 `import` 뒤 `anim_*`로 손질하면 루트 PNG는 손질 전 그림으로 남아 draft와 달라집니다.

프레임은 한 장씩 늘지 않습니다. `import`, `hold`, `rigbuild`는 N장을 1초 안에 한꺼번에 씁니다. 그래서 화면에 "8컷 중 5컷"처럼 만든 장 수를 세어 보여도 거의 늘 0 아니면 8이고, 실제 진행은 "작업본이 생겼는지"와 "손질을 몇 번 했는지"로 드러납니다.

## 2. 앱이 요청 폴더 변화를 아는 방법

- `app/src/main/watch.ts`는 게임마다 chokidar 감시기 하나로 `art/make` 전체를 봅니다(`watch.ts:56-66, 202`). `art/make` 안에서는 `.json` 파일, `.animations/<hash>/<id>/draft.aseprite`, `04-touch/base.aseprite`만 알립니다(`watch.ts:156-165`). PNG는 무시합니다. `.aseprite-bridge`, `.markup`, `.room-doodle`는 폴더째 뺍니다(`watch.ts:166-169`). 감시기는 변화를 200ms 모았다가 `{gameId, scope: 'maker'}` 이벤트 하나로 보냅니다(`watch.ts:15, 82-93`).
- 그래서 frame PNG를 써도 이벤트가 나지 않습니다. 대신 각 경로는 PNG를 다 쓴 뒤 JSON이나 draft를 써서 이벤트를 냅니다: `import`는 `status.json`(`frame_import.py:180`), `hold`는 `import.json`(`hold.py:175`), `rigbuild`는 `rig-check/check.json`(`rig_ops.py:242-244`), `anim_*`는 draft 교체.
- 같은 게임의 다른 에셋이나 다른 요청이 JSON을 써도 같은 'maker' 이벤트가 납니다. 부분 `rigbuild`는 `parts-rig`를 폴더 안 임시 폴더로 통째 복사하므로(`rig_ops.py:185-189`) JSON 이벤트가 몰립니다. 이벤트마다 렌더러가 목록을 다시 읽으므로, 다시 읽을 때마다 무거운 일을 하면 안 됩니다.
- 렌더러의 `useAnimationJobs`(`app/src/renderer/assets/AnimationPanel.tsx:33-56`)는 'maker', 'assets', 'settings' 이벤트마다(41-44행) 그리고 에이전트 실행 상태가 바뀔 때(47-55행) `animationList`를 다시 부릅니다. 정해진 주기로 다시 읽지는 않습니다. `RECHECK_MS = 5_000`(`AnimationPanel.tsx:431`)은 실행 상태(`agentRunGet`)만 다시 읽습니다(`ui/useAgentRun.ts:17-50`). 할 일 화면은 `animationGet`을 'maker', 'assets' 이벤트에 묶어 다시 읽습니다(`todo/TodoTab.tsx:484-492`, `wb/useWorkbenchQuery.ts:54`).
- 메인의 `listAnimations`(`ipc.ts:50`, `animation.ts:869-882`)는 그 에셋의 요청을 모두 동기로 다시 만들고, 요청마다 `reference.png`를 base64로 읽습니다(`animation.ts:832-833`). `sheet`는 status가 review일 때만 채워집니다(`animation.ts:755-772`). 실행 중 무대는 실행 중이고, 기준 그림이나 팔레트가 바뀌어 멈춘 요청(`job.stale`)이 아니고, `job.sheet`가 없을 때만 나옵니다(`AnimationPanel.tsx:711, 851-853`). 메인의 `running`은 앱이 띄운 실행이 running이거나, status가 working이면서 20분 안에 갱신됐을 때 참입니다(`animation.ts:835`).

## 3. 가장 작은 설계 [제안]

### 3-1. 메인에서 프레임을 고르는 규칙

1. **`draft.aseprite`가 있으면 그것을 내보낸 시트를 씁니다.** 모든 경로(`import`, `hold`, `rigbuild`, `patch-frames`, `anim_*`, 부분 수정)가 결국 이 파일로 끝나고, 감시기도 이미 이 파일의 변화를 알립니다. 부분 수정 요청이면 원래 컷과 고친 컷이 draft 안에 이미 섞여 있으므로 따로 섞을 필요가 없습니다.
   - 내보내기는 `getAnimationScopeBaseline`(`animation.ts:1184-1202`)과 같게 합니다. 바이트를 읽어 sha256을 구하고, 임시 폴더에 써서 `exportAnimationSheet`(`maker/asepriteBridge.ts:129-155`)로 내보낸 뒤, 크기가 `frameWidth*frameCount × frameHeight`인지 확인합니다.
   - 요청마다 draft sha256별로 결과를 캐시하고, 한 요청의 내보내기는 한 번에 하나만 돌립니다.
   - draft sha가 `previous.json`의 `asepriteSha256`과 같으면 "이전 결과 그대로"라고 표시합니다. 다시 요청 직후가 이 경우입니다.
2. **draft가 없으면 루트 `frame-0..N-1.png`만 봅니다**(N = `spec.frameCount`). PNG가 끝까지 읽히고 크기가 정확히 `frameWidth × frameHeight`인 칸만 채웁니다. 메인이 빈칸을 투명으로 두고 가로 시트 하나로 이어 붙여 `SpriteSheet`로 돌려줍니다(pngjs `bitblt`, `animation.ts:661-664`와 같은 방식). `rigbuild` 검사가 도는 몇 분 동안(draft 없음)과 `import`가 draft를 만들기 직전이 여기에 해당합니다.
3. **그 밖의 그림은 쓰지 않습니다.** 하위 폴더의 `frame-n.png`(`probe`는 시험, `fix-v2`는 아직 넣지 않은 후보), `plan-poses.png`, `.frame-sources/*.png`, `raw-vN.png`, `sheet.png`, `.partrig-anim/render/*`, `look/*`, `rig-check/*`, `parts-rig/**`, `tmp*/`가 여기에 듭니다. 1절 표에 없던 것도 있습니다: `pose/pose-n.png`은 `clip.py pose`가 그리는 자세 안내(`rig_ops.py:439-488`), `guide.png`은 `clip.py guide`가 그리는 생성용 틀 그림(`frame_import.py:193-217`), `draft-previous-N.aseprite`은 `--restart`가 옮겨 둔 이전 작업본(`request.py:92-110`)입니다. 아직 넣지 않은 후보를 보여 주는 일은 넘깁니다. 에이전트가 `patch-frames`로 넣으면 1번 규칙으로 보입니다.

### 3-2. 전달

- `AnimationView`에 `liveStamp?: string`을 더합니다. `AnimationView.state`(`status.json`의 state에서 옴)가 requested나 working이고 `sheet`가 없을 때만 채우며, 값은 `draft.aseprite`와 `frame-0..N-1.png`의 stat(ino, size, mtime)을 이은 문자열입니다. `listAnimations`에는 stat만 넣고 그림 읽기나 Aseprite 실행은 넣지 않습니다.
- 새 IPC `animationLiveFrames(gameId, asset, id)`를 async로 둡니다. 돌려줄 값: `{ sheet: SpriteSheet | null; filled: boolean[]; from: 'draft' | 'frames' | null; inherited: boolean; edits: number }`. `edits`는 `.partrig-anim/log.jsonl`의 편집 수이고, `request.py:412-428`의 `metrics`와 같은 방식으로 셉니다. 채널 이름은 `shared/ipc.ts:39-44`, `preload/index.ts:52-57`, `shared/contracts/api.ts:91-99`, `main/assets/ipc.ts:54` 옆에 더합니다.
- `AnimationWorkingStage`는 `[gameId, asset, id, job.liveStamp]`가 바뀔 때만 이 IPC를 부릅니다. 결과는 요청 키와 함께 저장해서 다른 요청의 늦은 응답을 버립니다(`ClipReference`의 방식, `AnimationPanel.tsx:905-919`).
- 그림 data URL을 `AnimationView`에 직접 넣지는 않습니다. Aseprite 내보내기가 비동기이고, `listAnimations`는 이벤트마다 모든 요청에 대해 동기로 돌기 때문입니다.

### 3-3. 무대 표시 (화면이 움직이지 않게)

- 실행 중 무대가 처음 그려질 때부터 N칸을 모두 둡니다. 칸 크기는 spec의 `frameWidth`, `frameHeight`, `frameCount`와 무대 크기로만 정하므로 그림이 도착해도 바뀌지 않습니다. `FrameCanvas`는 bitmap이 없어도 같은 크기의 빈 캔버스를 그립니다(`assets/sprite.tsx:111-126`). 그림이 오기 전에는 spec으로 만든 `SpriteSheet` 모양만 넘기면 됩니다.
- `.animation-stage`는 줄바꿈과 가운데 정렬을 씁니다(`assets/animation.css:1`). 그래서 칸을 나중에 더하면 기준 그림이 밀립니다. 칸을 처음부터 다 두는 이유가 이것입니다.
- 기준 그림은 지금 자리에 두고, 같은 배율로 프레임 띠를 옆에 놓습니다. 배율은 `stageScale`(`AnimationPanel.tsx:1003-1009`)처럼 순수 함수로 계산합니다. 이 함수가 한 줄과 두 줄 배치의 배율을 모두 구해 더 큰 쪽을 고르면, 16컷처럼 긴 띠는 저절로 두 줄이 됩니다.
- 칸 아래에는 글자를 씁니다: "3", 부분 수정 요청의 대상 컷은 "3 · 수정 대상", 빈칸은 "3 · 아직". 대상 컷 번호는 렌더러가 이미 가진 `job.spec.targetFrames`에서 읽습니다. 상태는 테두리나 색 대신 글자로 알립니다.
- 상태 글은 한 줄로 고정하고 넘치면 말줄임합니다. 예: "아직 만든 프레임이 없습니다", "가져온 프레임 8컷 · 작업본 만드는 중", "작업본 8컷 · 손질 3번", "이어받은 작업본 · 아직 바뀐 컷 없음". 2번 규칙(PNG)에서 일부만 읽힌 순간에는 "가져온 프레임 5/8컷"처럼 셉니다. 1번 규칙(draft)에서는 장 수를 세지 않습니다.
- 지금 안내 「에이전트가 동작을 만드는 중입니다. 다른 에셋을 작업해도 됩니다.」는 그대로 둡니다. e2e가 이 글을 확인합니다.

## 4. 위험

- **반쯤 쓰인 PNG.** `import`, `hold`, `rigbuild`는 frame PNG를 임시 파일 없이 바로 씁니다(`frame_import.py:178`, `hold.py:173`, `rig_ops.py:240`). PNG 쓰기 자체는 이벤트를 내지 않지만, 쓰는 도중에 다른 이벤트가 다시 읽기를 일으킬 수 있습니다. `rigbuild`의 draft 삭제(`rig_ops.py:219`)나 다른 에셋의 JSON 쓰기가 그런 예입니다. [제안] PNG를 읽다 실패하거나 크기가 다르면 그 칸을 "아직"으로 둡니다. PNG를 다 쓴 뒤에는 항상 JSON이나 draft 이벤트가 오므로(2절) 그때 다시 읽힙니다. `draft.aseprite`는 쓰는 쪽이 모두 원자 교체를 씁니다(`anim.py:261`, `aseprite_io.py:90-99`, `scope.py:182`). 그래도 바이트를 먼저 복사한 뒤 내보냅니다.
- **크기가 다른 그림을 프레임으로 보이는 일.** `raw-vN.png`와 `guide.png`는 1536×1024 같은 큰 시트라 크기 검사에서 걸러집니다(예: `examples/sprite-lab/art/make/.animations/e32679234a6120dd/94ac6a0b-1960-4060-b7bf-fe921c7a358a/`). `pose/pose-n.png`와 `probe/frame-n.png`는 프레임과 크기가 같아서 크기 검사를 통과합니다. `plan-poses.png`와 리그 갈래의 `.frame-sources/*.png`는 시트와 크기가 같아서(`rig_ops.py:100-104`), "시트 크기 PNG를 찾는다"는 식의 대체 규칙을 더하면 계획 자세를 만든 프레임으로 보이게 됩니다. 그래서 크기 검사에 더해 이름 허용 목록(`draft.aseprite`와 루트 `frame-0..N-1.png`)이 필요합니다. 에이전트는 요청 폴더 어디에나 쓸 수 있습니다(`animation.ts:706` `edit: [dir]`). 옛 요청 폴더에는 에이전트가 만든 `fixed-0.png`, `frames-import/`, `aseprite-export/`도 있습니다.
- **다른 요청 폴더와 섞이는 일.** [제안] 폴더는 `directory()`로만 찾고(uuid 검사와 게임 안 확인, `animation.ts:55-63`), 파일은 `resolveInside`나 `assetFile`로 심볼릭 링크를 거릅니다. 다시 요청한 폴더는 처음부터 이전 요청의 draft를 가지므로(`animation.ts:1340`), `previous.json`의 sha와 비교해 "이전 결과 그대로"라고 씁니다. 그러지 않으면 새로 만든 프레임처럼 보입니다.
- **실패한 `rigbuild`의 그림.** frame PNG를 쓴 뒤 오류가 나면(계획 파일이 바뀜, `rig_ops.py:258-259`) draft 없이 PNG만 남습니다. `clip.py`는 `rigbuild` 실패를 failed로 기록하지 않으므로(`cli.py:149`) status는 working으로 남고, 이 그림이 만든 프레임으로 보입니다. 다음 `rigbuild`가 덮으니 받아들일 만합니다.
- **성능.** `listAnimations`는 'maker' 이벤트마다 그 에셋의 요청을 모두 동기로 다시 만드므로 여기에는 stat만 넣습니다. [제안] Aseprite 내보내기는 draft가 바뀌었을 때만(sha 캐시), 요청마다 하나씩, 실행 중 무대가 열려 있을 때만 돌립니다. `anim_*` 편집 한 번이 이미 Aseprite를 세 번 돌리므로(편집 전 내보내기, 편집, 편집 뒤 내보내기, `anim.py:236-270`) 한 번 더 돌리는 부담은 크지 않습니다. 내보내기 쪽에는 120초 제한과 macOS 멈춤 대비가 이미 있습니다(`asepriteBridge.ts:118-155`).

## 5. 시험에서 고칠 곳

- `app/tests/unit/animation.test.ts`
  - 510-523행 시험("decides an old working request…") 옆: working 요청의 `liveStamp`가 draft나 frame PNG를 쓰면 바뀌고, review(sheet 있음)와 published에서는 비는지 확인.
  - 새 시험 (프레임 고르기): 루트 `frame-0..N-1.png`만 쓰는지, 크기가 틀린 PNG, 잘린 PNG, `probe/frame-1.png`, `pose/pose-1.png`, `plan-poses.png`, `raw-v1.png`를 거르는지, draft가 있으면 draft를 먼저 쓰는지, `previous.json` sha와 같으면 `inherited`인지. 이 파일의 `draft.aseprite`는 가짜 글자(43행 등)라 `exportAnimationSheet`를 `vi.mock`해야 합니다. 지금은 config만 mock합니다(21행).
  - 다시 요청 시험(413-422행, 437-460행): 새 폴더가 루트 `frame-*.png`를 물려받지 않음을 한 줄 더 확인.
- `app/tests/unit/animation-stage-scale.test.ts`: 새 띠 배율 함수를 8컷과 16컷, 무대 폭 1100과 1440으로 시험.
- `app/tests/unit/watch.test.ts`: `.animations/<k>/<id>/frame-0.png` 쓰기는 이벤트가 없고, 같은 폴더 `draft.aseprite` 쓰기는 'maker' 이벤트 하나를 내는지. 198-207행 "ignores its pictures" 시험과 같은 꼴입니다. 지금은 draft.aseprite 이벤트를 확인하는 시험이 없습니다.
- `app/tests/e2e/animation.spec.ts`
  - 161-178행(실행 중 무대 확인): 빈칸 N개("1 · 아직")와 상태 글 "아직 만든 프레임이 없습니다"를 확인합니다.
  - 207-209행 `clip.py import`: import 뒤 8칸이 채워지고 "작업본 8컷"이 뜨는지, 기준 그림의 boundingBox가 import 전후로 같은지 확인합니다. import가 `status.json`을 working으로 쓰므로 메인이 이 요청을 실행 중으로 봅니다(`animation.ts:835`). 그래서 running 이벤트를 다시 보내지 않아도 실행 중 무대가 남습니다. import 전 빈칸 상태를 보려면 166-172행처럼 running 이벤트를 보냅니다.
  - 246-258행 폭 검사(1100, 1440)를 실행 중 무대에도 적용해 `.animation-stage`가 가로로 넘치지 않는지 봅니다.
  - 421행 시험의 부분 수정 요청(789-790행 `import --only 3 6 --out fix`, `patch-frames`): 적용 전에는 "이어받은 작업본 · 아직 바뀐 컷 없음"과 "3 · 수정 대상", 적용 뒤에는 바뀐 작업본이 보이는지 확인합니다.
