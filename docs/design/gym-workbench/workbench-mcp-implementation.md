# Workbench MCP와 앱 내 사용자 가이드 구현 메모

요청: `claude-workbench-mcp-request.md`. 이펙트·스킬·Gym 실험(`effect-skill-assets-implementation.md`)과 관리자 보완을 그대로 두고 그 위에 앱 제어를 붙였다.

## 구조

```text
Codex/Claude ──stdio──> node app/out/main/mcp.js ──HTTP 127.0.0.1 + 토큰──> 실행 중인 앱(main: 도메인 함수)
                                                                          └─IPC─> renderer: 같은 Gym 화면·StageView
```

- **stdio 서버** `app/src/mcp/server.ts` → `npm run build`가 `app/out/main/mcp.js`로 함께 빌드(`electron.vite.config.ts`의 main 입력 추가). 공식 `@modelcontextprotocol/sdk` 1.32.2(`McpServer`·`StdioServerTransport`), 입력 스키마는 zod 4. stdout에는 프로토콜만 쓰고 오류는 stderr. 앱 폴더는 스크립트 위치에서 구하므로 실행 위치와 무관하다.
- **연결 찾기** `app/src/mcp/bridgeClient.ts`: `--user-data <dir>`(없으면 `WB_USER_DATA`, 없으면 Electron 기본 userData)의 `workbench-mcp.json`을 호출마다 다시 읽는다. 파일 없음·pid 종료·포트 닫힘은 `app-not-running`(앱 실행 명령 포함), 토큰 불일치는 `unauthorized`, 시간 초과는 `timeout`.
- **앱 쪽 브리지** `app/src/main/mcp/bridge.ts`: `127.0.0.1` 임의 포트, 앱 시작마다 32바이트 임의 토큰, 발견 파일 권한 0600·원자 저장, 종료 시 자기 토큰일 때만 삭제. `Origin` 있는 요청(브라우저)·다른 Host는 403, 토큰 없음·불일치 401, 허용 목록 밖 도구·경로 404, 4MB 초과 413. 토큰은 로그·가이드·응답에 넣지 않는다.
- **도구 처리** `app/src/main/mcp/ops.ts`: 도구 호출은 받은 순서대로 하나씩 끝까지 실행한다(아래 리뷰 반영 2). 모든 호출을 같은 zod 스키마(`app/src/shared/mcpSchemas.ts`)로 다시 검사한 뒤 기존 함수(`listPlayAssets`·`saveEffect`·`createExperiment`·`saveRequest`·`addFeedback` 등)와 `skillIssues`·`parseBundle`로 처리한다. 시도의 작업 중·실패·결과는 `tools/gym/gym.py start|fail|result`를 고정 인수로 실행한다(에이전트 결과 계약이 하나, 완료된 시도 덮어쓰기는 gym.py와 사전 검사 양쪽에서 거절).
- **앱 화면 제어** `app/src/main/mcp/index.ts` → renderer `app/src/renderer/control/appControl.ts`: 명령은 `state | open | playback | capture` 네 가지뿐이며 하나씩 순서대로 보내고 id로 짝을 맞춘다(늦은 응답은 버림). 요청 중에는 창의 백그라운드 타이머 제한을 잠시 끈다. Gym 실험 검토의 `StageView`가 자기 대상(게임·실험·시도·결과/시작 입력/다른 시도)을 등록하고, 같은 시계·같은 그리기 함수로 정지·이동·재생·캡처한다. 캡처는 스프라이트·시트 이미지가 준비된 것을 확인하고 그 시점을 즉시 다시 그린 뒤 캔버스 PNG를 돌려준다(타이머 대기 없음). `area: window`는 React 반영을 기다린 뒤 `webContents.capturePage()`.
- **편집 보호**: 이펙트·스킬 편집기, 새 실험·새 요청 작성, 피드백·판단 입력, 실험 이름 변경, 자유 실험의 저장 안 한 스킬 시험 값을 등록한다. 그 입력을 잃게 하는 화면 이동과, 사용자가 고치는 중인 같은 이펙트·스킬 저장은 `user-editing`으로 거절한다. 화면 상태를 읽지 못하면 기존 이펙트·스킬 덮어쓰기도 `screen-unknown`으로 거절한다. 가이드가 아닌 열린 대화 상자(게임 설정, 에셋 이름 변경·삭제)는 닫지 않고, 그 아래에서 시도를 보여 주거나 화면을 바꾸는 요청을 `modal-open`으로 거절한다.
- 도구 목록·제목·요약·미지원 목록·예시 요청은 `app/src/shared/mcpCatalog.ts` 하나에서 서버·브리지·가이드가 읽는다. `tools/workbench-mcp/README.md`는 단위 테스트로 목록과 맞춘다.

## 도구 (16)

| 묶음 | 도구 |
| --- | --- |
| 연결 | `workbench_status` |
| 에셋 | `list_characters`, `list_effects_skills`, `save_effect`(고리·먼지·반짝임·잔상), `save_skill` |
| Gym 실험 | `list_experiments`, `get_experiment`, `create_experiment`(연출 실험), `request_attempt`, `get_attempt`, `mark_attempt`, `save_attempt_result`, `add_feedback` |
| 앱 화면 | `open_attempt`, `control_playback`, `capture_attempt`(무대 또는 창 PNG + 맥락) |

채택·스킬 반영·에셋 등록·로직 실험 생성·Godot 실행·PNG 시트 가져오기 도구는 없다. 프레임 번호는 스킬·묶음 파일 필드가 0부터, 화면·캡처·피드백의 `animFrame`이 1부터다(서버 instructions와 각 설명에 명시). AI 피드백은 `source: 'agent'`로 저장돼 앱에 `AI` 표시가 붙고 다음 시도에 넘어간다.

## 연결 명령

앱 가이드 `처음 연결`이 실제 경로를 넣어 복사 버튼으로 준다(POSIX 작은따옴표 인용, 공백·작은따옴표 포함 경로를 E2E에서 `/bin/sh`로 다시 나눠 확인).

```sh
cd '<저장소>/app' && npm run build
cd '<저장소>/app' && npm run start
claude mcp add --scope user workbench -- node '<저장소>/app/out/main/mcp.js' --user-data '<userData>'
codex mcp add workbench -- node '<저장소>/app/out/main/mcp.js' --user-data '<userData>'
claude mcp get workbench / codex mcp get workbench
```

명령 형식은 이 기계의 `claude mcp add --help`(Claude Code 2.1.319), `codex mcp add --help`(codex-cli 0.167.0)로 확인했다. 앱은 Codex·Claude 설정 파일과 저장소 `.mcp.json`(partrig)을 고치지 않는다.

## 앱 내 사용자 가이드

상단 오른쪽 `사용자 가이드` 버튼(게임이 없어도 표시) → 모달. 목차 7개: 무엇을 할 수 있나(화면별 역할·도구 표·하지 않는 것) / 처음 연결(앱 실행·빌드·Claude Code·Codex·확인, 복사 버튼) / 현재 연결 상태(브리지 상태, 서버 파일 유무, 연결 정보 파일 경로만, 최근 도구 호출: 도구 호출이 와야만 연결로 표시) / 어디에 요청하나(연결한 대화, 예시 5개 복사) / 한 바퀴 사용(AI 완료·사용자 채택·스킬 반영 구분) / 저장·안전·복구 / 미리보기와 게임의 경계. 파일: `app/src/renderer/guide/{GuideDialog.tsx,guide.css}`.

## 변경 파일

- 새 파일: `app/src/mcp/{server,bridgeClient}.ts`, `app/src/main/mcp/{bridge,ops,index}.ts`, `app/src/shared/{mcpCatalog,mcpSchemas}.ts`, `app/src/renderer/control/appControl.ts`, `app/src/renderer/guide/*`, `tools/workbench-mcp/README.md`, 테스트 3개.
- 수정: `app/package.json`·`package-lock.json`(의존성 `@modelcontextprotocol/sdk` 1.32.2, `zod` 4.6.7), `electron.vite.config.ts`, `tsconfig.node.json`, `src/main/index.ts`, `src/shared/{types,ipc,experiments,playAssets}.ts`, `src/preload/index.ts`, `src/main/gym/experiments.ts`(`attemptDir` 공개, AI 피드백 표기), `src/renderer/{App.tsx, gym/{StageView,ExperimentsPanel,GymTab,EffectsLab,bundles}.tsx|ts, assets/play/{EffectEditor,SkillEditor}.tsx, ui/Icon.tsx, gym/experiments.css}`, `tools/gym/RUNBOOK.md`(MCP 안내 한 줄).

## 검증 (2026-11-09)

- `npm run typecheck`, `npm run build` 통과.
- 단위: `tests/unit/workbench-mcp.test.ts` 5개(카탈로그·README·스키마 범위 일치, 브리지 0600·401·403·404·400, 클라이언트의 앱 없음·포트 닫힘·낡은 pid 복구 안내, 잘못된 인수·게임·값 거절과 무쓰기, 사용자 편집 중 덮어쓰기 거절, 참조 스킬을 깨는 스타일 변경 거절, gym.py 한 번 저장·완료 시도 거절·채택 없음, renderer 거절 전달). gym-* 제외 단위 전체 39파일·791개 통과.
- Electron E2E(임시 게임 복사본, 공백·작은따옴표가 든 격리 userData, MCP 서버는 다른 cwd에서 공식 SDK `Client`+`StdioClientTransport`로 실행):
  - `workbench-mcp.spec.ts` 3개: initialize → tools/list(16개, 채택·실행 도구 없음) → 앱 없을 때 `app-not-running` → 앱 실행 후 조회 → 이펙트·스킬 저장/거절 → 실험·a1 → `mark_attempt` → `save_attempt_result`(검토 대기, 두 번째는 `already-saved`) → `open_attempt`로 시도 1 결과 표시 → 시작·맞기 직전·맞는 순간·정지 직후·끝 캡처 5장이 서로 다름, 맞는 순간 정지·애니 5·충격파 진행 확인, 시작 입력(정지 70ms)과 결과(140ms) 구분 → 창 캡처 → AI 피드백 → a2(결과·피드백 이어받음, 캐릭터 바꾸기 거절) → 과거 시도 열기 시 시도 1 표시 → 동시 캡처 2개가 각자의 시도로 응답 → 재생 제어 후 사람이 같은 화면에서 다음 프레임 → 입력 중 피드백이 화면 이동을 막음 → 앱 종료 시 `app-not-running`, 재실행 뒤 파일에서 복구 → 원본 PNG·asset.json 해시 동일.
  - `user-guide.spec.ts` 2개: 게임 없음/있음, 1440×960·1100×800, 목차 7개, 복사(Claude·Codex·예시), 긴 경로 줄바꿈·가로 넘침 없음·대화상자 창 안, 토큰 미노출, 첫 도구 호출 뒤에만 최근 호출 표시.
  - 기존 `effect-skill-experiments.spec.ts` 4개, `effects-lab` 3개, `asset-intents` 3개, `smoke` 3개 통과(합계 18개).
- 화면(직접 확인): `/tmp/wb-workbench-mcp-claude/screenshots/` — MCP 무대 캡처 `a1-result-{start,before-contact,contact,after-hitstop,end}.png`, `a1-input-520ms.png`, `a2-result-after-hitstop.png`, 창 캡처 `a1-result-window.png`, 제어 뒤 앱 `1440-app-after-mcp-open.png`, 가이드 `1440-guide-{what,connect,status}-no-game.png`, `1100-guide-{connect,where,boundary}-no-game.png`, `1440-guide-loop-with-game.png`, `1100-guide-status-with-game.png`. 맞는 순간에 공격자는 내려찍는 프레임이고 피격자만 번쩍이며, 정지 직후 고리가 접촉점에서 퍼지고 피격자가 밀린 것을 이미지로 확인했다.

## 관리자 리뷰 반영 (2026-11-09)

1. **같은 시도를 다시 열 때 가이드가 남음** — 원인: 가이드 닫기가 화면 이동(`navigator.open`) 안에만 있어, 이미 열린 시도는 이동 없이 끝나며 가이드를 건드리지 않았다. 수정(`app/src/renderer/control/appControl.ts` `open(target, show)`·`uncover`): 보여 주는 요청(`open_attempt`, 창 캡처)은 이동 여부와 관계없이 가이드를 닫고 닫힌 것을 확인한 뒤 진행한다. 같은 시도면 이동하지 않으므로 무대를 다시 만들지 않는다(재생 속도·입력 중 피드백 유지). 열린 대화 상자는 앱 상태가 아니라 페이지의 `dialog[open]`으로 판단해 게임 설정뿐 아니라 에셋 이름 변경·삭제 대화 상자도 지킨다(`ScreenState.modal`은 그 제목). 이미 열린 시도의 무대 캡처는 대화 상자가 있어도 된다. 창 캡처 전에는 무대를 창 안으로 스크롤한다(`StageHandle.reveal`).
2. **창 캡처·결과 저장 동시성** — 원인: renderer 명령만 하나씩이었다. 창 캡처는 renderer 응답 뒤 `capturePage()`를 따로 해서 그 사이 다음 호출이 화면을 바꿀 수 있었고, 결과 저장은 “결과 없음” 확인과 gym.py 실행 사이에 다른 저장이 끼어들 수 있었으며 두 호출이 같은 `work/bundle.json`을 썼다. 수정: `createToolHandler`가 도구 호출 전체를 promise 체인으로 하나씩 실행한다(실패한 호출도 체인을 풀어 다음 호출 진행). 락 관리자는 두지 않았다. renderer 큐는 이 안에서만 쓰여 순환 대기가 없고, 호출이 기다리는 단계마다 한도가 있다(renderer 5~25초, gym.py 30초, 이번에 창 캡처 10초 추가). 결과 묶음은 호출마다 `work/mcp-result-<id>.json`에 써서 에이전트의 `work/bundle.json`을 건드리지 않는다.
3. **화면 상태를 모를 때 덮어쓰기 허용** — 원인: `unsavedFor`가 renderer 실패 시 “편집 없음”으로 처리했다. 수정(`ensureNotEditing`): 기존 이펙트·스킬 파일을 바꿀 때 화면 상태를 못 읽으면 `screen-unknown`(앱 창 확인 후 재시도, 조회·새로 만들기는 가능)으로 거절한다. renderer가 예외를 내도 쓰지 않는다.
4. **가이드** — 목차를 바꿔도 같은 `.guide-content` 요소가 남아 스크롤 위치가 이어졌다 → 내용 영역을 주제별 key로 새로 만든다. `작업 오류`의 “시도는 바뀌지 않습니다”는 `saved-invalid`·시간 초과처럼 파일이 바뀐 뒤 실패하는 경우와 맞지 않았다(gym.py 실패 힌트도 같음) → “오류여도 파일이 바뀌었을 수 있음, 결과 저장 여부를 조회하고 저장됐으면 새 시도”로 고치고 열린 창·동시 요청·화면 상태 확인 불가 안내를 가이드와 `tools/workbench-mcp/README.md`(`modal-open`, `screen-unknown`, `gym-tool`·`saved-invalid`·`timeout` 행)에 추가했다.

변경 파일: `app/src/renderer/control/appControl.ts`, `app/src/renderer/App.tsx`, `app/src/renderer/gym/StageView.tsx`, `app/src/shared/types.ts`, `app/src/main/mcp/{ops,index}.ts`, `app/src/renderer/guide/GuideDialog.tsx`, `tools/workbench-mcp/README.md`, 테스트 `app/tests/unit/workbench-mcp.test.ts`, `app/tests/e2e/{workbench-mcp,user-guide}.spec.ts`. `tools/gym/gym.py`는 바꾸지 않았다.

검증:

- `npm run typecheck`, `npm run build` 통과. 단위 전체 45파일·847개 통과(gym-* 포함). `workbench-mcp.test.ts`는 7개:
  - 화면 상태 실패(`ok: false`와 예외 둘 다) → 기존 이펙트·스킬 저장 거절, 파일 바이트 그대로, 새 이펙트·스킬·조회·상태는 성공.
  - 실제 브리지(HTTP·토큰)+`callApp`로 창 캡처 3개, 같은 시도 저장 2개, 실패하는 호출 1개를 한꺼번에 보냄 → 창 캡처는 각자 자기 대상, 저장은 하나만 성공·나머지 `already-saved`, `result.json`의 요약과 묶음이 같은 호출의 것, `work/bundle.json` 그대로, 실패 뒤 호출도 계속 처리. 직렬화를 빼고 돌리면 창 캡처 3개가 모두 마지막 대상(`a1 result end`)을 찍어 실패하는 것을 확인했다.
- Electron E2E(공식 SDK stdio 클라이언트, 임시 게임 복사본, 격리 userData): `workbench-mcp` 4개, `user-guide` 2개, 기존 `effect-skill-experiments` 4개, `smoke` 1개(Godot이 필요한 `gym:` 2개 제외), `effects-lab`·`stage` 9개 통과(합계 20개). 새 MCP 시나리오:
  - 시도 2 결과를 열고 사람이 0.5×·피드백 입력 → 가이드를 연 채 같은 시도 다시 열기: 가이드 닫힘, `stage.speed` 0.5, 입력 유지.
  - 가이드를 연 채 창 캡처: 가이드가 덮인 창은 기준과 20% 넘게 다르고, MCP 창 캡처는 가이드 없는 기준과 0.02% 차이.
  - 게임 설정을 연 채: 같은·다른 시도 열기, 창 캡처, 다른 시도 무대 캡처가 모두 `modal-open`(제목 “게임 설정 …”), 설정 창·뒤 화면(시도 2 결과) 그대로, 이미 열린 시도의 무대 캡처는 성공.
  - 창 캡처 3개(시도 1 시작 입력 0ms, 시도 2 결과 맞는 순간, 시도 1 결과 끝)를 동시에 → 각자 단독 캡처와 픽셀 차이 0, 서로는 3.4~13.1% 다름.
  - 새 시도 3에 결과 2개를 동시에 저장 → 하나만 저장(요약·정지 값 일치), 나머지 `already-saved`, `mcp-result-*` 파일 1개, 원본 PNG·asset.json 해시 동일.
  - 가이드: 1100×800에서 처음 연결을 끝까지 내린 뒤(181px) 긴 주제로 바꾸면 맨 위. key를 빼고 돌리면 181.5px가 남아 실패하는 것을 확인했다.
- 화면(직접 확인): `/tmp/wb-workbench-mcp-claude/screenshots/` `same-attempt-window-{reference,after-guide}.png`, `1440-settings-open-refused.png`, `window-{alone,together}-{1,2,3}.png`, `1100-guide-safety-after-scroll.png`.

## 제한

- 실제 Claude Code·Codex 세션에 `mcp add`로 등록해 대화로 호출하는 검증은 하지 않았다(사용자 전역 설정을 바꾸지 않기 위해). 프로토콜은 공식 SDK 클라이언트로 같은 명령 형태(`node <mcp.js> --user-data <dir>`)를 실행해 확인했다.
- 연결 명령은 POSIX 셸 인용이다(Windows 셸은 확인하지 않음). `node`가 MCP 클라이언트의 PATH에 있어야 한다. 앱 데이터 폴더나 저장소를 옮기면 명령을 다시 복사한다.
- 같은 userData로 앱을 둘 띄우면 나중에 뜬 앱이 연결을 가져간다.
- 창 캡처(`area: window`)는 창이 최소화·숨김이면 실패를 돌려준다. 무대 캡처는 그 경우에도 된다.
- 연출 실험만 지원한다. 로직 실험의 생성·결과 저장과 Godot 실행은 MCP에 없고 기존 화면을 쓴다. 캡처는 앱 미리보기이며 Godot 판정·물리 검증이 아니다.
- PNG 프레임 시트 이펙트는 MCP로 새로 만들거나 고치지 않는다(조회와 묶음 안 사본 유지는 됨).
- 도구 호출은 한 앱 안에서만 하나씩이다. 느린 호출(창 캡처 최대 약 35초) 뒤 호출은 기다린다. 클라이언트가 60초 시간 초과로 포기한 호출도 차례가 오면 앱에서 실행될 수 있어, 시간 초과 뒤에는 조회로 결과를 확인해야 한다.
- 같은 시도에 MCP 저장과 터미널의 `gym.py result`를 동시에 실행하는 경우는 이 직렬화 밖이다. gym.py는 결과가 있으면 거절하지만 두 프로세스가 동시에 그 확인을 통과하는 짧은 구간까지 막지는 않는다.
- 열린 창 판단은 `<dialog>`만 본다. 색 고르기 같은 팝오버는 화면 이동 때 닫힐 수 있다.
