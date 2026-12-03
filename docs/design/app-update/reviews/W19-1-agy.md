# Wave 19-1 계획 검증 (agy)

2026-12-03 · 검토 대상: `docs/design/app-update/plan-wave19.md`의 **19-1 화면 다듬기**(E1~E11, 담당과 범위).
기준: `guide-feedback/decisions.md`, `guide-feedback/A-screens-agent.md`, `guide-feedback/C-assets-anim.md`, `app/src` 및 `tools/make` 실제 코드.

- 요약: **틀린 곳 6건, 빠진 것 10건, 겹침·순서 6건, 제안 7건**

---

## 1. 틀린 곳 (6건)

1. **E5: `04-touch/patches.json`의 대량 고침 항목은 마스크 PNG 파일이 아니라 base64 비트마스크입니다.**
   - 계획은 `main`의 `touchReview`가 "칸 좌표와 마스크 PNG"를 넘긴다고 적었습니다(`plan-wave19.md:34`, `A-screens-agent.md:137, 146`의 오류를 그대로 옮김).
   - 실제로 `tools/make/touch.py:18, 73-76, 316-317`은 색 교체 항목을 PNG 파일로 저장하지 않고, `patches.json` 안에 `region: [x, y, w, h]`와 `np.packbits`로 압축한 base64 비트마스크 문자열(`mask`)로 넣습니다(`app/src/main/maker/usecases.ts:949-950`도 `typeof patch.mask === 'string'`만 확인).
   - `main`이 마스크 PNG 파일을 찾으면 구현이 막히므로, `region`과 base64 `mask`를 MSB-first 비트로 풀어 칸 좌표로 바꾸는 쪽으로 고쳐야 합니다.

2. **E7: 타일셋 썸네일 지시가 `window.wb.assetThumb`의 실제 동작과 모순됩니다.**
   - 계획은 타일셋 카드에 "위 재질 한 칸이나 작은 섬 그림"을 쓰면서, 동시에 썸네일은 `window.wb.assetThumb`(`main/assets/ipc.ts:93`)을 다시 쓰라고 했습니다(`plan-wave19.md:36`).
   - 그러나 `assetThumb(gameId, 'make', name)`이 부르는 `makeThumbnail`(`app/src/main/maker/usecases.ts:978-990`)은 `/review/` 아래 그림(`island.png` 등)을 건너뛰고 마지막 단계 출력 PNG 전체(`tiles.png` 256×64 아틀라스)를 64×64 안에 맞춰 줄입니다. 그대로 쓰면 타일셋이 64×16px짜리 뭉개진 띠로 나옵니다.
   - 또 `listMapAssets`(`app/src/main/maker/mapAssetSources.ts:151-198`)는 검사용으로 PNG를 읽기만 할 뿐 반환 타입 `MapAssets`(`app/src/shared/maker/map.ts:11-15`)에 그림 데이터, `_display.json`의 보이는 이름, 프롭의 `footprint`를 담지 않습니다. "이미 읽는 그림을 넘긴다"와 "`assetThumb`을 다시 쓴다" 중 하나로 정리해야 합니다.

3. **E4: 실험 시도 폴더만 휴지통으로 옮기면 실험 전체가 깨집니다.**
   - 계획은 실험 시도 삭제를 "시도 폴더를 휴지통으로 옮기고, 에이전트가 그 시도를 돌리는 중이면 거절합니다"로 적었습니다(`plan-wave19.md:33`).
   - 그러나 `app/src/main/gym/experiments.ts:58-65, 204-205, 256-258, 272`에서 `listExperiments`와 `getExperiment`는 `experiment.json`의 `attempts` 배열에 적힌 모든 시도 폴더에 `realDir`(`lstatSync`)을 실행합니다. 시도 폴더만 휴지통으로 옮기고 `experiment.json`의 `attempts`에서 해당 항목을 빼지 않으면, 실험 전체가 예외를 내며 할 일 목록에 `읽을 수 없음`으로 남습니다(`app/src/main/gym/experimentTarget.ts:15-19`).

4. **E3: 칩 글자 출처로 든 `GROUP_WORDS`와 `item.short`가 실제 칩 이름과 맞지 않습니다.**
   - 계획은 칩 6개 이름을 `내 차례, 작업 중, 실행 기다림, 대기, 막힘, 알림`으로 정하고, 글자는 이미 있는 값(`GROUP_WORDS`, `item.short`, `item.queued`)으로 만든다고 했습니다(`plan-wave19.md:32`).
   - 실제 `GROUP_WORDS`(`app/src/renderer/todo/TodoTab.tsx:72`)는 `{ review: '내 차례', running: '에이전트 작업 중', idle: '실행 기다림', stopped: '멈춤', notice: '알림' }`이라 `'작업 중'`, `'막힘'`과 문구가 다릅니다.
   - `item.short`에는 상태가 아닌 값도 들어 있습니다. `app/src/main/gym/experimentTarget.ts:23-35`는 `running`과 `review` 항목에 `short: '결과 1'`을, `idle`에 `'실행 전'`을, `stopped`에 `'실패'`, `'멈춤'`, `'읽을 수 없음'`을 넣고, `app/src/main/maker/agentTarget.ts:127`은 `'확인 장면까지만'`을 넣습니다. `item.short`를 그대로 칩에 찍으면 실험 줄에 상태 대신 `결과 1`이 나오므로, 칩 전용 매핑 함수를 따로 두어야 합니다.

5. **E5: 분홍 덧칠 색의 근거 줄 번호에 색 정의가 없습니다.**
   - 계획은 "이미 있는 분홍 덧칠(`AnimationMarkupDialog.tsx:87`, `DesignMarkup.tsx:134`)과 같은 색을 씁니다"라고 적었습니다(`plan-wave19.md:34`).
   - 두 줄(`app/src/renderer/assets/AnimationMarkupDialog.tsx:87`, `app/src/renderer/assets/maker/progress/DesignMarkup.tsx:134`)은 `"분홍색으로 표시합니다."`라는 안내 문구일 뿐 색 값이 없습니다. 실제 덧칠 색은 `app/src/main/assets/markup.ts:225`의 `highlightColor = [255, 0, 170, 210]`(`rgba(255, 0, 170, 0.82)`)입니다. (`app/src/renderer/assets/maker/maker.css:2333`의 `.mk-tile-mask-failure`는 `rgb(255 56 144 / 90%)`로 다른 색이라 정확한 색 값을 짚어 줘야 합니다.)

6. **E10: 앱 화면 문구에 안내서 장 번호("12장")가 들어갔습니다.**
   - 계획은 경로 첨부 첫 줄 문구로 `"12장에서 그린 칼 궤적을 붙이면, 에이전트가 컷 사이 시간을 그 궤적에 맞춥니다."`를 적었습니다(`plan-wave19.md:39`).
   - "12장"은 사용 안내서 목차 번호이지 앱 메뉴 이름이 아닙니다. 앱에서 경로를 그리는 곳은 「스킬·이펙트」 화면입니다(`app/src/renderer/assets/play/PlayLibrary.tsx:52-56`, `C-assets-anim.md:247` 참고). `"스킬·이펙트에서 그린 칼 궤적을 붙이면..."`처럼 앱 화면 이름으로 고쳐야 합니다.

---

## 2. 빠진 것 (10건)

1. **E8(결정 6 누락): 타일셋 마무리의 영어 검사 이름과 비트 값 우리말화가 계획에서 빠졌습니다.**
   - `guide-feedback/decisions.md:54`는 "타일셋 마무리의 검사 이름과 값(`neighbours`, `masks`, `0101`)을 우리말로"를 결정 6의 일곱 항목 중 하나로 정했습니다.
   - `plan-wave19.md:37`은 "결정 6의 일곱 항목"이라고 적었지만 실제로는 여섯 항목만 풀었고 이 항목을 누락했습니다. 관련 문구는 `app/src/renderer/assets/maker/TilesetOutput.tsx:29, 145, 209, 218, 222-223`, `app/src/renderer/assets/maker/TilesetTileReview.tsx:83, 111-112`, `app/src/renderer/assets/maker/TilesetBrush.tsx:158` 세 파일에 흩어져 있으며, 뒤의 두 파일은 19-1b 파일 목록(`plan-wave19.md:50`)에도 없습니다.

2. **E3(결정 7 누락): 규칙 문서 수정 대상과 담당이 빠졌습니다.**
   - `guide-feedback/decisions.md:60`은 `"화면은 무채색"(styles.css 1-2줄)과 2026-11-18 "상태는 글자로" 규칙을 이 범위만큼 바꾸고 규칙 문서도 고친다`고 정했습니다.
   - `plan-wave19.md:32`는 `styles.css` 1-2줄 주석만 적고, 어느 규칙 문서(`docs/design/combat-tools/design.md:17, 129`, `docs/design/ux-redesign/canvas/project/Rules.dc.html:54` 등)를 누가 고칠지 빠뜨렸습니다.

3. **E1(바로 고칠 것 2 누락 및 빈칸): 3열 격자 깨짐 수정, 중복 단추 위치, `commands.prompt` 없는 경우가 비어 있습니다.**
   - `decisions.md:8`은 `좁은 패널에서 한 칸으로 접히게(agent-handoff.css)`를 요구합니다. `plan-wave19.md:30`은 B와 ↳를 「상세 보기」로 옮기기만 적었는데, 상세 보기 안에서도 `.handoff-grid`(`app/src/renderer/ui/agent-handoff.css:3, 29-30`)가 3열로 남고 조상에 `container-type`이 없으면 360px 패널에서 그대로 깨집니다(`A-screens-agent.md:88-91`).
   - `app/src/renderer/assets/maker/Progress.tsx:1043-1046`의 「작업 지시 복사」는 `<details>` 밖에 바로 보이는 단추이고, `AgentHandoff.tsx:177`의 A는 접힌 `<details>` 안에 있습니다. 하나로 합칠 때 밖에 둘지 안에 둘지 정해야 합니다.
   - `AgentHandoff.tsx:16, 177-178`에서 `commands.prompt`는 선택(`prompt?: string`)입니다. `prompt`가 없는 호출처에서 A 한 줄에 무엇을 보여 줄지 빠져 있습니다.

4. **E4(구현 빈칸): 삭제 대상의 경계 조건과 필요한 IPC 파일이 빠졌습니다.**
   - **애니메이션 묶음 줄**: `app/src/renderer/todo/TodoTab.tsx:226-234`에서 같은 캐릭터의 요청이 2개 이상이면 `todo-bundle-head` 한 줄로 접힙니다. 묶음 머리 줄에는 「⋯」를 숨기고 자식 줄(`Row child`)에만 둘지, 묶음 전체 삭제를 둘지 정해야 합니다.
   - **예외 항목과 확인 창**: `notice` 그룹(`TodoTab.tsx:254-256`)과 `attempt: ''`인 깨진 실험(`experimentTarget.ts:17-18`)에서 삭제를 어떻게 처리할지, 애니메이션·실험 시도의 삭제 확인을 모달로 통일할지 인라인으로 할지 비어 있습니다.
   - **실험 시도 삭제 세부 규칙**: ① `agents.waiting(target)`(`starting`/`queued`) 상태 거절(`main/maker/ipc.ts:79-86`, `main/assets/ipc.ts:83`과 동일 기준), ② 삭제할 시도가 `experiment.adopted`이거나 다른 시도의 `base`일 때 처리, ③ 마지막 남은 시도를 지울 때 빈 실험을 남길지 실험 폴더째 휴지통으로 옮길지가 빠져 있습니다.
   - **`useMakerActions` 의존성과 IPC 파일**: `app/src/renderer/assets/maker/MakerActions.tsx:21`은 `MakerView`를 받지만 `TodoTab` 목록 줄은 `TodoItem`만 가집니다(선택하지 않은 줄에서 「⋯ → 삭제」 가능). `MakerView` 없이 `gameId`·`char`·`displayName`·`dir`만으로 삭제 대화창을 띄우도록 분리해야 합니다. 또 새 IPC 메서드는 `app/src/shared/contracts/api.ts`뿐 아니라 `app/src/shared/ipc.ts:53, 113`, `app/src/preload/index.ts:66, 109`, `app/src/main/gym/ipc.ts`도 수정해야 하는데 파일 목록(`plan-wave19.md:49`)에서 빠졌습니다.

5. **E5(구현 빈칸): 적용 대상 종류, 이유 줄이기 규칙, 도움말 이동 범위, 오버레이 우선순위가 비어 있습니다.**
   - `PixelComparison`은 `singlePixelArt(job.kind)`(캐릭터, 아이템, 프롭)에만 쓰이고(`Progress.tsx:394`), 재질·타일셋·벽 세트는 `TouchCompare`(`Progress.tsx:919`)를 씁니다. `TouchCompare`를 쓰는 종류에서 「고친 칸 보기」를 지원할지 숨길지 정해야 합니다.
   - 한 줄 요약의 "이유 앞 낱말" 추출 규칙이 없습니다. `:` 앞을 자르는지, `Aseprite에서 손질`·`이유 없음`처럼 콜론이 없는 이유는 어떻게 줄이는지 기준이 필요합니다.
   - "단추 설명은 「?」 도움말로"가 `app/src/renderer/assets/maker/progress/RedoRequest.tsx:56, 61-62`를 뜻하는지, 그리고 `RedoRequest`가 디자인·관절·부위·마무리에도 공용으로 쓰이는데 04 손질에서만 옮길지 전체에서 옮길지 정해야 합니다.
   - `app/src/renderer/assets/maker/PixelComparison.tsx:105-116`에서 자동 검사 경고 사각형(`.mk-split-marks`)과 새 분홍 덧칠이 함께 켜질 때의 관계, 그리고 분할선 왼쪽(`변환 결과`)·오른쪽(`손질한 픽셀 그림`) 중 어디에 칠할지가 비어 있습니다.

6. **E6(구현 빈칸): 기존 `scrollbar-width: thin`과의 Chromium 충돌 처리가 빠졌습니다.**
   - `A-screens-agent.md:115`가 짚었듯 Chromium은 표준 속성 `scrollbar-width`가 지정된 요소에서 `::-webkit-scrollbar`를 무시합니다.
   - `app/src/renderer/ui/dropdown.css:50`에 `scrollbar-width: thin`이 남아 있고, `app/src/renderer/assets/asset-sheet.css:46-47`에는 `::-webkit-scrollbar`가 따로 있습니다. E6가 `styles.css`에 `::-webkit-scrollbar`(마우스 hover 색 변화 포함)를 전역 적용한다면 `dropdown.css:50`을 함께 정리해야 드롭다운도 같은 막대를 씁니다.

7. **E8(구현 빈칸): 용어 치환 기준, 재질 등록 문구 수정 범위, 프롭 마무리 캐릭터 데이터 경로, 누락된 파일 목록이 있습니다.**
   - **용어 충돌**: `plan-wave19.md:37`은 `"재질"`과 `"지형"` 둘만 쓰라면서 바로 뒤에 `"위 재질(땅)"`, `"아래 재질(빈 곳)"`을 두고 `"바탕 재질"`은 "이 둘 중 하나"로 바꾸라고 했습니다. `app/src/renderer/assets/maker/MapOutput.tsx:160-162, 226`과 `mapBackdrop.ts:174-178`의 `바탕 재질 빼기`는 실제로 `lower` 타일을 빼는 기능이므로 `"아래 재질 빼기"`로 할지 `"지형 빼기"`로 할지 확정해 줘야 합니다.
   - **재질 「게임에 넣음」 수정 범위**: 관련 문구는 `app/src/renderer/assets/AssetsTab.tsx:508`(`게임에 넣음`), `Progress.tsx:187, 767, 773`(`게임에 넣기`, `게임에 들어감`, `확정하고 게임에 넣기`), `app/src/renderer/assets/home/AssetsHome.tsx:135-136`(`게임에 들어간 것`), `app/src/shared/maker/stages.ts:57-63`(`확정하면 게임에 들어갑니다`)에 퍼져 있습니다. 재질일 때 어디까지 어떤 말로 바꿀지 정해야 합니다.
   - **프롭 마무리(`PropOutput.tsx`) 캐릭터 비교 데이터**: `NewAsset.tsx:935`는 `registeredCharacters`를 `KindSettings`에 이미 넘기지만, `PropSetup.tsx`(자세히 정하기)와 `PropOutput.tsx`(마무리, `MakerView`에는 해당 필드 없음)에는 전달되지 않습니다. `window.wb.makerDefaults(gameId)`를 불러 쓸지, `PropOutput` SVG 안에 발밑을 맞춰 그릴지 옆에 둘지 정해야 합니다.
   - **파일 목록 누락**: 종류 칩은 `app/src/renderer/assets/home/NewAsset.tsx:39, 837-840`, 타일셋 자세히 정하기 47장 경고는 `app/src/renderer/assets/maker/TilesetSetup.tsx:125`, 등록 뒤 화면은 `app/src/renderer/assets/AssetsTab.tsx:508`, `바탕 재질 빼기`는 `MapOutput.tsx`·`mapBackdrop.ts`에 있는데 19-1b 목록(`plan-wave19.md:50`)에 모두 빠져 있습니다.

8. **E9(구현 빈칸): 「직접 적기」 선택 시 상태 전이와 검증 규칙이 비어 있습니다.**
   - `app/src/renderer/assets/AnimationPanel.tsx:114-189`의 `useAnimationRequest`는 `preset`이 항상 7개 중 하나이고, `canCreate`(`153`줄)에 `styleId !== null`이 필수입니다. 「직접 적기」를 고르면 `styleId`를 자동으로 `'agent'`로 고정할지, "비슷한 기본 동작을 골라 시작값으로 쓴다"를 어떤 컨트롤로 둘지(칩을 눌렀다 「직접 적기」로 옮기면 앞 칩의 값을 이어받는지, 별도 드롭다운을 두는지) 정해야 합니다.
   - `app/src/main/assets/animation.ts:406`은 `purpose`와 `brief`가 둘 다 비면 에러를 냅니다. 「직접 적기」에서 목적 입력을 필수로 둘지, 기본 7개 칩의 목적 문장을 사용자가 수정한 뒤 다른 칩으로 바꿀 때 덮어쓸지 유지할지 정해 두어야 합니다.

9. **E10(구현 빈칸): 경로 그리기 이동 방식과 무기 부위 판별 백엔드 데이터가 없습니다.**
   - **경로 그리기 단추**: `PathEditor`(`app/src/renderer/assets/play/PathEditor.tsx`)는 독립 탭이나 라우트가 아니라 `PlayLibrary.tsx:55-56`이 띄우는 오버레이입니다. `AnimationPathPicker`가 새 동작 요청(`AssetsTab.tsx`)과 다시 요청(`AnimationJobView`) 양쪽에서 열리므로, 단추를 누를 때 그 자리에서 `PathEditor`를 띄울지, `스킬·이펙트` 탭으로 보낼지 정해야 합니다.
   - **무기 부위 유무 데이터 없음**: `CharacterView`(`app/src/shared/contracts/assets.ts:169-192`, `app/src/main/assets/scan.ts:333-364`)는 `body`만 읽고 `06-parts/rig.json`에 `weapon` 부위·`tips`가 있는지 내려 주지 않습니다. `AnimationView`(`app/src/shared/animation.ts:186-216`)에도 `spec.rig`(리그 유무)만 있어 무기 부위 유무를 첨부 전에 판별할 수 없습니다. `scan.ts`와 `shared/contracts/assets.ts`(및 필요하면 `animation.ts`)에 `hasWeaponPart` 같은 필드를 추가하는 작업이 빠졌습니다.
   - **`PathPlacementFields` 공용 범위**: `app/src/renderer/assets/play/PathEditor.tsx:117-140`은 `PathEditor`와 `AnimationPathPicker`(`AnimationPath.tsx:116`)가 같이 씁니다. 「자세히」로 접는 것은 `AnimationPathPicker`에서만 감싸면 되지만, 「판」→"저장한 차례"를 `AnimationPath.tsx:100, 136`만 바꿀지 `PathEditor.tsx`까지 바꿀지 범위가 비어 있습니다.

10. **E11(구현 빈칸): 표시 조건과 화면 간 라우팅 배선이 빠졌습니다.**
    - **표시 조건**: `CombatLab.tsx:247`의 피격/사망 동작은 기대하는 동작(`hurt`, `die`)과 `미연결` 상태가 명확하지만(`decisions.md:78`), `SkillSheet`(`SkillFields.tsx:94-96`), `PlayNew.tsx:102-103`, `EffectsLab.tsx:457-461`의 동작 `<select>`에는 이미 있는 동작만 나옵니다. ① 지워진 동작 참조(`!aMotion`)일 때만 띄울지, ② 캐릭터에 `attack`/`hurt`/`die` 같은 기본 동작이 없을 때 띄울지, ③ 드롭다운 옆에 상시 "새 동작 요청" 바로가기를 둘지(이때 채워 넣을 동작 이름 기준)를 정해야 합니다.
    - **화면 전환 배선 누락**: 현재 `App.tsx:116-120`의 `toAssets`, `AssetsMenu.tsx:17`의 `AssetsRoute`, `AssetsTab.tsx:47-64, 188-205`에는 "새 동작 요청 폼을 연 채 동작 이름·프리셋을 미리 채워 진입"하는 경로가 없습니다. `SkillsTab`(`app/src/renderer/gym/GymTab.tsx:68-82`)도 `onAsset`을 `EffectsLab`에만 넘기고 `PlayLibrary`→`SkillSheet`/`PlayNew`, `CombatLab`, `ExperimentSheet`에는 넘기지 않습니다. 19-1b 파일 목록(`plan-wave19.md:50`)에 `App.tsx`, `AssetsMenu.tsx`, `AssetsTab.tsx`, `PlayLibrary.tsx`, `PlayNew.tsx`, `SkillFields.tsx`가 모두 빠졌습니다.

---

## 3. 겹침과 순서 꼬임 (6건)

1. **`app/src/renderer/assets/AnimationPanel.tsx` (겹침 목록 누락)**
   - `19-1a`는 E4에서 `AnimationPanel.tsx:339` 주석 수정(및 할 일 삭제 연동 시 `AnimationJobView` 확인)을 지시받았고(`plan-wave19.md:33`), `19-1b`는 E9·E10·E11에서 `useAnimationRequest`, `AnimationRequestForm`, `AnimationJobView`를 크게 고칩니다(`plan-wave19.md:50`).
   - 그런데 `plan-wave19.md:49, 51`의 19-1a 범위와 겹침 목록에 모두 빠져 있습니다. 339줄 주석 수정은 `19-1b`로 넘기거나 겹침 파일에 올려야 합니다.

2. **`app/src/renderer/assets/maker/maker.css` (겹침 목록 누락)**
   - `19-1a`는 E5·E6에서 `.mk-touch-patches ul`의 `max-height: 120px` 제거(`maker.css:2144`)와 `TouchReview`·`PixelComparison` 분홍 덧칠 스타일(`maker.css:2136-2148, 2299-2300`)을 고칩니다.
   - `19-1b`는 E7·E8에서 `MapSetup` 카드 영역(`.mk-map-assets`, `maker.css:2083`의 `max-height: 84px`)과 프롭·타일셋 화면 스타일(`maker.css:2065-2087`)을 고칩니다.
   - `plan-wave19.md:51`에 `maker.css`를 추가하고, 구역(예: `19-1a`는 2130줄 이후, `19-1b`는 2060~2108줄)을 나눠야 합니다.

3. **`app/src/renderer/assets/maker/Progress.tsx` (계획보다 실제 겹침 범위가 넓음)**
   - 계획(`plan-wave19.md:51`)은 `19-1a`가 1040-1060줄, `19-1b`가 751줄 근처만 고친다고 적었습니다.
   - 실제로 `19-1a`는 E5에서 옆 패널의 고친 칸 선택 상태를 `PixelComparison`으로 전달하려고 `213-215`줄(상태), `409-416`줄(`comparisonView`), `749`줄(`stageHelp`)까지 고쳐야 합니다. `19-1b`도 E8에서 재질의 「게임에 들어감」/「확정하고 게임에 넣기」 문구를 고치면 `181-187`줄과 `767, 773`줄을 건드려 `19-1a`의 `749`줄 바로 옆에서 부딪힙니다.

4. **`app/src/shared/contracts/maker.ts` 및 `app/src/main/maker/ipc.ts` (E5 vs E8 잠재 겹침)**
   - `19-1a`는 E5에서 `TouchReview`(`shared/contracts/maker.ts:196-213`)에 고친 칸 좌표를 추가해야 합니다.
   - `19-1b`가 E8의 프롭 마무리 등록 캐릭터 비교를 `MakerView`(`shared/contracts/maker.ts:112-180`)와 `makerGet`(`main/maker/ipc.ts:96`)에 얹으면 두 파일이 겹칩니다. (아래 제안 5처럼 `PropOutput`이 `window.wb.makerDefaults`를 재사용하면 이 겹침을 없앨 수 있습니다.)

5. **19-1b 내부 작업 순서 (`AnimationPanel.tsx`, `AssetsTab.tsx`)**
   - `19-1b` 안에서도 E8(재질 등록 화면), E9(직접 적기·목적 편집), E10(경로 첨부), E11(동작 바로가기 진입)이 모두 `AssetsTab.tsx`와 `AnimationPanel.tsx`에 모입니다. E9(요청 폼 구조 변경) → E10(경로 첨부·무기 유무) → E11(외부에서 폼 열기 배선) 순서로 잡아야 커밋마다 되돌림이 없습니다.

6. **E2E 시험 파일 동시 수정 충돌**
   - `plan-wave19.md:57`에 따라 문구가 바뀌면 `maker.spec.ts`, `animation.spec.ts`, `user-guide.spec.ts`(`A-screens-agent.md:75, 100`)를 같이 고쳐야 합니다. `19-1a`(E1·E2·E4·E5)와 `19-1b`(E7·E8·E9·E10)가 같은 E2E spec 파일을 동시에 건드릴 가능성이 높으므로, 합치는 순서를 먼저 정하고 뒤쪽 브랜치가 `main` 위에 다시 맞추는 쪽으로 안내해야 합니다.

---

## 4. 제안 (7건)

1. **E1·E2: 에이전트 `<select>` 통합과 「작업 지시 복사」 위치 정리**
   - `AgentHandoff.tsx:158-165`는 `Destination` 바로 아래에 에이전트 고르기 `<select>`가 또 있어 에이전트 이름이 두 번 나옵니다(`A-screens-agent.md:69, 73`). `Destination` 라벨 줄 안에 `<select>`를 합치거나(선택이 있는 곳에서만), 카드에서는 `Destination`의 정적 에이전트 이름 라벨을 빼 중복을 없애는 편이 좋습니다.
   - `Progress.tsx:1043-1046`의 「작업 지시 복사」는 자동 실행이 꺼졌을 때 펼치지 않고 바로 복사하려는 단추입니다. E1에서 합칠 때, 자동 실행이 꺼졌으면 카드 본문에 「작업 지시 복사」를 두고 `직접 실행하기`는 「상세 보기」(지시문 원문, 터미널 명령 B, 안내 ↳)로 접으면 중복과 클릭 수 증가를 둘 다 피할 수 있습니다.

2. **E4: 실험 시도 삭제 정책을 "남은 시도 있음"과 "마지막 1개"로 분기**
   - 할 일 목록에는 실험당 최신 시도 1개만 올라옵니다(`app/src/main/gym/experimentTarget.ts:8-15`). 시도가 2개 이상일 때 최신 시도를 지우면 `experiment.json`의 `attempts`에서 그 시도를 빼고(필요하면 `adopted` 해제) 시도 폴더를 휴지통으로 옮기며, 확인 문구에 "이전 시도가 다시 목록에 나타날 수 있습니다"를 알립니다. 시도가 1개뿐이거나 `experiment.json`이 깨졌을 때는 실험 폴더 전체를 휴지통으로 옮기도록 정해 두면 사용자가 지운 줄이 바로 사라집니다.

3. **E5: `touchReview`가 `main`에서 비트마스크를 풀어 `Rect[]` 또는 좌표 배열로 통일해 넘기기**
   - `main/maker/usecases.ts:937-969`에서 단일 점 패치 `{x, y}`와 `region + base64 mask` 패치를 모두 같은 좌표 목록(또는 병합된 행 단위 `Rect[]`)으로 풀어 이유별로 넘기면, `PixelComparison.tsx`는 이미 있는 `Rect[]` 오버레이 방식으로 두 종류를 똑같이 그릴 수 있습니다. 같은 칸을 여러 번 고친 경우 중복 좌표를 제거해 덧칠 투명도가 겹쳐 진해지지 않게 하는 것도 함께 챙기면 좋습니다.

4. **E7: `listMapAssets`가 `displayName`, 맞춤 썸네일, 프롭 `footprint`를 한 번에 반환**
   - `app/src/main/maker/mapAssetSources.ts:151-198`은 이미 `tiles.png`, `<prop>.png`, `walls.png`, `prop.json`을 모두 읽습니다. 카드마다 `assetThumb`을 따로 부르는 대신 `listMapAssets`가 ① `_display.json`의 보이는 이름(`makeDisplayName`), ② 타일셋은 `mapPureTiles`가 잘라 낸 위 재질 한 칸(또는 위·아래 반반 견본), 프롭은 `<name>.png` 축소본, 벽 세트는 `walls.png` 첫 조각 썸네일, ③ 프롭은 `footprint`(`2×1칸`, `C-assets-anim.md:171`)를 함께 돌려주면 IPC 호출도 줄고 타일셋 썸네일 모순도 한 번에 풀립니다.
   - 카드가 들어가면 `app/src/renderer/assets/maker/maker.css:2083`의 `.mk-map-assets { max-height: 84px }`가 너무 낮아지므로 높이를 함께 넓혀야 합니다.

5. **E8: 같은 파일에 걸린 알려진 문구 오류 2건 함께 정리 + 프롭 마무리는 `makerDefaults` 재사용**
   - `app/src/shared/maker/stages.ts:58`("픽셀 그림의 얼굴, 외곽선, 색"이 타일셋·재질·프롭·아이템에도 표시됨, `C-assets-anim.md:81`)과 `KindSettings.tsx:171`·`TilesetSetup.tsx:108`의 위·아래 재질 선택 목록이 영어 ID(`m.name`)만 보여 주는 문제(`C-assets-anim.md:173`)는 E8에서 어차피 고치는 파일들입니다. 같이 고치면 바닥·프롭 화면의 이질감이 크게 줄어듭니다.
   - `PropOutput.tsx`와 `PropSetup.tsx`의 등록 캐릭터 비교는 `MakerView`를 늘리지 말고 기존 `window.wb.makerDefaults(gameId)`의 `registeredCharacters`를 읽어 쓰면 `19-1a`와 `shared/contracts/maker.ts`·`main/maker/ipc.ts` 겹침을 피할 수 있습니다.

6. **E10: "경로 그리기" 단추는 탭 이동 대신 `PathEditor`를 그 자리에서 열기**
   - `App.tsx:108-109`에서 `스킬·이펙트` 탭으로 이동하면 작성 중이던 새 동작 요청 폼이 리마운트되어 입력이 날아갑니다. `PlayLibrary.tsx:55-56`처럼 `AnimationPathPicker` 안에서 `PathEditor`를 플로팅 창으로 직접 열고(현재 캐릭터를 `initialCharacter`로 넘김), 경로를 저장하고 닫으면 `usePathListing`이 `effects` 변경 이벤트(`PathEditor.tsx:66-68`)로 목록을 자동 갱신하게 하면 흐름이 끊기지 않습니다.

7. **E11: 19-2 "피격·쓰러짐 동작 저장"과 이어지는 진입 규약으로 설계**
   - `decisions.md:34`에서 19-2는 캐릭터 설정(`asset.json`)에 피격·쓰러짐 동작을 저장해 자유 실험과 스킬 화면이 함께 쓰기로 했습니다. 19-1b에서 `App.tsx` → `AssetsMenu.tsx` → `AssetsTab.tsx`로 `onRequestMotion(character, presetOrName)` 같은 단일 진입 경로를 만들어 두면, 19-2의 피격·쓰러짐 선택 UI에서도 그대로 재사용할 수 있습니다.
