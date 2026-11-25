# 아키텍처 리팩터링 진행 기록

WP마다 한 절. 한 일 · 바꾼 파일 · 명세서와 다르게 한 점과 이유 · 테스트 결과 · 커밋 해시.

## WP-0.1 · Gym v2 묶음 검증

- `tools/gym/gym.py`에서 이펙트 재료 8종과 시트를 허용하고, 시도 번호를 네 자리까지 받는다. v2 연출 조각의 참조와 종류별 필수 값을 검사하고 결과에 소리 JSON·원본의 해시를 기록한다.
- 명세의 `validate_bundle`에 해당하는 함수는 `check_bundle`이다. 연출 조각의 상한은 앱과 MCP 계약에 맞춰 64개로 적용했다. 명세에는 32개로 적혀 있다.
- `tools/gym/test_gym.py`를 추가했다. `python3 -m pytest tools/gym/test_gym.py` 15건 통과.
- 커밋 `cc3c7c0`.

## WP-0.3 · renderer effect 6곳과 useAutoContinue

- 키보드 리스너 3곳(`SkeletonEditor`의 ⌘Z, `AssetsTab`의 재생 키, `Progress`의 할 일 키)은 핸들러를 ref에 두고 마운트할 때 한 번만 `window`에 등록한다. 키 판단은 그대로다.
- `SkeletonEditor` 작업 칸 높이: 명세는 의존성 `[]`를 제안했지만, 위쪽 막대·도구 줄의 글이 바뀌면 높이가 달라져서 렌더마다 재는 것은 남겼다. 바꾼 것은 구독이다. `window resize`와 패널 `ResizeObserver`는 마운트당 한 번만 만든다.
- `AssetsTab` 스프라이트 위치(`spriteAt`): 명세가 예로 든 `[imgWidth, imgHeight, zoom]`은 코드에 없다. 위치는 무대 그리드와 그 안 항목들의 크기로 정해지므로, 무대와 자식 전부를 `ResizeObserver`로 본다. 비교 줄이 생기고 사라지는 `hasReference`가 바뀌면 다시 구독한다.
- `StageView` `live.current` 동기화: 그리기에 쓰는 값만 의존성으로 둔다. 상위 컴포넌트가 무관하게 다시 그려져도 `playhead.request()`를 부르지 않는다. `props.renderTimeline`(SkillSheet가 매번 새 화살표 함수로 넘김)은 넣지 않았다. 커서 요소는 `tl`이 생길 때 같이 붙으므로 `tl` 의존성으로 다시 칠해진다.
- `useAutoContinue`는 `useDestination`처럼 `agent-settings-saved`를 구독한다. 저장 이벤트가 첫 읽기보다 먼저 오면 저장 값을 남긴다.
- 알려 둘 점: 리스너를 다시 등록하지 않으므로 같은 키를 받는 `window` 리스너 사이의 순서가 마운트 순서로 고정된다. 이전에는 마지막으로 렌더된 쪽이 뒤로 갔다. 겹치는 키는 `Progress`·`AnimationPanel`의 Enter·R뿐이고, 둘 다 `defaultPrevented`를 확인한다.
- 바꾼 파일: `app/src/renderer/assets/maker/SkeletonEditor.tsx`, `app/src/renderer/assets/AssetsTab.tsx`, `app/src/renderer/assets/maker/Progress.tsx`, `app/src/renderer/gym/StageView.tsx`, `app/src/renderer/ui/useAutoContinue.ts`, 새 `app/tests/unit/use-auto-continue.test.ts`(4건).
- 테스트: `npm run typecheck` 통과. 바꾼 파일을 쓰는 단위 테스트 15파일 277건 통과(새 테스트 포함). `SkeletonEditor`에서 드래그할 때 `ResizeObserver`가 한 번만 만들어지는지는 구조로 보장한다(`[]` 효과). 이를 따로 세는 테스트는 없다. 앱에서 손으로 확인하지 않았다.
- 커밋 `9727f93`. 이 기록은 커밋에 넣지 않았다.
- 회귀 수정(Phase 0 게이트, 커밋 `aac6316`): e2e `maker.spec.ts:397`이 실패했다. '옆' 미리보기를 끈 뒤 3D 화면이 '옆 보기'로 돌아갔다.
  - 원인: 예전 효과는 렌더마다 `ResizeObserver`를 새로 만들었다. 새 관찰자는 레이아웃이 끝난 뒤 한 번 알려 주므로, 작업 칸 높이(`--mk-work-h`)와 그 높이로 정해지는 앞·옆·뒤 미리보기 크기를 렌더마다 한 번 더 쟀다. 관찰자를 한 번만 만들면서 이 다시 재기가 빠졌다. 렌더마다 다시 구독하도록 되돌리면 통과하는 것으로 확인했다. 그 결과 미리보기 크기가 달라져, 테스트의 끌기가 미리보기 안에서 끝나 클릭(방향 돌리기)이 된 것으로 본다.
  - 고친 방법: 관찰자는 하나로 두고, 렌더마다 패널을 `unobserve`한 뒤 다시 `observe`한다. 그러면 레이아웃 뒤에 한 번 다시 알려 준다. 관찰자를 만드는 횟수는 마운트당 1회로 그대로다.
  - 확인: `electron-vite build` 뒤 `playwright test tests/e2e/maker.spec.ts:397` 통과. `SkeletonEditor`를 쓰는 단위 테스트는 없다.

## WP-0.2 · MCP v2 저장 예시와 입력 검사

- `app/src/shared/mcpSchemas.ts`에서 스킬 저장 예시를 v2로 바꿨다. 공격 상자는 명세서 예시 대신 실제 계약의 `{id, from, to, group, box}`를 쓴다. 참조 이펙트 없이도 예시를 실행할 수 있도록 `effects`를 빈 배열로 뒀다.
- 전투 설정, 불투명도, 피해 그룹, 물체 나이, 기준점 이름과 좌표의 입력 범위를 파일 계약에 맞췄다. `app/src/shared/mcpCatalog.ts`에 이펙트 재료 8종과 프레임 이미지 층을 표시했다.
- `app/tests/unit/workbench-mcp.test.ts`에서 설명의 예시 두 개를 MCP 입력 검사와 파일 파서에 넣는다. 첫 실행에서 기존 8건이 통과했다. 파일 파서 검사에서 앱이 할당하는 ID를 빠뜨린 두 건을 수정해 다시 실행했고 둘 다 통과했다.
- 커밋 `3cd0b9b`.

## WP-0.4 · 동작 검사에서 기준점 색상 명시

- `tools/animate/partcheck.py`와 `tools/animate/motion_check.py`에서 `landmarks` 색상 맵을 명시한 호출만 일치하는 픽셀을 `want_*`로 기록한다. 기본 검사에서 골렘 눈과 코어 색상을 제거했다.
- 기존 동작 메타데이터와 CLI에는 이름이 있는 색상 맵이 없다. 이번 변경은 Python 호출 인자로 맵을 전달하며, 기존 팔레트 검사 옵션 `--keep`은 그대로 쓴다.
- `tools/animate/test_rigmotion.py`에서 기본 검사에 옛 색상 기준점이 생기지 않고, 임의의 색상 맵은 측정과 동작 검사에 반영되는지 확인했다. `python3 -m pytest tools/animate` 37건 통과.
- 커밋 `4bca421`.

## WP-1.5 · renderer 공통 훅

- 키 입력 가드: `input.ts`에 `isEditableTarget`을 두고 6곳에서 쓴다(`ui/decisionKeys.ts`, `ui/FloatingPanel.tsx`, `todo/TodoTab.tsx`, `assets/AssetsTab.tsx`, `assets/maker/SkeletonEditor.tsx`, `gym/GymItemPage.tsx`). `GymItemPage`는 조상 `input`·`dialog`까지 보는 자기 검사를 그대로 두고, 앞부분만 이 함수로 바꿨다.
- 에이전트 설정: 새 `wb/AgentSettingsContext.tsx`가 저장 알림과 설정 창 열기를 맡는다. `window`의 `open-agent-settings`·`agent-settings-saved` 이벤트는 0건이다. App이 Provider를 두고, `SettingsDialog`가 `AgentSettingsFields`의 새 `onSaved`로 저장을 알린다. `Destination`의 `change` 표시는 `onChange` 콜백으로 바꿨다.
  - 명세와 다른 점: 명세는 설정 값을 Context가 한 곳에 들고 있는 방식이다. 지금처럼 화면마다 열릴 때 새로 읽고 저장 알림을 따르게 했다(`useAgentSettings`). 값을 한 곳에 들면 나중에 열린 화면이 예전 값을 먼저 보여 주게 되어 동작이 바뀐다.
- 새 `wb/WorkbenchClientContext.tsx`(`useWb`, Provider가 없으면 `window.wb`)와 `wb/useWorkbenchQuery.ts`. 읽기는 한 번에 하나만 돈다. 도는 중에 다시 읽으라는 요청이 오면 끝난 뒤 한 번 더 읽고, 마지막 결과만 반영한다. 실패해도 이전 값은 남는다. `TodoTab`의 애니메이션 확인 화면과 `ExperimentSheet` 두 곳에 먼저 적용했다. 나머지 20여 곳은 실패했을 때 값을 비우거나, 로딩 중을 `undefined`로 따로 나타내거나, `gameId === null` 변경도 받는다. 그래서 한 번에 바꾸지 않았다.
  - 명세와 다른 점: 쓰는 곳이 없어 `debounceMs`·`enabled` 옵션은 만들지 않았다.
- 저장 대기열: 새 `wb/useSaveQueue.ts`는 `useDebounced`를 바탕으로 한다. 400ms 동안 입력이 없으면 저장하고, 작업은 하나씩 차례로 실행하며, 화면을 닫을 때 남은 작업을 실행한다. 여기에 `idle`·`saving`·`saved`·`error` 상태를 더했다. 호출처 두 곳(`settings/SettingsDialog.tsx`, `assets/maker/CriteriaForm.tsx`)을 모두 옮겼고 `useDebounced.ts`는 지웠다.
  - 명세와 다른 점(리드 판단, 2026-11-25): 명세가 꼽은 다섯 곳 중 `GymItemPage`·`NewAsset`에는 400ms 디바운스 저장이 없다. `skills/autosave.ts`(최신 하나로 합치고 `invalid` 상태가 있음)와 `SkeletonEditor` 저장 체인은 의미가 달라 그대로 두었다.
- `ui/NumberField.tsx`는 만들지 않았다(리드 판단, 2026-11-25). 네 종류가 값을 반영하는 시점이 서로 다르다. `AssetsTab`은 칠 때마다, `SkeletonFields`는 Enter나 칸을 벗어날 때, `StageView`는 입력이 멈춘 뒤 범위 안으로 고쳐서 반영한다. `CombatLab`은 `StageView`의 입력을 감싼다. WP-3.2에서 컴포넌트를 나눌 때 다시 보고, 그때도 시점이 다르면 합치지 않는다.
- 새 테스트: `input-guard.test.ts`(2건), `use-workbench-query.test.ts`(5건), `use-save-queue.test.ts`(4건). `use-auto-continue.test.ts`는 Context를 쓰도록 바꾸고 허브 테스트 1건을 더했다. `codex-skills-renderer.test.ts`의 가짜 React에 `useContext: () => null`을 더했다.
- 테스트: `npm run typecheck` 통과. 바꾼 파일을 쓰는 단위 테스트 20파일 302건 통과.
- 커밋: `refactor(wp-1.5)` 커밋(Phase 0 게이트 뒤). 이 절도 같은 커밋에 들어 있다.

## WP-0.5 · 리그 저장을 Aseprite 브리지로 연결

- `tools/make/rig2d.py`는 `aseprite_io.build_rig`를 호출한다. 브리지가 있으면 고정된 `rig-build` 작업을 보내고, 연결이 없으면 같은 `build.lua`를 로컬 Aseprite로 실행한다. 두 경로 모두 저장에 성공한 파일을 원자적으로 교체한다. 기존 `build.json`과 스트립 출력은 유지했다.
- `app/src/main/maker/asepriteBridge.ts`에서 프레임 시간, 태그 범위와 FX 참조를 확인한다. 작업 폴더의 지정된 PNG를 읽고 치수를 검사한 뒤 몸체와 FX 레이어를 만드는 저장소의 `build.lua`를 실행한다.
- 명세에 적힌 검색을 그대로 하면 기존 테스트의 Aseprite 직접 실행도 4곳 나온다. 테스트를 제외한 제작 코드에서는 `aseprite_io.py` 한 곳만 나온다.
- `tools/make/tests/test_aseprite_io.py`와 `app/tests/unit/maker-aseprite-bridge.test.ts`에 회귀 검사를 추가했다. 제작 테스트 628건, 브리지 테스트 20건 통과. 제작 테스트에서 나온 Pillow 경고를 없앤 뒤 실제 Aseprite 왕복 검사 1건을 다시 실행해 통과했다. 새 브리지 작업은 단위 테스트에서 확인했다.
- 커밋 `754aedf`.

## WP-1.1 · shared 런타임 순환 제거

- 이름·색상·객체 검사와 `FieldReader`를 `validators.ts`로 옮겼다. `play/types.ts`에 전투 타입과 기본값을 모았다. 기존 모듈 9곳의 공개 이름과 import 경로를 확인했다.
- 명세의 파일 분리에 더해 프레임 계산·공격 상자·공격 방식·이동 함수 다섯 개를 `play/combatPrimitives.ts`로 옮겼다. 이 함수들은 기존 코드에서 런타임에 서로 참조하던 모듈이 함께 쓴다.
- `architecture-cycles.test.ts`에서 `shared`와 `main`의 런타임 순환은 0건이었다. `npm run typecheck`와 관련 단위 테스트 17파일 231건이 통과했다.
- 커밋 `80b610f`.

## WP-1.3 · agents/orchestrator 분리

- 새 `main/agents/orchestrator.ts`의 `createAgentOrchestrator({ ctx, repoDir, userDataDir })`가 에이전트 실행에 관한 상태와 흐름을 모두 맡는다. 실행기, 시작 중 목록, 대기 줄, 실행 중에 내린 결정의 이어 실행, 끝났을 때 OS 알림, 할 일·에셋 개요, 에이전트 설정 보기·저장, 모델 목록이다. 예전에는 `agents/ipc.ts` 모듈 전역 변수였고, 이제는 orchestrator 하나의 안에 있다.
- `main/index.ts`가 orchestrator를 하나 만들어 `registerConfigIpc`(`agents.reviewCount`), `registerAssetsIpc`, `registerGymIpc`, `registerMakerIpc`, `registerAgentIpc`에 넘긴다. `agents/ipc.ts`는 IPC 등록과 종료 처리만 남아 38줄이다.
- `finishMake`는 새 `main/maker/finish.ts`로 옮겼다. 안의 코드는 바꾸지 않았다.
- `tests/unit/architecture-cycles.test.ts`에 ③ 규칙을 더했다. `main/index.ts` 말고는 main의 어떤 파일도 `main/*/ipc.ts`를 import하지 않는다(타입 import 포함). `rg "from '.*/ipc'" app/src/main`(`shared/ipc` 제외)의 결과는 `index.ts`뿐이다.
- 명세와 다른 점:
  - 인터페이스 이름과 반환형은 실제 코드를 따랐다. `waiting()`은 `'starting' | 'queued' | null`을 돌려준다. 대기 순번은 `queuedOf()`로 따로 둔다. `stop()`은 지금처럼 동기 결과도 돌려준다.
  - 화면이 쓰는 것을 함께 넣었다: `todoOf`, `assetOverviewOf`, `settingsView`, `saveSettings`(자동 실행을 끄면 대기 줄을 비움), `models`, `refreshModels`, `running`, `killAll`. `shutdown()`은 실행 중인 에이전트를 모두 멈춘다. 종료를 막는 `before-quit` 처리는 지금처럼 `registerAgentIpc`에 둔다.
  - `resolveTarget` 의존성은 만들지 않았다. 대상별 실행 준비(`launchFor`)는 orchestrator 안에 두고, WP-2.1의 `AgentTargetAdapter`에서 바꾼다.
  - `ctx`는 `emit`만 받는다. 알림을 띄울지는 지금처럼 `BrowserWindow.getAllWindows()`의 포커스로 판단한다.
  - 예전 `startAgent`의 "실행기가 준비되지 않았습니다" 거절은 없앴다. 실행기는 orchestrator를 만들 때 함께 생기므로 그 상태가 없다.
- `todo.ts`·`config.ts` 주석에 남은 "agents/ipc queuedOf / reviewCount"라는 말은 내 파일이 아니라 고치지 않았다.
- 테스트: `npm run typecheck` 통과. `main/agents`·`*/ipc`·`maker/finish`·`architecture-cycles`를 쓰는 단위 테스트 22파일 중 21파일 177건 통과, 1파일은 원래 건너뛴다(`agent-runner-real`, 실제 CLI가 있을 때만 돈다). `agent-queue`·`agent-runner`·`agent-launch`도 포함된다. `agents/ipc`의 옛 함수를 직접 쓰던 테스트 8개(`agent-queue`, `codex-assets-queue`, `codex-last-agent-failure`, `codex-recheck-agent-waiting`, `codex-todo-continuation`, `real-run-followups`, `codex-final-management`, `codex-recheck-management`)는 orchestrator를 만들어 쓰거나, maker IPC에 가짜 orchestrator를 넘기도록 바꿨다. 앱 재시작 확인은 리드가 한다.
- 커밋: `refactor(wp-1.3)` 커밋. 이 절도 같은 커밋에 들어 있다.

## WP-0.6 · 전투 도구 작업의 회귀 수정

- 채택 단위 테스트의 자료를 새 스킬 저장 계약에 맞췄다. 공격 방식을 명시한 v2 스킬, 유효한 동작 PNG와 `asset.json`, 등록한 소리를 사용한다. 소리 e2e도 수정할 임시 스킬을 v2로 저장한 뒤 가져오기, 프레임에 붙이기, 다시 열기, 재생과 정리를 검사한다. v2 저장 규칙과 등록 예제는 그대로다.
- 가이드 e2e의 도구 수 16개는 예전 목록이다. 현재 MCP 카탈로그를 기준으로 도구 수와 이름을 확인한다. Gym smoke e2e도 현재 검사 장면 이름으로 찾아 저장·실패 재현·수정 뒤 통과를 확인한다. 이 실패는 전투 도구 작업 전부터 있었다.
- 스킬 시점 비교는 기본 배치를 쓰는 새 Godot 검사 보기에서 저장된 장면을 여는 `open_attempt`로 옮겼다. 실험 전후 값을 650ms에서 비교하고, 원본 스킬 파일 보존과 앱을 다시 연 뒤 재생을 확인한다. 이 과정에서 `AttemptStage.tsx`가 캐릭터·맵·프롭 조회가 끝나기 전에 전투 무대를 등록해 MCP 요청이 '등록 동작 없음'으로 종료되는 버그를 확인했다. 조회가 끝난 뒤 무대를 등록하도록 고쳤다.
- 테스트는 `codex-skills-adoption` 단위 8건과 대상 e2e 4건(`combat-lab`, `sounds`, `user-guide`, `smoke`)이 통과했다.
- 커밋 `13c260a`.

## WP-1.2 · TypeScript와 Python의 규칙표 공유

- `playRules.json`에서 전투 ID 형식, 이펙트 종류와 부착 기준, 공격 방식, 소리·연출 제한을 읽는다. TypeScript 저장 검사와 MCP 입력 스키마, Python Gym 검사에 연결했다.
- `workflowRules.json`에 에셋 종류별 단계 순서, 실패 원인, 그림 검사, 재작업과 단계 확정 조건을 모았다. 부위 제작을 생략한 기존 캐릭터의 단계 순서와 다음 단계로 넘길 파일 규칙도 담았다.
- 연출 조각 상한은 명세 예시의 32개에서 실제 저장 계약인 64개를 적용했다. 그룹 번호 상한 9,999는 타격 메타데이터에 적용하며, 공격 상자의 그룹 번호는 JavaScript의 안전한 정수 범위를 따른다. Python Gym은 번들의 구조와 참조를 검사하고, TypeScript와 MCP는 타격 필드까지 검사한다.
- 새 교차 언어 테스트에서 규칙값과 소리·연출 제한의 경계, 제작 단계 순서와 확정 조건을 확인했다. 타입 검사, 관련 TypeScript 테스트 15파일 265건과 Python 테스트 405건이 통과했다.
- 이 절은 `refactor(wp-1.2): share play and maker rules across TypeScript and Python` 커밋에 담았다.

## WP-1.4 · main/infra

- 새 `main/infra/` 파일 네 개:
  - `pathGuard.ts`: `within`, `realInside`, `resolveInside`, `assertSafeSegment`.
  - `jsonStore.ts`: `writeJsonAtomic`, `readJsonOptional`, `sha256`, `sha256File`.
  - `godotRunner.ts`: `runGodotHeadless`, `ensureGodotImported`.
  - `reviewBridge.ts`: 브리지의 모델 판단 요청 검사와 실행.
- 경로 검사: 대상 파일 12개(`maker/{store,management,palette}`, `assets/{transfer,animation,playAssets,sounds}`, `gym/{experiments,bugMemos,playConnection,skillLook}`)의 손으로 쓴 `realpathSync(...).startsWith(... + sep)`·`relative` 검사와 파일별 `inside` 도우미를 `realInside`/`within`으로 바꿨다. 오류 문장과 흐름은 그대로다. `workbench.ts`는 JSON 쓰기·읽기를 `jsonStore`에 맡기고 `writeJsonAtomic`을 다시 내보낸다(import하는 곳 10곳은 그대로).
- Godot: `gym/runner.ts`의 `runHeadless`와 `gym/arenaRuntime.ts`의 `runHeadless`가 둘 다 `runGodotHeadless` 하나로 실행한다. 바깥 모양(반환형, arena 쪽 SIGTERM·30초·두 출력 합친 마지막 30 000자, gym 쪽 SIGKILL·stderr 줄 단위 판정)은 그대로다. `ensureImported`는 `ensureGodotImported`를 가리키는 이름으로 남겼다. `arenaRuntime`의 `sha256`은 `jsonStore`에서 다시 내보낸다.
- 브리지: `processAsepriteJob`이 작업 종류를 보고 나눈다. 모델 판단은 `infra/reviewBridge.runReviewJob`이, Aseprite 작업은 새 `runAsepriteJob(job, request, script, run)`이 맡는다. 판단 쪽은 `script`/`run`을 받지 않는다.
- 게임 목록: `watch.ts`의 `syncWatchers`가 `syncAsepriteHosts`를 몰래 부르던 것을 없앴다. `registerConfigIpc`가 세 번째 인자 `gamesChanged(games)`로 시작할 때와 추가·이동·삭제 뒤에 알린다. `main/index.ts`가 그 콜백에서 `syncAsepriteHosts` → `syncWatchers` 순서로 부른다. 순서와 시점은 예전과 같다. `config.ts`는 이제 `watch.ts`를 import하지 않는다.
- 명세와 다른 점:
  - 기존 호출처는 `resolveInside`가 아니라 `realInside`/`within`으로 바꿨다. 파일마다 오류 문장과 "없으면 null" 같은 흐름이 달라서, `resolveInside`의 던지는 동작으로 바꾸면 화면 문구가 바뀐다. `resolveInside`는 계약대로 만들고 `path-guard.test.ts`로 검사했다. 새 코드(WP-2.x)에서 쓴다.
  - `updateJsonAtomic`은 쓰는 곳이 없어 만들지 않았다.
  - `runGodotHeadless`에 `killSignal`을 더했다. arena 검사는 지금처럼 SIGTERM으로 멈춰야 해서다. `cwd`는 선택 값이다(gym 실행은 지정하지 않았다). stdout은 끝부분만, stderr는 전부 남긴다(gym 오류 판정이 앞쪽 SCRIPT ERROR 줄을 봐야 한다). gym 실행의 stdout은 예전에는 버렸고, 이제는 끝 30 000자만 메모리에 남는다.
  - 범위 밖에 남은 수동 검사: `assets/{metadata,scan,hurtboxes,aseprite}.ts`, `gym/inputs.ts`(비동기), `mcp/`. 명세의 대상 목록에 없어 손대지 않았다.
- 테스트 바꾼 곳: `watch-open-files.test.ts`는 `index.ts`처럼 `syncAsepriteHosts`를 직접 부른다. `real-run-followups.test.ts`는 `registerConfigIpc`에 빈 콜백을 넘긴다. 새 `path-guard.test.ts` 6건: `..`, 절대 경로, 게임 폴더 자체, 안쪽 심볼릭 링크, 아직 없는 경로의 링크된 부모, `realInside`/`within`, `assertSafeSegment`.
- 테스트 결과: main 타입 검사 통과. codex-a가 진행 중인 WP-1.2의 `mcp/ops.ts`·`shared/mcpSchemas.ts` 오류는 내 변경과 무관하다. 바꾼 모듈을 쓰는 단위 테스트 53파일 738건 통과(`architecture-cycles`, `path-guard` 포함), `npm run test:godot` 5파일 13건 통과. 전체 `npm test`는 WP-1.2가 진행 중이라 돌리지 않았다(게이트 몫).
- 커밋: 코드는 `471310e`. 이 절은 WP-1.2 커밋 `3cf16f1`에 같이 들어갔다(같은 파일이라 `git commit --only`가 함께 담음). 이 줄만 뒤 커밋에서 고쳤다.

## WP-2.1 · AgentProvider·AgentTargetAdapter

리드 결정으로 두 커밋으로 나눈다: provider는 `refactor(wp-2.1a)`, target adapter는 `refactor(wp-2.1b)`.

- 끝난 것(provider): 새 `main/agents/providers/{types,claude,codex,index}.ts`. 에이전트마다 다른 것을 provider가 맡는다: 실행 인자, 복사 명령, 실행 전 거절 이유(Claude 권한 규칙), 판단 실행 준비·인자·답 읽기, 활동 줄 해석, 모델 목록, 두 번째 판단 모델(`reviewModel`). `providerOf(id)`, `manualCommands(launch)`, `isAgentId`를 둔다.
  - `config.ts`의 `setModelChoices` 전역 상태를 없앴다. `launch.ts`의 인자·명령 함수는 `ModelChoice`를 꼭 받는다. 실행은 `modelChoiceOf(settings, agent)`(새 순수 함수, `shared/agents.ts`)로 그때 설정을 읽는다. 복사 명령은 `config.modelChoice(agent)`로 읽는데, config.json을 읽기 전에는 프로그램 기본값이다(예전 전역 상태가 로드 전에 그랬다).
  - 설정의 에이전트별 필드(`claudePath` 등)를 고르는 일은 `shared/agents.ts`의 `agentPathOf`·`modelChoiceOf`가 한다. 명세는 이 매핑을 `config.ts`에 두라고 했지만, config를 가짜로 바꾸는 테스트가 많아 순수 함수로 shared에 두었다.
  - `gym/skillLook.ts`의 모델 이름(`gpt-6.2-astra`, `claude-fable-5-2`)은 provider의 `reviewModel`로 옮겼다. 판단자는 작성자가 아닌 다른 에이전트다.
  - `providers/` 밖의 `agent === 'claude'`·`'codex'` 비교는 0건이다(`accounts.ts`, `infra/reviewBridge.ts`는 `isAgentId`로 바꿨다).
  - 테스트: `agent-launch`, `agent-runner-real`, `codex-agent-policy`는 `PROGRAM_DEFAULT`를 넘긴다. `agent-model-choice`, `codex-last-models`는 `config.modelChoice(...)`를 넘긴다. `agent-models`는 `listClaudeModels`/`listCodexModels`를 쓴다. 관련 단위 테스트 39파일 중 38파일 379건 통과, 1파일은 원래 건너뛴다(`agent-runner-real`). main 타입 검사 통과.
- target adapter(2.1b): 새 `agents/targetRegistry.ts`(`AgentTargetAdapter`, `createTargetRegistry`, `withAdapter`)와 종류별 어댑터 `maker/agentTarget.ts`·`assets/animationTarget.ts`·`gym/experimentTarget.ts`를 만들었다. 묶는 일은 `main/targets.ts`의 `defaultTargets()`가 한다(만들기 → 애니메이션 → 실험 순서, 할 일 정렬 전 순서와 같다). 할 일 한 줄 도우미(`item`, `stopped`, `runReason` 등)는 `main/todoItems.ts`로 옮겼다. `todo.ts`는 `createTodo(targets)`만 남는다. 에셋 목록(`assetOverview`)은 `assets/overview.ts`로 옮겼고, `index.ts`가 orchestrator에 함수로 넘긴다(리드 지시).
  - `orchestrator.ts`의 실행 준비, 마지막 결정, 대기 줄 판단(`agentWanted`), 이어 실행 판단(`stillAgentTurn`)은 어댑터를 부른다. `agents/`와 `todo.ts`는 `maker/`·`assets/`·`gym/`을 타입까지 포함해 import하지 않는다. `architecture-cycles.test.ts`에 ④ 규칙으로 더했다.
  - 명세와 다른 점: `lastDecision`·`wantsAgent`·`isStillAgentTurn`은 게임 경로 대신 대상만 받고, 어댑터가 `getGame`으로 경로를 찾는다. 예전에는 게임이 지워진 뒤에도 대기 중인 애니메이션·실험이 "원함"으로 남아 실행 실패로 기록됐다. orchestrator가 경로를 먼저 찾으면 이 동작이 바뀌어서 이렇게 했다. `wantsAgent`는 명세에 없지만 대기 줄 판단에 필요해서 더했다.
  - 테스트 바꾼 곳: `todoList`·`assetOverview`를 직접 부르던 7파일은 `createTodo(defaultTargets())`와 `assets/overview`를 쓴다. orchestrator를 만드는 6파일은 `targets`와 `assetOverview`를 넘긴다. `todo` 모듈을 가짜로 바꾸던 5파일은 `createTodo`를 가짜로 바꾼다.
- 테스트(2.1a+2.1b): main 타입 검사 통과. 관련 단위 테스트 40파일 중 39파일 382건 통과, 1파일은 원래 건너뛴다. 전체 `vitest run`은 123파일 중 1건 실패다. `maker-imports`가 `shared/maker/files.ts`의 `../validators` import를 막는데, 이 import는 WP-1.1(커밋 `80b610f`)에서 들어왔고 이번 변경과는 무관하다.
- 커밋: 2.1a `9ab7b30`(provider), 2.1b는 `refactor(wp-2.1b)` 커밋(adapter). 이 절은 2.1b 커밋에 들어 있다.

## WP-2.4 · Python 공용 도구

- `tools/_common/image_ops.py`에 연결 성분, 팽창, 구멍 채우기를 모았다. 제작·부품·모션 검사에서 공유한다. 부품 검사 결과에 기록하는 좌표 순서와 대각선 연결, 구멍을 판정할 때 바깥과 연결되는 방향은 기존 코드 기준을 따랐다.
- `aseprite_runner.py`가 로컬 Aseprite와 Workbench 브리지의 실행을 맡는다. 브리지에 등록된 작업은 기존 큐 형식을 쓴다. partrig의 프레임 내보내기는 공개 `export_all_frames`를 부른다.
- `vlm_review.py`가 모델 선택, 두 라운드 병렬 실행, 응답 검사와 결과 병합을 맡는다. 실행 함수는 호출부에서 `model_review.py`의 함수를 넘긴다. 제작 검수는 같은 부위·문제 종류를 묶고, 모션 검수는 프레임이 한 칸 이내인 문제만 짝지어 처리한다.
- `pytest tools/make/tests tools/animate tools/partrig/tests`에서 788건이 통과했다. 마지막 변경과 관련된 이미지·부품 테스트 32건이 통과했다. partrig의 두 실패를 따로 확인했다. 바이트코드 캐시 검사는 캐시 없는 복사본에서 통과했다. 도구 목록 검사는 기준 커밋 `d55fd5f`에서도 같은 `anim_*` 8개 차이로 실패했다.
- 이 절은 `refactor(wp-2.4)` 커밋에 담았다.

## WP-2.3a · KIND_POLICY (TS shared)

- `shared/maker/kinds.ts`에 `KindPolicy`와 `KIND_POLICY`를 두었다. 종류마다 다음을 적는다: 한 칸 크기를 쓰는지, 외곽선을 거절하는 문장, 장비 줄을 쓰는지, 설명 길이 제한, 격자 규칙 문장, 그 종류에만 있는 마무리 단계. `usesGameTileSize`는 이 표를 읽는다.
- `job.ts` `mergeJob`: spec이 없는 옛 manifest의 종류를 다섯 겹 삼항 대신 `finishStepId` 역조회로 찾는다.
- `spec.ts` `setCriteria`: 격자 문장·외곽선·설명 길이·장비 분기를 `KIND_POLICY`로 바꿨다. 종류별로 계산이 다른 격자 크기(`derived`)와 맵 설명 복사는 타입으로 좁혀야 하는 필드를 읽어서 그대로 두었다.
- 명세와 다른 점: `usesOutline`·`maxDescriptionLength` 대신 거절 문장과 제한을 함께 담았다(문장도 종류마다 달라서). `usesSkeleton`은 쓰는 곳이 없어 넣지 않았다(`isCharacter`가 맡는다). `finalStepId`는 캐릭터의 마지막 단계가 부위 여부로 달라져서, 그 종류에만 있는 마무리 단계 `finishStepId`(캐릭터는 null)로 두었다. `requests.ts`의 `buildRequests` 컨텍스트 객체 정리는 하지 않았다.
- 남은 것: renderer(`kindScreens`·`NewAsset`·`KindSettings`)는 다음 커밋(2.3b), Python `tools/make/kinds/`는 그다음.
- 테스트: main·web 타입 검사 통과. `shared/maker`·`maker/usecases`를 쓰는 단위 테스트 40파일 785건, `architecture-cycles` 통과.
- 커밋: `refactor(wp-2.3a)`. 이 절도 같은 커밋에 들어 있다.

## WP-0.6 · Phase 1 게이트 후속

- 안내 따라 하기 e2e는 MCP 도구 수를 16개로 가정했다. 전투 도구가 추가된 뒤에도 현재 수를 확인하도록 `MCP_TOOL_NAMES.length`를 쓴다.
- 맵 제작 e2e는 테스트 하나만 돌리면 기본 한 칸 크기 16px로 열려 테스트가 만든 32px 타일셋과 프롭이 목록에서 빠졌다. 시나리오 시작에 게임 설정을 옆 보기·32px로 저장한다.
- `enemy_chase` e2e는 직전 테스트가 로직 검사 메뉴를 열었다고 가정하고 옛 화면 이름을 찾았다. 필요하면 메뉴를 열고 현재 이름인 `enemy_chase 검사 장면`을 찾는다.
- partrig 도구 목록에 현재 계약의 `anim_*` 도구 8개를 더했다. 애니메이션 도구의 최상위 `file`은 기존 `.aseprite` 스키마와 일치해야 한다. 다른 필드에 대한 제한도 검사한다.
- 확인한 테스트는 지정 e2e 3건과 partrig 스키마·애니메이션 단위 11건이다. 모두 통과했다.

## WP-2.3b · 새 에셋 화면의 종류 분기 (renderer)

- `assets/home/KindSettings.tsx`: 여섯 갈래 `if (kind === …)` 사슬을 종류별 폼 함수(`characterForm` … `mapForm`)와 `FORMS[kind]` 조회로 바꿨다. 폼은 컴포넌트로 올리지 않고 함수로 부른다. 그래서 화면 요소 트리와 상태가 예전과 같다.
- `assets/home/NewAsset.tsx`: 외곽선을 쓰는 종류는 `KIND_POLICY[kind].noOutline === null`로 판단한다. 시작 값 만들기(`startOf`)는 종류별 표(`START_OF`)로 바꿨다.
- 명세와 다른 점: 명세는 이것들을 `kindScreens.tsx`의 `KindScreen`(`outlined`, `extractSetup`, `SettingsForm` 등)에 넣으라고 했다. 하지만 폼이 쓰는 `Settings` 타입과 화면 조각이 `KindSettings`·`NewAsset` 쪽에 있어서, 옮기면 renderer 모듈끼리 서로 import하게 된다. 그래서 각 파일 안의 종류별 표로 두었다. `NewAsset`의 나머지 종류 분기(크기 문제 문장, 캐릭터 전용 뼈대·부위, 맵 설명)와 코드량 50% 축소 기준은 이번에 하지 않았다. WP-3.2(대형 컴포넌트 분해)에서 다시 본다.
- 테스트: web 타입 검사 통과. `NewAsset`·`KindSettings`·`kindScreens`를 쓰는 단위 테스트 7파일 187건 통과. `electron-vite build` 뒤 e2e `maker.spec.ts`·`assets.spec.ts` 47건 통과.
- 남은 WP-2.3: Python `tools/make/kinds/`(`finalize.py` 템플릿 메서드, `pixel.py` `place(ctx)`). 아직 하지 않았다.
- 커밋: `refactor(wp-2.3b)`. 이 절도 같은 커밋에 들어 있다.

## WP-2.2 · MakeStore 포트 분할

- `main/maker/ports.ts`에 `MakeAssetRepo`(12개), `MakeMediaPort`(5개), `MakeLibraryRepo`(7개), `StyleRefPort`(3개)를 뒀다. `usecases.ts`와 `mapAssetSources.ts`의 함수는 자신과 하위 함수가 호출하는 메서드만 받는다.
- `store.ts`의 `createMakeStore`는 네 포트를 구현한 한 객체를 계속 반환하고, `ipc.ts`도 이 객체를 전달한다. 기존 호출부가 쓰는 `usecases.ts`의 `MakeStore` 타입은 다시 내보낸다.
- `infra/pngThumb.ts`에 64px 한도의 최근접 PNG 축소를 모았다. 제작 목록은 결과 이미지 전체를, `assets/scan.ts`의 등록 에셋 목록은 첫 프레임만 축소한다.
- 제작·에셋·의존성 관련 단위 테스트 40파일 811건과 main·web 타입 검사가 통과했다. 새 단위 테스트는 `readGame` 하나만 넘겨 `getGameMake`를 호출한다.
- 이 절은 `refactor(wp-2.2)` 커밋에 담았다.

## WP-2.3c · Python 마무리 파이프라인 (`tools/make/kinds/`)

- 새 `tools/make/kinds/finalize.py`가 `item.py`·`prop.py`에 거의 그대로 복사돼 있던 마무리 단계를 나눠 가진다. 다음 함수들이다.
  - `begin`: spec을 읽고 종류를 확인한 뒤 단계를 시작하고 review 폴더를 만든다.
  - `final_picture`: 04 그림을 읽고 `<char>.png`로 저장한다.
  - `picture_checks`: 팔레트·알파·외곽선 검사.
  - `aseprite_check`: Aseprite로 저장했다가 다시 내보내 원본과 같은지 확인한다.
  - `review_sheets`: 1·4배 크기로 밝은·어두운 바탕 검토 그림을 그린다.
  - `save_checks_and_finish`: checks.json을 쓰고 단계를 끝낸다.
- `item.py` 95→60줄, `prop.py` 103→68줄이 됐다. CLI(`python3 tools/make/item.py <dir> [--grip X Y]`, `prop.py … [--anchor] [--collision]`), 출력 파일, 검사 순서, 문장은 그대로다.
- 명세와 다른 점:
  - `material_tile.py`·`tileset.py`·`map.py`는 입력 검사와 실패 흐름이 item·prop과 달라 이번에 옮기지 않았다(`tileset.py`의 Aseprite 확인은 `np.array_equal`을 쓴다).
  - `kinds/` 아래 종류별 모듈(`character.py` 등)과 `pixel.py` `place(ctx)` 통일도 하지 않았다.
  - `load_spec_for_kind` 경량 로더 대신 `status.load`를 그대로 쓴다(읽는 파일을 바꾸지 않으려고).
- 테스트: `test_item.py`·`test_prop.py`가 Aseprite 실행을 가짜로 바꾸는 대상을 `item`·`prop` 모듈에서 `kinds.finalize`로 바꿨다. `python3 -m pytest tools/make/tests tools/animate tools/partrig/tests`는 791건 중 790건 통과다. 1건 실패(`test_core_mcp.py::Server::test_old_protocol_and_spec_entry`)는 Phase 0 게이트 때부터 있던 partrig 도구 목록 실패다.
- 커밋: `refactor(wp-2.3c)`. 이 절도 같은 커밋에 들어 있다.

## WP-3.4 · 제작·애니메이션 CLI와 partrig 연동

- `split.py`와 `clip.py`를 진입점으로 유지했다. 부위 분할은 `split_pkg`의 관절·분할·숨은 면·검수 모듈로, 애니메이션은 `clip_pkg`의 프레임 가져오기·걸음·리그·대기·검수 모듈로 옮겼다. 여러 뜻으로 쓰이던 `split.py`의 플래그는 CLI에서 계속 받고 내부 명령으로 나눠 실행한다. 진입 파일은 각각 76줄과 15줄이다.
- `rigmotion.py`와 `clip.py rigbuild`가 같은 partrig 미리보기와 비교용 리그 빌드를 호출한다. 호출마다 작업 루트를 전달하므로 프로세스 환경을 변경할 필요가 없다. 외곽선 검사와 `rigwhere`는 partrig의 데이터·팔레트 읽기를 공유한다. `rigwhere`는 공용 픽셀 조회 결과를 기존 JSON 형식으로 돌려준다.
- partrig의 특수 도구 5개는 `SPECIAL_HANDLERS` 표를 사용한다. 미리보기 도구는 이전과 같이 캐릭터 잠금 없이 실행한다. 명세의 패키지 구성에 더해 여러 단계가 함께 쓰는 좌표 계산과 요청 읽기·의존성 로드는 각각 별도 파일에 뒀다.
- Python 관련 테스트 791건을 실행했다. 첫 실행에서 발견한 래퍼·경로 호환 문제는 해당 3건을 다시 돌려 확인했다. 나머지 실패 1건은 작업 폴더에 이미 있던 `__pycache__` 검사였으며, 캐시 없는 복사본에서 통과했다. 두 CLI의 `--help`도 확인했다.
- 이 절은 `refactor(wp-3.4)` 커밋에 담았다.

## WP-3.5 · Godot 전투 런타임과 호스트 계약

- 8ms 엔진은 `arena_legacy.gd`로 분리해 보존했다. 앱 재생과 Godot 결과를 비교하는 기존 검사와 v1 아레나 내보내기가 이 엔진을 사용한다. `arena_runtime.gd`는 1ms 엔진을 담당하고 두 엔진은 `arena_view.gd`에서 입력·장면·그리기 코드를 공유한다.
- `arena.ts`의 두 `installArenaRuntime` 호출이 같은 엔진 선택을 전달한다. 실행 스냅샷과 기본 내보내기 장면은 선택된 엔진을 기존 `runtime.gd` 경로로 읽는다. 1ms 엔진은 스테이징된 `combat.gd`와 `judgment_draw.gd`를 원래 이름으로 읽고, 저장소 소스에서 실행할 때는 애드온 경로를 사용한다.
- `combat.gd`의 `validate_host`가 1ms 아레나와 `WorkbenchPlay`의 필드·메서드를 확인한다. `baked_effects.gd`는 `get_baked_anchor()`와 `get_attacker_z_index()`로 이펙트 위치와 그리기 순서를 받는다.
- Godot 13건, arena·combat 단위 10건, `arena.spec.ts`·`combat-lab.spec.ts` e2e 2건이 통과했다. 레거시 Godot 테스트에 v1 내보내기와 장면 실행 검사를 추가했고 이 테스트도 다시 통과했다.
- 이 절은 `refactor(wp-3.5)` 커밋에 담았다.

## WP-2.3d · 재질·타일셋 마무리와 픽셀 배치

- `material_tile.py`와 `tileset.py`는 `kinds/finalize.py`에서 단계 시작, 확정 그림 읽기, 팔레트 검사, 검사 파일과 단계 상태 기록을 공유한다. 요청과 진행 기록은 계속 `status.load`로 검증한다.
- 타일셋은 아이템·프롭과 Aseprite 저장·내보내기를 공유하고, 내보낸 RGBA 전체가 원본과 일치하는지 검사한다. 재질의 반복 미리보기와 타일셋의 섬 미리보기는 종류별로 만든다. CLI 명령, 출력, 검사와 안내 문장을 유지했다.
- 맵은 02단계의 색상표와 선택한 완성 에셋으로 배치 초안을 만든다. `status.prepare`로 배치 차례를 확인하고 사용한 에셋을 입력으로 기록하므로 `map.py`의 흐름을 유지했다.
- `KIND_PIXELS`의 배치 함수 다섯 개가 `PlacementContext`를 받는다. 재질 자르기 좌표는 `ctx.offset`으로 전달한다. 호출부가 쓰는 RGBA 배열, 캔버스 크기, 모양 검사와 실패 문장도 기존 반환값에 담는다.
- `python3 -m pytest tools/make/tests` 631건과 `maker.spec.ts`의 재질·타일셋·맵 e2e 14건이 통과했다.
- 이 절은 `refactor(wp-2.3d)` 커밋에 담았다.

## WP-3.1 · 뼈대 3D 화면과 SkeletonEditor 분해

- 3D 화면과 앞·옆·뒤 미리보기가 WebGL 렌더러 하나를 같이 쓴다. 에디터마다 WebGL 컨텍스트가 4개에서 1개로 줄었다. 새 `viewport/glHub.ts`의 렌더러는 화면 밖 캔버스에 그린다. 칸마다 그 캔버스의 왼쪽 아래에 자기 장면을 그린 뒤, 그 부분을 자기 2D 캔버스로 복사한다. 렌더러는 첫 칸이 열릴 때 만들어지고 마지막 칸이 닫힐 때 버려진다. 그래서 화면에 보이는 캔버스는 지금처럼 4개다.
  - 명세와 다른 점: 명세가 든 두 방법을 쓰지 않았다. 미리보기를 `projection.ts`로 그리는 2D 캔버스는 살 음영·반투명·격자를 다시 만들어야 했다. 옆 미리보기의 뼈 추가 놓기도 따로 다시 짜야 해서 동작 등가를 지키기 어려웠다. 한 캔버스를 `setScissor`로 나누려면 3D 칸과 미리보기 칸을 덮는 캔버스 하나가 있어야 해서, 칸 배치를 바꿔야 했다. 그래서 같은 three 장면을 렌더러 하나로 그리고 칸마다 복사하는 방식을 골랐다.
- 메시 풀: `viewport/figure.ts`가 살·뼈·관절·뼈 추가 표시를 종류별로 모아 두고, 그릴 때마다 위치와 재질만 바꾼다. 남는 것은 숨긴다. 캡슐 모양은 `굵기:길이`로 기억해 두고, 이번에 쓰이지 않은 것만 버린다. 그래서 가리키기나 끌기 한 걸음마다 메시를 새로 만들지 않는다.
- 3D 화면(`viewport/SkeletonCanvas3D.tsx` + `editStage.ts`)과 미리보기(`SkeletonOrthoPreview.tsx` + `previewStage.ts`)를 나눴다. 두 화면이 같이 하는 일은 `viewport/pane.ts`에 모았다. 장면, 카메라 맞추기, 화면 좌표, 뼈 추가 놓기다. 미리보기는 OrbitControls·TransformControls 없이 고정 카메라로 본다. 예전 미리보기도 이 둘을 요소 없이 만들어 쓰지 않았고, 축 손잡이는 붙지 않아 보이지 않았다. 색·크기·보기 방향은 `viewport/look.ts`에 모았다.
- `SkeletonEditor`(1,485줄)를 `editor/` 아래로 나눴다.
  - `useSkeletonHistory.ts`: 되돌리기·다시, 저장 줄, 초안, 뼈대 고치기.
  - `SkeletonBar.tsx`: 위 막대, 확인 창, 고칠 것 줄.
  - `SkeletonToolbar.tsx`: 도구 줄과 그 아래 한 줄.
  - `PoseMenu.tsx`: 자세 메뉴. 상태는 에디터가 갖고 있어 뼈 놓기와 자세 잡기를 오가도 남는다.
  - `BoneTree.tsx`, `BoneInspector.tsx`, `BodySlidersTab.tsx`, `ValidationTab.tsx`, `StageFoot.tsx`.
  - `useWorkHeight.ts`: 작업 칸 높이 재기. 렌더마다 재고 패널을 다시 관찰하는 순서는 예전과 같다.
  - `edits.ts`: 함께 쓰는 편집 함수.
  - 셸 `editor/SkeletonEditor.tsx`는 403줄이다.
- 명세와 다른 점:
  - 셸 300줄 목표는 채우지 못했다. 남은 것은 여러 칸이 같이 쓰는 상태(고른 뼈, 모드, 뼈 추가 놓기, 짝·아래 뼈)와 3D 칸 연결이다.
  - `useSaveQueue`는 연결하지 않았다. WP-1.5 기록대로 이 저장 줄은 DetailSettings가 기다리는 Promise 사슬이라 의미가 다르다.
  - 모듈 전역 `changesKept`는 `useSkeletonHistory.ts`로 옮기기만 했다. `SessionMemoryContext`로 옮기는 것은 WP-3.2에서 한다.
  - `maker-imports.test.ts`의 three 규칙을 "`viewport/` 아래 파일만 three를 가져온다"로 바꿨다.
- 새 테스트:
  - `maker-gl-hub.test.ts`(2건): 칸 4개가 렌더러 하나를 쓰고 마지막 칸과 함께 버리는지, 복사 위치가 맞는지.
  - `maker.spec.ts:397`: 캔버스 4개 모두에 뼈대가 실제로 그려졌는지(바탕과 격자보다 밝은 칸이 50개 넘는지) 확인한다.
- 테스트:
  - 타입 검사가 통과했다.
  - 관련 단위 테스트 16파일 236건(새 테스트 포함)이 통과했다.
  - `electron-vite build` 뒤 e2e `maker-management.spec.ts`·`maker-preview.spec.ts`·`maker.spec.ts`가 통과했다.
  - 알려 둘 점: `maker.spec.ts`를 제 트리에서 네 번 돌렸다. 두 번은 다른 테스트 하나가 실패했다(2230 프롭, 3005 맵). 둘 다 `expectCompactReview`의 그림 아래 끝이 창보다 8px 넘친 실패이고, 다음 두 번은 42건 모두 통과했다. HEAD 사본에서 두 번 돌렸을 때는 모두 통과했다. 실패한 두 화면은 뼈대 에디터를 열지 않고, 이 WP는 CSS를 바꾸지 않았다. 그래서 레이아웃을 한 번만 재는 검사가 흔들린 것으로 본다. 다만 Phase 3 게이트에서 다시 보면 좋다.
  - 앱에서 손으로 확인하지 않았다.
- 이 절은 `refactor(wp-3.1)` 커밋에 담았다.

## WP-3.2a · SessionMemoryContext

- 새 `wb/SessionMemoryContext.tsx`가 화면이 다시 열려도 남아야 하는 값을 앱 셸 한 곳에 둔다. 셸(`App`)이 Provider를 두고, 화면은 `useSessionSlot(이름, 만들기)`로 자기 칸을 받는다. `clear()`로 모두 비울 수 있다. Provider가 없으면(단위 테스트) 그 컴포넌트가 살아 있는 동안만 자기 저장소를 쓴다.
- 옮긴 것 다섯 곳:
  - `App`의 에셋 목록 검색·필터(`asset-list`)
  - 보내지 않은 뼈대 고치기(`skeleton-changes`, `editor/useSkeletonHistory.ts`)
  - `AssetsTab`의 빛 상태(`asset-light`)
  - `NewAsset`의 발을 바닥에 붙이기 되돌리기(`new-asset-grounded`)
  - `gym/SkillViews`의 마지막 전투 검사와 그 구독자(`combat-reports`)
- renderer의 모듈 전역 `new Map`/`new Set`은 이제 읽기만 하는 상수 두 개뿐이다(`CleanupTab`의 `SCOPES`, `ArenaReplay`의 `EMPTY`).
- 명세와 다른 점: 렌더러에는 게임을 지우는 화면이 없어서, `clear()`를 부르는 곳은 아직 없다.
- 테스트 갱신: 컴포넌트 함수를 직접 부르는 단위 테스트 네 개(`codex-assets-create`, `codex-final-drafts`, `codex-last-drafts`, `codex-recheck-drafts`)의 가짜 React에 `useContext: () => null`을 더했다. WP-1.5에서 `codex-skills-renderer`에 한 것과 같다.
- 새 테스트: `session-memory.test.ts`(2건).
- 테스트:
  - 타입 검사가 통과했다.
  - 관련 단위 테스트 8파일 224건이 통과했다.
  - `electron-vite build` 뒤 e2e `assets`·`skills`·`combat-lab` 18건이 통과했다. `maker`는 42건 중 31건 통과, 1건 실패(2585 재질, WP-3.1 절에 적은 `expectCompactReview` 8px 넘침)였고, 그 뒤 10건은 직렬 실행이라 돌지 않았다. (커밋 9e54dc6의 이 줄은 숫자가 틀려 다음 커밋에서 고쳤다.)
  - 이 8px 실패를 더 봤다.
    - HEAD 사본은 4번 모두 통과했다.
    - 이 작업 트리는 6번 중 3번 실패했다.
    - 이 코드를 HEAD의 예제 게임으로 돌리면 3번 중 1번 실패했다. 작업 폴더의 `examples/sprite-lab`에는 커밋되지 않은 변경이 있다.
    - 실패 때 화면의 '에이전트 실행'에는 이 컴퓨터의 실제 agent-team 팀원 목록이 보인다. `TeamHandoff`는 이 목록을 비동기로 읽는다.
    - 그래서 레이아웃을 한 번만 재는 검사가 팀 목록이 도착하는 시점에 따라 흔들린다고 본다. 다만 이 WP 변경과의 관련을 완전히 배제하지는 못했다.
    - 정정(2026-11-25, 사용자 조사): 3251df0에서도 5번 중 2번 재현된다. `TeamHandoff`가 늦게 나타나면 위 영역이 28px 커지는데, 스크롤은 그대로여서 그림 끝이 908px에서 936px로 밀린다. 이 WP와는 관계가 없다. 수정은 codex-a의 WP-0.7이 맡았다.
- 이 절은 `refactor(wp-3.2a)` 커밋에 담았다.

## WP-3.2b · AssetsTab 분해

- `AssetsTab.tsx`를 1,146줄에서 334줄로 줄였다. 나눈 것은 `assets/player/` 아래에 있다.
  - `useNormalLighting.ts`: 빛 상태와 세션 기억, 노멀맵 읽기, 빛 계산한 프레임, 뒤집힌 테두리, 빛 추가·지우기·옮기기.
  - `SpritePlayer.tsx`: 재생기.
  - `LightOverlay.tsx`: 무대 위 빛 손잡이, 끌기·화살표·꼬리표.
  - `LightCard.tsx`: 빛 카드. 칠 때마다 반영하는 숫자 칸을 함께 둔다.
  - `PaletteCard.tsx`, `AutoChecks.tsx`, `CheckRow.tsx`, `highlight.ts`(테두리 종류와 픽셀).
- 재생기 props 26개를 네 묶음으로 바꿨다: `{ asset, playback, lighting, overlay }`. `LightCard`는 `{ motion, lighting }` 두 개만 받는다. 키보드, 자동 재생 타이머, 목록 읽기는 셸에 그대로 두었다.
- 숫자 칸 합치기(WP-1.5에서 미룬 것): 빛 카드의 칸은 칠 때마다, `SkeletonFields`는 Enter나 칸을 벗어날 때, `StageView`는 입력이 멈춘 뒤 반영한다. 반영 시점이 달라서 합치지 않았다.
- 테스트:
  - 타입 검사가 통과했다.
  - 단위 `light`·`codex-assets-home`·`codex-assets-page` 23건이 통과했다.
  - `electron-vite build` 뒤 e2e `assets`(5건)와 `asset-intents`·`light`·`stage`(17건)가 통과했다.
  - 첫 실행에서 `light.spec.ts:240`(모서리로 끈 빛 손잡이가 무대 안에 남는지)이 한 번 실패했다. 그 파일만 다시 돌렸을 때와 같은 세 파일을 같은 순서로 다시 돌렸을 때는 모두 통과했다.
- 이 절은 `refactor(wp-3.2b)` 커밋에 담았다.

## WP-3.2c · StageView 분해

- `gym/StageView.tsx`를 859줄에서 308줄로 줄였다. 옮긴 것:
  - `playback.ts`: `Playhead`, `usePlayhead`, `useHitSound`, `useCurrentFrame`.
  - `stagePlacement.ts`: `placeTarget`, `atGap`.
  - `stageControl.ts`: `useStageControl`, 앱 조작 등록.
  - `stagePaint.ts`: `Live`, `activeWindows`, `drawLive`. 한 시각의 무대 그림을 그린다.
  - `stageLoop.ts`: `usePaintLoop`, rAF 루프.
  - `stageAssets.ts`: `useSheetInfo`, `useBitmaps`.
  - `NumberInput.tsx`, `StagePanels.tsx`(`Transport`, `IntentPanel`), `StageTimeline.tsx`(`TimelineView`).
- `StageViewProps` 26개를 `playhead`와 네 묶음으로 바꿨다: `cast`(공격자·피격자·대기 문구·맞는 프레임·거리), `show`(장면·결과·시드·연출값·스킬·seekKey·판정 상자·팔레트), `sound`(타격음·붙인 소리), `extras`(A/B 칸·전환·꼬리표·키 안내·바깥 타임라인·앱 조작). 호출부 네 곳(`EffectsLab`, `SkillSheet`, `AttemptStage`, `EffectFields`)을 바꿨다.
- 옮긴 것을 가져다 쓰는 17개 파일은 `StageView`를 거치지 않고 새 모듈에서 직접 가져온다. `codex-skills-renderer.test.ts`의 모의 모듈도 `StageView`·`NumberInput`·`playback`으로 나눴다.
- 명세와 다른 점:
  - 300줄 목표보다 8줄 많다.
  - `NumberInput`은 입력이 멈춘 뒤 범위 안으로 고쳐 반영한다. 다른 숫자 칸과 반영 시점이 달라서 합치지 않았다.
- 테스트:
  - 타입 검사가 통과했다.
  - `gym`·`skills`·`assets/play`를 쓰는 단위 테스트 10파일 118건이 통과했다.
  - `electron-vite build` 뒤 e2e `stage`·`effects-lab`·`skills`·`combat-lab`·`workbench-mcp`·`sounds`·`arena` 28건이 두 번(루프를 옮기기 전과 뒤) 통과했다.
- 이 절은 `refactor(wp-3.2c)` 커밋에 담았다.

## WP-3.1 후속 · 미리보기 끌기는 누름이 아님

- 미리보기 위에서 끌었다 놓아도 click이 와서, 큰 3D 화면이 그 방향으로 돌았다. WP-3.1 전의 `SkeletonViewport`도 같았다. 설계와 e2e의 뜻은 "누르면 큰 화면을 그 방향으로, 끌면 아무 일 없음"이다. Phase 0(aac6316)에서도 같은 검사가 미리보기 크기에 따라 통과하거나 실패했다.
- `viewport/previewStage.ts`: 누른 자리를 기억해 둔다. 누른 채 3px(`DRAG_START`)보다 많이 움직였으면 그 click은 무시한다. 뼈 추가 놓기 누름은 예전처럼 click으로 치지 않는다. 리드 승인(2026-11-25).
- 테스트: 타입 검사가 통과했다. `electron-vite build` 뒤 `maker.spec.ts`의 뼈대·자세 e2e 2건을 세 번 돌려 모두 통과했다. 미리보기를 그냥 누르는 경우는 e2e에 없다.
- 이어서(WP-0.7 뒤, 리드 요청) `maker.spec.ts` 뼈대 시험에 단계를 더했다. 옆 미리보기를 그냥 누르면 큰 화면이 '옆 보기'가 되고, 비스듬히를 누르면 돌아오는지 본다. 뼈대·자세 e2e 2건을 세 번 돌려 모두 통과했다. 이 줄은 `test(wp-3.1)` 커밋에 담았다.
- 이 절은 `fix(wp-3.1)` 커밋에 담았다.

## WP-0.7 · 팀 목록을 읽는 동안 검수 화면 위치 유지

- `TeamHandoff.tsx`는 목록을 읽는 동안 비활성 팀 선택 칸과 `팀 목록 읽는 중` 문구를 표시한다. 목록이 도착해도 선택 전에는 `팀원 선택` 문구의 너비를 쓴다. 팀 도구를 쓸 수 없다는 응답을 받으면 선택 칸을 숨긴다.
- `maker.spec.ts`는 맵 검수에서 첫 스크롤 뒤까지 팀 응답을 보류한다. 응답을 풀고 선택 칸이 활성화되면 다시 스크롤하지 않고 그림 아래 끝과 실행 버튼이 창 안에 있는지 검사한다. 복사 알림 검사는 팀 상태 문구와 구별하도록 알림 문구로 대상을 좁혔다. `agent-settings-fields.test.ts`는 읽는 중 비활성 상태와 팀 도구가 없을 때 선택 칸이 사라지는 동작을 확인한다.
- 검증은 `c894801`의 별도 작업 트리에서 했다. 수정 전에는 지연된 팀 응답을 풀자 그림 아래 끝이 창 높이 928px을 넘어 936px에 닿았다. 수정 후 타입 검사와 관련 단위 59건이 통과했고, `maker.spec.ts` 직렬 42건이 세 차례 모두 통과했다. 별도 한 차례는 뼈대 미리보기 끌기 검사에서 중단됐다. 이 실패는 수정 전에도 4회 중 1회 재현됐으며 `b121e84`에서 따로 수정했다.
- 이 절은 `fix(wp-0.7)` 커밋에 담았다.

## WP-3.2d · Progress 분해

- `assets/maker/Progress.tsx`를 828줄에서 395줄로 줄였다. 나눈 것은 `assets/maker/progress/` 아래에 있다.
  - `MakerImage.tsx`: 단계 그림과 알파 문제 표시. `Backdrop`·`ImageFn` 타입도 여기 있다.
  - `usePartEdit.ts`: 부위 고정·가리키기, 부위 고치기의 끌기·되돌리기·적용.
  - `CandidateReview.tsx`: 디자인 후보.
  - `JointsReview.tsx`: 관절 보기.
  - `PartsReview.tsx`: 예전 `SplitResult`.
  - `StepDetails.tsx`: 자세히 패널, `CheckList`, `StepImages`.
  - `RedoRequest.tsx`: 다시 요청 칸.
  - `StagePills.tsx`: 단계 알약과 결과 보기 토글.
  - `StageNotes.tsx`: 결과 옆 메모와 저장한 결정.
  - `stepNotes.ts`.
- 죽은 prop `navigation`을 지우고 `codex-todo-keyboard.test.ts`를 맞췄다.
- 테스트 갱신: 세 테스트(`codex-final-progress`, `codex-recheck-progress`, `maker-review-screens`)는 `Progress()`를 직접 불러 돌려받은 요소 트리를 따라간다. 새 `tests/unit/progress-pieces.ts`가 나눈 조각 중 훅이 없는 8개를 그 자리에서 펼쳐서, 따라가는 코드가 예전처럼 버튼과 글을 본다.
- 명세와 다른 점: 300줄 목표보다 95줄 많다. 남은 것은 결정 키, `act`, 위쪽 버튼 줄(확정·게임에 넣기·다시 요청), '지금 상태' 상자다. 이것들은 같은 상태를 여럿이 함께 쓴다.
- 테스트:
  - 타입 검사가 통과했다.
  - `Progress`와 조각을 쓰는 단위 테스트 10파일 179건이 통과했다.
  - `electron-vite build` 뒤 e2e `maker`·`todo`·`maker-preview`·`maker-management` 51건이 통과했다. `maker.spec.ts`는 WP-0.7(7430751)이 반영된 상태였다.
- 이 절은 `refactor(wp-3.2d)` 커밋에 담았다.

## WP-3.2e · SkillSheet·SkillTrack

- `SkillSheet`의 `jumpTarget`을 지웠다. 이 함수는 id·aria-label로 DOM에서 칸을 찾고, 접힌 이펙트 머리는 `head.click()`으로 펼쳤다. 이제 SkillSheet는 `focusTarget: { field, nonce }`를 들고 아래로 넘긴다. 칸을 가진 컴포넌트가 `skills/focusTarget.ts`의 `useFocusTarget`으로 자기 ref를 스크롤하고 포커스한다.
  - 합성 타격음·타격 정지·밀림: `SkillSheet`가 맡는다.
  - 번쩍임·흔들림: `SkillStagingFields`가 맡는다.
  - 붙인 소리: `SkillSoundFields`가 맡는다.
  - 이펙트: `SkillEffectFields`가 그 항목을 펼치고 머리에 포커스한다.
  - `NumberInput`에 `inputRef`를 더했다.
  - 예전처럼 요청은 한 번만 쓴다. 모든 값 창이 닫히면 요청을 지워서, 손으로 다시 열었을 때 옛 칸으로 가지 않는다.
  - 명세와 다른 점: 명세의 `section`은 따로 두지 않았다. `field`의 `kind`가 그 역할을 한다.
- `SkillTrack`의 조각 종류별 값 칸 다섯 가지를 `skills/feedbackEditors.tsx`의 `FEEDBACK_EDITORS: { [K in FeedbackKind]: FC<…> }`로 옮겼다. `FeedbackEditor`가 조각 종류로 찾아 그린다. 날 `<button className="btn …">` 12개는 `ui/Button`으로 바꿨다. 클래스와 속성은 같다.
- 줄 수: `SkillSheet` 461→445, `SkillTrack` 472→448(450 이하).
- 새 e2e 단계(`skills.spec.ts`): '피격 번쩍임 · 기본' 줄을 누르면 모든 값 창이 열리고 그 칸에 포커스가 간다. '합성 타격음 · 기본' 줄을 누르면 그 체크 칸에 포커스가 간다.
- 테스트:
  - 타입 검사가 통과했다.
  - `gym`·`skills`·`assets/play` 단위 10파일 118건이 통과했다.
  - `electron-vite build` 뒤 e2e `skills`·`effects-lab`·`combat-lab`·`sounds`·`stage`·`workbench-mcp` 27건이 통과했다. 새 단계를 넣은 `skills.spec.ts`를 두 번 더 돌려 12건 모두 통과했다.
- 이 절은 `refactor(wp-3.2e)` 커밋에 담았다.

## WP-3.2f · GymItemPage 분해와 WP-3.2 마무리

- `gym/GymItemPage.tsx`를 766줄에서 225줄로 줄였다. 나눈 것은 `gym/item/` 아래에 있다: `InputCard.tsx`, `ResultCard.tsx`, `ConfigCard.tsx`, `LogicAgentCard.tsx`, `LogicRequest.tsx`, `judgment.tsx`(`useJudgment`, `JudgmentRow`). `ignoreKey`는 `gym/keys.ts`로 옮겼다(`GymTab`, `StageView`가 가져다 쓴다). `InputCard`의 props 13개는 7개로 묶었다.
- 구독 승격: `LogicAgentCard`와 `LogicRequest`는 이 게임의 `gym` 변경을 각자 구독했다. 이제 `LogicGym`이 이미 듣던 `onChanged` 한 곳에서 `gymRevision`을 하나씩 올리고, 두 카드는 그 값이 바뀌면 다시 읽는다. 걸러 내는 조건(같은 게임의 `gym` 범위)은 그대로다.
- WP-3.2 수용 기준을 확인하며 props가 10개를 넘는 것을 묶었다.
  - `Progress`: `autoContinue`·`queued`·`onOpenSettings`를 `run`으로 묶었다. 호출부는 `TodoTab`, `AssetPage`, 단위 테스트 1곳이다.
  - `PartsReview`: `picture`·`parts` 묶음.
  - `RedoRequest`: `actions` 묶음.
  - `TimelineView`: `sound`·`nav` 묶음.
- WP-3.2 전체 확인:
  - 모듈 전역 가변 `Map`은 0건이다(3.2a).
  - 나눈 파일은 모두 450줄 이하다. 가장 긴 것은 `SkillTrack` 448줄, `SkillSheet` 445줄이다.
  - 줄 수 목표: `AssetsTab` 334(≤350)·`GymItemPage` 225(≤250)는 맞췄다. `StageView` 308(≤300)·`Progress` 395(≤300)는 넘는다.
  - 하지 않은 것: WP-2.3b 기록에서 WP-3.2로 미룬 `NewAsset`의 남은 종류 분기(크기 문제 문장, 캐릭터 전용 뼈대·부위, 맵 설명)는 이번에도 손대지 않았다. 명세의 WP-3.2 대상 목록에 없다.
- 테스트:
  - 타입 검사가 통과했다.
  - `gym`·`skills`·`assets/play`·`Progress`를 쓰는 단위 20파일 297건이 통과했다.
  - `electron-vite build` 뒤 e2e `maker`·`todo`·`stage`·`effects-lab`·`skills`·`sounds`·`smoke`·`bug-memos` 73건이 통과했다.
- 이 절은 `refactor(wp-3.2f)` 커밋에 담았다.

## WP-3.3a · 공용 계약과 화면 상태 분리

- 공유 계약을 `shared/contracts/`의 shell·assets·gym·maker·mcp·api로 옮겼다. `types.ts`는 기존 import 경로를 위한 재내보내기만 맡는다.
- 제작 단계는 `MakerStageState`, 실험 메모는 `ExperimentNote`로 이름을 바꿨고, `BodyKind`는 뼈대 정의 한 곳에서 가져온다. 캐릭터 제작 시점은 `CharacterCameraView`로 이름을 바꿨다. 이미 쓰는 `CameraView`와 허용값이 다르므로 두 계약을 각각 유지한다.
- 그림 진단, 부위 검토, 조건 반복표 계산을 사용하는 렌더러 폴더로 옮겼다. 상태 규칙은 `assetsStatus.ts`와 `gymStatus.ts`로 나눴다. `formatTime`은 기존 현지 시각을 기본값으로 쓰고, 테스트할 때 UTC 오프셋을 받을 수 있다.
- 타입 검사와 관련 단위 9파일 98건이 통과했다.

## WP-3.3b · preload 도메인 API와 스킬 검사 입력

- preload는 config·assets·maker·gym·agents·events 네임스페이스와 기존 평면 이름에 같은 함수를 노출한다. IPC 채널과 이벤트 해제 방식은 그대로다. 호출자가 없는 `makerSaveItem` IPC를 제거했다.
- `saveSkillChecks`는 `SkillChecksFile` 또는 `kind: 'adopt'`인 명령을 받는다. 채택은 네임스페이스를 사용하며, 기존 보고서의 해시와 생성 시각을 확인한다.
- 타입 검사와 관련 단위 5파일 87건이 통과했다.

## WP-3.3c · Workbench MCP 핸들러 분리

- 상태·에셋·스킬·Gym·실험 핸들러를 `main/mcp/handlers/`로 옮겼다. `ops.ts`에서 도구 스키마 검사, 순차 실행과 오류 응답을 처리한다.
- 에셋 목록 조회, 이펙트·스킬 저장, 실험 만들기는 호출마다 한 번 읽은 에셋 목록으로 참조를 검사한다. 스킬 저장에 쓰는 소리 목록도 같은 조회 결과에서 가져온다. 도메인 저장 함수의 검사는 유지한다.
- 타입 검사와 Workbench MCP 단위 10건이 통과했다.

## WP-3.3d · Gym 실행 결과와 arena 진입점 분리

- `playArena`는 스킬에 저장된 전달 설정에 따라 기존 v1 또는 v2 엔진을 실행한다. `runArenaChecks`는 기존 8ms 엔진으로 세 가지 비교 검사를 돌린다. 두 함수는 입력 검사와 내보내기 파일 준비를 공유한다.
- Gym 실행, 입력 삭제, 판단 저장과 새 장면 만들기는 실패 시 `{ ok: false, message }`를 돌려준다. 새 장면을 만든 뒤 Godot 편집기를 열지 못하면 성공 결과에 안내문을 담는다. MCP는 Gym 응답을 기존 도구 응답 형식으로 돌려준다.
- 타입 검사, 전체 단위 1,656건(4건 건너뜀), Godot 13건이 통과했다. E2E는 110건이 첫 실행에서 통과했다. 별도 작업 트리의 기본 Python에 Pillow와 NumPy가 없어 애니메이션 한 건은 `WB_TEST_PYTHON`으로 의존성이 설치된 Python을 지정해 재실행했고 통과했다.

## WP-3.2b 후속 · 배율을 바꾼 뒤 빛 원이 무대 밖으로

- Phase 3 게이트에서 `light.spec.ts:240`이 `--repeat-each=4`로 32번 중 3번 실패했다(16b2bc4). 3251df0에서는 32번 모두 통과했다. 실패한 곳은 255행이다. 가장 큰 배율로 바꾼 직후 빛 원의 왼쪽 끝이 무대보다 81px 왼쪽에 있었다.
- 원인: 빛 원의 자리는 무대 안 스프라이트 상자의 위치(`spriteAt`)로 계산한다. 배율이 바뀌면 이 상자가 옮겨지는데, 새 위치는 `ResizeObserver`가 알려 줄 때에야 다시 잰다. 그 알림의 `setState`는 클릭 처리 밖이라 그다음 화면 그리기 뒤에 반영된다. 그 사이의 화면에서는 작은 배율 때의 위치로 원을 놓아 무대 밖에 그린다. 측정 코드는 3251df0와 같다. 그래서 경쟁은 그 전부터 있었고, 3.2b가 `Player`를 `SpritePlayer`·`LightOverlay`로 나누면서 렌더 시점이 바뀌어 드러났다고 본다.
- 고친 것: `assets/player/SpritePlayer.tsx`가 배율이 바뀐 커밋 안에서 `useLayoutEffect`로 스프라이트 위치를 바로 다시 잰다. 클릭 처리 안에서 고쳐진 위치가 반영되므로, 그다음 화면부터 맞다. 관찰자는 그대로 두어 창 크기 변화를 맡는다.
- 테스트: 웹 타입 검사가 통과했다. `electron-vite build` 뒤 `light.spec.ts --repeat-each=6`을 두 번 돌려 96건 모두 통과했다. `assets`·`stage` e2e 11건, 단위 `light`·`codex-assets-home` 22건이 통과했다.
- 이 절은 `fix(wp-3.2b)` 커밋에 담았다.
