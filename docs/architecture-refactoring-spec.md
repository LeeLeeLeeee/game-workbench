# game-workbench 아키텍처 리팩터링 명세서 (Specification)

작성일: 2026-11-24 · 근거 문서: [architecture-review.md](architecture-review.md) · 기준 커밋: `f44c024` (`combat-tools`)

---

## 0. 범위, 비목표 및 전역 불변 조건

### 0-1. 목표
`docs/architecture-review.md`에서 도출한 Phase 0~3 개선 계획을 **구현 가능한 작업 단위(Work Package), 정확한 타입·파일 계약, 수용 기준(Acceptance Criteria), 검증 절차**로 명세한다.

### 0-2. 비목표 (명시적 금지 사항)
1. **외부 상태관리/DI 프레임워크 미도입**: Redux, Zustand, MobX, TanStack Query, InversifyJS, NestJS, ORM 등을 추가하지 않는다.
2. **디스크 파일 계약 하위 호환 파괴 금지**: 기존 게임 폴더(`<game>/.workbench/`, `art/make/`, `assets/`, `gym/`)의 v1/v2 JSON, `.aseprite`, `asset.json`, `decisions.json`, `status.json`, `experiment.json` 스키마를 깨뜨리지 않는다.
3. **Human-in-the-Loop 원칙 유지**: 저장/확정/등록/애니메이션 게시/실험 채택의 소유권 경계(앱 vs 에이전트)를 변경하지 않는다.
4. **기능 변경 혼입 금지**: Phase 0의 확인된 버그 수정을 제외하고, Phase 1~3은 순수 구조 리팩터링으로 동작 등가(behavior-preserving)를 유지한다.

### 0-3. 전역 불변 조건 (Global Invariants)
- **INV-1 (순수 코어)**: `app/src/shared/`는 `node:*`, `electron`, `react`, `three`, `window`, `document`, `process`, `Date.now()`를 직접 참조하지 않는다(`mcpSchemas.ts`의 `zod` import만 예외).
- **INV-2 (무순환 의존)**: Phase 1 완료 후 `app/src/shared/`와 `app/src/main/` 양쪽 모두 **런타임(값) 순환 의존 0건**을 CI/단위 테스트로 강제한다.
- **INV-3 (경로 격리)**: 게임 폴더 밖 접근 및 심볼릭 링크 탈옥은 모든 경로에서 거부된다.
- **INV-4 (원자적 쓰기)**: 앱과 Python 도구가 쓰는 모든 JSON 파일은 임시 파일 기록 후 `rename`/`os.replace`로 교체한다.
- **INV-5 (게이트 통과)**: 각 Work Package(WP) PR/커밋은 아래 기준 중 해당 영역 명령이 모두 통과해야 병합 가능하다.
  - TS 타입/단위: `cd app && npm run typecheck && npm test`
  - Python 도구: `python3 -m pytest tools/make/tests tools/animate tools/partrig/tests`
  - Godot 런타임(해당 시): `cd app && npm run test:godot`
  - E2E(Phase 2~3 UI/IPC 변경 시): `cd app && npm run test:e2e`

---

## 1. Phase 0 — 긴급 버그 및 계약 드리프트 수정

Phase 0은 **구조 변경 없이 즉시 반영 가능한 결함 6건**을 해결한다. 각 항목은 독립 커밋으로 배포 가능하다.

### WP-0.1: `tools/gym/gym.py` E5 이펙트 스타일 및 v2 `feedbacks` 검증 보완
- **대상 파일**: `tools/gym/gym.py`
- **현재 결함**:
  - `gym.py:22` `STYLES = {'ring', 'dust', 'sparks', 'trail', 'sheet'}`가 Wave 3(E5) 스타일 4종(`'slash'`, `'lines'`, `'orb'`, `'streak'`)을 누락.
  - `gym.py:109–128`이 v2 `skill.feedbacks[]` 안의 `kind == 'effect'`/`kind == 'sound'` 참조를 검증하지 않음.
  - `gym.py:50`의 시도 폴더 정규식 `^a[1-9][0-9]*$`가 TS(`experiments.ts:139`, `mcpSchemas.ts:14`)의 `^a[1-9][0-9]{0,3}$`와 불일치.
- **명세**:
  1. `STYLES`를 `{'ring', 'dust', 'sparks', 'trail', 'slash', 'lines', 'orb', 'streak', 'sheet'}`로 확장한다(Phase 1에서 `shared/rules/playRules.json` 읽기로 교체 예정).
  2. `attempt()` 정규식을 `^a[1-9][0-9]{0,3}$`로 맞춘다.
  3. `validate_bundle()`에서 `skill.get('feedbacks')`가 존재하면 아래를 검증한다:
     - `list` 타입이며 길이 `<= 32`.
     - 각 원소가 `dict`이고 `kind == 'effect'`이면 `effect in ids` 및 `attach in ATTACH` 확인.
     - `kind == 'sound'`이면 `ID.fullmatch(str(piece.get('sound', '')))` 및 `volume` 정수 `0..100` 확인.
     - `kind in ('hitstop', 'shake', 'flash')`이면 기본 필수 키 타입 검증.
- **수용 기준**:
  - E5 4종(`slash`/`lines`/`orb`/`streak`)을 포함한 v2 이펙트 번들로 `gym.py check`·`gym.py result` 성공.
  - `skill.feedbacks`에 묶음에 없는 `effect` ID를 넣으면 `Fail`로 거절.
  - 단위 테스트 `tools/gym/test_gym.py` 신규 추가 및 통과.

### WP-0.2: `mcpSchemas.ts` `save_skill` v2 예시 수정 및 설명 예시 자동 회귀 테스트
- **대상 파일**: `app/src/shared/mcpSchemas.ts`, `app/src/shared/mcpCatalog.ts`, `app/tests/unit/workbench-mcp.test.ts`
- **현재 결함**:
  - `mcpSchemas.ts:266`의 `TOOL_TEXT.save_skill.description` 내 JSON 예시가 v1(`hitbox` 단수, `combat` 없음)이라 `TOOL_ARGS.save_skill.safeParse`에 실패.
  - `mcpCatalog.ts:29`의 `save_effect` 요약 문구가 E5 4종을 누락.
- **명세**:
  1. `TOOL_TEXT.save_skill`의 JSON 예시를 `save_effect`와 동일하게 상수 객체(`skillExample`)로 정의하고 v2 필수 필드(`hitboxes: [{ fromFrame, toFrame, group, x, y, width, height }]`, `combat: { delivery: { kind: 'melee' }, ... }`)를 포함시킨다.
  2. `mcpCatalog.ts:29` 요약을 8종 재료 + 시트까지 반영하도록 갱신한다.
  3. `mcpSchemas.ts`의 누락된 상한/패턴 검증을 `playAssets.ts`/`combat.ts`/`arena.ts`/`skillFeedback.ts`와 일치시킨다:
     - `combat`: `flashColor` → `hex`, `stunMs`/`recoveryMs`/`knockMs`/`dashDistance`/`dashMs`/`flashStrength` 경계값.
     - `curve`: `opacity` `<= 1`, `hits.group` `<= 9999`, `fromAgeMs`/`toAgeMs` `<= 600000`, `anchors` 키 패턴 및 `-256..256`.
  4. `workbench-mcp.test.ts`에 `save_effect`·`save_skill` 설명 내 예시 JSON을 파싱해 `parseToolArgs`로 검증하는 테스트를 추가한다.
- **수용 기준**: `TOOL_TEXT.save_skill`/`save_effect`의 예시 JSON이 `parseToolArgs`에서 `{ ok: true }` 반환.

### WP-0.3: Renderer 의존성 배열 누락 Effect 6곳 수정 및 `useAutoContinue` 동기화
- **대상 파일**:
  - `app/src/renderer/assets/maker/SkeletonEditor.tsx` (`:371–394`, `:536–548`)
  - `app/src/renderer/assets/AssetsTab.tsx` (`:339–378`, `:695–700`)
  - `app/src/renderer/assets/maker/Progress.tsx` (`:462–479`)
  - `app/src/renderer/gym/StageView.tsx` (`:367–383`)
  - `app/src/renderer/ui/useAutoContinue.ts`
- **명세**:
  1. **키보드 리스너 3곳** (`SkeletonEditor.tsx:536`, `AssetsTab.tsx:339`, `Progress.tsx:462`): 핸들러 본문을 `latestKey = useRef(...)`에 저장하고 `useEffect(() => { window.addEventListener('keydown', ...); return () => ... }, [])`로 **마운트당 1회만 등록**한다.
  2. **레이아웃 측정 2곳**:
     - `SkeletonEditor.tsx:371–394`: `useLayoutEffect`에 의존성 배열(`[]` + 패널 마운트 트리거가 필요하면 `view.locked`/`tab` 등 최소 의존성만)을 부여해 드래그 매 프레임마다 `ResizeObserver`와 `window resize` 리스너를 재생성하지 않도록 수정한다.
     - `AssetsTab.tsx:695–700`: `ResizeObserver` 기반으로 1회 구독하거나 실제 크기 변화 의존성(`[imgWidth, imgHeight, zoom]`)을 명시한다.
  3. **`StageView.tsx:367–383`**: `live.current` 동기화는 렌더 본문 또는 `[playhead, props의 실제 드로우 의존성]`으로 제한해 무관한 상위 리렌더에서 매번 `playhead.request()`가 발사되지 않게 한다.
  4. **`useAutoContinue.ts`**: `AgentDestination.tsx:11`과 동일하게 `agent-settings-saved` 이벤트를 구독해 설정 창 변경이 즉시 반영되도록 수정한다(Phase 1에서 `AgentSettingsContext`로 통합).
- **수용 기준**:
  - 기존 전체 Vitest 단위 테스트 통과 + `useAutoContinue` 설정 변경 반영 단위 테스트 추가.
  - `SkeletonEditor` 드래그 시 `ResizeObserver` 생성 횟수 1회 유지.

### WP-0.4: `tools/animate/partcheck.py` 캐릭터 종속 RGB 상수 제거
- **대상 파일**: `tools/animate/partcheck.py`, `tools/animate/motion_check.py`, `tools/animate/test_clip.py` (또는 관련 테스트)
- **현재 결함**: `partcheck.py:16`에 `EYE = (0xe8, 0xc4, 0x5a), CORE = (0xc0, 0x60, 0x2e)`가 하드코딩되어 모든 캐릭터의 `measure()` 결과에 `want_eye`/`want_core`를 삽입.
- **명세**:
  1. `measure(..., landmarks: dict[str, tuple[int, int, int]] | None = None)` 선택 파라미터로 일반화한다.
  2. 기본값 `landmarks=None`일 때는 `want_*` 키를 생성하지 않으며, 호출자(`motion_check.py`)가 캐릭터 메타데이터 또는 명시적 landmark 맵이 있는 경우에만 전달한다.
  3. `partcheck.py` 모듈 최상위에서 `EYE`, `CORE` 상수를 제거한다.
- **수용 기준**: `pytest tools/animate` 통과 + 임의 팔레트 캐릭터 픽스처에서 `want_eye`/`want_core`가 강제 주입되지 않음.

### WP-0.5: `tools/make/rig2d.py`의 `aseprite_io` 경유 통일
- **대상 파일**: `tools/make/rig2d.py` (`:416`), `tools/make/aseprite_io.py`
- **현재 결함**: `rig2d.py:416`이 `subprocess.run(["aseprite", ...])`를 직접 호출해 Workbench `.aseprite-bridge` 환경에서 실패.
- **명세**:
  1. `aseprite_io.py`에 `run_script(script_path: Path, job: dict, work_dir: Path, bridge_dir: Path | None = None)` 또는 `build_rig(...)` 경로를 추가하되, 브리지가 활성화된 경우 브리지 프로토콜을, 로컬 환경에서는 기존 `aseprite -b`를 사용하도록 통일한다(브리지 허용목록 확장이 필요하면 `main/maker/asepriteBridge.ts`에 `rig-build` 오퍼레이션 추가 또는 `rig2d.py`가 `partrig` `rig_new` 경로로 위임).
  2. `rig2d.py`에서 직접 `"aseprite"` 문자열 호출을 제거한다.
- **수용 기준**: `pytest tools/make/tests` 통과 + `rg 'subprocess.*aseprite' tools/make/` 결과가 `aseprite_io.py` 1곳만 반환.

---

## 2. Phase 1 — 경계 정리, 순환 의존 절단, 공용 인프라 통합

Phase 1의 목표는 **모듈 간 잘못된 의존 방향을 바로잡고, 11곳~25곳에 복제된 저수준 인프라를 단일 진실 원천으로 통합**하는 것이다.

### WP-1.1: `app/src/shared/` 4각 런타임 순환 의존 절단 및 공용 검증기 통합
- **대상 파일**:
  - 신규: `app/src/shared/validators.ts`, `app/src/shared/play/types.ts`
  - 수정: `app/src/shared/playAssets.ts`, `app/src/shared/combat.ts`, `app/src/shared/arena.ts`, `app/src/shared/arenaCombat.ts`, `app/src/shared/skillFeedback.ts`, `app/src/shared/maker/{spec,map,tileset,files}.ts`
- **계약 설계**:
  1. `app/src/shared/validators.ts` (리프 모듈 — 내부 import 0건):
     ```ts
     export const HEX_COLOR = /^#[0-9a-f]{6}$/
     export const PLAY_ID = /^[a-z][a-z0-9-]{0,47}$/
     export const EVENT_ID = /^[a-z][a-z0-9_]{0,47}$/
     export const ASSET_NAME = /^[a-z][a-z0-9_]{1,31}$/

     export function isRecord(v: unknown): v is Record<string, unknown>
     export class FieldReader {
       readonly problems: string[]
       constructor(raw: unknown, problems?: string[])
       str(key: string, opts?: { max?: number; pattern?: RegExp; label?: string }): string
       int(key: string, min: number, max: number, label?: string): number
       num(key: string, min: number, max: number, label?: string): number
       bool(key: string, fallback?: boolean): boolean
       oneOf<T extends string>(key: string, values: readonly T[], label?: string): T
     }
     ```
  2. `app/src/shared/play/types.ts` (리프 타입/상수 모듈 — `validators.ts` 외 값 import 0건):
     - `EffectStyle`, `ProceduralStyle`, `EffectBody`, `EffectLayer`, `EffectFile`, `SkillFile`, `CombatSettings`, `CombatBox`, `FrameBox`, `Delivery`, `SkillDelivery`, `DEFAULT_COMBAT`, `DEFAULT_DELIVERY` 등 4개 모듈이 상호 참조하던 타입·기본 상수를 이동.
  3. **의존 방향 (DAG 강제)**:
     ```
     validators.ts ──▶ play/types.ts ──▶ skillFeedback.ts ──▶ combat.ts ──▶ arena.ts ──▶ arenaCombat.ts ──▶ playAssets.ts (facade re-export)
     ```
     - 기존 import 경로(`from '../shared/playAssets'` 등)는 re-export로 100% 유지.
     - `skillFeedback.ts`의 복제 `class Fields` 삭제 후 `FieldReader` 사용.
- **수용 기준**:
  - `app/tests/unit/architecture-cycles.test.ts` 신규 추가: `app/src/shared/` 및 `app/src/main/`의 모든 `.ts` 파일에 대해 값-레벨 import 그래프 DFS로 **순환 0건**을 자동 검증.
  - 기존 `npm run typecheck && npm test` 전부 통과.

### WP-1.2: 교차 언어 JSON 규칙표 확장 (`playRules.json`, `workflowRules.json`)
- **대상 파일**:
  - 신규: `app/src/shared/rules/playRules.json`, `app/src/shared/rules/workflowRules.json`
  - 이동/유지: `app/src/shared/maker/tilesetRules.json` (기존 참조 호환 유지)
  - 수정: `app/src/shared/playAssets.ts`, `app/src/shared/mcpSchemas.ts`, `app/src/shared/maker/steps.ts`, `tools/gym/gym.py`, `tools/make/status.py`
- **데이터 계약**:
  1. `app/src/shared/rules/playRules.json`:
     ```json
     {
       "version": 1,
       "idPattern": "^[a-z][a-z0-9-]{0,47}$",
       "attemptPattern": "^a[1-9][0-9]{0,3}$",
       "proceduralStyles": ["ring", "dust", "sparks", "trail", "slash", "lines", "orb", "streak"],
       "effectStyles": ["ring", "dust", "sparks", "trail", "slash", "lines", "orb", "streak", "sheet"],
       "attachModes": ["attacker", "target", "contact", "ground"],
       "deliveryKinds": ["melee", "dash", "projectile", "area"],
       "limits": {
         "maxSounds": 16,
         "maxSoundFrame": 63,
         "maxFeedbacks": 32,
         "maxGroup": 9999,
         "maxAgeMs": 600000
       }
     }
     ```
  2. `app/src/shared/rules/workflowRules.json`:
     - `kindSteps`: `Record<ReadyAssetKind, StepId[]>`
     - `cameraKinds`: `ReadyAssetKind[]`
     - `retiredSteps`: `string[]`
     - `pictureChecks`: `string[]`
     - `causes`: `string[]`
     - `stepRules`: 각 step ID별 `gateChecks`, `confirmChecks`, `carryImage`/`carryImages`, `fix` 정책.
  3. Python(`tools/gym/gym.py`, `tools/make/status.py`)은 `tools/make/tileset_geometry.py:7`과 동일한 패턴으로 `REPO / 'app/src/shared/rules/*.json'`을 직접 로드한다.
- **수용 기준**:
  - TS와 Python 모두 하드코딩된 `STYLES`, `ATTACH`, `KIND_STEPS`, `STEP_RULES`, `PICTURE_CHECKS` 중복 테이블 삭제.
  - `app/tests/unit/cross-language-rules.test.ts` 및 `pytest`에서 규칙표 로드 및 일치 검증 통과.

### WP-1.3: `main/agents/orchestrator.ts` 분리 (`agents/ipc.ts` 계층 역전 해소)
- **대상 파일**:
  - 신규: `app/src/main/agents/orchestrator.ts`
  - 수정: `app/src/main/agents/ipc.ts`, `app/src/main/index.ts`, `app/src/main/maker/ipc.ts`, `app/src/main/assets/ipc.ts`, `app/src/main/gym/ipc.ts`, `app/src/main/maker/finish.ts` (신규 또는 `assets/transfer.ts`로 `finishMake` 이동)
- **계약 설계**:
  ```ts
  export interface AgentOrchestrator {
    runOf(target: AgentTarget): AgentRunView | null
    waiting(target: AgentTarget): number | undefined
    reviewCount(): number
    start(target: AgentTarget, agent: AgentId, wanted?: () => boolean): Promise<AgentStartResult>
    stop(target: AgentTarget): Promise<ActionResult>
    continueAfterDecision(target: AgentTarget): Promise<AutoRun>
    logOf(target: AgentTarget): AgentRunLog | null
    shutdown(): Promise<void>
  }

  export function createAgentOrchestrator(deps: {
    ctx: Pick<MainContext, 'emit' | 'getWindow'>
    repoDir: string
    userDataDir: string
    resolveTarget: TargetResolver // Phase 2에서 AgentTargetRegistry로 승격
  }): AgentOrchestrator
  ```
- **규칙**:
  - `main/index.ts`가 `orchestrator = createAgentOrchestrator(...)`를 생성하고 `registerConfigIpc`, `registerAssetsIpc`, `registerGymIpc`, `registerMakerIpc`, `registerAgentIpc`에 주입한다.
  - **`*/ipc.ts` 파일이 다른 `*/ipc.ts` 파일을 import하는 것을 전면 금지**한다(아키텍처 테스트로 강제).
  - `finishMake`는 `maker/`로 이동하고 `agents/`에서 제거한다.
- **수용 기준**:
  - `agents/ipc.ts`가 100 LOC 이하의 순수 IPC 등록 어댑터로 축소.
  - `rg "from '.*\/ipc'" app/src/main/` 결과 0건(`main/index.ts` 제외).
  - `agent-queue.test.ts`, `agent-runner.test.ts`, `agent-launch.test.ts` 전부 통과.

### WP-1.4: Main 공용 인프라 계층 통합 (`app/src/main/infra/`)
- **대상 파일**:
  - 신규:
    - `app/src/main/infra/pathGuard.ts`
    - `app/src/main/infra/jsonStore.ts`
    - `app/src/main/infra/godotRunner.ts`
  - 수정: `workbench.ts`, `maker/{store,management,palette,asepriteBridge}.ts`, `assets/{transfer,animation,playAssets,sounds}.ts`, `gym/{experiments,bugMemos,playConnection,skillLook,runner,arenaRuntime}.ts`, `watch.ts`
- **계약 설계**:
  1. `infra/pathGuard.ts`:
     ```ts
     export interface ResolveInsideOptions {
       mustExist?: boolean
       mustBeFile?: boolean
       allowSymlink?: boolean // default false
       label?: string
     }
     /** Resolves `rel` under `root`, verifying realpath containment (and ancestor realpath when !mustExist). Throws Error with Korean message on escape. */
     export function resolveInside(root: string, rel: string, opts?: ResolveInsideOptions): string
     export function assertSafeSegment(segment: string, pattern: RegExp, message: string): string
     ```
     - 기존 11개 파일의 수동 `lstatSync`+`realpathSync`+`startsWith` 코드를 전부 `resolveInside`로 교체.
  2. `infra/jsonStore.ts`:
     - `writeJsonAtomic(file, data)` (PID + timestamp temp 파일 + `renameSync`), `readJsonOptional(file)`, `updateJsonAtomic(file, read, mutate)`, `sha256(bytes)`, `sha256File(file)`.
     - `workbench.ts`는 `infra/jsonStore.ts`를 위임.
  3. `infra/godotRunner.ts`:
     ```ts
     export interface HeadlessGodotOptions {
       executable: string
       cwd: string
       args: string[]
       timeoutMs?: number        // default 30_000
       signal?: AbortSignal
       ensureImportGamePath?: string
       captureLimitBytes?: number // default 30_000
     }
     export interface HeadlessGodotResult {
       code: number | null
       timedOut: boolean
       aborted: boolean
       spawnError: Error | null
       stdout: string
       stderr: string
       combinedTail: string
     }
     export function runGodotHeadless(opts: HeadlessGodotOptions): Promise<HeadlessGodotResult>
     export function ensureGodotImported(executable: string, gamePath: string): Promise<void>
     ```
     - `gym/runner.ts`와 `gym/arenaRuntime.ts`의 이중 `runHeadless`를 `infra/godotRunner.ts` 1개로 통합.
  4. **브리지 책임 분리 (`asepriteBridge.ts`)**:
     - `asepriteBridge.ts`의 `operation: 'review'` 처리를 `app/src/main/infra/reviewBridge.ts`(또는 `bridgeRouter.ts` + `asepriteHandler` + `reviewHandler`)로 분리하여, Aseprite 실행 핸들러가 `script`/`run`을 무시하는 LSP 위반을 제거한다.
     - `watch.ts:200`의 `syncAsepriteHosts` 암묵 호출을 `main/index.ts`의 게임 목록 변경 콜백으로 명시화한다.
- **수용 기준**:
  - 경로 탈옥/심볼릭 링크 우회 단위 테스트(`path-guard.test.ts`: `..`, 절대경로, 내부 심볼릭 링크, 존재하지 않는 하위 경로의 심볼릭 부모) 통과.
  - `gym/runner.ts`와 `gym/arenaRuntime.ts` 중복 spawn 제거 및 `npm test` / `npm run test:godot` 통과.

### WP-1.5: Renderer 공통 데이터·입력·설정 훅 통합
- **대상 파일**:
  - 신규:
    - `app/src/renderer/wb/WorkbenchClientContext.tsx`
    - `app/src/renderer/wb/useWorkbenchQuery.ts`
    - `app/src/renderer/wb/useSaveQueue.ts`
    - `app/src/renderer/wb/AgentSettingsContext.tsx`
    - `app/src/renderer/ui/NumberField.tsx`
  - 수정: `app/src/renderer/input.ts`, `app/src/renderer/App.tsx`, `app/src/renderer/ui/{AgentDestination,useAutoContinue,decisionKeys,FloatingPanel}.ts(x)`, `app/src/renderer/useDebounced.ts`, `app/src/renderer/skills/autosave.ts`
- **계약 설계**:
  1. `WorkbenchClientContext`: 기본값 `window.wb`, 훅 `useWb(): WorkbenchApi` 제공. 신규/리팩터링 컴포넌트는 전역 `window.wb` 대신 `useWb()` 사용(테스트에서 Provider로 손쉽게 모킹).
  2. `useWorkbenchQuery<T>`:
     ```ts
     export function useWorkbenchQuery<T>(
       fetcher: (wb: WorkbenchApi) => Promise<T>,
       deps: readonly unknown[],
       opts?: { gameId?: string | null; scopes?: readonly ChangeScope[]; debounceMs?: number; enabled?: boolean }
     ): { data: T | null; loading: boolean; error: string | null; reload: () => void }
     ```
     - 내부에 `alive` 가드 + 단조 증가 `requestId` + single-flight `again` 루프 + `wb.onChanged` 스코프 필터링을 내장하여 25+곳의 중복 구독 보일러플레이트를 점진 대체.
  3. `useSaveQueue<T>`: 400ms 디바운스 + 직렬 실행 + 언마운트 flush + 실패 재시도 상태(`idle | saving | saved | error`) 통합 → `useDebounced.ts`, `skills/autosave.ts`, `GymItemPage`, `NewAsset`, `SkeletonEditor` 5곳 통합.
  4. `AgentSettingsContext`: `AgentSettingsView` 상태 + `refresh()` + `openAgentSettings()` 제공 → `useDestination`, `useAutoContinue`, `SettingsDialog`를 연결하고 전역 DOM 이벤트(`open-agent-settings`, `agent-settings-saved`) 제거.
  5. `input.ts`에 `isEditableTarget(target: EventTarget | null): boolean` 단일 함수 추가 → 6곳의 키보드 무시 가드 통합.
  6. `ui/NumberField.tsx` 단일 컴포넌트로 `SkeletonFields`, `AssetsTab`, `StageView`의 커스텀 숫자 입력 통합.
- **수용 기준**:
  - 신규 훅 단위 테스트(`use-workbench-query.test.ts`, `use-save-queue.test.ts`, `input-guard.test.ts`) 통과.
  - `open-agent-settings` / `agent-settings-saved` 전역 `window.dispatchEvent` 0건.

---

## 3. Phase 2 — OCP 전략 레지스트리 완성 & ISP 포트 분할

Phase 2의 목표는 **새 에셋 종류·새 에이전트 제공자·새 실행 타겟 추가 시 기존 코드를 수정하지 않고 등록표 엔트리 1건만 추가하면 되도록(OCP)** 만드는 것이다.

### WP-2.1: `AgentProvider` & `AgentTargetAdapter` 전략 레지스트리 (Main)
- **대상 파일**:
  - 신규:
    - `app/src/main/agents/providers/types.ts`
    - `app/src/main/agents/providers/claude.ts`
    - `app/src/main/agents/providers/codex.ts`
    - `app/src/main/agents/providers/index.ts`
    - `app/src/main/agents/targetRegistry.ts`
  - 수정: `agents/{launch,activity,models,review,runner,executable,accounts,orchestrator}.ts`, `config.ts`, `todo.ts`, `cleanup.ts`, `gym/skillLook.ts`, `main/index.ts`
- **계약 설계**:
  1. `AgentProvider`:
     ```ts
     export interface AgentModelChoice { model: string | null; effort: string | null }
     export interface AgentProvider {
       readonly id: AgentId
       readonly label: string
       readonly program: string
       readonly efforts: readonly string[]
       buildRunArgs(launch: AgentLaunch, choice: AgentModelChoice): string[]
       buildManualCommand(launch: AgentLaunch, choice: AgentModelChoice): string
       buildReviewArgs(job: ReviewJob, choice: AgentModelChoice, outFile?: string): string[]
       readReviewOutput(stdout: string, outFile?: string): string
       createActivityParser(): (line: string) => ActivityUpdate[]
       listModels(exe: string, env: NodeJS.ProcessEnv): Promise<AgentModelList>
     }
     ```
     - `config.ts`의 `setModelChoices` 전역 변이 제거: `AgentModelChoice`를 `orchestrator` 및 `review` 호출 시 명시적 인자로 전달.
     - `gym/skillLook.ts:68`의 하드코딩된 모델명 `'gpt-6.2-astra'`/`'claude-fable-5-2'`를 설정 또는 provider 기본 리뷰 모델 프로퍼티로 이동.
  2. `AgentTargetAdapter`:
     ```ts
     export interface AgentTargetAdapter<K extends AgentTarget['kind']> {
       readonly kind: K
       buildLaunch(target: Extract<AgentTarget, { kind: K }>, gamePath: string, repoDir: string): AgentLaunch
       lastDecision?(target: Extract<AgentTarget, { kind: K }>, gamePath: string): DecisionMark | null | undefined
       isStillAgentTurn(target: Extract<AgentTarget, { kind: K }>, gamePath: string): boolean
       collectTodoItems(gameId: string, gamePath: string, query: TodoQuery): TodoItem[]
     }
     ```
     - `maker`, `assets/animation`, `gym/experiments`가 각자 어댑터를 export하고 `main/index.ts`에서 `targetRegistry.register(...)`로 등록.
     - `todo.ts`와 `orchestrator.ts`는 `targetRegistry`만 참조하며 `maker`/`assets`/`gym`을 직접 import하지 않음.
- **수용 기준**:
  - `agents/` 및 `todo.ts`에서 `maker/`, `assets/`, `gym/`으로 향하는 직접 import 0건.
  - `agent === 'claude'` / `agent === 'codex'` 분기가 `providers/{claude,codex}.ts`와 `config.ts`(레거시 설정 필드 매핑) 외 0건.

### WP-2.2: `MakeStore` ISP 4개 포트 분할 (`app/src/main/maker/`)
- **대상 파일**: `app/src/main/maker/usecases.ts`, `app/src/main/maker/store.ts`, `app/src/main/maker/mapAssetSources.ts`, `app/src/main/maker/ipc.ts`
- **계약 설계**:
  ```ts
  export interface MakeAssetRepo {
    listChars(): string[]
    readSpec(char: string): SpecFile | null
    writeSpec(char: string, spec: SpecFile): void
    specSha256(char: string): string
    readManifest(char: string): ManifestFile | null
    writeRequests(char: string, manifest: ManifestFile, markdown: Record<string, string>): void
    readStatus(char: string): StatusFile | null
    readDecisions(char: string): DecisionsFile
    writeDecisions(char: string, file: DecisionsFile): void
    readJson(char: string, relPath: string): unknown
    listFiles(char: string, relDir: string): string[]
    readText(char: string, relPath: string, max: number): { text: string; truncated: boolean } | null
  }

  export interface MakeMediaPort {
    writeSkeleton(char: string, skeleton: SkeletonFile, ref: ReferenceFigure, scale: number): void
    writeDirectionRefs(char: string, refs: { file: string; ref: ReferenceFigure }[], scale: number): void
    readMaterialTile(char: string, tileSize: number): string | null
    writeTileReferences(char: string, refs: { file: string; image: string }[], scale: number): void
    readImage(char: string, relPath: string): string | null
  }

  export interface MakeLibraryRepo {
    listPresets(): PresetFile[]
    writePreset(preset: PresetFile): void
    readGame(): GameMakeFile | null
    writeGame(file: GameMakeFile): void
    listPoses(): PoseFile[]
    writePose(pose: PoseFile): void
    readPalette(file: string): PaletteReadResult
  }

  export interface StyleRefPort {
    listStyleRefs(): StyleRefOption[]
    readStyleRef(name: string): string | null
    writeStyleRef(char: string, image: string | null): void
  }

  export type MakeStore = MakeAssetRepo & MakeMediaPort & MakeLibraryRepo & StyleRefPort
  ```
- **규칙**:
  - `usecases.ts`의 각 유스케이스는 실제로 호출하는 포트만 파라미터로 선언한다(예: `listPresets(repo: Pick<MakeLibraryRepo, 'listPresets'>)`, `getGameMake(repo: Pick<MakeLibraryRepo, 'readGame'>)`).
  - `usecases.ts`의 `makeThumbnail`(`:645–670`)과 `assets/scan.ts:430–441`의 PNG 최근접 축소 중복은 `app/src/main/infra/pngThumb.ts`로 단일화한다.
- **수용 기준**: 기존 `maker` 단위 테스트 전부 통과 + 새 좁은 포트 단위 테스트에서 불필요한 26메서드 스텁 없이 동작.

### WP-2.3: TS & Python 에셋 종류(`KindDescriptor` / `KindHandler`) 전략 통일
- **대상 파일**:
  - TS Shared: `app/src/shared/maker/{kinds,spec,stages,requests,job}.ts`
  - TS Renderer: `app/src/renderer/assets/maker/kindScreens.tsx`, `app/src/renderer/assets/home/{NewAsset,KindSettings}.tsx`
  - Python: `tools/make/kinds/` (신규 디렉터리: `__init__.py`, `finalize.py`, `character.py`, `item.py`, `prop.py`, `material.py`, `tileset.py`, `map.py`), `tools/make/{status,pixel,touch,item,prop,material_tile,tileset,map}.py`
- **계약 설계**:
  1. **TS `shared/maker/kinds.ts`**:
     ```ts
     export interface KindPolicy {
       readonly usesGameTileSize: boolean
       readonly usesSkeleton: boolean
       readonly usesOutline: boolean
       readonly maxDescriptionLength: number
       readonly usesEquipment: boolean
       readonly finalStepId: StepId
     }
     export const KIND_POLICY: Record<ReadyAssetKind, KindPolicy> = { ... }
     ```
     - `job.ts:122`의 5중 삼항연산자를 `KIND_POLICY` 역조회로 대체.
     - `spec.ts:261–282`의 5개 인라인 `kind ===` 분기를 `KIND_POLICY[spec.kind]`로 대체.
     - `requests.ts:650` `buildRequests(ctx: BuildRequestContext)` 단일 컨텍스트 객체로 정리.
  2. **TS Renderer `kindScreens.tsx`**:
     - `KindScreen<K>`에 `outlined`, `defaultStart`, `extractSetup`, `validateSetup`, `SettingsForm`, `stepCopy`를 추가해 `NewAsset.tsx`의 12개 `kind ===` 분기와 `KindSettings.tsx`의 6분기 if 체인을 제거.
  3. **Python `tools/make/kinds/finalize.py`**:
     - `item.py`, `prop.py`, `material_tile.py`, `tileset.py`가 70% 복제하던 파이프라인을 템플릿 메서드로 통합:
       1. `load_spec_for_kind(d, kind)` (`status.load`의 5-튜플 대신 필요한 파일만 읽는 경량 로더 사용)
       2. `run_picture_checks(img, spec)`
       3. `roundtrip_aseprite(d, job_builder)` (3곳 복붙 제거)
       4. `write_review_sheets(review_dir, img, scales=(1, 4))` (명/암 배경 3곳 복붙 제거)
       5. `save_checks_and_finish(d, step_id, checks)`
     - `pixel.py`의 `KIND_PIXELS` 호출 시그니처를 `def place(ctx: PlacementContext) -> Image`로 통일해 `material_pixels`의 `offset=None` LSP 위반 제거.
     - 기존 CLI 진입점(`python3 tools/make/item.py <dir>` 등)은 얇은 래퍼로 유지하여 `RUNBOOK.md` 및 기존 에이전트 명령 100% 호환.
- **수용 기준**: `npm test` + `pytest tools/make/tests` 100% 통과; `KindSettings.tsx` 및 `item.py`/`prop.py` 코드량 50% 이상 축소.

### WP-2.4: Python 공용 패키지 `tools/_common/` 구축 및 중복 제거
- **대상 파일**:
  - 신규: `tools/_common/__init__.py`, `tools/_common/image_ops.py`, `tools/_common/aseprite_runner.py`, `tools/_common/vlm_review.py`
  - 수정: `tools/make/{pixel_components,split,rig2d,part_checks,aseprite_io,model_review}.py`, `tools/animate/{clip,motion_check}.py`, `tools/partrig/partrig/aseprite.py`, `tools/partrig/colour/aseprite_run.py`
- **계약 설계**:
  1. `image_ops.py`: `connected_components(mask, connectivity=4)`, `dilate(mask, radius=1)`, `fill_holes(mask)` — 4곳의 DFS/BFS와 2곳의 `grow()`·구멍 채우기 통합.
  2. `aseprite_runner.py`:
     - 공통 실행 인터페이스 `run_aseprite(req: AsepriteExecSpec) -> AsepriteResult` + 전략 2종(`LocalAsepriteStrategy`, `BridgeAsepriteStrategy`).
     - `partrig/aseprite.py`에 공개 메서드 `export_all_frames(...)` 추가 → `partrig/anim.py:73`의 `aseprite._run` private 호출 제거.
  3. `vlm_review.py`: `split.py:1297–1358`과 `clip.py:660–787`의 2라운드 VLM 리뷰(`LOOK_MODELS`, `ask_two_round`, `merge_verdicts`)를 단일 모듈로 통합(내부에서 `model_review.py` 호출).
- **수용 기준**: `pytest tools/make/tests tools/animate tools/partrig/tests` 전부 통과; 연결 요소/2라운드 리뷰 구현이 각각 1곳으로 수렴.

---

## 4. Phase 3 — 거대 모듈(God Module) 분해, 3D 성능 최적화, API 네임스페이스화

Phase 3는 각 항목이 독립적으로 진행·병합 가능한 점진적 구조 개선이다.

### WP-3.1: `SkeletonViewport` WebGL 최적화 & `SkeletonEditor` 분해
- **대상 파일**: `app/src/renderer/assets/maker/SkeletonViewport.tsx` (930 LOC), `SkeletonEditor.tsx` (1,470 LOC)
- **목표 구조**:
  - `assets/maker/viewport/`:
    - `SkeletonCanvas3D.tsx`: 인터랙티브 3D 편집 전용(미리보기 분기 제거 → LSP 회복). **본/캡슐 메시 풀(Mesh Pool)**을 유지해 hover/drag 시 `figure.clear()` + `new CapsuleGeometry()` 재할당 제거.
    - `SkeletonOrthoPreview.tsx`: 앞·옆·뒤 3개 미리보기를 별도 `WebGLRenderer` 대신 **경량 2D Canvas(`projection.ts` 기반)** 또는 단일 WebGL `setScissor`로 렌더(에디터당 WebGL 컨텍스트 **4개 → 1개**).
  - `assets/maker/editor/`:
    - `useSkeletonHistory.ts`: Undo/Redo 스택, 잠금 분기("뼈대 고치기"), `useSaveQueue` 연동.
    - `BoneTree.tsx`, `BoneInspector.tsx`, `BodySlidersTab.tsx`, `ValidationTab.tsx`, `SkeletonEditor.tsx`(조합 셸, 300 LOC 이하 목표).
- **수용 기준**:
  - 에디터 열기 시 생성되는 `WebGLRenderer` 인스턴스 1개 이하.
  - `maker.spec.ts`, `maker-preview.spec.ts`, `maker-management.spec.ts` E2E 전부 통과.

### WP-3.2: Renderer 대형 컴포넌트 4종 분해 & `SessionMemoryContext` 도입
- **대상 파일**:
  - `app/src/renderer/wb/SessionMemoryContext.tsx` (신규) — `App.tsx`의 `listMemory`, `SkeletonEditor`의 `changesKept`, `AssetsTab`의 `lightStates`, `NewAsset`의 `grounded`, `SkillViews`의 `reports` 등 5개 모듈 전역 `Map`을 앱 셸 컨텍스트로 이전(게임 제거/테스트 초기화 시 `clear()` 가능).
  - `AssetsTab.tsx` (1,139 → ≤350 LOC): `useNormalLighting.ts`, `SpritePlayer.tsx`, `LightOverlay.tsx`, `LightCard.tsx` 분리; `PlayerProps` 26개 → `{ asset, playback, lighting, overlay }` 4개 그룹 객체.
  - `StageView.tsx` (857 → ≤300 LOC): `gym/playback.ts`(`Playhead`, `useHitSound`), `gym/stageControl.ts`(`useStageControl`), `gym/stagePlacement.ts`(`placeTarget`, `atGap`) 분리; `StageViewProps` 26개 → 4개 그룹 객체.
  - `Progress.tsx` (825 → ≤300 LOC): `MakerImage.tsx`, `usePartEdit.ts`, `CandidateReview.tsx`, `JointsReview.tsx`, `PartsReview.tsx` 분리; 죽은 prop `navigation` 제거(해당 단위 테스트 갱신).
  - `SkillSheet.tsx` & `SkillTrack.tsx`:
    - `SkillSheet.tsx:447–457`의 DOM 스크래핑 `jumpTarget` + `head.click()` 제거 → 선언적 `focusTarget: { section, field, nonce }` 상태 전달로 교체.
    - `SkillTrack.tsx:331–364`의 5종 `piece.kind` 편집 UI를 `FEEDBACK_EDITORS: Record<FeedbackKind, FC<...>>` 레지스트리로 추출하고 raw `<button className="btn">`을 `ui/Button`으로 통일.
  - `GymItemPage.tsx` (766 → ≤250 LOC): `InputCard`, `ResultCard`, `ConfigCard`, `LogicAgentCard`, `LogicRequest` 파일 분리 및 중복 `onChanged` 구독을 상위 `LogicGym`으로 승격.
- **수용 기준**:
  - 분해된 모든 컴포넌트 파일 450 LOC 이하, prop 개수 10개 이하(그룹 객체 기준).
  - 모듈 전역 가변 `Map` 0건(`appControl.ts` 싱글턴 브리지 제외).
  - 관련 E2E(`assets.spec.ts`, `combat-lab.spec.ts`, `effects-lab.spec.ts`, `skills.spec.ts`, `stage.spec.ts`, `maker.spec.ts`) 전부 통과.

### WP-3.3: `shared/types.ts` 경계별 분할 & `WorkbenchApi` 도메인 네임스페이스화
- **대상 파일**: `app/src/shared/types.ts`, `app/src/shared/ipc.ts`, `app/src/shared/status.ts`, `app/src/preload/index.ts`, `app/src/main/mcp/ops.ts`, `app/src/main/gym/service.ts`
- **명세**:
  1. `shared/contracts/{shell,assets,gym,maker,mcp,api}.ts`로 `types.ts` 분할 (`types.ts`는 하위 호환 배럴 유지), 동명이인 타입 4쌍(`CameraView`, `MakerStageState`, `ExperimentNote`, `BodyKind`) 정리, 렌더러 전용 `imageDiagnostics.ts`/`partReview.ts`/`skillSweep.ts`를 `renderer/`로 이동.
  2. `status.ts`(717 LOC)를 `shared/assetsStatus.ts`와 `shared/gymStatus.ts`로 분리하고 `formatTime`이 테스트 가능한 `tzOffset` 또는 주입된 포매터를 받도록 정리.
  3. `WorkbenchApi`:
     - 폐기된 `makerSaveItem`(호출자 0건) 제거, `saveSkillChecks` 파라미터를 `SkillChecksFile | SkillChecksAdoptCommand`로 명시적 타입화(`gym/ipc.ts:103` duck-typing 제거).
     - 도메인 네임스페이스 인터페이스(`api.config`, `api.assets`, `api.maker`, `api.gym`, `api.agents`, `api.events`) 도입(기존 평면 메서드는 마이그레이션 기간 동안 alias 유지 후 제거).
  4. `main/mcp/ops.ts`(508 LOC) → `main/mcp/handlers/{status,assets,skills,gym,experiments}.ts` 분할 및 중복 `listPlayAssets` 사전 검증 제거.
  5. `main/gym/service.ts` & `arena.ts` LSP 정리:
     - `runArena(play: boolean)` → `playArena(...)`와 `runArenaChecks(...)` 2개 함수로 분리.
     - `GymService`의 에러 규약을 `Result` 패턴(`{ ok: true, ... } | { ok: false, message }`)으로 일관화.
- **수용 기준**: `npm run typecheck && npm test && npm run test:e2e` 통과; `shared/types.ts` 자체 정의 0건(배럴만 유지).

### WP-3.4: Python 대형 모놀리스 분해 (`split.py`, `clip.py`) & `animate → partrig` 직접 통합
- **대상 파일**: `tools/make/split.py` (1,744 LOC), `tools/animate/clip.py` (1,404 LOC), `tools/animate/{rigmotion,rig_partrig,outline_rules}.py`, `tools/partrig/partrig/tools.py`
- **목표 구조**:
  1. `tools/make/split_pkg/` (기존 `tools/make/split.py`는 CLI 진입 래퍼 유지):
     - `joints.py`, `segment.py`, `hidden_fill.py`, `flex_review.py`, `cli.py`
     - 기존 8개 플래그 과적재(`--joints`, `--draw` 다형 문자열)는 하위 호환 파싱을 유지하되 내부적으로 명시적 서브커맨드 함수로 디스패치.
  2. `tools/animate/clip_pkg/` (기존 `tools/animate/clip.py`는 CLI 진입 래퍼 유지):
     - `frame_import.py`, `gait.py`, `rig_ops.py`, `hold.py`, `review.py`, `cli.py`
     - `rig_partrig.py`·`outline_rules.py`·`clip.py`의 `rig_where`가 `.gpl`/`parts.json`을 재파싱하거나 `python -m partrig`를 서브프로세스로 띄우지 않고 `partrig.data`·`partrig.tools.call`·`checks.rig_render`를 직접 import 호출하도록 전환(중복 `rigmotion.py` vs `clip.py:rig_build` 파이프라인 단일화).
  3. `tools/partrig/partrig/tools.py`: `call()` 내 5개 `if/elif`를 `SPECIAL_HANDLERS: dict[str, Callable]` 테이블로 통합.
- **수용 기준**:
  - `pytest tools/make/tests tools/animate tools/partrig/tests` 전부 통과.
  - `tools/make/split.py` 및 `tools/animate/clip.py` 본체 각 250 LOC 이하.

### WP-3.5: Godot 런타임 계약 명시화 (`tools/gym/`, `godot/addons/workbench_play/`)
- **대상 파일**: `tools/gym/arena_runtime.gd`, `godot/addons/workbench_play/{combat,baked_effects,workbench_play}.gd`, `app/src/main/gym/arenaRuntime.ts`
- **명세**:
  1. `arena_runtime.gd`: 레거시 8ms 엔진을 별도 스크립트(`arena_legacy.gd`)로 분리하거나 사용처가 없으면 제거하여, `arena_runtime.gd`가 `modern` 1ms 엔진 단일 경로만 담당하도록 단순화.
  2. `arenaRuntime.ts:9–13`의 파일 리네임 스테이징(`combat.gd` → `arena_combat.gd`)을 동일 파일명(`combat.gd`) 유지 + `preload`/`load` 상수 경로로 일치시켜 `tools/gym/` 단독 실행 시 경로 불일치 제거.
  3. `workbench_play/combat.gd`: 호스트가 제공해야 하는 메서드/필드 규약(`validate_host(host)`)을 명시적으로 검증하고, `baked_effects.gd:129,141`의 `owner._baked_anchor`·`owner._attacker.z_index` private 접근을 `WorkbenchPlay`의 공개 메서드(`get_baked_anchor()`, `get_attacker_z_index()`)로 교체.
- **수용 기준**: `cd app && npm run test:godot` 전부 통과.

---

## 5. 아키텍처 회귀 방지 가드레일 (자동 테스트 명세)

리팩터링 이후 구조가 다시 무너지지 않도록 Phase 1~2에서 아래 4개 자동 검사를 테스트 스위트에 영구 편입한다.

| 테스트 파일 | 검증 규칙 |
|---|---|
| `app/tests/unit/architecture-cycles.test.ts` | ① `app/src/shared/` 내 값-레벨 순환 의존 0건<br>② `app/src/shared/` 내 금지 import(`node:*`, `electron`, `react`, `three`) 0건<br>③ `app/src/main/*/ipc.ts` 간 상호 import 0건<br>④ `app/src/main/agents/`·`todo.ts`에서 `maker/`·`assets/`·`gym/` 직접 import 0건 (Phase 2 이후) |
| `app/tests/unit/workbench-mcp.test.ts` (확장) | `TOOL_TEXT`에 포함된 JSON 예시가 모두 `parseToolArgs` 통과; `MCP_TOOLS` ↔ `TOOL_ARGS` ↔ `Handlers` 1:1 일치 |
| `app/tests/unit/cross-language-rules.test.ts` | `playRules.json`, `workflowRules.json`, `tilesetRules.json`의 TS 타입/상수와 Python 모듈 로드 결과가 100% 일치 |
| `tools/gym/test_gym.py` + `tools/make/tests/test_contract.py` | Python 도구가 E5 8종 재료 + 시트, v2 `feedbacks`, `workflowRules.json` 계약을 누락 없이 수용 |

---

## 6. 실행 체크리스트 (진행 추적용)

- [ ] **Phase 0**: `WP-0.1` (`gym.py`) · `WP-0.2` (`mcpSchemas.ts`) · `WP-0.3` (Renderer Effect 6곳 + `useAutoContinue`) · `WP-0.4` (`partcheck.py`) · `WP-0.5` (`rig2d.py`)
- [ ] **Phase 1**: `WP-1.1` (`shared` 순환 절단) · `WP-1.2` (`playRules`/`workflowRules.json`) · `WP-1.3` (`agents/orchestrator`) · `WP-1.4` (`main/infra`) · `WP-1.5` (Renderer 훅 통합)
- [ ] **Phase 2**: `WP-2.1` (`AgentProvider`/`TargetAdapter`) · `WP-2.2` (`MakeStore` 4포트 분할) · `WP-2.3` (TS/Python `KindDescriptor`) · `WP-2.4` (`tools/_common`)
- [ ] **Phase 3**: `WP-3.1` (3D/SkeletonEditor) · `WP-3.2` (Renderer 4종 + `SessionMemoryContext`) · `WP-3.3` (`types.ts`/`WorkbenchApi`/MCP/Gym) · `WP-3.4` (`split.py`/`clip.py`/`animate→partrig`) · `WP-3.5` (Godot 호스트 계약)
