# 그림 실험 지시: E3 벽 세트, E4 쿼터뷰 정수리

당신은 그림 실험 담당입니다. worktree `/Users/iyeonghyeon/agent-lab/game-workbench-w4-art`, 브랜치 `app/w4-art`(main에서 시작). 먼저 `/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/brief-common.md`와 `plan-wave4.md`를 읽고 따릅니다. 한국어로 기록합니다. 그림은 당신의 내장 `image_gen`으로 받고, 요청마다 프롬프트와 참조 그림, 원본 결과를 남깁니다(`tools/make/RUNBOOK.md`의 원본 기록 방식). 특정 상용 게임의 이름, 그림, 화면을 참조하거나 흉내 내지 않습니다.

E3을 끝낸 뒤 E4를 합니다.

## E3. 벽 세트 그림 실험 (앱 코드 없음)

설계 `/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/map-wall/design.md` 2-6절(벽 세트와 맵의 벽)과 7절 8단계를 읽습니다. 그림 AI가 **정해 준 높이와 각도로** 쿼터뷰 벽 조각을 그릴 수 있는지 봅니다.
- 대상: 먹물 서고의 바닥 타일셋(`~/agent-lab/games/ink-archive/assets/characters/archive_tiles/`)과 어울리는 서고 벽. 한 칸 32px, 바닥 마름모 32×16, 높이 2배(조각 32×80), 6장 구성.
- 요청 방식 6가지 안팎을 한 장씩 받습니다. 예: 조각 틀(회색 블록) 그림을 참조로 주기, 조립된 방 한 장으로 받아 조각 자리에서 자르기, 각도와 높이를 숫자로 주기, 바닥 타일셋 그림을 같이 주기. 그림 요청은 모두 8–12번 안에서 합니다.
- 받은 그림을 조각 자리에 맞춰 자르고, `tools/make/tests/map_wall/`의 벽 가림 시험 방(회색 블록 방)의 벽 자리에 끼워 인물을 세운 그림을 만듭니다(뒷벽 앞, 낮은 벽 앞뒤). 조립과 캡처는 Godot 헤드리스나 Python으로 합니다.
- 판정은 하지 않습니다. 리드가 계획을 모르는 모델에게 그림만 보여 판정합니다. 방식마다 결과 그림, 조립 그림, 프롬프트, 걸린 시간을 `docs/design/app-update/notes/E3-exp/`에 두고, README에 표(방식, 무엇을 줬나, 결과 그림, 조립 그림)를 만듭니다. 방식 이름은 판정용으로 v1, v2… 처럼 내용을 드러내지 않는 이름을 따로 붙입니다.

## E4. 쿼터뷰 참조 그림의 정수리

배경: `docs/design/app-update/followups.md` "쿼터뷰 캐릭터" 절, `docs/game-cycles/verify-app-update.md` '2차 확인(T8)', `docs/design/app-update/notes/T8-exp/`. 쿼터뷰 캐릭터 요청에 붙는 위에서 본 참조 그림(`app/src/shared/maker/stickFigure.ts`)의 평평한 원통형 정수리를 그림 모델이 모자로 그렸습니다.
- 정수리를 둥근 머리(돔, 머리카락 결)로 바꾼 참조를 만들고, `archive_hero_q`의 같은 요청(T8-exp와 같은 SUBJECT, 그림체, 팔레트)으로 한 장 받습니다. 한 번에 모자가 사라지지 않으면 정수리 모양을 두 가지 더 시험합니다(모두 3장 안).
- 앱 코드 변경: 옆모습 요청과 다른 종류의 참조는 바이트 단위로 그대로여야 하고, 쿼터뷰 참조는 정수리 말고 바뀌지 않아야 합니다. 이를 시험으로 확인합니다(T8 때의 비교 시험을 참고).
- 결과 그림과 참조, 프롬프트를 `docs/design/app-update/notes/E4-exp/`에, 지난 후보(`docs/game-cycles/caps/verify2-T8-hero.png`의 후보)와 나란히 판정용 이름으로 둡니다. 판정은 리드가 합니다.

## 남길 것

- 노트 `docs/design/app-update/notes/E3.md`, `E4.md`: 한 일, 그림 목록, 시험 결과(통과, 실패, 건너뜀 수), 남은 것, 손댄 파일 목록.
- 마지막 답으로 두 실험의 결과 폴더와 E4 코드 변경 요약을 알려 줍니다.
