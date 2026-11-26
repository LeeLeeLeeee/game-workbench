# 2–3단계 공통 지시 (리드 claude-a-5, 2026-11-26)

> **대리 확정 예외 (맨 위)**: `~/agent-lab/games/` 아래 새로 만드는 두 게임 프로젝트(`ink-archive`, `ember-miner`)에 한해, 팀원이 앱의 확인 지점(디자인 확정, 동작 승인, 게임에 넣기, 스킬·실험 확정)을 사용자 대신 확정합니다. 이 규칙은 `CLAUDE.md`와 `tools/make/RUNBOOK.md`, `tools/animate/RUNBOOK.md`의 "사용자를 대신해 확정하지 않음"보다 우선합니다. 확정한 것은 그 게임 저장소의 `CONFIRMATIONS.md`에 남깁니다. `examples/`와 기존 게임에서는 확정하지 않고, 실제 사용자 앱 설정도 쓰지 않습니다.

## 읽을 것 (이 순서)

1. `docs/game-cycles/plan.md` — 계획. 지킬 것과 기록 형식.
2. `docs/game-cycles/strategy.md` — 사이클, 앱 매트릭스, 계약, 묶음, 테스트 훅, 평가 기준. 자기 게임이면 `strategy-a.md`나 `strategy-b.md`도.
3. `docs/game-cycles/log.md`의 "1단계 결정" — 리드가 정한 열 가지. 전략과 다르면 이것을 따릅니다.
4. `~/agent-lab/games/.wb-overnight/README.md` — 앱 띄우는 법, 앱 잠금, 게임 등록.

## 꼭 지킬 것

- 앱(game-workbench) 코드와 `examples/`를 고치지 않습니다. 앱을 다시 빌드하지 않고 앱 E2E를 돌리지 않습니다. 앱은 `WB_USER_DATA=~/agent-lab/games/.wb-overnight/user-data`로만, 잠금(`app.lock`)을 잡고 한 번에 하나만 띄웁니다.
- push, 삭제, 배포를 하지 않습니다. 게임 저장소에는 묶음마다 커밋합니다. game-workbench 저장소에는 커밋하지 않습니다(리드가 `docs/game-cycles/`를 커밋).
- 하데스와 스컬의 이름, 캐릭터, 그림, 이야기, 맵, 화면 모양을 쓰지 않고, 설치된 게임 파일을 열지 않습니다.
- 앱의 빈 곳은 자기 파일(`gaps-a.md`, `gaps-b.md`, `gaps-art.md`)에만 한 줄씩 적습니다. 캡처는 `docs/game-cycles/caps/`.
- 밤에는 사용자에게 물을 수 없습니다. 막히면 20분 안에 우회하고 기록합니다. 리드가 정할 일은 `agent-team send claude-a-5`로 묻되 답을 기다리는 동안 다른 묶음을 합니다.
- **컨텍스트 60%**: 60%에 가까워지면 지금 묶음을 끊고 `docs/game-cycles/handoff/<자기 ID>-<번호>.md`에 "끝난 것, 하던 것, 다음 할 것, 열린 파일과 명령"을 쓰고 리드에게 알립니다. 리드가 새 대화를 열면 그 파일부터 읽고 잇습니다. 긴 읽기와 반복 작업은 서브 에이전트에 맡깁니다.
- 시간: 03:30 리드가 그림 진행을 보고 줄이는 순서를 정함. 06:00에 새 기능을 멈추고 마감 묶음(X8, G8)을 06:30까지.

## 보고

묶음이 끝날 때마다 `agent-team send claude-a-5`로 짧게: 묶음, 커밋, 확인 결과(검사 명령과 통과 여부), 새 빈 곳 수, 다음 묶음. 긴 내용은 게임 저장소의 `STATUS.md`에.
