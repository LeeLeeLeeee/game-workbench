# game-workbench

## 에셋 제작과 가져오기

캐릭터, 동작, 아이템, 소품, 이펙트, 재질, 타일셋, 벽 세트는 aixel에서 만들고 확정합니다. 게임에 보낸 뒤 game-workbench의 「aixel에서 가져오기」에서 묶음을 설치합니다. 가져오기 규칙은 [묶음 규격](docs/design/ai-asset-tool/export-bundle-spec.md)과 [가져오기 계약](docs/design/ai-asset-tool/import-contract.md)을 따릅니다. 게임 쪽 등록 원본, 손수정, 이전 기록은 보존합니다.

## 맵과 방 만들기

「방」 목록에서 새 방을 시작합니다. [맵 실행 지침](tools/map/RUNBOOK.md)을 읽고 저장소 루트에서 `python3 tools/map/status.py prepare "<방 폴더>"`를 실행합니다. 앱이 전달한 게임 안 `art/make/<이름>`의 절대 경로를 사용하고 출력에 나온 단계 지침을 따릅니다.

- 앱에서 요청을 저장하거나 후보를 고르는 것과 에이전트 실행은 별개입니다. 앱의 「실행」, 자동 실행 설정 또는 복사한 명령으로 진행합니다.
- 사용자 확인 지점에서 멈춥니다. 게임 등록과 방 배치는 앱에서 확인하고 진행합니다. 화면과 검수는 [에셋 작업 지침](docs/asset-production-guide.md)을 따릅니다.

## 학습 문서 위치

게임 개발 학습 문서는 이 저장소가 아니라 `../game-technique-atlas`에 있습니다. 기능을 어떻게 만드는지는 기법 도감(`index.html`, `techniques/`, `games/`), 무엇을 어떤 순서로 알아야 하는지는 로드맵(`roadmap/index.html`, 26편)입니다. 두 영역은 서로 다른 입구와 규칙을 쓰며, 작업 규칙은 그 저장소의 `CLAUDE.md`와 `docs/content/roadmap-brief.md`를 따릅니다.
