# 저장소 작업 규칙

## 등록 에셋 애니메이션

- 새 동작 제작은 `docs/asset-production-guide.md`와 `tools/animate/RUNBOOK.md`를 먼저 읽습니다. 앱의 `request.md`·`request.json`을 따르고 `clip.py`로 상태·가져오기·실제 내보내기 검사를 처리합니다. 새 캐릭터 제작의 `status.py`·`decisions.json` 절차와 섞지 않습니다.
- 등록 원본·기존 동작을 보존하고 재생 검토에서 멈춥니다. 최종 승인·등록은 사용자에게 맡깁니다. 신규 생성은 PNG 연속 프레임 시트로 진행하고, 에이전트는 partrig MCP의 `anim_*` 도구로 손질·프레임별 시간을 조절합니다(사람은 Aseprite). 옛 요청이 GIF를 지시해도 현재 RUNBOOK의 PNG 제작 방침을 우선하며 기존 작업본은 보존합니다.

## 에셋 제작 (art/make)

- 에셋 제작을 요청받으면 `tools/make/RUNBOOK.md`를 읽고, 매 단계 `python3 tools/make/status.py prepare "<에셋 폴더>"`가 알려 주는 단계 지침(`tools/make/steps/<단계>.md`)을 그대로 따릅니다. 종류별 규칙(참조·배경·도구 옵션·확정 조건)은 그 단계 지침 한 곳에 있습니다. 그림 판단은 `docs/asset-rules.md`, 파일 형식은 `docs/character-maker-architecture.md` 4-1·4-2절을 필요할 때만 봅니다. 명령은 `tools/make`가 있는 이 저장소에서 실행하고, 에셋 폴더는 전달받은 절대 경로를 씁니다. 게임 폴더는 저장소 밖에 있을 수 있습니다.
- 앱의 요청 저장·확정·후보 선택·다시 요청은 실행 명령이 아닙니다. 이어서 하라는 실행(앱의 “실행”, 앱 설정에 따른 자동 이어서 실행, 또는 복사한 명령)으로 시작했을 때만 제작을 계속합니다. 앱의 “실행”은 같은 지시로 `codex exec`·`claude -p`를 비대화형으로 띄우므로(2026-11-14), 질문할 사람이 없는 막힘은 이유를 남기고 끝냅니다.
- Codex는 자신의 내장 `image_gen`으로 프롬프트 파일 전체와 01 지침의 참조 그림을 사용해 PNG를 만들고, `gen.sh`로 다른 Codex를 실행하지 않습니다. PNG와 함께 같은 이름의 `.prompt.txt`·`.json`(RUNBOOK 4절의 `gen.sh` 호환 필드)을 남깁니다. 픽셀 크기·디테일 손질은 이후 스크립트와 Aseprite에서 합니다.
- 확인 지점에서는 멈춥니다. 스스로 확정하거나 `decisions.json`을 쓰지 않습니다. 사용자에게 앱에서 확인하라고 알리고 볼 것을 전합니다. 확인 뒤 다음 단계는 앱 설정에 따라 저절로 이어지거나 사용자가 “실행”을 눌러 이어지므로, 어느 쪽인지 단정해서 안내하지 않습니다. 확정한 픽셀 그림과 손수정을 보존합니다.
- 제작·등록·애니메이션 기능을 바꿀 때는 `docs/asset-production-guide.md`의 화면·검수 기준을 따르며, 아직 구현하지 않은 요구사항을 현재 기능으로 설명하지 않습니다.

## 학습 문서 위치

게임 개발 학습 문서는 이 저장소가 아니라 `../game-technique-atlas`에 있습니다. 기능을 어떻게 만드는지는 기법 도감(`index.html`, `techniques/`, `games/`), 무엇을 어떤 순서로 알아야 하는지는 로드맵(`roadmap/index.html`, 26편)입니다. 두 영역은 서로 다른 입구와 규칙을 쓰며, 작업 규칙은 그 저장소의 `CLAUDE.md`와 `docs/content/roadmap-brief.md`를 따릅니다.
