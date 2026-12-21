# game-workbench

여러 게임을 만들면서 에셋과 게임 로직을 확인하는 개인용 데스크톱 앱입니다.

에셋과 동작은 aixel에서 만들고, 게임에 보낸 묶음을 「aixel에서 가져오기」에서 설치합니다. [묶음 규격](docs/design/ai-asset-tool/export-bundle-spec.md)과 [가져오기 계약](docs/design/ai-asset-tool/import-contract.md)에 등록과 재가져오기 규칙이 있습니다.

맵은 「방」 목록에서 만들고 편집합니다. 실행 순서와 Python 의존성은 [맵 실행 지침](tools/map/RUNBOOK.md)을 따릅니다. 등록한 에셋의 장비, 스킬과 이펙트는 game-workbench에서 확인하고 게임에 적용합니다.

## 확인하는 것

- **에셋**: 캐릭터별로 동작(애니메이션)과 컬러 팔레트를 봅니다. 나중에는 맵에 캐릭터를 배치해 전체가 어울리는지 직접 판단하고 기록합니다.
- **gym**: 특정 로직이 맵 위에서 잘 동작하는지 확인합니다. 항목 하나는 맵, 배치, 입력, 기대 결과로 이루어집니다.
  - 입력은 직접 조작하거나, 정해 둔 입력으로 자동 판정합니다.
  - 직접 조작한 입력을 녹화해 저장하면 정해 둔 입력이 됩니다. 코드를 고친 뒤 같은 상황을 다시 돌려 확인합니다.
- **공통 함수**: 여러 게임이 같이 쓰는 함수와 그 함수의 gym 항목을 관리합니다.

## 정한 것

- 2D·2.5D 게임은 Godot, 3D 게임은 Unreal로 만듭니다. 첫 대상은 Godot 2D 소형 게임입니다.
- 앱은 AI 로그인·API 키를 다루지 않습니다. 방 제작 화면과 스킬 한 장의 “실행”이 사용자 PC에 설치된 Claude Code(`claude`)나 Codex(`codex`) CLI를 직접 실행하고 진행 상황을 보여 줍니다. 명령을 복사해 터미널이나 대화에서 직접 실행하는 방법도 그대로 쓸 수 있습니다.
- 7월의 game-playground는 보관하고, 필요한 것만 가져옵니다.

## 앱 실행과 시험

- 시험(`cd app && npm test`, `npm run test:e2e`)은 Pillow, NumPy, pytest가 든 Python 3.10 이상을 자동으로 찾습니다. `WB_TEST_PYTHON`에 실행 파일 경로를 지정하면 해당 Python만 검사합니다. 찾은 Python은 시험과 시험이 띄우는 앱이 `python3`로 씁니다.
- 등록 시험용 저장소는 `mkdir -p ~/agent-lab/_lead/w69/kit/games; for game in ink-archive ember-miner; do git clone --bare ~/agent-lab/games-backup-20261208/$game ~/agent-lab/_lead/w69/kit/games/$game; done`으로 준비합니다. 다른 위치는 `WB_REGISTRATION_GAMES`로 지정합니다.
- 저장소 밖 준비물이 필요한 시험 파일은 맨 위에서 `requirePrereqs(...)`로 선언합니다(단위·Godot 시험은 `app/tests/fixtures/test-prereqs.ts`, 화면 시험은 `app/tests/fixtures/e2e-prereqs.ts`). 준비물은 python(`WB_TEST_PYTHON`), godot(`GODOT_BIN`, macOS 기본 `/Applications/Godot_mono.app/Contents/MacOS/Godot`), 등록 시험 게임 ink-archive·ember-miner(`WB_REGISTRATION_GAMES`)입니다. 이번에 고른 시험이 선언한 준비물이 없으면 이유를 알리고 실패합니다. Vitest의 `-t`와 Playwright의 `-g`로 골랐을 때는 해당 이름의 시험이 있는 파일만 검사합니다. 건너뛰려면 `WB_TEST_SKIP_MISSING=godot`(또는 `all`)를 줍니다. 그때는 해당 파일의 시험이 이유를 달고 건너뜁니다. 옛 이름 `WB_TEST_GODOT`도 읽지만 경고를 냅니다.
- `WB_SHOTS`처럼 그림을 남기는 폴더 변수(`app/tests/fixtures/test-run.ts`의 목록)를 주면, 실행마다 그 아래 `<YYYYMMDD-HHMMSS>-<가지>-<임의 6자>` 폴더에 씁니다. 같은 초에 시작한 실행끼리도 폴더가 겹치지 않습니다. 변수를 주지 않은 캡처와 Playwright 결과는 `app/test-results/<같은 이름>`에 남으므로 이전 실행을 덮지 않습니다.
- 화면 시험(`npm run test:e2e`)은 `QUIET_WINDOW=1`로 앱을 띄웁니다. 앱이 Dock에 나오지 않고 맨 앞으로 오지 않으며, 창은 투명하고 클릭을 통과시킵니다. 사용자가 쓰던 창의 포커스를 가져가지 않습니다. 팀원이 확인하려고 앱을 띄울 때도 `QUIET_WINDOW=1`을 붙입니다. 창이 눈에 보이지 않으니 화면은 Playwright로 찍어 봅니다. 변수 없이 띄우면 지금처럼 보입니다. aixel도 같은 이름을 씁니다.
- 이 변수가 있으면 앱과 시험(`npm run test:godot` 포함)이 띄우는 Godot도 앞으로 오지 않고 Dock에 나오지 않습니다. 창은 열리지만 포커스를 가져가지 않습니다(`app/src/main/infra/quietGodot.ts`, Xcode Command Line Tools의 `clang`이 필요합니다).

## 1차 기획안

- [docs/plan-v1.html](docs/plan-v1.html): 화면 구조, 에셋 확인, gym 흐름, 첫 버전 범위, 열린 질문을 정리했습니다. 브라우저로 엽니다.
  - 구조는 A(독립 데스크톱 앱)입니다. 앱은 보기, 실행, 판단 기록만 하고, 맵·배치·판정 코드는 Godot와 코딩 에이전트에서 만듭니다.
- 바탕 문서: [docs/ux-proposals](docs/ux-proposals/)의 `opus.html`, `sonnet.html`. 같은 지시서(`brief.md`)로 Opus와 Sonnet이 따로 쓴 기획서입니다.
