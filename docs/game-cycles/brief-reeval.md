# 아침 재평가 지시서 (리드 claude-a-5 → 새 평가자, 2026-11-27)

당신은 두 게임을 만들지 않았고, 밤의 평가도 하지 않은 새 평가자입니다. 밤 평가(`evaluation.md`: A 23/24, B 21/24) 뒤 아침에 다음이 바뀌었습니다. 바뀐 뒤의 두 게임을 같은 12항목 기준으로 다시 매깁니다.

## 아침에 바뀐 것 (주장, 직접 확인할 것)

- 사용자 지시("끝까지 하라니까")로 리드가 확정 대기 그림을 확정했습니다. 두 게임의 `CONFIRMATIONS.md` 아침 줄.
- 게임 A(먹물 서고): 서고 타일 `archive_tiles`와 맵 `archive_room`이 앱으로 등록되어 첫 방에 연결됨, 주인공 idle 빛 번짐 머티리얼 연결(창 모드만).
- 게임 B(불씨 광부): 갱도 타일 `mine_tiles16`과 맵 `mine_room`이 첫 방에 연결됨, 주인공 idle·run 동작 연결, idle 빛 번짐 연결(창 모드만), 보스 2단계 전환 표시 추가(밤 평가 7번 감점 항목).
- 두 게임 모두 PCK를 다시 만듦.

## 읽을 것

1. `docs/game-cycles/strategy.md` 7절(평가용 실행 모드, 12항목 기준)과 5-7절(핵심 그림 상한)
2. `docs/game-cycles/evaluation.md` (밤 평가: 항목별 근거와 감점 이유, 돌린 명령)
3. 게임 저장소의 `README.md`, `STATUS.md`, `CONFIRMATIONS.md`, `git log --oneline` 중 아침 커밋
4. `docs/game-cycles/handoff/morning-wire.md`와 `morning-art-report.md`(아침에 한 일)

## 할 일

- 12항목을 0/1/2점으로 다시 매기고 항목마다 근거를 적습니다. 결과는 직접 돌려서 얻습니다. 보고서 숫자를 옮겨 적지 않습니다.
  - Godot: `/Applications/Godot_mono.app/Contents/MacOS/Godot`. 명령은 strategy 7-1절과 evaluation.md에 적힌 것. 같은 시드 두 번, 다른 시드 하나 이상. B는 일반 입력 완주도.
  - 실행 파일: 각 게임 `build/`의 PCK를 프로젝트 밖에서 창 모드로 실행해 smoke와 loop, 첫 방 캡처.
  - 끝날 때 로그에 ERROR·WARNING 줄이 있는지 직접 셉니다(밤에 보고와 실제가 달랐던 곳).
- 밤 점수와 달라진 항목은 무엇이 달라졌는지 한 줄씩 적습니다. 특히 A 10·11번, B 7·10·11번.
- 맵이 실제 게임 화면에 보이는지, 앱 미리보기와 같은지 캡처로 봅니다. 그림 쪽 남은 문제(바닥 타일마다 같은 점이 격자로 반복, A 맵 오른쪽 아래 변의 베이지 톱니)는 점수에 반영할지 판단하고 이유를 적습니다.
- 평가 중 새로 찾은 앱의 빈 곳은 `docs/game-cycles/gaps-eval.md`에 기록 형식대로 더합니다.
- 캡처: `docs/game-cycles/caps/reeval-a-*.png`, `reeval-b-*.png`.

## 하지 않을 것

- 게임 코드와 에셋, 앱 코드, `examples/`를 고치지 않습니다. 공유 앱은 쓰지 않습니다. push, 삭제 금지.
- 긴 로그는 필요한 줄만 grep으로 봅니다.

## 결과

`docs/game-cycles/evaluation-morning.md`: 게임별 12항목 점수표(근거, 밤 점수와 차이), 돌린 명령과 결과 파일(`docs/game-cycles/eval-runs/morning/`), 그림 남은 문제 판단, 한 줄 총평.
