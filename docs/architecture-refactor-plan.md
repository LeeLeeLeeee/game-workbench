# 아키텍처 리팩터링 진행표

2026-11-25 · 리드 claude-a · 근거: [architecture-refactoring-spec.md](architecture-refactoring-spec.md)(WP 19개), [architecture-review.md](architecture-review.md) · 브랜치 `architecture-refactor`(시작 커밋 `c987a5a`)

## 사용자가 정한 것

- 팀: codex-a, claude-b 위주. 한도가 차면 같은 도구의 다른 계정(codex-b, claude-a)으로 넘긴다. 리셋 크레딧은 쓰지 않는다.
- 테스트: WP를 마칠 때는 바꾼 곳과 관련된 테스트만 한 번 돌린다(실패하면 고친 뒤 실패한 것만 다시). Phase가 끝날 때마다 명세서 INV-5의 전체 게이트를 한 번 돌린다(리드가 맡음).
- 커밋: WP 하나가 끝날 때마다 커밋한다. push 하지 않는다.

## 두 갈래

같은 파일을 두 팀원이 동시에 고치지 않는다. Phase 경계에서 두 갈래가 모두 끝나야 다음 Phase로 간다(Phase 끝 전체 게이트 뒤).

| Phase | codex-a (shared·main·Python·Godot) | claude-b (renderer·main/agents) |
|---|---|---|
| 0 | WP-0.1 `gym.py` → WP-0.2 `mcpSchemas`·`mcpCatalog` → WP-0.4 `partcheck.py` → WP-0.5 `rig2d.py`·`aseprite_io.py` | WP-0.3 renderer effect 6곳 + `useAutoContinue` |
| 1 | WP-1.1 `shared` 순환 절단 → WP-1.2 규칙표 JSON → WP-1.4 `main/infra` | WP-1.5 renderer 훅 통합 → WP-1.3 `agents/orchestrator` |
| 2 | WP-2.2 `MakeStore` 포트 분할 → WP-2.4 `tools/_common` | WP-2.1 `AgentProvider`·`TargetAdapter` → WP-2.3 Kind 전략(TS·renderer·Python) |
| 3 | WP-3.4 `split.py`·`clip.py` → WP-3.5 Godot 호스트 계약 → WP-3.3 `types.ts`·`WorkbenchApi`·MCP·gym(다른 갈래 3.2가 끝난 뒤) | WP-3.1 3D·`SkeletonEditor` → WP-3.2 renderer 대형 컴포넌트 4종 |

겹치는 파일:
- Phase 1의 `app/src/main/index.ts`는 claude-b(WP-1.3) 파일이다. WP-1.4에서 `index.ts`를 고쳐야 하면(예: `syncAsepriteHosts`를 게임 목록 변경 콜백으로) claude-b에게 그 변경을 부탁하거나, WP-1.3 커밋 뒤에 고친다.
- Phase 2의 `tools/make/`는 파일별로 나뉜다. WP-2.3은 `status·pixel·touch·item·prop·material_tile·tileset·map.py`와 새 `kinds/`, WP-2.4는 `pixel_components·split·rig2d·part_checks·aseprite_io·model_review.py`와 새 `tools/_common/`. 상대 파일은 읽기만 한다.
- 그 밖에 범위 밖 파일이 필요하면 고치기 전에 상대 팀원이나 리드에게 `agent-team send`로 묻는다.

## 공통 규칙

1. **동작 등가.** Phase 0의 버그 수정 말고는 동작을 바꾸지 않는다. 디스크 파일 형식(v1/v2 JSON, `asset.json`, `decisions.json` 등) 하위 호환을 깨지 않는다. 새 라이브러리·프레임워크를 들이지 않는다(명세서 0-2).
2. **명세서와 코드가 다르면 코드와 계약이 정답.** 명세서의 줄 번호·필드 이름은 작성 시점 기준이라 틀릴 수 있다. 예: WP-0.2의 `hitboxes: [{ fromFrame, toFrame, group, x, y, width, height }]`는 실제 v2 계약 `{ id, from, to, group, box: { x, y, width, height } }`(`docs/design/combat-tools/data-contract.md`)와 다르다. 차이를 발견하면 실제 계약을 따르고 진행 기록에 적는다. 명세서의 의도를 바꿔야 할 만큼 크면 리드에게 묻는다.
3. **커밋.** WP마다 한 커밋. 제목은 `refactor(wp-0.1): …`(버그 수정은 `fix(wp-0.1): …`). 두 팀원이 한 작업 폴더를 같이 쓰므로 `git add -A`·`git add .`·`git commit -a`를 쓰지 않는다. 자기 파일만 경로로 `git add` 한 뒤 `git diff --cached --name-only`로 확인하고 커밋한다. `index.lock`이 있으면 잠시 기다렸다 다시 한다. push·브랜치 전환·rebase·reset을 하지 않는다.
4. **테스트.** 위 "사용자가 정한 것"대로. 디버그용 임시 실행은 하지 않는다. 명세서에 새로 만들라는 테스트(예: `architecture-cycles.test.ts`, `test_gym.py`)는 만든다.
5. **앱.** 포트 9333의 개발 앱을 끄지 않는다. main 쪽 변경을 앱에서 확인하는 재시작은 리드가 한다.
6. **금지.** `examples/` 등록 에셋 수정, 리셋 크레딧 사용, 사용자 확인 없는 되돌리기 어려운 명령.
7. **한도.** 한도가 차 가면 WP 중간이 아니라 깨끗한 지점(커밋 뒤)에서 멈추고 진행 기록을 남긴다.

## 진행 기록

각 팀원은 `docs/architecture-refactor-log.md`에 WP마다 한 절씩 적는다: 한 일, 바꾼 파일, 명세서와 다르게 한 점과 이유, 테스트 결과, 커밋 해시. 두 팀원이 같은 파일에 쓰므로 자기 절만 추가하고, 쓰기 직전에 다시 읽는다.

## Phase 상태

- [ ] Phase 0 — 전체 게이트(754aedf, 2026-11-25): typecheck·Godot 통과. 실패는 직전(c987a5a)과 비교해 나눴다.
  - 리팩터링 회귀 1건: e2e `maker.spec.ts:397`(WP-0.3, 뼈대 미리보기 끌기) → claude-b가 fix(wp-0.3).
  - 전투 도구 작업이 남긴 회귀(a640d79에서는 통과): 단위 `codex-skills-adoption` 8건, e2e `combat-lab:70`·`sounds:87`·`user-guide:73` → codex-a WP-0.6.
  - 그 전부터 실패: e2e `smoke:127`(gym play session), pytest `partrig test_core_sandbox` tool set 1건. pytest의 나머지 21건은 커밋되지 않은 예제(`examples/part-lab`)가 없는 폴더에서 돌려서 난 것이고 작업 폴더에서는 통과.
  - 게이트 기준을 "직전보다 새 실패 없음"으로 보고, 기존 실패는 WP-0.6에서 고친다.
- [x] Phase 1 — 전체 게이트(d55fd5f + e725a71, 2026-11-25): typecheck·Godot 통과, 단위 1644건 중 1건 실패 → WP-1.1이 `maker-imports` 규칙에 걸린 것이라 e725a71에서 고침. pytest는 그 전부터 실패하던 partrig 1건뿐. E2E 실패 3건은 모두 리팩터링 전부터: '안내 따라 하기'(전투 도구 작업의 회귀, a640d79에서는 통과)와 맵 만들기·gym enemy_chase(a640d79에서도 실패) → codex-a WP-0.6 이어서.
- [x] Phase 2 — 전체 게이트(3251df0, 2026-11-25): 모두 통과. typecheck, 단위 1647건, Godot 13건, pytest 806건, E2E 111건. 실패 0건(리팩터링 전부터 있던 실패도 WP-0.6에서 정리됨). Phase 3 renderer 갈래(WP-3.1·3.2)는 claude-b 계정 한도(82%, 리드와 공유) 때문에 claude-a 계정 팀원(claude-a-2)이 맡는다.
- [x] Phase 3 — 전체 게이트(16b2bc4 → 027432b, 2026-11-25): typecheck, 단위 1656건, Godot 13건, pytest 806건 통과. E2E는 16b2bc4에서 조명 시험 1건이 실패(WP-3.2b 분리 뒤 배율 변경 직후 스프라이트 위치를 늦게 재는 문제, 3251df0에서는 32/32 통과) → 027432b에서 고친 뒤 E2E 111건 모두 통과. 앱을 다시 띄워 Godot 검사·할 일·맵·이펙트·로직 검사 화면을 확인함.

## 결과

명세서 WP 19개를 모두 마쳤다. 추가로 고친 것: WP-0.6(전투 도구 작업이 남긴 테스트 실패와 그 전부터 있던 실패), WP-0.7(제작 확인 화면에서 팀 목록이 늦게 와 그림이 8px 밀리던 버그), WP-2.3d(재질·타일셋 마무리 통합), 뼈대 미리보기에서 끌기를 클릭으로 치던 문제. 명세와 다르게 한 점과 이유는 `architecture-refactor-log.md`의 WP별 절에 있다. 주요한 것: 동작이 서로 다른 저장 큐·숫자 입력칸은 합치지 않음, 옛 8ms 맵 엔진은 지우지 않고 분리, 줄 수 목표를 넘긴 파일(StageView 308, Progress 395, SkeletonEditor 셸 403, item/prop 축소 35%), 새 에셋 화면의 남은 종류 분기는 하지 않음.
