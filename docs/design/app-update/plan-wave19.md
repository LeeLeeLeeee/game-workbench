# Wave 19 계획: 안내서 피드백 반영

2026-12-03 · 리드·계획 claude-b. 사용자가 안내서(`~/Sync/game-workbench-guide`)를 읽고 적은 수정 요청을 반영합니다. 무엇을 할지는 `guide-feedback/decisions.md`(사용자와 정한 12묶음)가 정하고, 화면 위치와 원인은 같은 폴더의 보고서 `A-screens-agent.md`, `B-connect-combat.md`, `C-assets-anim.md`에 파일:줄로 있습니다. 이 계획과 결정 기록이 다르면 결정 기록을 따르고 리드에게 알립니다.

## 팀과 흐름 (사용자 지정)

| 역할 | 담당 |
| --- | --- |
| 계획 | claude-b(리드): 이 문서와 19-2·19-3 설계 노트 |
| 계획 검증 | agy(gemini-4-neon-high): 구현 전에 계획과 설계 노트를 검토 |
| 구현 | codex-a, codex-b(gpt-6.2-sol, high) |
| 최종 리뷰 | claude-a: 묶음을 main에 합치기 전 |

흐름은 묶음마다 계획 → agy 검증(`reviews/W19-<묶음>-agy.md`) → 구현 → claude-a 최종 리뷰 → 리드 실제 앱 확인 → main 순서입니다. 시험은 묶음에 걸린 것만 돌리고, 세 묶음이 끝난 뒤 리드가 `npm run test:all`을 한 번 돌립니다(사용자 결정).

| 묶음 | 내용 | 설계 노트 |
| --- | --- | --- |
| 19-1 | 화면 다듬기: 바로 고칠 것, 사이드바, 손질 그림, 스크롤 막대, 바닥 안내, 동작 직접 적기·바로가기 | 없음(이 문서) |
| 19-2 | 게임 연결 재구성, 행동과 스킬 대응표, 자유 실험 데이터, 피격·쓰러짐 동작 저장, 사람이 볼 것, agy | `notes/W19-2-design.md`(작성 중) |
| 19-3 | 무기와 아이템(자세 세트, 손 위치, 장비 칸, 수치), 캐릭터 방향 세트 | `notes/W19-3-design.md`(작성 중) |

안내서 3장과 13장의 오류(로직 검사는 01 검사 애드온만 있으면 됨)는 19-2에서 연결 화면이 바뀌므로, 세 묶음이 끝난 뒤 안내서를 다시 만들 때 함께 고칩니다.

## 19-1 화면 다듬기

agy 검증(`reviews/W19-1-agy.md`: 틀린 곳 6, 빠진 것 10, 겹침 6, 제안 7)을 반영한 판입니다. 리드가 코드에서 다시 확인한 것: 여러 칸을 고친 손질 항목은 PNG가 아니라 `patches.json` 안의 base64 비트마스크입니다(`tools/make/touch.py:73-76`). 실험 목록은 `attempts`에 적힌 모든 시도 폴더를 확인합니다(`main/gym/experiments.ts:58-65`). `dropdown.css:50`에 `scrollbar-width: thin`이 있고, `GROUP_WORDS`(`TodoTab.tsx:72`)의 낱말은 칩 이름과 다릅니다.

### E1 직접 실행하기 (19-1a) · 바로 고칠 것 2, A 보고서 3절

- 「직접 실행하기」를 펼치면 A(작업 지시 복사) 한 줄만 보입니다. B(터미널 명령), ↳(실행 후 돌아오기), 지시문 원문은 그 안의 「상세 보기」를 펼쳐야 보입니다.
- 「상세 보기」 안의 줄은 한 칸으로 쌓습니다(`.handoff-grid` 3열 → 1열). 360px 패널에서 깨지지 않아야 합니다.
- 자동 실행이 꺼져 카드 본문에 「작업 지시 복사」(`Progress.tsx:1043-1046`)가 이미 보이면 「직접 실행하기」 안의 A 줄은 숨깁니다. 같은 단추가 두 번 나오지 않습니다.
- `commands.prompt`가 없는 화면에서는 A 자리에 터미널 명령 복사 단추(Codex, Claude)를 두고, 「상세 보기」에는 ↳만 남습니다.
- 실행 중인 팀이 없으면 「팀원 선택 / 팀원에게 보내기」 줄(`TeamHandoff.tsx`)을 숨깁니다.
- 지시문 원문의 180px 스크롤 상자는 없앱니다.

### E2 에이전트 실행 카드 (19-1a) · A 보고서 2절

- `AgentDestination.tsx:10-24`의 문장을 라벨 줄로 바꿉니다: `자동 실행 켜짐`/`자동 실행 꺼짐`, 에이전트, 계정, 모델, 깊이, 「바꾸기」. 직접 고른 에이전트가 기본과 다르면 그 에이전트의 라벨을 씁니다.
- 에이전트 이름이 두 번 나오지 않게 합니다. 에이전트 고르기 `<select>`(`AgentHandoff.tsx:162-164`)가 있는 카드에서는 라벨 줄의 에이전트 이름 자리에 그 `<select>`를 둡니다.
- 설정 › 에이전트 탭의 체크박스 밑 설명은 문장으로 둡니다.

### E3 사이드바 상태 칩 (19-1a) · 결정 7

줄마다 글자를 든 채운 색 칩 하나를 둡니다. 칩 낱말은 아래 표를 위에서부터 보고 처음 맞는 줄로 정합니다. 이 표는 함수 하나로 만들고 `item.short`를 칩에 쓰지 않습니다(`item.short`에는 실험의 `결과 1`, `실행 전` 같은 값도 들어 있음, `experimentTarget.ts:23-35`).

| 칩 | 기준 |
| --- | --- |
| 막힘 | `blockedReason`이 있음 |
| 대기 | `queued`가 있음 |
| 내 차례 | group `review` |
| 작업 중 | group `running` |
| 실행 기다림 | group `idle` |
| 멈춤 | group `stopped`(막힘이 아닌 것) |
| 알림 | group `notice` |

- 색은 `styles.css` 토큰으로 둡니다. 막힘과 멈춤은 같은 색이고 나머지는 서로 다른 색입니다. 검은 바탕 위 글자 대비 4.5:1 이상, 채운 칩만 씁니다(테두리, 줄무늬, 빛 번짐 금지).
- 묶음의 칩은 안쪽 줄의 칩이 모두 같으면 그 칩을 쓰고, 다르면 회색 「여러 상태」를 씁니다.
- 줄 글은 지금처럼 `short`나 `task`를 씁니다. 줄 글이 칩과 같은 낱말로 시작하면(예: `막힘 · 이유`) 그 낱말을 빼서 되풀이하지 않습니다.
- 묶음 제목(`GROUP_WORDS`)은 그대로 둡니다.
- 규칙 문서: `styles.css` 1-2줄의 "무채색" 주석과 `docs/design/combat-tools/design.md:129`("상태는 글자로")에 "사이드바 상태 칩은 글자를 든 색 칩(2026-12-03)"을 예외로 적습니다. 옛 기획 문서(`docs/design/gym-workbench/*`)는 고치지 않습니다.

### E4 사이드바 삭제 (19-1a) · 결정 7

- 목록 줄의 「⋯」 메뉴로 지웁니다. 마우스를 올리거나 키보드 포커스가 오면 보이고, 우클릭도 같은 메뉴를 엽니다. 지운 뒤 포커스는 다음 줄로 갑니다.
- 확인 창은 에셋 삭제의 모달 하나를 세 대상이 같이 씁니다.
- 에셋: 기존 삭제 대화창과 main의 거절 규칙(`main/maker/ipc.ts` `deleteRefusal`, 작업 중이거나 대기 중이면 거절)을 그대로 씁니다. `useMakerActions`(`MakerActions.tsx:21`)는 `MakerView`를 받으므로, 선택하지 않은 줄에서도 쓸 수 있게 `gameId`, `char`, 보이는 이름만으로 삭제 대화창을 띄우는 부분을 떼어 냅니다.
- 애니메이션 요청: 기존 `animationDelete`를 씁니다. 같은 캐릭터의 요청이 묶인 머리 줄(`todo-bundle-head`)에는 「⋯」를 두지 않고, 펼친 요청 줄에만 둡니다.
- 실험 시도(새로 만듦): 할 일에 보이는 줄은 그 실험의 최신 시도입니다(`experimentTarget.ts:8-15`).
  - 에이전트가 그 시도를 돌리는 중이거나 기다리는 중이면(`agents.waiting`의 `starting`, `queued`) 거절합니다. 기준은 에셋 삭제와 같습니다.
  - 시도가 둘 이상이면 `experiment.json`의 `attempts`에서 그 시도를 빼고, `adopted`가 그 시도면 비운 뒤, 시도 폴더를 휴지통으로 옮깁니다. 이전 시도가 할 일에 표시될 상태(review, working, waiting, failed, invalid)면 확인 창에 "이전 시도(결과 N)가 목록에 다시 나타납니다"를 적고, 그 밖에는 "이전 시도(결과 N)로 돌아갑니다. 할 일 목록에는 나오지 않습니다."를 적습니다. 최신 시도는 다른 시도의 `base`가 될 수 없으므로 `base`는 따로 다루지 않습니다.
  - 시도가 하나뿐이거나 `experiment.json`을 읽을 수 없는 줄(`attempt: ''`)이면 실험 폴더째 휴지통으로 옮깁니다.
- 알림(`notice`) 줄에는 「⋯」를 두지 않습니다.
- 새 IPC는 `shared/contracts/api.ts`, `shared/ipc.ts`, `preload/index.ts`, `main/gym/ipc.ts`에 함께 넣습니다.
- `AnimationPanel.tsx:339`의 "할 일에서는 지우지 않음" 주석은 19-1b가 고칩니다(같은 파일을 19-1b가 크게 고치므로).

### E5 손질 확인을 그림으로 (19-1a) · 결정 8, 바로 고칠 것 3

- 데이터: main의 `touchReview`(`usecases.ts:937-969`)가 고친 칸을 이유별 좌표로 넘깁니다. `patches.json`의 한 칸 항목 `{x, y}`와 여러 칸 항목(`region: [x, y, w, h]`와 base64 `mask`)을 모두 같은 좌표 목록으로 풉니다. `mask`는 `np.packbits` 기본값이라 바이트의 앞 비트부터 읽고, 앞의 `w × h`개만 씁니다(`touch.py:73-76`과 같게). 같은 칸은 한 번만 넣습니다. 화면에는 가로로 이어진 칸을 묶은 `Rect[]`로 넘겨도 됩니다.
- 판에 남기는 것: 한 줄 요약, 「고친 칸 보기」, 꼭 남길 디테일 체크. 한 줄 요약은 "이유 앞 낱말 N칸"을 쉼표로 잇습니다(예: "고리 10칸, 갓 20칸"). 이유 앞 낱말은 첫 `:` 앞이고, `:`가 없으면 이유 전체를 12자까지 씁니다(넘으면 `…`).
- 「고친 칸 보기」를 켜면 분할 비교의 오른쪽(손질한 픽셀 그림)에 고친 칸을 분홍 `rgba(255, 0, 170, 0.82)`로 칠합니다. 앱의 다른 분홍 표시와 같은 색입니다(`main/assets/markup.ts:225` `highlightColor`). 요약의 이유를 누르면 그 이유의 칸만 칠합니다. 켜 있는 동안 자동 검사 경고 사각형(`.mk-split-marks`)은 숨깁니다. 단추 옆에 「보는 중: 전체」나 「보는 중: 고리」처럼 현재 범위를 적습니다. 고친 칸을 켜거나 끄고 이유를 골라도 판 높이가 바뀌지 않습니다.
- 질문 세 개와 단추 설명(`progress/RedoRequest.tsx:56, 61-62`)은 04 손질에서만 「?」 도움말로 옮깁니다. 다른 단계의 `RedoRequest`는 그대로 둡니다.
- 자동 검사 숫자, 비교 그림 4장, 이유 문장 목록은 「상세 보기」 안으로 옮깁니다. 고친 칸 목록의 120px 스크롤 상자(`maker.css`의 `.mk-touch-patches ul`)는 없앱니다.
- 칠하기는 캐릭터, 아이템, 프롭(`PixelComparison`)에 넣습니다. 재질, 타일셋, 벽 세트(`TouchCompare`, `Progress.tsx:919`)에는 한 줄 요약을 넣고, 그 비교 그림이 `patches.json`과 같은 좌표를 쓰면 칠하기도 넣습니다. 좌표가 다르면 노트의 남은 것에 적습니다.

### E6 스크롤 막대 (19-1a) · 결정 10

- `styles.css`에 앱 전체 `::-webkit-scrollbar` 규칙을 둡니다: 폭 6~8px, 바탕 투명, 회색 손잡이, 마우스를 올리면 조금 밝게.
- Chromium은 `scrollbar-width`가 있는 요소에서 `::-webkit-scrollbar`를 무시합니다. 그래서 `dropdown.css:50`의 `scrollbar-width: thin`을 지웁니다. `combat.css:61`의 `scrollbar-width: none`(막대 숨김)과 `asset-sheet.css`의 가로 줄 규칙은 그대로 둡니다.
- 겹치는 스크롤 상자 13곳은 이번 범위가 아닙니다.

### E7 새 맵의 타일셋·프롭·벽 세트 카드 (19-1b) · 바로 고칠 것 4, C 보고서 3절

- `mapForm`(`KindSettings.tsx:188-218`)과 `MapSetup.tsx:64-77`의 체크박스를 카드로 바꿉니다: 그림, 보이는 이름, 설명 한 줄. 타일셋 카드에는 위 재질과 아래 재질의 이름을, 프롭 카드에는 차지하는 칸(`footprint`, 예: "2×1칸")을 붙입니다.
- 데이터는 `listMapAssets`(`mapAssetSources.ts:151-198`)가 이미 읽는 파일에서 만들어 `MapAssets`(`shared/maker/map.ts`)에 더합니다: 보이는 이름(`_display.json`), 작은 그림, 프롭 `footprint`. 그림은 타일셋이 위 재질 한 칸(`mapPureTiles`로 자른 것), 프롭이 `<이름>.png` 축소본, 벽 세트가 `walls.png` 첫 조각입니다. `assetThumb`은 쓰지 않습니다. 타일셋 아틀라스 전체를 줄여 띠처럼 나오기 때문입니다.
- 카드는 고정 크기라 고를 때 화면이 움직이지 않습니다. `.mk-map-assets`의 `max-height: 84px`는 카드에 맞게 늘립니다.

### E8 재질·타일셋·프롭 안내 (19-1b) · 결정 6

결정 6의 일곱 항목입니다.

1. 종류 칩 설명: `shared/maker/kinds.ts`의 쓰지 않는 예시 문구를 `NewAsset.tsx`의 종류 칩에 씁니다.
2. 이름 통일: 만드는 것은 "재질", 맵 칸에 칠한 것은 "지형", 타일셋 화면에서는 "위 재질(땅)"과 "아래 재질(빈 곳)"입니다. "바탕 재질 빼기"(`MapOutput.tsx`, `mapBackdrop.ts`)는 `lower` 칸을 빼는 기능이므로 "아래 재질 빼기"로 바꿉니다. 재질 고르기 목록(`KindSettings.tsx:171`, `TilesetSetup.tsx:108`)은 영어 ID 대신 보이는 이름을 씁니다.
3. 쓰이는 곳: 등록 뒤 화면에 한 줄을 둡니다. 재질은 "타일셋의 위·아래 재질로 고를 수 있습니다", 프롭은 "맵 배치 초안과 방 편집에서 놓을 수 있습니다".
4. 타일셋 마무리의 검사 이름과 값(`TilesetOutput.tsx`, `TilesetTileReview.tsx`, `TilesetBrush.tsx`의 `neighbours`, `masks`, `0101`)을 우리말로 씁니다. 비트 값은 "위, 오른쪽이 땅"처럼 방향으로 씁니다.
5. 옆모습 게임에서 47장 타일셋을 고르면 경고합니다(`TilesetSetup.tsx`).
6. 프롭 양식(`PropSetup.tsx`)과 마무리(`PropOutput.tsx`)에 등록 캐릭터를 발밑을 맞춰 옆에 놓습니다. 캐릭터 목록은 `window.wb.makerDefaults(gameId)`의 `registeredCharacters`를 읽습니다. `MakerView`는 늘리지 않습니다(19-1a와 `shared/contracts/maker.ts`가 겹치지 않게).
7. 재질의 "게임에 넣음": 게임 애드온은 재질 파일을 읽지 않습니다. 재질일 때만 「확정하고 게임에 넣기」를 「확정하고 등록」으로, 「게임에 넣음」「게임에 들어감」을 「등록함」으로 씁니다(`AssetsTab.tsx:508`, `Progress.tsx:187, 767, 773`, `shared/maker/stages.ts:57-63`). 다른 종류의 문구와 에셋 홈의 묶음 제목은 그대로 둡니다.

같은 파일에 있는 알려진 문구 오류도 고칩니다: `stages.ts:58`의 "얼굴, 외곽선, 색"이 캐릭터가 아닌 종류에도 나옵니다.

### E9 새 동작 「직접 적기」 (19-1b) · 바로 고칠 것 5

- 동작 칩 끝에 「직접 적기」를 둡니다. 고르면 이름과 목적 칸이 비고, 둘 다 적어야 만들기가 켜집니다. 동작 방식은 「에이전트에게 맡기기」(`styleId = 'agent'`)로 정해 둡니다.
- 프레임 수, 시간, 반복은 직전에 고른 칩의 값에서 시작하고, 그 사실을 한 줄로 적습니다("프레임 수와 시간은 ○○에서 시작합니다"). 따로 고르는 칸은 두지 않습니다.
- 기본 7개 칩의 목적 문장도 화면에서 고칠 수 있습니다. 칩을 바꾸면 그 칩의 기본 문장으로 돌아갑니다.
- 요청서의 목적에는 사용자가 적은 문장이 들어갑니다(`main/assets/animation.ts:384`).

### E10 경로 첨부 (19-1b) · 바로 고칠 것 6

- 「경로 첨부 (선택)」을 펼치면 첫 줄에 목적을 적습니다: "스킬·이펙트에서 그린 칼 궤적을 붙이면, 에이전트가 컷 사이 시간을 그 궤적에 맞춥니다."
- 경로가 없으면 빈 목록 안내와 「경로 그리기」 단추를 둡니다. 단추는 탭을 옮기지 않고 `PathEditor`를 그 자리에서 떠 있는 창으로 엽니다(`PlayLibrary.tsx:55-56`처럼, 지금 캐릭터를 처음 캐릭터로). 탭을 옮기면 적던 요청 양식이 사라지기 때문입니다. 저장하면 목록은 effects 변경 알림(`PathEditor.tsx:66-68`)으로 저절로 갱신됩니다.
- 「이 요청의 경로 시간만 맞추기」를 켜야 「경로 첨부」가 눌리는 이유를 단추 옆에 적습니다.
- 「판」을 "저장한 차례"로 바꾸는 것은 `AnimationPath.tsx`에서만 합니다. 「대상 키」「추가 배율」「위치 x, y」와 원점 문장(`PathPlacementFields`)은 `AnimationPathPicker` 쪽에서만 「자세히」로 감쌉니다. `PathEditor`는 그대로 둡니다.
- 무기 부위가 없는 캐릭터에는 "무기 부위가 없어 궤적을 무기 끝과 맞춰 볼 수 없습니다"를 한 줄 보여 줍니다. 이를 위해 `CharacterView`(`shared/contracts/assets.ts`)에 `weaponPart: boolean`을 더하고 `main/assets/scan.ts`가 부위 리그에서 읽습니다. 19-3(무기와 아이템)도 이 필드를 씁니다.

### E11 동작 바로가기 (19-1b) · 결정 12

- 단추가 보이는 곳:
  - 자유 실험(`CombatLab.tsx:247`)에서 피격이나 쓰러짐 동작이 연결되지 않았을 때: 「이 캐릭터에 피격 동작 요청」, 「이 캐릭터에 쓰러짐 동작 요청」.
  - 스킬과 이펙트의 동작 고르기(`SkillFields.tsx:94-96`, `PlayNew.tsx:102-103`, `EffectsLab.tsx:457-461`)에서 저장된 동작 이름이 캐릭터에 없을 때: 「이 캐릭터에 ○○ 동작 요청」.
- 누르면 에셋 탭에서 그 캐릭터의 새 동작 요청 화면이 열리고 동작 이름이 채워집니다. 이름이 기본 칩과 같으면 그 칩을, 아니면 「직접 적기」(E9)를 고른 상태로 엽니다.
- 길은 하나로 만듭니다: `App.tsx`의 `onRequestMotion(character, motionName)`을 `AssetsMenu.tsx`, `AssetsTab.tsx`로 내리고, `GymTab.tsx`의 `SkillsTab`에서 `PlayLibrary`(→ `SkillSheet`, `PlayNew`), `CombatLab`, `ExperimentSheet`, `EffectsLab`에 넘깁니다. 19-2의 피격·쓰러짐 저장 화면도 이 길을 씁니다.

### 담당과 범위

| 묶음 | 담당 | 작업 폴더 · 브랜치(main에서 새로) | 내용과 순서 |
| --- | --- | --- | --- |
| 19-1a | codex-b | `~/agent-lab/game-workbench-w13-a` · `app/w19-1a` | E1, E2, E3, E4, E5, E6 |
| 19-1b | codex-a | `~/agent-lab/game-workbench-w14-a` · `app/w19-1b` | E7, E8, E9, E10, E11 (E9 → E10 → E11 순서는 지킴) |

- 19-1a가 주로 고칠 곳: `renderer/ui/AgentDestination.tsx`, `AgentHandoff.tsx`, `agent-handoff.css`, `TeamHandoff.tsx`, `renderer/todo/*`, `renderer/styles.css`, `renderer/ui/dropdown.css`, `renderer/assets/maker/TouchReview.tsx`, `PixelComparison.tsx`, `MakerActions.tsx`, `progress/RedoRequest.tsx`, `progress/StageNotes.tsx`, `main/maker/usecases.ts`의 `touchReview`, `shared/contracts/maker.ts`의 `TouchReview`, 삭제 IPC(`main/maker/ipc.ts`, `main/gym/experiments.ts`와 `main/gym/ipc.ts`, `shared/contracts/api.ts`, `shared/ipc.ts`, `preload/index.ts`), `docs/design/combat-tools/design.md`.
- 19-1b가 주로 고칠 곳: `renderer/assets/home/KindSettings.tsx`, `NewAsset.tsx`, `renderer/assets/maker/MapSetup.tsx`, `TilesetSetup.tsx`, `TilesetOutput.tsx`, `TilesetTileReview.tsx`, `TilesetBrush.tsx`, `PropSetup.tsx`, `PropOutput.tsx`, `MapOutput.tsx`, `mapBackdrop.ts`, `main/maker/mapAssetSources.ts`, `shared/maker/map.ts`, `shared/maker/kinds.ts`, `shared/maker/stages.ts`, `renderer/assets/AssetsTab.tsx`, `AssetsMenu.tsx`, `AnimationPanel.tsx`, `AnimationPath.tsx`, `shared/animation.ts`, `main/assets/animation.ts`, `main/assets/scan.ts`, `shared/contracts/assets.ts`, `renderer/App.tsx`, `renderer/gym/GymTab.tsx`, `CombatLab.tsx`, `ExperimentSheet.tsx`, `EffectsLab.tsx`, `renderer/assets/play/PlayLibrary.tsx`, `PlayNew.tsx`, `SkillFields.tsx`.
- 두 묶음이 같이 고치는 파일과 나눈 구역:
  - `renderer/assets/maker/Progress.tsx`: 19-1a는 213-215줄(상태), 409-416줄(`comparisonView`), 749줄 근처(`stageHelp`), 1036-1050줄(이어 가기). 19-1b는 181-187줄, 751줄, 767줄, 773줄의 문구.
  - `renderer/assets/maker/maker.css`: 19-1a는 `.mk-touch-*`, `.mk-split-*` 규칙. 19-1b는 `.mk-map-*`와 프롭·타일셋 규칙. 새 규칙은 각자 구역 끝에 둡니다.
  - E2E 시험(`maker.spec.ts`, `animation.spec.ts`, `user-guide.spec.ts`): 둘 다 바뀐 문구를 고칩니다.
- 합치는 순서: 19-1a가 먼저 main에 들어갑니다. 19-1b는 최종 리뷰 전에 그 main 위로 다시 맞춥니다(rebase). 19-1a가 늦어지면 리드가 순서를 다시 정합니다.
- `renderer/styles.css`, `shared/contracts/maker.ts`, `main/maker/ipc.ts`는 19-1a만 고칩니다. 그 밖에 목록에 없는 파일이 상대 묶음과 겹치면 고치지 말고 리드에게 알립니다.
- 화면 규칙: 상태는 글자로 보이고 테두리나 줄무늬로 표시하지 않습니다(E3의 색 칩만 예외). 재생하거나 고를 때 화면 높이가 바뀌지 않습니다. 사용자에게 보이는 글은 한국어로 짧게 쓰고, 안내서의 장 번호 같은 앱 밖 이름을 쓰지 않습니다.

## 공통 규칙

- 묶음마다 main에서 새 브랜치를 만듭니다. 원본 게임(`~/agent-lab/games/*`)과 `examples/`는 고치지 않습니다. 실제 앱이나 그림 AI로 확인할 때는 `~/agent-lab/games/.wb-overnight/` 아래 복사본을 쓰고, 확인용 앱 설정에는 복사본만 넣습니다.
- 시험: 묶음에 걸린 단위 시험과 E2E 파일만 돌리고 결과 숫자(통과, 실패, 건너뜀)를 노트에 적습니다. 화면 문구를 바꾸면 그 문구를 쓰는 E2E(A 보고서 2·3절에 목록)도 고칩니다. `shared/maker/`에 새 모듈을 두면 `maker-imports` 시험을 같이 돌립니다. 버그를 고칠 때는 실패하는 시험을 먼저 만듭니다.
- TypeScript에 `any`를 쓰지 않습니다(불가피하면 `unknown`과 주석). 중첩 if 대신 early return.
- 작업(E 번호 묶음)마다 커밋합니다. push하지 않습니다. 작업 노트 `docs/design/app-update/notes/W19-<묶음>.md`(한 일, 바꾼 파일, 시험 숫자, 남은 것)를 쓰고 커밋합니다.
- 끝나거나 막히면 `agent-team send claude-b`로 브랜치, 커밋, 시험 숫자를 보고합니다.
- 드문 경우(두 창 동시 편집, 중단 복구)는 쫓지 않고 노트의 남은 것에 적습니다.

## 이번에 하지 않는 것 (19-1)

- 겹치는 스크롤 상자 13곳 정리, 「바닥」 하나로 묶기, 내 동작을 게임마다 저장해 다시 쓰기.
