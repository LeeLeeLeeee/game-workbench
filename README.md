# game-workbench

여러 게임을 만들면서 에셋과 게임 로직을 확인하는 개인용 데스크톱 앱입니다.

에셋 제작·수정과 제작 기능 개발은 [반복 방지 지침](docs/asset-production-guide.md)에서 시작합니다. 실제 실행은 [RUNBOOK](tools/make/RUNBOOK.md)과 단계별 지침(`tools/make/steps/`), 그림 검토는 [에셋 규칙](docs/asset-rules.md)을 따릅니다. 제작 도구는 Python 패키지 Pillow·numpy가 필요합니다(`python3 -m pip install -r tools/make/requirements.txt`).

등록 에셋의 **애니메이션 만들기**에서는 동작을 요청하고 Codex/Claude로 생성·Aseprite 손질한 뒤, 앱에서 재생 검토하여 새 동작으로 등록합니다. [생성 방식과 사용 순서](docs/animation-production.md), [애니메이션 실행 절차](tools/animate/RUNBOOK.md)를 따릅니다.

## 확인하는 것

- **에셋**: 캐릭터별로 동작(애니메이션)과 컬러 팔레트를 봅니다. 나중에는 맵에 캐릭터를 배치해 전체가 어울리는지 직접 판단하고 기록합니다.
- **gym**: 특정 로직이 맵 위에서 잘 동작하는지 확인합니다. 항목 하나는 맵, 배치, 입력, 기대 결과로 이루어집니다.
  - 입력은 직접 조작하거나, 정해 둔 입력으로 자동 판정합니다.
  - 직접 조작한 입력을 녹화해 저장하면 정해 둔 입력이 됩니다. 코드를 고친 뒤 같은 상황을 다시 돌려 확인합니다.
- **공통 함수**: 여러 게임이 같이 쓰는 함수와 그 함수의 gym 항목을 관리합니다.

## 정한 것

- 2D·2.5D 게임은 Godot, 3D 게임은 Unreal로 만듭니다. 첫 대상은 Godot 2D 소형 게임입니다.
- 앱은 AI 로그인·API 키를 다루지 않습니다. 2026-11-14부터 제작·애니메이션 화면과 스킬 한 장의 “실행”이 사용자 PC에 설치된 Claude Code(`claude`)나 Codex(`codex`) CLI를 직접 실행하고 진행 상황을 보여 줍니다. 명령을 복사해 터미널이나 대화에서 직접 실행하는 방법도 그대로 쓸 수 있습니다.
- 7월의 game-playground는 보관하고, 필요한 것만 가져옵니다.

## 1차 기획안

- [docs/plan-v1.html](docs/plan-v1.html): 화면 구조, 에셋 확인, gym 흐름, 첫 버전 범위, 열린 질문을 정리했습니다. 브라우저로 엽니다.
  - 구조는 A(독립 데스크톱 앱)입니다. 앱은 보기, 실행, 판단 기록만 하고, 맵·배치·판정 코드는 Godot와 코딩 에이전트에서 만듭니다.
- 바탕 문서: [docs/ux-proposals](docs/ux-proposals/)의 `opus.html`, `sonnet.html`. 같은 지시서(`brief.md`)로 Opus와 Sonnet이 따로 쓴 기획서입니다.
