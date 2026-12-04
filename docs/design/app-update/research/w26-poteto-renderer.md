# Wave 26 renderer 검수

검수 기준은 `8cf990a1`이다. 범위는 `app/src/renderer`의 시험 아닌 파일 245개, 41,712줄이다. 다섯 구역으로 나눠 읽었다. `assets/maker/`는 방·맵·타일셋 파일과 나머지로 나눴고, `assets/`의 나머지, `gym/`, 그 밖의 전부(`App.tsx`, `skills/`, `todo/`, `settings/`, `ui/` 등)를 각각 한 구역으로 봤다. gym은 우선순위를 낮췄다. 코드는 고치지 않았고 앱과 시험도 실행하지 않았다. 꼭 고칠 것은 모두 코드 경로를 직접 따라가 확인했지만, 실제 앱에서 재현하지는 않았다.

| 측정 (시험 제외) | 값 |
|---|---|
| `any` | 0 (단어 `any`로 찾은 20건은 모두 주석의 영어 문장) |
| `as` 캐스트 / `!` 단언 / `unknown` | 302 / 13 / 92 |
| `useState` / `useEffect` | 491 / 324 |
| 1,000줄 넘는 파일 | `maker/RoomEditor.tsx` 2,237 · `AnimationPanel.tsx` 1,277 · `maker/Progress.tsx` 1,200 · `home/NewAsset.tsx` 1,102 |
| 폴더별 줄 수 | `assets/maker/` 15,477 (그중 방·맵·타일셋 약 3,750) · `assets/`의 나머지 10,556 · `gym/` 7,471 · 그 밖 8,208 |

렌더러에는 ErrorBoundary가 없다. 렌더 중 예외가 하나라도 나면 창 전체가 빈 화면이 된다. 저장소에는 react-hooks lint도 `noUnusedLocals`도 없어서, 꼭 고칠 것 1번의 훅 순서 위반과 죽은 코드 7번의 지역 변수를 도구가 잡지 못했다.

크기 기준은 다음과 같다. S는 한 파일 안의 몇 줄, M은 여러 파일이나 main·shared까지 맞추는 일, L은 1,000줄 넘는 파일을 나누는 일이다. 경로는 `app/src/renderer/`를 빼고 적는다.

## 꼭 고칠 것

1번부터 10번까지 사용자가 겪는 피해가 큰 순서다. 3번, 5번, 6번은 고치면 화면 동작이 달라진다.

### 1. 깨진 스킬 파일을 고치고 돌아오면 창 전체가 빈 화면이 된다 · S

- **문제.** `SkillSheet`가 287줄에서 일찍 반환하는데, 그 뒤 328줄에 `useRef`가 있다. 라이브러리에서 읽을 수 없는 skill.json을 열면 일찍 반환한다. 그때는 `useRef`까지 가지 않으므로 그 렌더의 훅은 하나 적다. 사용자가 편집기에서 파일을 고치고 앱으로 돌아오면 목록을 다시 읽어 draft가 채워진다. 다음 렌더는 일찍 반환하지 않고 `useRef`까지 내려가, 훅이 하나 늘어난 것을 보고 React가 예외를 던진다. `key={skill.id}`가 그대로라서 다시 마운트되지 않고 다시 렌더만 되는 경로다. [skills/SkillSheet.tsx:287](../../../../app/src/renderer/skills/SkillSheet.tsx#L287) · [skills/SkillSheet.tsx:328](../../../../app/src/renderer/skills/SkillSheet.tsx#L328)
- **모양.** `useRef`를 287줄 위로 올린다. 읽기 실패 화면과 편집기를 다른 컴포넌트로 나누면(순위 밖 리팩터링) 164줄의 `as SkillFile` 캐스트도 함께 사라진다.
- **줄어드는 것과 위험.** 한 줄 이동이고 동작 위험은 없다.
- **시험.** 고정하는 시험이 없다. `codex-skills-renderer.test.ts`는 유효한 스킬만 렌더한다. 읽기 실패 뒤 파일이 고쳐지는 사례를 이 시험에 더한다.

### 2. 「바닥 무늬 다시 섞기」만 편집 잠금을 무시하고 저장한다 · S

- **문제.** 방 편집의 다른 컨트롤은 모두 `disabled={locked}`를 걸었는데 이 버튼에만 없다. `edit()`는 `queue.blocked`만 보고 게임에 넣기나 초안 복구 같은 잠금은 보지 않으므로 저장이 그대로 나간다. 초안 충돌 패널이 떠 있을 때 누르면 revision이 올라간다. 그러면 패널의 두 버튼이 보내는 옛 revision을 main `recoverRoomDraft`가 충돌로 거절해 사용자가 충돌을 풀 수 없다. 게임에 넣는 중에 누르면 publish 결과가 섞은 seed를 덮어써 화면과 작업 파일이 어긋난다. [maker/RoomEditor.tsx:1794](../../../../app/src/renderer/assets/maker/RoomEditor.tsx#L1794) · [잠금 조건 :460](../../../../app/src/renderer/assets/maker/RoomEditor.tsx#L460) · [edit :497](../../../../app/src/renderer/assets/maker/RoomEditor.tsx#L497)
- **모양.** `disabled={locked}`를 붙인다.
- **줄어드는 것과 위험.** 한 줄 추가이고 위험은 낮다.
- **시험.** 섞기(`room-editor.spec.ts:2646`)와 충돌 패널(`:1206`)은 따로 고정되어 있다. 잠금 상태에서 섞는 사례는 없다.

### 3. 여러 개 한꺼번에 만들기 도중 줄을 고치면 엉뚱한 줄이 지워진다 · S · 동작 변경

- **문제.** 한꺼번에 만들기 입력 칸은 진행 중에도 고칠 수 있다. 진행이 끝나면 시작할 때 잡아 둔 **줄 번호**로 지금 입력 내용을 거른다. 진행 중 맨 위에 줄을 하나 넣으면, 방금 쓴 줄이 지워지고 이미 시작한 마지막 줄이 남는다. 다시 시작하면 남은 줄은 이름이 이미 있다며 실패한다. 한 개 모드의 이름 칸도 같은 원인이다. 시작이 거절된 뒤 이름을 바꾸면 `makerGet`이 null을 돌려 막힌다. [home/NewAsset.tsx:664](../../../../app/src/renderer/assets/home/NewAsset.tsx#L664) · [입력 칸 :907](../../../../app/src/renderer/assets/home/NewAsset.tsx#L907) · [이름 칸 :898](../../../../app/src/renderer/assets/home/NewAsset.tsx#L898)
- **모양.** 두 입력에 `disabled={busy || locked}`를 붙인다. 진행 중에는 입력이 막힌다.
- **줄어드는 것과 위험.** 속성 2개를 더한다. 위험은 낮다.
- **시험.** `codex-assets-create.test.ts`와 `assets.spec.ts`의 「한꺼번에」 사례가 있지만 진행 중 편집은 다루지 않는다.

### 4. 값을 고친 직후 「이 값으로 확정」을 누르면 늦게 도는 자동 저장이 확정한 값을 덮어쓴다 · S

- **문제.** 스킬 값 탭은 마지막 수정 400ms 뒤에 base 해시 없이 skill.json을 저장한다. 확정 함수는 실험, 제안, 실행 중 여부만 보고 저장이 남았는지(`dirty`)는 보지 않는다. 값을 고치고 400ms 안에 확정하거나 Enter를 치면, main이 제안 값을 파일에 쓴 뒤 자동 저장이 확정 전 값으로 다시 쓴다. 실험 기록은 확정인데 파일에는 제안 값이 없다. 같은 화면의 요청(`plan()`)은 이미 `dirty`면 막는다. [skills/RefinePanel.tsx:148](../../../../app/src/renderer/skills/RefinePanel.tsx#L148) · [자동 저장 skills/autosave.ts:34](../../../../app/src/renderer/skills/autosave.ts#L34) · [plan의 막기 SkillSheet.tsx:360](../../../../app/src/renderer/skills/SkillSheet.tsx#L360)
- **모양.** 확정 버튼과 Enter를 `dirty`이거나 저장 중일 때 막는다. 리팩터링 9번으로 저장 큐를 합치면 확정 직전에 `flush()`를 부를 수 있다.
- **줄어드는 것과 위험.** 2–3줄 추가. 저장하는 동안 확정 버튼이 잠깐 꺼진다.
- **시험.** `codex-skills-autosave.test.ts`와 `codex-skills-renderer.test.ts`가 각각을 고정하지만 둘이 겹치는 순간은 없다.

### 5. 고칠 곳 표시 창은 Esc나 「닫기」에 저장하지 않은 표시를 말없이 버린다 · S · 동작 변경

- **문제.** 표시 창의 cancel 이벤트와 「닫기」 버튼은 `dirty`를 보지 않고 바로 `onClose`를 부른다. 다시 열면 저장한 표시만 읽어 온다. 같은 화면의 낙서 판은 저장하지 않은 수정이 있으면 확인 창을 띄운다. [maker/progress/DesignMarkup.tsx:102](../../../../app/src/renderer/assets/maker/progress/DesignMarkup.tsx#L102) · [닫기 :127](../../../../app/src/renderer/assets/maker/progress/DesignMarkup.tsx#L127) · [낙서 판 확인 Progress.tsx:383](../../../../app/src/renderer/assets/maker/Progress.tsx#L383)
- **모양.** `dirty`이면 낙서 판과 같은 모양으로 「편집 계속 / 버리고 닫기」를 묻는다.
- **줄어드는 것과 위험.** 확인 창이 하나 늘어난다.
- **시험.** `maker-preview.spec.ts:500-625`는 매번 저장한 뒤에 닫는다.

### 6. 제작 단계 탭을 오가면 보내지 않은 관절·프롭·부위 수정이 사라진다 · M · 동작 변경

- **문제.** `select()`가 단계를 바꿀 때마다 `setFix(null)`과 `parts.stop()`을 부른다. 관절 확인 화면에서 관절을 옮기면 "바꾼 관절을 아직 보내지 않았습니다. 다시 요청하거나 되돌리세요."가 뜬다. 그 상태로 「2 픽셀 그림」을 봤다가 돌아오면 관절이 원래 자리로 가 있고 안내도 없다. 프롭 기준점, 잡는 점, 무기 자세, 부위 고치기도 같은 길로 사라진다. 반면 맵 배치 초안은 세션 슬롯에 남긴다. [maker/Progress.tsx:585](../../../../app/src/renderer/assets/maker/Progress.tsx#L585) · [맵 초안 보관 :240](../../../../app/src/renderer/assets/maker/Progress.tsx#L240)
- **모양.** 보내지 않은 수정을 맵의 `PlacementDraft`처럼 `{ stepId, attempt, edits }`로 묶어 둔다. 같은 시도로 돌아오면 되살리고, 시도가 바뀌면 지금처럼 버린다.
- **줄어드는 것과 위험.** 상태 한 묶음이 늘어난다. 시도 번호가 같은지 비교를 빠뜨리면 옛 수정이 새 결과에 얹힌다.
- **시험.** `maker.spec.ts:1595-1625`는 할 일 줄을 다시 누르는 경우와 관절 안의 토글만 고정한다. 단계 탭 전환은 없다.

### 7. 스킬·피격 실험에서 피격자를 바꾸면 닫힌 그림을 그리다 예외가 난다 · S (gym)

- **문제.** 한 번 맞히기 화면에서 사용자가 피격자를 바꾸면, 그림을 읽는 effect가 정리 단계에서 지난 피격자의 ImageBitmap을 `close()`한다. 그런데 `images` 상태는 새 그림이 다 읽힐 때까지 닫힌 그림을 들고 있다. 같은 커밋에서 그리기 effect가 `target`이 바뀐 것을 보고 다시 돌며, 새 피격자의 동작 이름(`t:idle` 등)으로 `images`를 찾는다. `idle`처럼 두 캐릭터에 같은 이름이 있으면 닫힌 그림을 찾아 `drawImage`로 그린다. 이름이 다르면 그림을 못 찾고 그리기를 건너뛴다. 캔버스 명세상 이 호출은 `InvalidStateError`를 던지고, 1번처럼 화면이 빈다. 예외가 나는지는 명세로 판단했고 실행으로 확인하지 않았다. [gym/CombatReplay.tsx:88](../../../../app/src/renderer/gym/CombatReplay.tsx#L88) · [그리기 의존성 :265](../../../../app/src/renderer/gym/CombatReplay.tsx#L265)
- **모양.** 새 그림을 넣은 뒤에 지난 그림을 닫는다. 같은 수명 관리가 `ArenaReplay.tsx:106`과 `stageAssets.ts`의 `useBitmaps`(닫지 않음)에도 있으니, `useBitmaps` 하나로 모으면 세 곳이 함께 정리된다.
- **줄어드는 것과 위험.** effect 2개를 줄인다(추정). 위험은 낮다.
- **시험.** `combat-lab.spec.ts`는 피격자를 바꾸지 않는다.

### 8. AI가 연 실험이 앱을 끌 때까지 모든 스킬 화면 입구를 가로챈다 · S

- **문제.** `experimentFocus`를 세우는 곳은 MCP `open_attempt` 처리 한 곳뿐이고 지우는 곳이 없다. `GymTab`은 같은 게임의 focus가 있으면 처음 모드를 실험으로 덮는다. 그래서 위 메뉴 「스킬·이펙트」, 할 일, 에셋 화면 중 어느 입구로 들어와도 예전 실험 페이지가 다시 뜬다. [App.tsx:68](../../../../app/src/renderer/App.tsx#L68) · [유일한 setter :185](../../../../app/src/renderer/App.tsx#L185) · [gym/GymTab.tsx:42](../../../../app/src/renderer/gym/GymTab.tsx#L42)
- **모양.** 지금 고칠 것은 `go`와 `toSkills`에서 focus를 null로 비우는 것이다. 근본 모양은 리팩터링 7번이다.
- **줄어드는 것과 위험.** 2줄 추가. AI가 연 직후 첫 진입은 그대로 실험으로 가야 한다.
- **시험.** `workbench-mcp.spec.ts`는 `open_attempt` 직후만 본다.

### 9. 에셋 화면에서 다시 만들면 자동 실행 실패 알림이 사라진다 · S

- **문제.** 새로 만들 때는 `setCreated({ id, autoRun })`로 자동 실행 결과를 넘기지만, 다시 만들기는 `setCreated(undefined)`로 지운다. 새 id가 아직 목록에 없어 확인 화면이 내려갔다가 새 key로 다시 올라오므로, 패널이 들고 있던 알림도 사라진다. 그 사이 에셋 시트가 한 번 깜빡인다. 자동 실행이 실패해도 사용자는 "에이전트를 실행하지 못했습니다"를 보지 못한다. [AssetsTab.tsx:753](../../../../app/src/renderer/assets/AssetsTab.tsx#L753) · [새로 만들기 :545](../../../../app/src/renderer/assets/AssetsTab.tsx#L545) · [AnimationPanel.tsx:579](../../../../app/src/renderer/assets/AnimationPanel.tsx#L579)
- **모양.** `onRetried(id, autoRun)`으로 넘겨 `setCreated({ id, autoRun })`를 부르고, 목록을 다시 읽은 뒤에 `jobId`를 바꾼다. 할 일 화면의 `onRetried`도 같은 시그니처로 맞춘다.
- **줄어드는 것과 위험.** 위험은 낮다.
- **시험.** 다시 만들기 알림을 고정하는 시험이 없다. 새로 만들기 알림은 `animation.spec.ts:449` 근처에 있다.

### 10. 「붙일 수 있는지」 확인이 한 번 실패하면 오류 글이 계속 남는다 · S

- **문제.** 읽기에 성공해도 `setError`를 비우지 않는다. 에이전트가 파일을 쓰는 중에 첫 읽기가 실패하고 바뀜 알림으로 다시 읽어 성공하면, 버튼은 눌리는데 옆에는 "붙일 수 있는지 확인하지 못했습니다."가 그대로 있다. [AssetsTab.tsx:170](../../../../app/src/renderer/assets/AssetsTab.tsx#L170)
- **모양.** 성공 분기에서 오류를 비운다. 리팩터링 8번으로 공용 조회 훅에 옮기면 저절로 사라진다.
- **시험.** `maker-attachment.spec.ts`는 실패 뒤 회복을 다루지 않는다.

**순위 밖 (드문 경우라 followups 후보).** 방 편집의 지형 통행·그리지 않음·타일 연결은 `remember()`를 `edit()`보다 먼저 불러, 높이 검사로 편집이 거절돼도 되돌리기에 빈 단계가 생기고 다시 하기 기록이 지워진다([RoomEditor.tsx:1813](../../../../app/src/renderer/assets/maker/RoomEditor.tsx#L1813)). 확인 화면은 Aseprite에서 저장해 시트가 바뀌면 써 두던 「고칠 점」 글까지 지우는데, 의도인지 확인이 필요하다([AnimationPanel.tsx:521](../../../../app/src/renderer/assets/AnimationPanel.tsx#L521)). 그 밖에 바깥 변경이 있을 때만 생기는 덮어쓰기 두 건(스킬 표의 저장 뒤 남는 `edits`, 에이전트 설정의 설정 전체 저장)과, 실패를 화면에 알리지 않는 곳 두 건(`changeFps`, `useEquipment`)이 있다.

## 리팩터링

모두 동작을 바꾸지 않는 쪽만 넣었다. 1,000줄 넘는 파일 넷은 줄 수가 아니라 따로 시험할 수 있는 책임이 있는지로 나눴다.

### 1. RoomEditor.tsx 2,237줄: 저장 큐부터 React 밖으로 뺀다 · L

- **문제.** `RoomWork` 한 함수가 1,802줄이고 `useState` 69개, ref 13개, `useMemo` 42개를 가진다. 저장 큐, 기하 계산, 조명, 등록, 도구 패널이 한 클로저에 있다. 같은 초기화 setter 묶음이 다섯 곳에 반복되고, `tool === '…'` 비교가 48번 나온다. [maker/RoomEditor.tsx:261](../../../../app/src/renderer/assets/maker/RoomEditor.tsx#L261)
- **모양.**
  1. 먼저 저장 큐와 되돌리기 기록(55–63, 420–424, 474–603줄)을 React 없는 `roomWorkQueue.ts`로 뺀다. API는 `edit / undo / redo / rebase / flushAll`이다. publish 성공과 초안 복구가 `rebase` 하나로 모이고, 지금은 e2e로만 보이는 저장 합치기 규칙을 단위 시험할 수 있다.
  2. 그다음 `RoomStage`, `RoomToolPanel`(도구별 함수), `RoomPublish`, `RoomSidePanel`로 나눈다. 1536줄과 1580줄에 두 번 있는 게시 비활성 조건은 `publishBlocked` 하나가 된다.
  3. 도구 표(`ROOM_TOOLS`)와 순간 상호작용 reducer를 두면 초기화 묶음 다섯 곳이 `reset` 하나로 바뀐다.
  4. 높이와 배치 계산(`heightCellRise`, `roomGroundPixel`, 닫힌 경계, `moved/added`)은 `shared/maker`로 옮긴다.
- **줄어드는 것.** 파일 하나가 400줄 아래 파일 일곱 개가 된다. setter 호출 37개 중 약 30개와 전체 약 250줄이 준다(추정).
- **위험.** 콜백이 읽는 배치가 곳마다 다르다. 어떤 콜백은 그 콜백을 만든 렌더의 `map`을 읽고(1062·1438줄), 어떤 콜백은 가장 최근 편집이 들어간 `latest.current`를 읽는다(1745·1823줄). 연달아 편집할 때 결과가 달라지므로 옮길 때 이 차이를 지켜야 한다.
- **시험.** e2e `room-editor`(70), `room-height`(17), `room-doodle-review`(16), `room-silhouette`(7), `room-light`(5), `maker-room-doodle`(5), `room-shadow`(1). 렌더러 단위 시험은 `new-room-form.test.ts` 하나뿐이라, 1단계에서 큐 단위 시험을 먼저 쓰는 것이 이 분할의 안전판이다.

### 2. Progress.tsx 1,200줄: 확정 규칙을 순수 함수로 뺀다 · L

- **문제.** `useState` 40개, 종류 비교 32곳, 단계 비교 33곳이 컴포넌트 하나에 있다. "확정이 왜 꺼졌나"에 답하려면 조건 12개짜리 `canConfirmNow`(517줄)에서 200줄 위까지 거슬러 올라가야 한다. 머리 상태는 18줄짜리 중첩 삼항이고(864줄), 결과 무대는 `&&` 블록 열 개를 이어 붙였으며, 같은 단계 목록이 세 번 나온다(779, 984, 1016줄). [maker/Progress.tsx:517](../../../../app/src/renderer/assets/maker/Progress.tsx#L517)
- **모양.** `progress/progressModel.ts`가 `canConfirmNow`, 머리 상태 규칙 표, `resultBody` 유니온을 한 번에 계산한다. 무대는 `switch` 하나로 그린다. 등록 패널, 맵 배치, 픽셀 비교, 실행 상자, 키 처리는 훅이나 컴포넌트로 나눈다. 한 곳에서만 쓰는 감싸개 `RunPanel.tsx`는 지운다. 재질이면 「등록」, 아니면 「게임에 넣기」로 갈리는 문구 8곳은 `REGISTER_WORDS` 표 하나가 된다.
- **줄어드는 것.** 남는 `Progress.tsx`는 약 350줄이다(추정). 삼항 갈래 약 25개가 표 항목이 된다(추정).
- **위험.** 규칙 순서가 곧 우선순위라 순서를 그대로 옮겨야 한다.
- **시험.** 단위 `codex-final-progress`, `codex-recheck-progress`, `maker-review-screens`, `codex-todo-keyboard`. e2e `maker`, `todo`, `asset-registration`, `maker-preview`, `maker-wall`, `maker-tileset`. 순수 함수로 빼면 확정 규칙을 node 단위 시험으로 고정할 수 있다.

### 3. Progress 안의 "다른 에셋이면" 방어를 지운다 · S

- **문제.** `Progress`는 늘 에셋 하나에 하나씩 마운트된다. 할 일은 `key={current.key}`로, 에셋 화면은 `key={route.char}`와 `key={game.id}`로 그린다. 그런데도 `assetKey`를 26곳에서 비교하고, `doodleKey`, `PlacementDraft.gameId/char`, `migratedAsset: string`이 늘 참이거나 늘 같은 값을 확인한다. [maker/Progress.tsx:203](../../../../app/src/renderer/assets/maker/Progress.tsx#L203)
- **모양.** `migratedAsset`과 `doodleDirtyKey`는 boolean이 되고, 알림 상태는 값만 든다. 세션 슬롯 키는 다시 마운트돼도 남아야 하므로 그대로 둔다. 두 호출처의 `key`에 이유를 한 줄 적는다.
- **줄어드는 것.** 개념 하나("이 상태가 지금 에셋 것인가")와 비교 30여 곳(추정). 2번보다 먼저 하면 옮길 코드가 준다.
- **시험.** 2번과 같다.

### 4. AnimationPanel.tsx 1,277줄: 나누면서 같은 조건 두 벌을 지운다 · L

- **문제.** `canCreate`(200줄)와 다음 할 일 안내 `next`(229–231줄)가 같은 조건 묶음을 따로 적는다. R 단축키 조건(630줄)은 `retryBlock`과 같다. 시간 메모 문자열과 지우기 확인 UI도 두 벌씩 있고, 방향 요청 계산은 `directionRequest.ts`와 겹친다. [AnimationPanel.tsx:200](../../../../app/src/renderer/assets/AnimationPanel.tsx#L200)
- **모양.** `canCreate = !busy && next === null` 한 줄로 바꾼다. `assets/animation/` 폴더에 요청 훅과 순수 모델, 요청 폼, 확인 화면(`AnimationJobView`, 380줄), 작업 중 무대, 클립 검토로 나눈다. 다시 요청 범위 계산(460–516줄)은 순수 함수 `retryScope()`로 뺀다.
- **줄어드는 것.** 파일마다 400줄 아래, 중복 정리로 60–80줄(추정).
- **위험.** `retryScope`는 조건이 많아 꼼꼼히 옮겨야 한다.
- **시험.** e2e `animation.spec.ts`(13), 단위 `animation-stage-scale.test.ts`.

### 5. NewAsset.tsx 1,102줄: 상자처럼 쓴 state를 ref로, 시작 준비 세 벌을 하나로 · L

- **문제.** 컴포넌트 하나가 936줄이고 `useState` 42개다. 그중 일곱 개는 `useState(() => ({ current … }))`로 만든 객체의 `current`를 직접 바꿔 쓰므로, 실제로는 ref다(244, 251, 252, 257, 259, 442, 446줄). 바쁨 표시 → 상세 저장 대기 → `makeOne` 앞부분이 608, 672, 699줄에 세 번 반복된다. [home/NewAsset.tsx:244](../../../../app/src/renderer/assets/home/NewAsset.tsx#L244)
- **모양.** 일곱 개는 `useRef`로 바꾸고, 시작 준비는 `withStart(fn)` 하나로 모은다. 순수 부분(예시 이름, 단계 안내 표, 줄 해석)은 `newAsset/model.ts`로, 기본값과 초안 저장과 만들기 흐름은 훅 셋으로, 화면 조각은 컴포넌트로 나눈다.
- **줄어드는 것.** 본체 936줄이 약 300줄로 준다(추정). 반복 3벌이 1벌이 된다.
- **위험.** effect 순서와 ref 갱신 시점을 지켜야 한다.
- **시험.** 단위 `codex-assets-create`, `codex-final-drafts`, `codex-recheck-drafts`, `codex-last-drafts`. e2e `assets.spec.ts`.

### 6. 등록 화면이 main의 화면 문구로 파일을 거르고, 승인값 문자열에 JSON을 싣는다 · M

- **문제.** 렌더러가 `detail !== '그대로' && detail !== '제작본과 같은 게임 파일 보존'`으로 파일을 거른다. 이 문구는 main이 사람에게 보이려고 만든 것이라, 문구를 다듬으면 렌더러 동작이 조용히 바뀐다. 파일 선택은 `onApprove(JSON.stringify({ token, files }))`로 문자열에 넣어 보내고 main이 다시 푼다. 같은 `approval: string` 자리에 토큰과 이 JSON이 번갈아 들어간다. 복구 미리보기는 `journal.replace(/\/journal$/, '/originals')`로 main의 폴더 구조를 추측한다. [maker/Progress.tsx:178](../../../../app/src/renderer/assets/maker/Progress.tsx#L178) · [progress/RegistrationControls.tsx:28](../../../../app/src/renderer/assets/maker/progress/RegistrationControls.tsx#L28) · [Progress.tsx:1089](../../../../app/src/renderer/assets/maker/Progress.tsx#L1089)
- **모양.** shared 계약의 파일 항목에 `change: 'add' | 'replace' | 'same' | …`를 더하고 렌더러는 그것으로 거른다. 승인값은 `RegistrationApproval` 구별 유니온으로 받는다. 복구 미리보기에는 main이 `originalsDir`를 보낸다.
- **줄어드는 것.** 문자열 비교 2개, JSON 왕복 1쌍, 경로 추측 1곳.
- **위험.** main, preload, shared를 함께 바꾼다. 동작은 같다.
- **시험.** 단위 `registration-file-choices`, `static-registration`, `wall-registration`, `map-registration`, `character-registration`. e2e `maker-wall`, `asset-registration`.

### 7. App의 화면 이동을 Screen 유니온 하나로 · M

- **문제.** 탭마다 진입 상태(`assetsRoute`, `skillsEntry`, `logicFocus`, `experimentFocus` 등 5개)를 따로 두고, 이동 함수 6개가 제각각 맞춘다. 어느 함수가 어느 상태를 지우는지 규칙이 없어서 꼭 고칠 것 8번 같은 "남은 상태"가 생긴다. [App.tsx:50](../../../../app/src/renderer/App.tsx#L50)
- **모양.** `type Screen = { tab: 'assets'; route } | { tab: 'skills'; mode; play?; focus? } | …` 하나와 `navigate(screen)` 하나. 진입 정보가 새 Screen 값으로 통째로 바뀌므로 지울 일이 없다.
- **줄어드는 것.** 상태 5개가 1개로, 이동 함수 6개가 1개로 준다(실측). 약 40줄(추정).
- **위험.** 지금은 `go`와 `open`만 마지막 화면을 기억한다. 모든 이동이 기억하게 하면 작은 동작 변경이 되므로, 지금처럼 두 경로만 부르게 남긴다.
- **시험.** `workbench-mcp.spec.ts`와 탭 이동을 쓰는 e2e.

### 8. 손으로 짠 읽기 훅을 useWorkbenchQuery로 모은다 · M

- **문제.** `useWorkbenchQuery`를 쓰는 곳은 5곳뿐이다. "읽기 + 바뀜 알림에 다시 읽기 + 늦은 응답 버리기"를 손으로 짠 곳이 에셋 화면에 8곳, 셸에 8곳 있다(`useAnimationJobs`, `AttachmentAction`, `usePathListing`, `useSkillExperiment`, `usePlayData` 등). 곳마다 빠뜨리는 것이 달라서 꼭 고칠 것 10번이 생겼다. `listPlayAssets`를 읽는 코드는 렌더러에 7개이고, 그중 3개는 한 SkillSheet 안에서 동시에 돈다. [AnimationPanel.tsx:33](../../../../app/src/renderer/assets/AnimationPanel.tsx#L33) · [AssetsTab.tsx:167](../../../../app/src/renderer/assets/AssetsTab.tsx#L167)
- **모양.** `useWorkbenchQuery`에 두 옵션을 먼저 더한다. 하나는 키가 바뀌면 데이터를 비우는 옵션이고, 다른 하나는 창 포커스 같은 추가 다시 읽기 신호다. 그다음 훅들을 옮기고 `usePlayAssets(gameId)`를 하나 둔다.
- **줄어드는 것.** 약 220줄, `listPlayAssets` 호출 7곳이 1곳으로(추정).
- **위험.** 키가 바뀔 때 비우는 옵션을 꼭 켜야 다른 에셋의 데이터가 잠깐 보이지 않는다. `EffectSheet`는 바뀜 알림에 다시 읽게 되는데, 이는 좋은 쪽의 동작 변경이다.
- **시험.** 단위 `use-workbench-query`, `codex-assets-page`, `codex-skills-renderer`. 나머지는 화면 e2e.

### 9. 저장 큐 두 벌을 하나로 · M

- **문제.** `skills/autosave.ts`의 `useAutosave`와 `wb/useSaveQueue.ts`가 모두 400ms 지연, 순서대로 실행, 언마운트 때 실행을 한다. 스킬 쪽에만 `flush`가 없어서 꼭 고칠 것 4번을 구조로 막지 못한다. maker 안에도 `saving.current = saving.current.then(...)` 사슬이 세 벌 더 있다(`CriteriaForm`, `KindPicker`, `useSkeletonHistory`). [skills/autosave.ts:20](../../../../app/src/renderer/skills/autosave.ts#L20)
- **모양.** `useSaveQueue`에 "잘못된 칸이 0일 때만 저장" 입력을 더하고 `useAutosave`를 지운다. 확정 전에는 `flush()`를 부른다.
- **줄어드는 것.** 파일 1개, 약 50줄(추정).
- **위험.** 저장 시점이 같아야 하므로 두 시험을 함께 돌린다.
- **시험.** `codex-skills-autosave.test.ts`, `use-save-queue.test.ts`.

### 10. 흩어진 같은 계산 · S

- **문제와 모양.** 아래 계산은 한 벌만 두고 나머지는 지운다.
  - 픽셀 배율 식(`fit >= 1 ? Math.floor(fit) : …`)이 `sprite.tsx:34`, `maker/helpers.ts:17` 등 7곳에 있다 → shared에 하나.
  - ResizeObserver를 상태로 옮기는 모양이 8곳에 있다 → `useElementSize(ref)` 하나.
  - 칸 외곽선 계산이 4곳(`MapSetup`, `RoomDoodleOverlay`, `MapOutput`, `TilesetBrush`)에 있다 → `shared/maker/map.ts`.
  - 방향키 표가 두 벌(`MapOutput.tsx:13`, `TilesetBrush.tsx:15`)이다.
  - `tileName`은 `helpers.ts:279`와 `tilesetPreview.ts:5`가 한 글자도 다르지 않다.
  - 그림 디코드와 `close()` 수명 관리가 세 벌이다(꼭 고칠 것 7번의 뿌리).
- **줄어드는 것.** 약 130줄(추정).
- **위험.** 낮다. 프레임 시간 계산도 세 벌이지만 최소값과 검사가 서로 달라, 합치면 동작이 바뀐다. 그래서 여기서 뺐다.
- **시험.** `animation-stage-scale.test.ts`, `room-doodle-review.spec.ts`, `maker-tileset.spec.ts`. 나머지는 화면 e2e로만 간접 확인된다.

**순위 밖.**
- `SkillSheet.tsx`(862줄): 읽기 실패 화면과 편집기를 나눈다. 꼭 고칠 것 1번과 164줄 캐스트가 함께 사라진다.
- `RefinePanel`: effect 6개와 ref 4개로 부모에 상태를 올리는 구조를 `useRefine()` 훅으로 바꾼다.
- `mapBackdrop.ts`: 렌더러가 status.json을 직접 파싱하고 프롭 그림을 다시 해시한다. 이 판단을 main IPC 하나로 옮긴다.
- `rig.json` 파서가 shared와 렌더러에 두 벌 있다.
- `helpers.ts`(669줄)는 서로 관계없는 여섯 개념을 담고 있어 개념별로 나눈다.
- gym `askFirst`가 상태 문장에 '에이전트에게'가 들어 있는지로 정해진다(`GymItemPage.tsx:136`). `GymPrimary`에 `'ask'`를 더한다.
- 애니메이션 작업 단계 판정이 네 곳에 흩어져 있다. 판정이 서로 조금씩 다를 수 있어 합치면 동작 변경이 된다.

## 죽은 코드

죽었다고 적은 것은 모두 `rg`로 `app/src`와 `app/tests`를 찾아 확인했다. 시험에서만 쓰는 이름은 따로 표시했다. 지워도 동작은 같다.

### 1. 종류별 화면 표의 `facts`와 캐릭터 밖 `setup` · M

- **문제.** 2026-11-24(4a37f586)부터 `DetailSettings.tsx:98`이 `kind === 'character' ? screen.setup : null`로 캐릭터 setup만 그린다. `facts`는 읽는 곳이 없다. 그래서 다음은 렌더되지 않는다.
  - `facts` 컴포넌트 7개
  - `ItemSetup`, `PropSetup`, `WallSetup`, `TilesetSetup`, `MapSetup` 컴포넌트와 `MaterialSetup.tsx` 전체
  - `SkeletonFacts`
  - `KeptSetup`, `changedFields`, `settleKept`
  - `DetailSettings`의 `setupEdit`(늘 null)

  [home/DetailSettings.tsx:98](../../../../app/src/renderer/assets/home/DetailSettings.tsx#L98) · [maker/kindScreens.tsx:16](../../../../app/src/renderer/assets/maker/kindScreens.tsx#L16)
- **모양.** `KindScreen`을 `{ label, summary, criteria: { placeholder, mustKeep, equipment } }`로 줄이고, 캐릭터면 `SkeletonEditor`를 직접 그린다. 그러면 `screenOf`의 `as KindScreen` 캐스트도 필요 없어진다. `WeaponCharacterSelect`, `WallFields`, `PropGuide`, `TilesetGuide`, `MapGuide`는 살아 있으므로 남긴다.
- **줄어드는 것.** 약 460줄(함수 범위 실측).
- **시험.** `codex-last-drafts.test.ts:64`와 `codex-recheck-drafts.test.ts:65`가 `screenOf(kind).setup`을 펼침 목록에 넣으므로 같이 고친다.

### 2. 쓰이지 않는 CSS 약 350줄 · S

- **문제.** 클래스를 하나씩 TS/TSX에서 찾아 0건인 것만 골랐다. 이름을 조립하는 `btn-*`와 `ph-*`는 뺐다.
  - gym: `experiments.css` 57줄 중 약 45줄, `gym.css`·`combat.css`·`effects.css`에서 약 90줄
  - `maker.css` 10묶음 약 86줄(`.mk-dot`, `.mk-card(s)`, `.mk-command` 등)
  - 에셋 화면 약 85줄(`assets.css`의 motion table과 `.memo`, `.al-list`, `.ah-title`, `.ah-back`, `.pa-templates`)
  - `shell.css` 옛 등록 에셋 화면 17개 클래스 약 35줄
  - `styles.css` `.list-col`, `settings.css`의 클래스 3개
- **시험.** 해당 없음. 스크린숏 e2e가 있으면 화면 차이가 없는지 본다.

### 3. 실행되지 않는 새 방 경로 두 개 · S

- **문제.** `RoomEditor`의 `created` 상태와 중첩 `RoomEditor`, `AssetsTab`의 `newRoom`이 해당한다. `AssetsMenu`가 늘 `onMake`를 넘기고 `AssetsTab`은 늘 참인 `actions`를 넘기므로, 두 경로 모두 들어갈 길이 없다. 「이 방으로 새 방」은 이렇게 세 갈래가 되어 있는데, 남은 두 갈래를 합치는 일은 버튼이 보이는 조건이 달라 동작 변경이다. [maker/RoomEditor.tsx:142](../../../../app/src/renderer/assets/maker/RoomEditor.tsx#L142) · [AssetsTab.tsx:420](../../../../app/src/renderer/assets/AssetsTab.tsx#L420)
- **줄어드는 것.** 약 12줄과 상태 2개(실측).
- **시험.** `room-editor.spec.ts:518, 605, 702`, `new-room-form.test.ts`.

### 4. gym `InputCard`의 `judgment` prop과 큰 `JudgmentRow` · S

- **문제.** `InputCard`를 그리는 곳은 하나이고 `judgment`를 넘기지 않는다. 그래서 큰 크기 `JudgmentRow` 갈래와 `compact` prop(늘 참)도 죽었다. [gym/item/InputCard.tsx:14](../../../../app/src/renderer/gym/item/InputCard.tsx#L14) · [gym/item/judgment.tsx:53](../../../../app/src/renderer/gym/item/judgment.tsx#L53)
- **줄어드는 것.** 약 40줄(추정).

### 5. 시험만 쓰는 함수 · S

- **문제.** `partTransforms`, `partTransformAttr`, `rotatePoint`(`progress/partReview.ts:51-83`)와 `withRo`(`helpers.ts:106`)는 앱 코드가 부르지 않는다. `maker-part-review.test.ts`와 `maker-screens.test.ts`만 쓴다.
- **줄어드는 것.** 약 40줄과 시험 9줄(실측).

### 6. 아무도 넘기지 않는 prop과 늘 참인 조건 · S

- `NewAsset`의 `detail`과 `DetailSettings`의 `open`: 넘기는 곳이 없어 늘 false다.
- `StagePills`의 `layout: 'tabs'`: 컴포넌트가 읽지 않는다.
- `Progress.tsx:452`, `:1146`의 `job.kind !== 'map'`: 맵에는 04-touch 단계가 없어 늘 참이다.
- `RoomDoodleOverlay.tsx:15`의 `Partial<RoomDoodleApi>` 존재 검사: preload가 이 API를 늘 정의한다.

### 7. 쓰지 않는 지역 이름 · S

- `formReason`(`home/NewAsset.tsx:771`): `tsc --noUnusedLocals`로 확인했다.
- `useCurrentFrame`(`gym/playback.ts:91`)
- `AttemptStage.tsx:24`의 `when()`
- `ui/index.ts`의 다시 내보내기 두 줄
- `useDestination` 별칭(`ui/AgentDestination.tsx:7`)

### 8. 자기 파일 안에서만 쓰는 export 약 45개 · S

- **문제.** `effects.ts`, `RoomLayers.tsx`, `SkillFields.tsx` 등에 있다. `export` 키워드만 지우면 된다.
- **남길 것.** `clearBackground`, `parseLine`, `useMakerView`처럼 시험이 import하는 이름은 남긴다. `flushAllEffectSaves`는 main이 `window.wbFlushEffectSaves`로 부르므로 살아 있다.
- **우선순위.** 해당 파일을 고칠 때만 같이 정리한다.

## 적용한 원칙

- **Fix Root Causes.** 꼭 고칠 것 1번과 7번은 모두 화면 전체를 비게 만든다. ErrorBoundary를 먼저 더하는 대신 훅 순서와 그림 수명이라는 원인을 고치는 쪽을 먼저 뒀다. 그림 수명은 세 벌로 퍼진 관리가 뿌리라서, 리팩터링 10번과 묶었다.
- **Model the Domain.** 남은 실험 focus(꼭 고칠 것 8번)는 상태를 하나 지우는 것으로 끝나지만, 이런 일이 되풀이되는 이유는 이동 모델이 없기 때문이라고 보고 Screen 유니온을 리팩터링 7번에 올렸다. 마찬가지로 Progress의 결과 무대, 머리 문구, 방 도구는 흩어진 조건문을 갈래 유니온이나 표로 바꾸는 쪽을 택했다.
- **Subtract Before You Add.** 큰 파일을 나누기 전에 지울 것부터 셌다. 종류별 화면 표의 약 460줄과 Progress의 `assetKey` 방어 26곳을 지우면 나눌 코드가 줄어들어, 리팩터링 3번을 2번보다 먼저 하도록 적었다.
- **Minimize Reader Load.** 1,000줄 넘는 파일은 줄 수보다 따로 시험할 수 있는 책임을 기준으로 나눴다. 그래서 각 분할의 첫 단계를 React 없는 순수 모듈(`roomWorkQueue`, `progressModel`, `retryScope`)로 정했다. 방 편집은 렌더러 단위 시험이 하나뿐이라, 순수 모듈이 분할의 안전판이 된다.
- **Boundary Discipline.** main의 화면 문구 비교, 승인값 안의 JSON, status.json과 rig.json 직접 파싱은 같은 문제다. `helpers.ts` 같은 기계적 분할보다 위에 두었다.
- **Type System Discipline.** `any`가 0이라 캐스트는 개수보다 무엇을 가리는지로 골랐다. `SkillSheet`의 `as SkillFile`은 "스킬이 없을 수 있음"을 가려 1번 버그와 뿌리가 같고, `screenOf`의 `as KindScreen`은 죽은 setup 제네릭 때문에 생겼다. 늘 있는 계약 메서드의 `?.`도 같은 이유로 지운다.
- **Laziness Protocol.** 드문 경우는 넘겼다. gym localStorage 이전 코드(지우면 동작 변경), 첫 로드 경합(다음 새로고침에 저절로 풀림), 바깥 변경이 있을 때만 생기는 덮어쓰기는 순위 밖에 한 줄씩만 남겼다. 시험 이음새로 쓰는 export도 남긴다.
