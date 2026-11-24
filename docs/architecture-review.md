# game-workbench 아키텍처 분석 및 개선 제안

작성일: 2026-11-24 · 분석 기준 브랜치: `combat-tools` (`f44c024`)  
분석 범위: `app/src/` (TS/TSX 46,071 LOC) + `tools/` & `godot/` (Python/Lua/GDScript/Shell ~18,342 prod LOC, 총 ~64,400 LOC)

---

## 1. 요약 (Executive Summary)

### 1-1. 코드에서 읽어낸 본래 설계 의도
`game-workbench`는 **개인 게임 개발자가 AI 코딩 에이전트(`claude`, `codex`), Aseprite, Godot와 협업하기 위한 로컬 파일 기반 데스크톱 워크벤치**입니다. 코드와 문서(`docs/character-maker-architecture.md`, `AGENTS.md`, `CLAUDE.md`) 전반에 일관되게 흐르는 5가지 설계 철학은 매우 명확하고 실용적입니다.

1. **파일 시스템 = 단일 진실 원천 (File-as-Contract & Single-Writer Ownership)**  
   DB나 별도 서버 없이 `<game>/.workbench/`, `art/make/`, `assets/`, `gym/`의 JSON·Markdown·PNG 파일로 앱·에이전트·Python 도구·Godot가 소통합니다. 같은 파일에 두 주체가 동시에 쓰지 않도록 소유권을 나누고(`spec.json`/`decisions.json` = 앱, `status.json`/산출물 = 에이전트·도구), 임시 파일 → `rename` 원자적 쓰기와 SHA-256 입력 해시 검증으로 일관성을 지킵니다.
2. **사람이 최종 결정을 쥐는 Human-in-the-Loop Gate**  
   “요청 저장”과 “에이전트 실행”을 분리하고, 확정·등록·애니메이션 게시·실험 채택은 반드시 사용자가 수행합니다.
3. **순수 함수형 코어 (`app/src/shared/`)**  
   Electron·Node·React·Three.js 의존성을 완전히 배제한 순수 TypeScript 코어에 도메인 규칙·기하·검증·프롬프트 생성을 모아 Main(저장·검증)과 Renderer(실시간 미리보기)가 동일 로직을 공유합니다.
4. **의도적 경량화 (No Enterprise Boilerplate)**  
   `docs/character-maker-architecture.md` §0에 명시되어 있듯, DI 컨테이너·Redux·CQRS·Event Sourcing을 의도적으로 넣지 않고 **“파일 변경 감시 → 재조회”**의 단순한 루프를 지향합니다.
5. **보안 경계 준수**  
   경로 탈옥(심볼릭 링크) 차단, 샌드박스 내 에이전트와 호스트 앱 간의 허용목록(allowlist) 기반 브리지(`.aseprite-bridge`, `127.0.0.1` Bearer MCP HTTP 브리지)을 갖췄습니다.

### 1-2. 핵심 진단: 왜 지금 구조 정비가 필요한가
이 저장소의 특이한 점은 **이미 매우 수준 높은 아키텍처 모범 사례들이 코드 안에 존재한다**는 것입니다.
- `tools/partrig/` (레이어드 헥사고날 Python+Lua MCP 패키지)
- `app/src/main/maker/usecases.ts` (Electron/FS 무의존 순수 유스케이스 + `MakeStore` 포트)
- `app/src/shared/ipc.ts` (컴파일 타임 End-to-End 타입 안전 IPC 매핑)
- `app/src/main/mcp/bridge.ts` (Electron 무의존 보안 루프백 브리지)
- `app/src/renderer/gym/StageView.tsx`의 `Playhead` (`useSyncExternalStore` 기반 60fps 외부 스토어)
- `app/src/shared/maker/tilesetRules.json` (TS ↔ Python 공용 데이터 규칙표)

반면 **P1→P7(에셋 6종 확장)과 Wave 1→4(전투·이펙트·스킬·MCP 확장)를 빠르게 증축하는 과정에서 기존 모듈에 새 기능이 덧대어지며(bolt-on)** 다음 4가지 구조적 부채가 누적되었습니다.

1. **4개 세대의 아키텍처 스타일 혼재**: `tools/partrig`(헥사고날) vs `tools/make`·`tools/animate`(절차적 거대 스크립트) vs `main/maker`(클린 유스케이스) vs `main/agents`·`main/gym`(프로세스 전역 상태 + 직접 FS 결합).
2. **서브도메인 간 양방향 결합과 God Module 집중**: 파일 레벨 순환은 없으나 Main 폴더 경계에서 `agents ↔ assets ↔ maker ↔ gym`이 서로를 직접 참조하고, `shared/`의 전투/플레이 모듈 4개(`playAssets`↔`combat`↔`arena`↔`arenaCombat`)는 실제 런타임 순환 의존을 형성합니다.
3. **OCP 균열 (Shotgun Surgery)**: 에셋 종류 1개 추가 시 TS 8개 + Python 6개 파일, 에이전트 제공자(`claude`/`codex`) 추가 시 9개 파일의 `if/else` 분기를 수정해야 합니다.
4. **교차 언어 계약 드리프트 및 생명주기 버그**: TS·Zod·Python 간 스키마 수동 복제로 인해 이미 실제 동작 결함(`tools/gym/gym.py`의 E5 스타일 누락, `mcpSchemas.ts`의 v1 예시 오류, Renderer의 의존성 배열 누락 `useEffect` 6곳)이 발생했습니다.

### 1-3. 레이어별 아키텍처 성숙도 스코어카드

| 레이어 / 서브시스템 | LOC | SRP | OCP | LSP | ISP | DIP | 핵심 강점 / 핵심 병목 |
|---|---:|:---:|:---:|:---:|:---:|:---:|---|
| `tools/partrig/` | ~4,900 | 🟢 | 🟡 | 🟢 | 🟢 | 🟢 | **저장소 내 최고 수준의 헥사고날 구조** (`schema`/`plan`/`store`/`bridge`/`mcp`). `tools.py:call` 분기·`aseprite._run` 직접 호출만 소폭 보완 필요 |
| `app/src/main/mcp/` & `src/mcp/` | ~940 | 🟡 | 🟢 | 🟢 | 🟡 | 🟢 | 깔끔한 Transport/Bridge 분리와 보안 설계. `ops.ts`(508 LOC) 단일 핸들러 집중 및 직접 FS 호출 |
| `app/src/shared/` | 11,172 | 🔴 | 🟡 | 🟢 | 🔴 | 🟢 | **0 외부 의존 순수 코어**·`tilesetRules.json` 공유. `types.ts`(1,264 LOC)·`WorkbenchApi`(140메서드)·전투 4각 런타임 순환 |
| `app/src/main/` (Core/Maker/Assets/Gym/Agents) | 11,600 | 🔴 | 🔴 | 🟡 | 🔴 | 🟡 | 원자적 파일 쓰기·`maker/usecases.ts` DIP 우수. `agents/ipc.ts` 오케스트레이터 혼재, `MakeStore` 27메서드, 경로검증 11회 중복 |
| `app/src/renderer/` | 23,125 | 🔴 | 🔴 | 🟡 | 🔴 | 🔴 | `Playhead` rAF 스토어·Three.js 1파일 격리 우수. 상위 10개 컴포넌트가 전체의 35.5%(8,219 LOC), `window.wb` 255회 직접 호출, WebGL 컨텍스트 4개 생성 |
| `tools/make/` & `tools/animate/` | ~10,100 | 🔴 | 🔴 | 🟡 | 🔴 | 🔴 | 도메인 알고리즘 풍부. `split.py`(1,744)·`clip.py`(1,404) 거대 모놀리스, `05-*` 복붙, Aseprite 러너 4중화, `sys.path` 조작 |
| `godot/addons/` & `tools/gym/*.gd` | ~2,260 | 🟡 | 🟡 | 🟡 | 🟡 | 🟡 | 결정론적 틱 검증·`GymItem` LSP 양호. `arena_runtime.gd`의 레거시 8ms/신규 1ms 혼재 및 파일 스테이징 암묵 계약 |

---

## 2. 현재 아키텍처 지도 (As-Is Architecture)

### 2-1. 전체 시스템 토폴로지

```mermaid
flowchart TB
  subgraph Renderer["Electron Renderer (React 19 + Three.js, 23.1k LOC)"]
    App["App.tsx (Shell + key-remount router)"]
    Tabs["Todo / Assets / Skills / Logic / Cleanup"]
    AppCtrl["control/appControl.ts (MCP UI Bridge)"]
    App --> Tabs
    App --> AppCtrl
  end

  subgraph Preload["Preload"]
    WB["window.wb (WorkbenchApi: 134 invoke + 6 events)"]
  end

  subgraph Shared["Shared Pure Domain (11.2k LOC, Zero Node/DOM)"]
    Types["types.ts (1264) & ipc.ts"]
    MakerDom["maker/* (5.1k LOC)"]
    PlayDom["playAssets ↔ combat ↔ arena ↔ arenaCombat (런타임 순환)"]
    McpDom["mcpCatalog.ts + mcpSchemas.ts (Zod v4)"]
  end

  subgraph Main["Electron Main Process (11.6k LOC)"]
    Root["index.ts / config.ts / watch.ts / todo.ts / cleanup.ts"]
    Agents["agents/ (runner, launch, ipc=Orchestrator)"]
    Maker["maker/ (usecases, store, asepriteBridge)"]
    Assets["assets/ (scan, animation, playAssets, transfer, effectBake)"]
    Gym["gym/ (service, view, experiments, combat, arena)"]
    McpMain["mcp/ (loopback HTTP bridge + ops.ts)"]
  end

  subgraph External["External Runtimes & Tools (18.3k LOC)"]
    McpStdio["app/src/mcp/server.ts (stdio MCP)"]
    CLI["Claude Code / Codex CLI"]
    PyMake["tools/make/ & tools/animate/ (Python)"]
    Partrig["tools/partrig/ (Python+Lua MCP)"]
    Aseprite["Aseprite (Lua scripts)"]
    Godot["Godot 4 (addons/gym, addons/workbench_play)"]
    Disk[("Game Folder Files\n.workbench/, art/make/, assets/, gym/")]
  end

  Renderer -->|"255 direct calls"| WB
  WB -->|"typed IPC"| Main
  Main -.->|"EVENTS.changed (25+ listeners)"| Renderer
  McpMain <-->|"EVENTS.appControl"| AppCtrl
  McpStdio <-->|"127.0.0.1 Bearer HTTP"| McpMain
  CLI <-->|"stdio"| McpStdio
  CLI <-->|"stdio"| Partrig
  Agents -->|"detached spawn"| CLI
  PyMake <-->|".aseprite-bridge/ file queue"| Maker
  Partrig --> Aseprite
  Maker --> Aseprite
  Gym --> Godot
  Main <--> Disk
  PyMake <--> Disk
  Godot <--> Disk
```

### 2-2. 의존성 구조의 핵심 병목 3가지

1. **Main 프로세스 서브도메인 간 메시(Mesh)형 상호 의존**
   - 파일 단위 런타임 순환은 `import type`으로 잘 끊겨 있으나, **폴더(서브도메인) 경계에서는 모든 핵심 영역이 서로를 참조**합니다.
   - 특히 `app/src/main/agents/ipc.ts`가 IPC 등록 모듈이면서 동시에 실행 큐·자동 이어서 실행·완료 처리 오케스트레이터 역할을 겸해, `maker/ipc.ts`, `assets/ipc.ts`, `gym/ipc.ts`, `main/index.ts`가 역으로 `agents/ipc.ts`를 import하는 **계층 역전**이 발생합니다.
   - `app/src/main/config.ts:74–81`는 설정 로드 시 `agents/launch.ts:83`의 모듈 전역 변수 `choices`를 부수효과(side effect)로 갱신하고, `watch.ts:200`는 파일 감시 동기화 중 `maker/asepriteBridge.ts`의 `syncAsepriteHosts`를 암묵 호출합니다.
2. **`app/src/shared/` 내부 4각 런타임 순환 의존**
   - `playAssets.ts` ↔ `combat.ts` ↔ `arenaCombat.ts` ↔ `arena.ts` 사이에 값(value) 레벨 상호 import 3쌍(`arena.ts:4`↔`arenaCombat.ts:1`, `arenaCombat.ts:2`↔`combat.ts:3`, `combat.ts:4`↔`playAssets.ts:7`)이 존재합니다.
   - 이 순환을 피하려다 `skillFeedback.ts:98–128`가 `playAssets.ts`의 `Reader`를 `Fields` 클래스로 복제하는 2차 부채가 생겼습니다.
3. **Renderer의 `key` 강제 리마운트 라우팅과 분산된 상태 수명**
   - `App.tsx:79–101`이 탭 전환마다 `key`를 증가시켜 하위 트리를 통째로 언마운트합니다.
   - 그 결과 상태 보존이 필요한 컴포넌트들이 **모듈 전역 `Map` 5개**(`SkeletonEditor.tsx:117`, `AssetsTab.tsx:72`, `NewAsset.tsx:109`, `SkillViews.tsx:35`, `FloatingPanel.tsx:16`)와 가변 `ListMemory` Map(`App.tsx:40`)에 상태를 숨기게 되었고, 25개 이상의 리프 컴포넌트가 각자 `window.wb.onChanged`를 중복 구독합니다.

---

## 3. SOLID 원칙 정밀 진단

### 3-1. S — 단일 책임 원칙 (Single Responsibility Principle)

**잘 지켜진 모범 모듈**
- `app/src/main/assets/checks.ts` (순수 픽셀/노멀맵 분석), `app/src/main/gym/tscn.ts`·`stderr.ts` (순수 텍스트 파서), `app/src/main/agents/activity.ts` (순수 스트림 JSON 파서)
- `tools/partrig/partrig/{errors,schema,store,aseprite,bridge,data,rig_build,imaging,mcp}.py` (모듈당 1책임, 대부분 400 LOC 이하)
- `godot/addons/gym/gym_judge.gd` (시간창 단언 엔진 130 LOC)

**주요 위반 (God Module / 다중 역할 집중)**

| 파일 | LOC | 혼재된 책임 |
|---|---:|---|
| `app/src/renderer/assets/maker/SkeletonEditor.tsx` | 1,470 | 34개 state/ref, Undo/Redo 히스토리, 잠금 분기("뼈대 고치기"), 본 트리 DnD, 체형 슬라이더, 검증 UI, IPC 저장 큐, 동적 CSS 높이 계산 |
| `app/src/shared/types.ts` | 1,264 | 7개 바운디드 컨텍스트의 디스크 스키마, 런타임 함수 `readTab`, UI 뷰모델, MCP 제어 프로토콜, 140메서드 `WorkbenchApi` (16개 인라인 `import()` 우회 포함) |
| `app/src/renderer/assets/AssetsTab.tsx` | 1,139 | 에셋 목록·감시 구독, 스프라이트 재생기, CPU 노멀맵 조명 렌더링(`OffscreenCanvas`), 드래그 조명 물리, 픽셀 하이라이트, 팔레트/애니메이션 패널 |
| `app/src/renderer/gym/StageView.tsx` | 857 | `Playhead` rAF 스토어, Web Audio 신스(`useHitSound`), 2D 캔버스 렌더러, 타겟 충돌 기하(`placeTarget`/`atGap`), MCP 원격 제어 어댑터(`registerStage`), 타임라인 UI 3종 |
| `app/src/shared/playAssets.ts` | 851 | Effect/Skill v1·v2 스키마, UI 라벨/범위 메타, 명령형 파서 `Reader`, 타임라인 수학, 절차적 파티클 물리(E5는 `effectPixels.ts`로 분산), 범용 JSON 정규화·3-way 머지 |
| `app/src/renderer/assets/maker/Progress.tsx` | 825 | 27개 state, dual-layout(`page`/`decision`), IPC 제어, 픽셀 단위 부위 재할당 마스크 에디터+Undo, 알파 진단 이미지 뷰어(`MakerImage`) |
| `app/src/main/maker/usecases.ts` | 784 | 스펙 CRUD, 맵/타일셋 교차 검증, 요청문 생성, 게이트 결정 처리, PNG 썸네일 리사이징(`:645–670`), 프리셋/포즈/게임 설정 관리 |
| `app/src/shared/status.ts` | 717 | 등록 에셋 검사 배지 + Gym 로직 검사 상태 머신 + 한국어 조사/문장 생성 + 로컬 타임존 의존 `formatTime` |
| `app/src/main/agents/ipc.ts` | 347 | IPC 등록, 타겟별 런치 다형성, 실행 큐/자동 이어서 실행, `finishMake`(파이썬 실행+에셋 등록), OS 알림, `todoList`/`assetOverview` 노출, 앱 종료 훅 |
| `app/src/main/maker/asepriteBridge.ts` | 232 | Aseprite 배치 실행 브리지 + Claude/Codex AI 리뷰 디스패치(`:99–106`) + 별도 Chokidar 감시/하트비트 + Aseprite 바이너리 탐색 + 작업 가비지 수집 |
| `tools/make/split.py` | 1,744 | 관절 자동 맞춤, 검토 렌더, 6패스 픽셀 분할, 숨김 면 보간, 이미지 AI 재드로잉 I/O, 굴곡 진단, VLM 시각 감사, Aseprite 내보내기, 7모드 CLI |
| `tools/animate/clip.py` | 1,404 | 14개 서브커맨드(시트 슬라이스, 팔레트 양자화, 절차적 보행 합성, partrig 빌드 오케스트레이션, 외곽선 수정, 2라운드 VLM 리뷰, 행 이동 아이들, 최종 QA) |

---

### 3-2. O — 개방-폐쇄 원칙 (Open/Closed Principle)

**잘 지켜진 전략 테이블**
- `app/src/shared/mcpCatalog.ts` + `mcpSchemas.ts:255` (`satisfies Record<McpToolName, z.ZodObject>`) + `main/mcp/ops.ts:174` (`Handlers` 매핑)
- `app/src/shared/ipc.ts:146` (`satisfies Record<InvokeMethod, string>`)
- `app/src/main/maker/usecases.ts`의 `SETUP_SAVERS`·`REQUEST_REFERENCES`·`CAMERA_REQUESTS`·`FIX_PROBLEMS` (`forSpec`), `app/src/renderer/assets/maker/kindScreens.tsx:88–122` (`KIND_SCREENS`)

**확장 시 산탄총 수정(Shotgun Surgery)이 발생하는 4개 축**
1. **새 에셋 종류(7번째 Kind) 추가**:
   - `shared/maker/` 8개 파일 (`kinds.ts:34`, `stages.ts:53–61,89–95,203`, `spec.ts:261–282`, `requests.ts:184,378,650`, `job.ts:122,132` 5중 삼항연산자, `types.ts:82`)
   - `main/` 4개 파일 (`maker/usecases.ts:137,218,298,350,406,732`, `assets/metadata.ts:38–64`, `assets/transfer.ts:189`, `assets/scan.ts:301`)
   - `renderer/` 3개 파일 (`NewAsset.tsx` 12곳 이상 `kind === ...`, `KindSettings.tsx:42–142`, `Progress.tsx:260,495,567`)
   - `tools/make/` 6개 파일 (`status.py:39–92,140,213,406,467`, `pixel.py:531,611,716`, `touch.py:174,208,355,398`, `quality.py:40` + 개별 `05-*.py` 복제)
2. **새 에이전트 제공자(예: Gemini CLI / 3번째 에이전트) 추가**:
   - `claude` vs `codex` 이분 분기가 9개 파일에 하드코딩됨 (`config.ts:78–98`, `agents/accounts.ts`, `activity.ts:89`, `executable.ts:9`, `launch.ts:27–139`, `models.ts:86`, `review.ts:20–52`, `runner.ts:407`, `agents/ipc.ts:79–288`, `gym/skillLook.ts:68`에는 특정 모델명 `'gpt-6.2-astra'`/`'claude-fable-5-2'`까지 하드코딩).
3. **새 에이전트 실행 타겟 종류 추가**:
   - `'make' | 'animation' | 'experiment'` 분기가 `agents/ipc.ts:37,50,139,176`, `todo.ts:222`, `cleanup.ts:16,108`에 분산.
4. **이펙트/피드백/브리지 작업 종류 추가**:
   - `skills/SkillTrack.tsx:183,331` (5종 `piece.kind` 인라인 분기), `maker/asepriteBridge.ts:25,99` (5종 operation `if/else`), `tools/partrig/partrig/tools.py:786–820` (`if/elif` 분기).

---

### 3-3. L — 리스코프 치환 원칙 (Liskov Substitution Principle)

- **`GymService` 에러 계약 불일치** (`app/src/main/gym/service.ts`): UI 메서드(`play`, `run`, `runAll` 등)는 `{ ok: false, message }`를 반환하지만, `runAgent(:288–319)`는 검증/잠금 실패 시 `throw Error`하고 Godot 실패는 결과 객체에 담으며, `captureAgentFrames(:321)`는 `missing[]`로, `newItem(:481)`는 `{ created, message }`로 서로 다른 규약을 씁니다.
- **`runArena` 이중 계약** (`app/src/main/gym/arena.ts:16–18`): `play: true`면 GUI 프로세스를 띄우고 `ArenaPlayResult`를, `play: false`면 헤드리스 검증 후 `CombatRunResult`를 반환하는 의미상 별개 연산이 한 함수에 합쳐져 있습니다.
- **`asepriteBridge.ts`의 `review` 편승** (`app/src/main/maker/asepriteBridge.ts:99–106`): `processAsepriteJob`가 `operation: 'review'`를 받으면 Aseprite를 실행하지 않고 `script`/`run` 인자를 무시하며 `log.txt`와 다른 응답 스키마(`{ ok, text, returncode }`)를 반환합니다.
- **`SkeletonViewport` 이중 역할 누수** (`app/src/renderer/assets/maker/SkeletonViewport.tsx:41–80,200,249,797`): 편집용 3D 뷰와 정적 2D 미리보기(`preview`)를 한 컴포넌트에 겹쳐 넣어 `null` DOM으로 `OrbitControls`/`TransformControls`를 생성하고 `dispose()`에 분기 예외 처리가 필요해졌으며, `preview === 'side'`만 예외적으로 `placing`을 활성화합니다.
- **Python `KIND_PIXELS` 시그니처 불일치** (`tools/make/pixel.py:531,653–654`): 등록표 함수 중 `material_pixels`만 `offset=None` 추가 인자를 요구해 호출부에서 `if material` 분기를 강제합니다.
- **GDScript `combat.gd` 암묵적 호스트 계약** (`godot/addons/workbench_play/combat.gd:3` ↔ `arena_runtime.gd:51–61` vs `workbench_play.gd:327–351`): 비타입 `var runtime`에 두 호스트가 서로 다른 충돌 의미(AABB vs `move_and_collide`)와 초기화 키로 붙습니다.

---

### 3-4. I — 인터페이스 분리 원칙 (Interface Segregation Principle)

- **`WorkbenchApi` 140메서드 거대 인터페이스** (`app/src/shared/types.ts:1003–1264`, `preload/index.ts:19–162`): 6개 도메인의 134개 invoke + 6개 이벤트가 평면 객체 하나에 모여 있으며, 렌더러 호출자가 0개인 폐기 메서드(`makerSaveItem`, `types.ts:1142`)와 비타입 탈출구(`saveSkillChecks(..., checks: unknown)`, `makerJson(): Promise<unknown>`)가 남아 있습니다.
- **`MakeStore` 27메서드 거대 포트** (`app/src/main/maker/usecases.ts:55–100`): 스펙/상태/결정 I/O, PNG 렌더링·리사이징, 프리셋/포즈 저장소, 게임 설정, 스타일 참조까지 한 인터페이스에 묶여 있어, 1개 메서드만 쓰는 유스케이스(`listPresets`, `getGameMake`)도 27메서드 전체에 의존합니다.
- **Renderer 비대 Props**: `PlayerProps`(26 props, `AssetsTab.tsx:613`), `StageViewProps`(26 props, `StageView.tsx:189`), `SideProps`(21 props, `EffectsLab.tsx:397`), `ViewportProps`(21 props, `SkeletonViewport.tsx:41`), `DetailSettings`(16 props + 가변 `Promise` ref), `Progress`의 테스트 전용 죽은 prop `navigation` (`Progress.tsx:165`).
- **Python 비대 인터페이스 & 캡슐화 침해**:
  - `tools/make/split.py:1521` `run()`: 7개 배타적 워크플로를 8개 옵션 플래그에 과적재(`joints`가 `bool | str`, `draw`가 `None | 숫자문자열 | CSV`).
  - `tools/make/status.py:127` `load(d)`: 항상 5-튜플 `(manifest, spec, skeleton, status, decisions)`를 반환해 `spec`만 필요한 호출자(`item.py`, `prop.py`, `tileset.py`, `map.py`)도 관련 없는 파일 검증에 묶입니다.
  - `godot/addons/workbench_play/baked_effects.gd:129,141`가 `owner._baked_anchor`·`owner._attacker.z_index` 등 private 멤버에 직접 접근하고, `tools/partrig/partrig/anim.py:73`이 `aseprite._run` private 함수를 호출합니다.

---

### 3-5. D — 의존성 역전 원칙 (Dependency Inversion Principle)

**모범 사례 (유지·확장 대상)**
- `app/src/main/maker/usecases.ts`: `MakeStore` 추상화에만 의존 (`node:fs`/`electron` import 0건).
- `tools/partrig/partrig/bridge.py`: 동적 탐색 + `inspect.signature` 필터링으로 코어가 `checks`/`colour` 플러그인에 의존하지 않음.
- `app/src/main/mcp/bridge.ts`·`ops.ts`·`agents/runner.ts`: Electron 비의존 설계 + 핵심 콜백(`trash`, `Reviewer`, `ToolRun`, `fetchImpl`) 주입.

**주요 위반**
- **Renderer 전역 객체 직접 결합**: 120개 파일 중 **61개 파일에서 `window.wb.*`를 255회 직접 호출** (`NewAsset.tsx` 23회, `GymItemPage.tsx` 18회, `GymTab.tsx` 14회 등). 설정 변경 전파도 비타입 전역 DOM 이벤트(`open-agent-settings`, `agent-settings-saved`)에 의존합니다.
- **Main 도메인 로직의 구체 인프라·싱글턴 결합**: `assets/*`·`gym/*`·`todo.ts` 대부분이 `node:fs`와 `child_process`를 직접 호출하고, 10개 이상 모듈이 프로세스 전역 가변 변수(`config`, `choices`, `shellPath`, `runner`, `starting`, `queue` 등)를 공유합니다. `gym/skillLook.ts:60`은 `Reviewer`를 주입받으면서도 내부에서 전역 `agentSettings()`를 직접 읽습니다.
- **Python 상위 오케스트레이터의 하위 CLI 직접 의존**: `tools/make/status.py:39–42,342,495`가 하위 기하 모듈과 `map.py`/`design_sheet.py` CLI를 역참조(지연 순환)하고, `tools/animate/clip.py`·`rigmotion.py`가 `partrig`와 `motion_check.py`를 모듈 인터페이스가 아닌 `subprocess.run` CLI로 호출해 매번 Python 콜드 스타트 + stdout JSON 파싱에 의존합니다.

---

## 4. 디자인 패턴 현황 및 중복 인프라 인벤토리

### 4-1. 이미 잘 구현되어 보존해야 할 패턴
1. **Pure Functional Core (`app/src/shared/`)**: 시간(`now: string`)까지 주입받는 순수 도메인 모델 + `Result<T>` (`maker/result.ts`).
2. **Atomic Staging & Optimistic Concurrency**: `writeJsonAtomic` (`workbench.ts:21`), 임시 폴더 스테이징(`assets/transfer.ts:132`, `effectBake.ts:208`), `linkSync` `EEXIST` 재시도(`gym/store.ts:82`, `gym/checks.ts:48`), `fcntl.flock` + `base_sha256` (`tools/partrig/partrig/store.py:146`).
3. **Compile-Time Derived IPC Contract**: `WorkbenchApi` → `InvokeMethod`/`InvokeArgs`/`InvokeResult` (`shared/ipc.ts`) → `handle<M>` (`main/context.ts`) & `invoke<M>` (`preload/index.ts`).
4. **Layered Hexagonal Package (`tools/partrig/`)**: `mcp`/`__main__`(Transport) → `schema`(Validation) → `tools`(Application) → `plan`/`data`(Pure Domain) → `store`/`aseprite`/`bridge`(Infra).
5. **External rAF Store (`Playhead` + `useSyncExternalStore`)**: 60fps 캔버스 루프와 React 렌더 트리 완전 분리 (`gym/StageView.tsx:25–68`).
6. **Three.js 단일 파일 격리 + Latest-Ref 브리지** (`SkeletonViewport.tsx:1–3,820–825`).
7. **Render-Prop Slot Inversion** (`StageView.tsx:224` `renderTimeline` → `SkillTrack` 주입) 및 **Action Lane Mutex** (`GymItemPage.tsx:43` `window`/`check`/`editor` 락).
8. **Cross-Language Data SSoT** (`app/src/shared/maker/tilesetRules.json`을 TS와 Python이 직접 공용).

### 4-2. 공백·중복 인벤토리 (리팩터링 시 즉시 제거 대상)

| 중복 항목 | 중복 횟수 | 분산 위치 |
|---|---:|---|
| 경로 탈옥·심볼릭 링크 검증 (`realpath` + `lstat`) | **11곳** | `maker/{store,management,palette}`, `assets/{transfer,animation,playAssets,sounds}`, `gym/{experiments,bugMemos,playConnection,skillLook}` |
| `window.wb.onChanged` 구독 + 디바운스/stale 가드 | **25+곳** | `App`, `TodoTab`, `AssetsTab`, `GymTab`, `GymItemPage`, `EffectsLab`, `SkillSheet`, `CleanupTab`, `AssetsHome`, `AssetPage`, `AnimationPanel`, `PlayLibrary`, `SkillViews` 등 |
| 직렬화된 비동기 저장 큐 | **5곳** | `useDebounced.ts`, `skills/autosave.ts`, `GymItemPage.tsx:245`, `NewAsset.tsx:288`, `SkeletonEditor.tsx:396` |
| "입력 중 키보드 단축키 무시" 가드 | **6곳** | `decisionKeys.ts:10`, `FloatingPanel.tsx:166`, `TodoTab.tsx:54`, `GymItemPage.tsx:23`, `AssetsTab.tsx:115`, `SkeletonEditor.tsx:540` |
| 커스텀 숫자 입력 위젯 | **4곳** | `SkeletonFields.tsx`, `AssetsTab.tsx:1112`, `StageView.tsx:150`, `KindSettings.tsx` |
| 스키마 검증기 / 정규식 (`HEX`, `PLAY_ID`, `ASSET_NAME`) | **4~5곳** | `maker/files.ts`(`Guard`), `playAssets.ts`(`Reader`), `skillFeedback.ts`(`Fields`), `mcpSchemas.ts`(Zod), 정규식 5곳 복제 |
| 연결 요소(Connected Components) DFS/BFS & 침식/팽창 | **4곳** | `tools/make/{pixel_components.py,split.py,rig2d.py,part_checks.py}` (+ 구멍 채우기 2곳) |
| Aseprite 서브프로세스 실행기 | **4곳** | `tools/make/aseprite_io.py`, `tools/make/rig2d.py:416`, `tools/partrig/partrig/aseprite.py`, `tools/partrig/colour/aseprite_run.py` |
| Godot 헤드리스 실행기 | **2곳** | `app/src/main/gym/runner.ts:84` vs `app/src/main/gym/arenaRuntime.ts:29` |
| 2라운드 VLM 시각 리뷰 하네스 | **2곳** | `tools/make/split.py:1297–1358` vs `tools/animate/clip.py:660–787` |
| `05-*` 에셋 마무리 보일러플레이트 | **4곳** | `tools/make/{item.py,prop.py,material_tile.py,tileset.py}` (Aseprite 왕복 검증 3회 복붙 포함) |
| `partrig` 빌드·포맷 파서 | **3곳** | `tools/animate/{rigmotion.py,clip.py,rig_partrig.py,outline_rules.py}`가 `.gpl`/`parts.json` 및 빌드 파이프라인 재구현 |
| 동명이인 타입 충돌 (`shared/`) | **4쌍** | `CharacterView` (`maker/files` vs `types`), `StageState` (`maker/stages` vs `types`), `Feedback` (`experiments` vs `skillFeedback`), `BodyKind` (3곳) |

---

## 5. 즉시 수정이 필요한 확인된 버그 및 계약 드리프트 (Phase 0)

아키텍처 리팩터링 전이라도 **지금 바로 고칠 가치가 큰 실제 결함**들입니다.

1. **`tools/gym/gym.py:22` E5 이펙트 스타일 4종 누락 및 v2 `feedbacks` 미검증 (높음)**
   - `STYLES = {'ring', 'dust', 'sparks', 'trail', 'sheet'}`에 Wave 3에서 추가된 `'slash'`, `'lines'`, `'orb'`, `'streak'`가 빠져 있어, 해당 스타일이 포함된 번들로 `gym.py check`/`result`나 MCP `save_attempt_result`를 실행하면 Python에서 거절됩니다.
   - `gym.py:109–128`은 v2 `skill.feedbacks[]` 내부의 이펙트/사운드 참조를 검사하지 않습니다.
2. **`app/src/shared/mcpSchemas.ts:266` `save_skill` 문서 예시가 자체 스키마에 실패 (중간)**
   - `skillInput` (`:169–170`)은 v2 `hitboxes`·`combat.delivery`를 필수 요구(`.strict()`)하지만, `TOOL_TEXT.save_skill.description`의 예시는 v1 형식(`hitbox`, `combat` 없음)이라 에이전트가 예시대로 호출하면 즉시 실패합니다. `mcpCatalog.ts:29`의 `save_effect` 요약도 E5 스타일 4종이 누락되어 있습니다.
3. **`app/src/renderer/` 의존성 배열 누락 Effect 6곳 (높음 — 성능/이벤트 누수)**
   - `SkeletonEditor.tsx:371–394` (`useLayoutEffect`가 **매 렌더마다** `ResizeObserver` 생성/파괴 및 `window resize` 재등록), `SkeletonEditor.tsx:536–548`, `AssetsTab.tsx:339–378`, `AssetsTab.tsx:695–700`, `Progress.tsx:462–479`, `StageView.tsx:367–383`.
   - `GymItemPage.tsx:78–114`처럼 최신 핸들러를 `useRef`에 담고 `useEffect(..., [])`로 1회만 등록하는 패턴으로 통일해야 합니다.
4. **`app/src/renderer/ui/useAutoContinue.ts` 설정 변경 미반영 (중간)**
   - `AgentDestination.tsx:11`과 달리 `agent-settings-saved` 이벤트를 구독하지 않아, 설정 창에서 `autoContinue`를 켜고 꺼도 이미 마운트된 `NewAsset`/`TodoTab`이 갱신되지 않습니다.
5. **`tools/animate/partcheck.py:16` 특정 캐릭터 색상 하드코딩 유출 (중간)**
   - `EYE = (0xe8, 0xc4, 0x5a)`, `CORE = (0xc0, 0x60, 0x2e)`(rock_golem 전용 RGB)가 모든 캐릭터 공용 `measure()` 스키마(`want_eye`, `want_core`)에 박혀 있습니다.
6. **`tools/make/rig2d.py:416`의 `aseprite_io` 우회 (중간)**
   - `subprocess.run(["aseprite", ...])`를 직접 호출해 샌드박스/Workbench `.aseprite-bridge` 환경에서 깨집니다.

---

## 6. 목표 아키텍처 제안 (To-Be Architecture)

### 핵심 원칙: “외부 프레임워크 추가 없이, 이 저장소의 최우수 패턴을 전 레이어로 통일”
- **도입하지 않을 것**: DI 컨테이너(Inversify 등), Redux/MobX, GraphQL, 이벤트 소싱, ORM.
- **확산할 내부 표준 4가지**:
  1. `maker/usecases.ts`의 **순수 유스케이스 + 좁은 포트 인터페이스**
  2. `tools/partrig/`의 **레이어드 헥사고날 + 선언적 스키마 레지스트리**
  3. `tilesetRules.json`의 **교차 언어 JSON 단일 진실 원천(SSoT)**
  4. `StageView.tsx`의 **외부 스토어(`useSyncExternalStore`) + 명령형 엔진 분리**

### 목표 레이어 다이어그램

```mermaid
flowchart TB
  subgraph UI["Renderer (Presentational + Domain Hooks)"]
    Shell["App Shell + SessionMemoryContext + AgentSettingsContext"]
    Features["assets / gym / skills / todo / cleanup"]
    Client["WorkbenchClient Context + useWorkbenchQuery + useSaveQueue"]
    Engines["Imperative Engines (3D single-WebGL Pool, 2D Playhead, NormalLight)"]
    Shell --> Features
    Features --> Client
    Features --> Engines
  end

  subgraph Shared["Shared Pure Core (Zero Cycles)"]
    Contracts["contracts/ (assets, gym, maker, agents, mcp, api)"]
    Schemas["rules/*.json (tilesetRules, workflowRules, playRules)"]
    Domain["domain/ (maker/*, playTypes → effectPixels/combat/arena/skillFeedback)"]
    Validators["validators.ts (단일 Reader/Guard + 공용 Regex)"]
    Domain --> Validators
    Domain --> Schemas
    Contracts --> Domain
  end

  subgraph Main["Main Process (Ports & Adapters)"]
    CompRoot["index.ts (Composition Root)"]
    IpcAdapters["*/ipc.ts (얇은 IPC 어댑터만 유지)"]
    Orchestrator["agents/orchestrator.ts + Provider/Target Registry"]
    Services["maker/usecases | assets/* | gym/* | mcp/ops (도메인별 분할)"]
    Infra["main/infra/ (pathGuard, jsonStore, godotRunner, asepriteBridge, reviewBridge)"]
    CompRoot --> IpcAdapters
    CompRoot --> Orchestrator
    IpcAdapters --> Services
    IpcAdapters --> Orchestrator
    Orchestrator -->|"TargetAdapter 포트"| Services
    Services --> Infra
  end

  subgraph Tools["Python / Lua / Godot (Hexagonal Alignment)"]
    CommonPy["tools/_common/ (image_ops, aseprite_runner, vlm_review, contracts)"]
    Partrig["tools/partrig/ (공용 리깅·애니메이션 코어 라이브러리 + MCP)"]
    MakePy["tools/make/ (KindHandler Registry + split/pixel 모듈 분해)"]
    AnimPy["tools/animate/ (partrig 직접 import + clip 모듈 분해)"]
    GodotRT["godot/addons/workbench_play (명시적 CombatHost 인터페이스)"]
    MakePy --> CommonPy
    AnimPy --> CommonPy
    AnimPy --> Partrig
    Partrig --> CommonPy
  end

  Client -->|"Domain-scoped IPC"| IpcAdapters
  Infra <-->|"JSON SSoT + Bridge"| Tools
  Tools -->|"reads"| Schemas
```

---

### 제안 1. `app/src/shared/` 경계 분리 & 4각 순환 의존 해소 + 교차 언어 SSoT

1. **`types.ts`(1,264 LOC)를 바운디드 컨텍스트별로 분할**
   - `shared/contracts/{shell,assets,gym,maker,mcp,api}.ts`로 분리하고, 기존 `shared/types.ts`는 re-export 배럴로 유지해 점진적 마이그레이션.
   - 동명이인 타입 명칭 정리: `CharacterView`(카메라) → `CameraView`, `StageState`(메이커) → `MakerStageState`, `Feedback`(실험) → `ExperimentNote`, `BodyKind` 단일 정의.
   - `maker/imageDiagnostics.ts`, `maker/partReview.ts`, `skillSweep.ts`처럼 Renderer 전용 SVG/UI 표시 헬퍼는 `renderer/`로 이동.
2. **4각 런타임 순환(`playAssets`↔`combat`↔`arena`↔`arenaCombat`) 절단**
   - 순수 타입·상수 리프 모듈 `shared/play/types.ts` + 공용 검증 원시 모듈 `shared/validators.ts`(`HEX`, `PLAY_ID`, `ASSET_NAME`, 단일 `FieldReader`)를 추출하면 모든 값 순환이 즉시 사라지고 `skillFeedback.ts`의 `Fields` 복제도 제거됩니다.
   - `playAssets.ts`(851 LOC)를 `play/schemas.ts`, `play/parse.ts`, `play/timing.ts`, `play/particles.ts`(`effectPixels.ts`와 통합), `play/merge.ts`(범용 `canonical`/`mergeChanges`)로 분리.
3. **교차 언어 JSON 규칙표 확장 (`tilesetRules.json` 패턴 전파)**
   - `shared/rules/playRules.json`: `EFFECT_STYLES`, `ATTACH_MODES`, 수치 범위 상수 → TS(`playAssets.ts`, `mcpSchemas.ts`)와 Python(`tools/gym/gym.py`)이 함께 읽어 스타일/범위 드리프트를 구조적으로 차단.
   - `shared/rules/workflowRules.json`: `KIND_STEPS`, `STEP_RULES`, `PICTURE_CHECKS`, `CAUSES` → TS(`maker/steps.ts`)와 Python(`tools/make/status.py`)이 공용.
   - `mcpSchemas.ts`의 `TOOL_TEXT` 예시를 단위 테스트에서 `parseToolArgs`로 직접 검증하는 회귀 테스트 추가.

---

### 제안 2. Main 프로세스 오케스트레이션 역전 (서브도메인 양방향 결합 절단)

현재 `agents/ipc.ts`가 IPC 등록 + 실행 큐 + `maker`/`assets`/`gym` 도메인 호출을 모두 쥐고 있어 전 서브도메인이 `agents/ipc.ts`를 역참조합니다. 이를 **2개의 레지스트리 패턴**으로 역전시킵니다.

1. **`agents/orchestrator.ts` 분리 (`agents/ipc.ts`는 50 LOC 순수 IPC 어댑터로 축소)**
   - 실행 큐(`AUTO_RUN_LIMIT`), `starting` 맵, 자동 이어서 실행(`continueAfterRun`), 알림을 `createAgentOrchestrator(deps)` 객체로 캡슐화하고 `main/index.ts`에서 단 한 번 생성해 필요한 IPC/서비스에 주입.
   - `finishMake`는 `maker/`(또는 `assets/transfer.ts`)로 돌려보냄.
2. **`AgentProvider` 전략 레지스트리 도입 (`agents/providers/{claude,codex}.ts`)**
   ```ts
   export interface AgentProvider {
     readonly id: AgentId
     readonly label: string
     readonly program: string
     buildRunArgs(launch: AgentLaunch, choice: ModelChoice): string[]
     buildReviewArgs(job: ReviewJob, choice: ModelChoice): string[]
     parseActivityLine(line: string): ActivityEvent | null
     listModels(exe: string, env: NodeJS.ProcessEnv): Promise<ModelEntry[]>
   }
   ```
   - 9개 파일에 흩어진 `agent === 'claude' ? ... : ...` 분기를 1곳(`PROVIDERS[id]`)으로 수렴. `config.ts` → `agents/launch.ts`의 전역 `setModelChoices` 부수효과도 제거하고 `ModelChoice`를 인자로 전달.
3. **`AgentTargetAdapter` 레지스트리 도입 (`main/index.ts`에서 등록)**
   ```ts
   export interface AgentTargetAdapter<K extends AgentTarget['kind']> {
     readonly kind: K
     buildLaunch(target: Extract<AgentTarget, { kind: K }>, repo: string): AgentLaunch
     lastDecision?(target: Extract<AgentTarget, { kind: K }>): DecisionMark | null | undefined
     isStillAgentTurn(target: Extract<AgentTarget, { kind: K }>): boolean
     listTodoItems(gamePath: string, ctx: TodoQueryContext): TodoItem[]
   }
   ```
   - `maker`, `assets/animation`, `gym/experiments`가 각자 자신의 어댑터를 제공하고 `index.ts`가 `orchestrator`와 `todo`에 등록 → **`agents ↔ maker/assets/gym` 양방향 결합이 단방향으로 정리**됩니다.

---

### 제안 3. Main 공용 인프라 계층 통합 (`app/src/main/infra/`)

도메인 파일마다 복제된 저수준 I/O·프로세스 코드를 `app/src/main/infra/`로 모아 일관성과 보안성을 확보합니다.

- **`infra/pathGuard.ts`**: 11곳에 흩어진 경로 탈옥·심볼릭 링크 차단 로직을 `resolveInside(root, rel, { mustExist?, allowSymlink? })` 1개로 통합.
- **`infra/jsonStore.ts`**: `writeJsonAtomic`, `readJsonSafe`, `isRecord`, `sha256File`, `updateJsonAtomic` 통합 (`workbench.ts`의 원자적 쓰기를 전 도메인 공용화).
- **`infra/godotRunner.ts`**: `gym/runner.ts`와 `gym/arenaRuntime.ts`의 이중 Godot 실행기를 `AbortSignal` + `ensureImported` + `stderr` 파싱이 통합된 단일 러너로 합침.
- **`infra/bridge/` 분리**: `maker/asepriteBridge.ts`에서 **Aseprite 작업 실행**과 **샌드박스 에이전트용 모델 리뷰 중계(`reviewBridge`)**를 별도 핸들러로 분리하고, `watch.ts`의 단일 Chokidar 라이프사이클에 통합.
- **`mcp/ops.ts` 도메인별 분할**: 508 LOC 단일 `Handlers`를 `mcp/handlers/{status,assets,skills,gym,experiments}.ts` 5개 모듈로 분리하고, `assets/playAssets.ts`와 중복된 `listPlayAssets` 사전 검증 제거.

---

### 제안 4. `MakeStore` ISP 분할 & TS/Python `KindDescriptor` 전략 통일

1. **`MakeStore` 27메서드를 4개 좁은 포트로 분리** (`maker/usecases.ts`):
   - `MakeAssetRepo` (spec/status/decisions/manifest/listChars)
   - `MakeMediaPort` (PNG 읽기·쓰기·리사이즈·참조 이미지 생성)
   - `MakeLibraryRepo` (presets/poses/game settings/palette)
   - `StyleRefPort` (등록 에셋 스타일 참조 조회·복사)
   - `createMakeStore`가 4개 포트를 모두 구현하되, 각 유스케이스는 필요한 포트만 파라미터로 선언 → 테스트 대역(stub) 작성 비용과 결합도 대폭 감소.
2. **TS·Python 양쪽의 `KindDescriptor` / `KindHandler` 완성**:
   - **Renderer**: `NewAsset.tsx`의 `startOf`/`setupOf`/`outlined`/검증과 `KindSettings.tsx`의 6분기 폼을 `assets/maker/kindScreens.tsx`의 `KIND_SCREENS`로 완전히 흡수.
   - **Shared**: `maker/kinds.ts`에 `usesGameTileSize`, `outlinePolicy`, `hasSkeleton` 같은 정책 플래그를 메타 테이블로 승격해 `spec.ts`·`stages.ts`·`job.ts`의 하드코딩 분기 제거.
   - **Python (`tools/make/`)**: `kinds/{character,item,prop,material,tileset,map}.py` + 공통 마무리 템플릿(`finalize.py`: 스펙 검증 → Aseprite 왕복 검증 → 1x/4x 명암 검토시트 생성 → `checks.json` 저장)을 추출해 `item.py`·`prop.py`·`material_tile.py`·`tileset.py`의 70% 중복 코드 제거. `pixel.py`의 `KIND_PIXELS` 시그니처도 `PlacementContext` 단일 컨텍스트 객체로 통일해 LSP 회복.

---

### 제안 5. IPC 네임스페이스화 & Renderer 데이터 계층 단순화

1. **도메인 네임스페이스 `WorkbenchClient` + `useWorkbenchQuery` 도입**
   - `preload/index.ts`는 하위 호환을 유지하면서 점진적으로 `wb.assets.*`, `wb.maker.*`, `wb.gym.*`, `wb.agents.*`, `wb.config.*` 그룹 인터페이스를 제공하고, Renderer는 `WorkbenchClientContext`(기본값 `window.wb`)를 통해 접근 → 61개 파일의 전역 직접 결합 해소 및 단위 테스트 모킹 단순화.
   - `useWorkbenchQuery(fetcher, { gameId, scopes, debounceMs })` 훅 1개로 25+곳의 `onChanged` 구독 + `alive`/요청 순번 가드 + 에러 처리를 대체.
   - 5개 중복 저장 큐 → `useSaveQueue` 1개, 6개 키보드 가드 → `isEditableTarget(e)` 1개, 4개 숫자 입력 → `ui/NumberField.tsx` 1개, `AgentDestination`+`useAutoContinue` → `AgentSettingsContext` 1개로 통합(전역 DOM CustomEvent 제거).
2. **`SessionMemoryContext` 도입 (모듈 전역 `Map` 5개 제거)**
   - `App.tsx`의 `key` 리마운트 구조를 유지하더라도, 탭 간 유지할 임시 상태(`listMemory`, `lightStates`, `grounded`, `changesKept`, `reports`)를 앱 셸의 단일 `SessionMemoryContext`에 명시적으로 보관해 메모리 수명·게임 전환 초기화·테스트 격리를 통제.
3. **상위 God Component 5종 분해 + WebGL 리소스 최적화**
   - **`SkeletonViewport.tsx` + `SkeletonEditor.tsx` (2,400 LOC)**:
     - 3개 미리보기 뷰포트를 별도 `WebGLRenderer`(총 4 WebGL 컨텍스트)로 띄우지 않고 **단일 캔버스 `setScissor` 또는 경량 2D `<StickCanvas>`**로 대체하고, 본/캡슐 지오메트리를 매 프레임 재생성(`figure.clear()`)하지 않고 **메시 풀(pool) 업데이트**로 전환.
     - `SkeletonEditor` → `useSkeletonHistory`(Undo/Redo+잠금 분기) + `BoneTree` + `BoneInspector` + `BodySlidersTab` + `ValidationTab`.
   - **`AssetsTab.tsx` (1,139 LOC)**: `useNormalLighting` + `LightOverlay` + `SpritePlayer` + `LightCard` 분리, `PlayerProps` 26개를 `asset`/`playback`/`lighting`/`overlay` 4개 그룹 객체로 응집.
   - **`StageView.tsx` (857 LOC)**: `Playhead`+`useHitSound` → `gym/playback.ts`, `placeTarget`/`atGap` → `gym/effects.ts`, `registerStage` → `useStageControl`, `StageViewProps` 26개를 4개 설정 그룹으로 축소.
   - **`Progress.tsx` (825 LOC)**: `MakerImage`, `usePartEdit`(마스크 스트로크/Undo), 단계별 리뷰 컴포넌트(`CandidateReview`, `JointsReview`, `PartsReview`) 분리.
   - **`SkillSheet.tsx` & `SkillTrack.tsx`**: `jumpTarget`의 DOM 스크래핑+`head.click()` 핵(`SkillSheet.tsx:447–457`)을 선언적 `focusRequest` 상태로 교체하고, `SkillTrack`의 5종 `piece.kind` 렌더러/인스펙터를 `FEEDBACK_EDITORS` 레지스트리로 추출.

---

### 제안 6. Python 도구(`tools/`)의 `partrig` 헥사고날 표준화 & Godot 호스트 계약 명시

1. **`tools/_common/` 공용 라이브러리 신설**
   - `image_ops.py`: 연결 요소 라벨링, 형태학적 팽창(`grow`), 구멍 채우기(4곳 중복 제거).
   - `aseprite_runner.py`: 단일 Aseprite 실행 포트 — 로컬 직접 실행 전략과 `.aseprite-bridge` 파일 큐 전략을 환경에 따라 투명하게 선택(`make/aseprite_io.py`, `rig2d.py:416`, `partrig/aseprite.py`, `colour/aseprite_run.py` 4중화 통합).
   - `vlm_review.py`: `split.py`와 `clip.py`에 복제된 2라운드 VLM 시각 평가(`LOOK_MODELS`, `ask`, `merge_looks`)를 `model_review.py`로 승격 통합.
2. **거대 모놀리스 분해 (`split.py` 1,744 LOC, `clip.py` 1,404 LOC)**
   - `tools/make/split/`: `joints.py`(자동 맞춤·검토), `segment.py`(6패스 픽셀 분할), `hidden_fill.py`(숨김 면 보간·재드로잉), `flex_review.py`(굴곡 진단), `cli.py`(명확한 서브커맨드로 8플래그 과적재 제거).
   - `tools/animate/`: `frame_import.py`, `gait.py`, `rig_ops.py`, `review.py`, `cli.py`로 분리하고, `rig_partrig.py`·`outline_rules.py`·`clip.py`가 `partrig.data`와 `checks.rig_render`를 **`subprocess` 대신 Python 패키지로 직접 import**하도록 전환(콜드 스타트 및 `.gpl`/`parts.json` 중복 파싱 제거).
   - `tools/partrig/`: `tools.py:call`의 5개 `if/elif` 분기를 핸들러 딕셔너리로 통일하고, `aseprite.py`에 공개 `export_all_frames()`를 추가해 `anim.py:73`의 `_run` private 호출 제거.
3. **Godot 런타임 경계 명확화**
   - `tools/gym/arena_runtime.gd`: 레거시 8ms 엔진과 `modern` 1ms 엔진을 분리하고, TS `arenaRuntime.ts:11`의 파일명 리네임 스테이징(`combat.gd` → `arena_combat.gd`)을 명시적 경로/상수 계약으로 정리.
   - `godot/addons/workbench_play/combat.gd`: 비타입 `var runtime` 대신 명시적 `CombatHost` 규약(필수 메서드/상태 계약 검증)을 두고, `baked_effects.gd:129,141`의 `owner._baked_anchor`/`_attacker` private 접근을 공개 메서드로 교체.

---

## 7. 단계별 마이그레이션 로드맵

기존 기능·테스트(Vitest, Pytest, Godot 테스트, Playwright E2E)를 깨뜨리지 않고 **리스크 대비 효과가 큰 순서**로 진행하는 4단계 계획입니다.

| 단계 | 기간(권장) | 목표 | 구체적 작업 | 검증 방법 |
|---|---:|---|---|---|
| **Phase 0**<br>긴급 수정 | 1~2일 | 확인된 버그·드리프트·렌더 누수 제거 | ① `tools/gym/gym.py` E5 스타일 4종 + `feedbacks` 지원<br>② `mcpSchemas.ts:266` v2 예시 수정 + 예시 자동 검증 테스트<br>③ Renderer 의존성 배열 누락 Effect 6곳 수정 + `useAutoContinue` 동기화<br>④ `partcheck.py:16` rock_golem 상수 제거<br>⑤ `rig2d.py:416` `aseprite_io` 경유 전환 | `npm run typecheck`, `npm test`, `pytest tools/` |
| **Phase 1**<br>경계·인프라 정리 | 1주 | 순환 의존 절단 & 중복 인프라 통합 | ① `shared/play/types.ts` + `shared/validators.ts` 추출(4각 순환 해소)<br>② `shared/rules/{playRules,workflowRules}.json` 도입<br>③ `main/agents/orchestrator.ts` 분리 (`agents/ipc.ts` 슬림화)<br>④ `main/infra/{pathGuard,jsonStore,godotRunner}.ts` 통합<br>⑤ Renderer `useWorkbenchQuery`·`useSaveQueue`·`isEditableTarget`·`AgentSettingsContext` 도입 | 기존 단위/통합 테스트 + 신규 순환 의존성 검사(madge/스크립트) |
| **Phase 2**<br>OCP 전략화 | 1~2주 | 확장 포인트의 산탄총 수정 제거 | ① `AgentProvider`(`claude`/`codex`) & `AgentTargetAdapter` 레지스트리<br>② `MakeStore` 4개 포트로 분할(ISP)<br>③ Renderer `KIND_SCREENS` 완성 + Python `tools/make/kinds/`·`finalize.py` 도입<br>④ `tools/_common/`(`image_ops`, `aseprite_runner`, `vlm_review`) 구축 | `npm test`, `npm run test:godot`, `pytest tools/make tools/partrig` |
| **Phase 3**<br>거대 모듈 분해 | 2~3주<br>(점진적) | God Module 해체 & 3D/UX 성능 개선 | ① `SkeletonViewport` 단일 WebGL/메시 풀링 + `SkeletonEditor` 분해<br>② `AssetsTab`·`StageView`·`Progress`·`SkillSheet` 분해 + `SessionMemoryContext`<br>③ `shared/types.ts` & `WorkbenchApi` 도메인별 네임스페이스화<br>④ `split.py`·`clip.py` 모듈 분해 및 `animate → partrig` 직접 import 전환<br>⑤ `godot/addons/workbench_play` 호스트 인터페이스 정리 | 전체 `npm run test:e2e` + `npm run test:godot` + `pytest` |

---

### 결론
`game-workbench`는 **“파일=계약, 순수 코어, 사람 승인 게이트”라는 탄탄한 1차 아키텍처 의도**를 이미 갖추고 있습니다. 지금 필요한 것은 전면 재설계나 무거운 프레임워크 도입이 아니라, **이미 프로젝트 안에서 검증된 최우수 패턴(`maker/usecases`, `tools/partrig`, `tilesetRules.json`, `Playhead`)을 나머지 70% 코드로 수평 확장하고, Phase 0~1의 순환 의존·중복 인프라·드리프트부터 끊어내는 것**입니다.
