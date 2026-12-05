# Wave 34 계획 검증

대상: `docs/design/app-update/plan-w34.md`, `brief-w34-1.md`, `brief-w34-2.md`, `brief-w34-3.md`, `app/src/renderer/ui/StageOverlay.tsx`
판 원본: `w34-spec/{01,02,03,06}-now.dc.html`

구현이 이미 시작됐으므로 다시 하게 만들 큰 항목만 적습니다.

---

## 1. `StageOverlay.tsx`가 세 화면에 안 맞는 점 (가장 큼)

지금 `app/src/renderer/ui/StageOverlay.tsx`와 `stage-overlay.css`를 그대로 쓰면 세 묶음 모두 가장자리 잘림이나 기능 부족에 걸립니다. 셋이 각자 우회하거나 공용 파일을 건드리기 전에 리드가 먼저 손봐야 합니다.

1. **경계 보정(클램프) 없음 → 잘림·스크롤바 밀림**
   - `StageOverlay.tsx:15,30-32`: `StageToolbar`는 `box.y < 40`만 검사하고 **오른쪽/왼쪽 경계 보정이 없습니다**. `StageTag`는 위쪽(`below`) 분기조차 없어 `box.y < 24`인 맨 위 칸·맨 위 관절·후보 카드 상단에서 `-100%`로 올라가 잘립니다.
   - 03 관절 스테이지(`.mk-review-canvas .mk-img-stage`, `maker.css:1466,1471`)는 `overflow: hidden` / `overflow: clip`이라 무대 밖으로 1px만 나가도 막대가 잘립니다.
   - 06 방 무대(`.room-stage`, `room.css:37`)는 `overflow: auto`라 `.room-board` 맨 위·맨 오른쪽에서 막대나 꼬리표가 보드 밖으로 나가면 스크롤바가 갑자기 생겨 무대가 밀립니다.
   - `StageTag`·`StageToolbar`에 컨테이너 크기(`bounds?: { width: number; height: number }`)를 받아 좌우·상하를 안쪽으로 붙이는 보정이 필요합니다.
2. **`StageToolbar`가 `StageAction[]` 단순 단추만 받아 세 화면 요구를 못 담음**
   - 06 칸 막대(`brief-w34-2.md:17`): 「이 칸만」/「지형 기본값 · N칸」 범위 전환, 통행 토글(`aria-pressed`), 발판 글자 칩이 필요합니다.
   - 01 후보 막대(`brief-w34-1.md:16,19`): 막대 옆 에셋·시도·후보 글, 표시 도구의 올가미/붓 토글(`aria-pressed`), 그림 판단 제외 후보의 이유 입력 흐름이 필요합니다.
   - 03 관절 막대(`brief-w34-3.md:23`): 꺼진 단추 이유를 `title`뿐 아니라 상태 줄에도 내야 하는데 hover/focus 훅이나 보조 슬롯이 없습니다.
   - `StageAction`에 `pressed?: boolean`을 더하고 `StageToolbar`가 `children`(또는 보조 슬롯)을 받게 열거나, 복합 막대는 `.stage-toolbar` 스타일만 공유하도록 기준을 정해 줘야 합니다.
3. **이벤트 전파**
   - `StageOverlay.tsx:33`은 `onPointerDown`만 `stopPropagation()` 합니다. `onDoubleClick`·`onClick`이 무대로 올라가면 `ReviewCanvas.tsx:196`, `PixelComparison.tsx:104`의 더블클릭 줌 초기화나 빈 곳 클릭 선택 해제와 부딪힙니다.

---

## 2. 이미 있는 기능을 새로 만들게 하거나 지시가 코드와 어긋난 곳

1. **W34-3 #3 「옮긴 관절 위치로 다시 요청」 꺼진 이유 안내 — 이미 있음**
   - `brief-w34-3.md:25`가 요구하는 안내는 이미 `app/src/renderer/assets/maker/progress/RedoRequest.tsx:93`에 있습니다:
     `{jointFix && <span id={`${id}-joint`} className="caption review-redo-joint-hint">{!hasFix && '관절을 끌어 옮기면 켜집니다'}</span>}`
   - `03-now.dc.html`이 옛 화면 기준이라 빠진 것처럼 적힌 것입니다. 중복 문구를 또 넣지 않게 알려 줘야 합니다.
2. **W34-1 #4 「할 일에서 새 결과가 와도 보던 에셋 유지」 — 기본 동작은 이미 있고, 고칠 파일이 목록에 없음**
   - `app/src/renderer/todo/TodoTab.tsx:219-227`에 이미 `shown.current`로 보던 `review` 항목을 유지하는 코드가 있습니다(`// Without a pick the detail stays on the review row it showed last; a newer result arriving does not take over`).
   - 남는 틈은 사용자가 클릭하지 않은 채(`selected === null`) `review` 밖 그룹(`stopped` 등)을 보던 경우뿐이며, 고칠 일이 생기면 `plan-w34.md:36` 목록에 없는 `app/src/renderer/todo/TodoTab.tsx`를 열어야 합니다.
3. **W34-3 #1 「Aseprite 두 단추를 ‘더 보기’로 모으기」 — 할 일 화면(`TodoTab`)에는 `frame.more`가 없음**
   - `Progress.tsx:1070`의 머리글 `more={frame?.more}`는 `AssetPage.tsx:113-129`(에셋 전체 보기)에서만 넘깁니다. **`TodoTab.tsx:489`(할 일 화면)은 `frame`을 넘기지 않아 `more` 단추가 아예 없습니다.**
   - 게다가 `plan-w34.md:40`은 `Progress.tsx`의 공통 머리 줄 수정을 막아 두었습니다. Aseprite 두 단추(`Progress.tsx:1308-1311`)를 `frame?.more`로 옮기면 할 일 화면에서 Aseprite 단추가 사라집니다. 오른쪽 패널 안에서 접기(`<details>` 등)로 모으거나, 머리글 `more`에 합치는 규칙을 리드가 열어 줘야 합니다.
4. **W34-3 #2 관절 자동 검사 주의 우리말 이름 — 새 번역기 불필요**
   - `app/src/renderer/assets/maker/helpers.ts:259-269`에 이미 `translatePartNames`와 `PART_NAME_CHECKS`가 있습니다. `05-joints` 체크 id(`sides`, `boneOnFill`, `offPicture`, `sharedLine`, `boneLength`)가 그 Set에 빠져서 `leg_near_lo 60 대 leg_far_lo 60`이 영어로 나오던 것입니다. Set에 추가하고 `partLabel`을 재사용하면 됩니다(목록에 `helpers.ts`가 빠져 있음).
5. **W34-2 #1 에셋 이름(`displayName`) — 데이터는 이미 `initial.props`/`initial.actors`에 있음**
   - `RoomEditor.tsx:608,614,1539,1724`는 이미 `displayName`을 씁니다. `RoomEditor.tsx:1978`(오른쪽 놓은 것 목록)과 `RoomPlacementPanel.tsx:33`(왼쪽 등록 목록)만 폴더 ID를 그대로 쓰고 있으므로 백엔드 변경 없이 렌더러에서만 바꾸면 됩니다.

---

## 3. 파일 목록 어긋남과 세 묶음의 충돌 위험

1. **`Progress.tsx`에서 W34-1과 W34-3이 실제로 같은 줄을 건드림**
   - `plan-w34.md:40`은 "자기 단계 부분만 고친다"고 했지만 아래 두 곳은 바로 겹칩니다.
     - **`Progress.tsx:1129-1134` `<ResultViews>`**: W34-1(후보 원래/실루엣)과 W34-3(02 픽셀 보기 전환을 무대 막대로 이동)이 같은 JSX 호출부를 고칩니다.
     - **`Progress.tsx:1304-1340` 오른쪽 패널**: W34-3의 `touchFile` Aseprite·`canViewConversion` 정리와 W34-1의 `HumanCheck`/디자인 고칠 점이 인접합니다.
2. **`app/src/renderer/assets/maker/maker.css`가 표에 빠져 있음 (충돌 1순위)**
   - W34-1(후보 오버레이·표시 도구)과 W34-3(02 무대 막대·1배 구석 그림·03 관절 꼬리표) 둘 다 `maker.css`를 건드릴 가능성이 큽니다. 합치기 전에 각자 새 스타일을 파일 맨 아래 자기 주석 블록이나 별도 CSS로 분리하게 하는 편이 안전합니다.
3. **W34-3 목록의 "관절 편집기" 오해 위험**
   - `plan-w34.md:38`에 *"관절 편집기"*라고 적혀 있지만 03 확인 화면은 `ReviewCanvas.tsx` + `progress/JointsReview.tsx`입니다. `assets/maker/editor/`는 생성 전 뼈대 편집기이므로 건드리지 않아야 합니다. 반대로 02에는 `TouchReview.tsx`(비교 없이 열릴 때의 `TouchCompare`와 `TouchView`)와 `helpers.ts`가 빠졌습니다.

---

## 4. 화면이 밀릴 위험과 공통 규칙 누락

1. **W34-1 01 후보 위 표시 도구**: `MarkupEditor.tsx:156-187`은 툴바·안내 글·`<ol className="markup-notes">` 입력 목록을 세로로 쌓습니다. 이걸 후보 카드(`.mk-candidate`) 안에 통째로 넣으면 후보를 고를 때마다 카드 높이와 그리드가 크게 뜁니다. 후보 그림 위에는 **SVG 그리기 층만 겹쳐 띄우고**, 도구 전환은 `StageToolbar`에, 고칠 점 글 입력은 오른쪽 옆 패널(`01-now.dc.html` 구조)에 두어야 안 밀립니다.
2. **W34-1 01 기본 원래 그림**: `Progress.tsx:241-245`의 `defaultCandidateView`만 `'original'`로 바꿔도 세션 슬롯(`candidateViewMemory`)에 `'silhouette'`가 남아 있으면 옛 값이 이기고, `StageNotes.tsx:53-55`의 `?` 도움말(「먼저 실루엣으로 보세요」)이 어긋납니다.
3. **W34-3 02 무대 막대와 1배 그림**: `PixelComparison.tsx:96-101`의 `.mk-canvas-tools`를 무대 안 오버레이로 옮길 때 `PixelComparisonLoading`(`PixelComparison.tsx:135-139`)과 높이를 맞추지 않으면 로딩→표시 전환 때 화면이 뜁니다. 1배 구석 그림도 무대 안 `position: absolute; pointer-events: none`으로 겹쳐야 합니다.
4. **W34-3 03 관절 끌기 취소(`plan-w34.md:26` 공통 규칙)와 상태 줄**:
   - `ReviewCanvas.tsx:206,231-235`는 `setPointerCapture`를 쓰지만 현재 `onPointerCancel`이 `drag.current = null`만 하고 끌기 전 `moves`를 복원하지 않으며 Esc 취소도 없습니다. W34-3에서 같이 보강해야 공통 규칙에 맞습니다.
   - 관절을 고를 때만 아래에 꺼진 이유 줄을 새로 추가하면 무대가 밀립니다. 기존 `figcaption`(`ReviewCanvas.tsx:251-254`) 한 줄 안에 고정 높이로 넣어야 합니다.
