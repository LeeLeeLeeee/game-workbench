# 먹물 서고 인계 1

**A0와 A1을 커밋하고 리드에게 보고했다. 다음 묶음은 A0b다.** 게임 저장소는 `~/agent-lab/games/ink-archive`다. 아래 미커밋 파일을 보존한다.

| 묶음 | 현재 상태 | 다음 확인 |
| --- | --- | --- |
| A0 | `1baaf09`. Godot 4.7 headless와 창 모드에서 boot 통과. 캡처는 `docs/game-cycles/caps/a-A0-boot.png`. 그림 자리에 알렸고 격리 앱에 게임을 등록했다. | 완료 |
| A1 | `18f1ed5`. move 115프레임에서 이동, 벽 충돌, 회피 검사 통과. | 완료 |
| A0b | L1의 앱 설치와 전투 장면 선택을 위한 드라이버 `/tmp/ink-archive-connect.cjs`를 준비했다. 게임의 `scripts/app_case.gd`와 `workbench_combat_case()`도 작성했다. | 잠금 대기 프로세스를 종료했다. 인계 시점에 그림 자리가 잠금을 보유했고 애드온 2개와 play-connection.json은 없었다. |
| A2–A4 | `scripts/archive.gd`, `combat.gd`, `run_state.gd`, `data/rooms/`, `placeholder/maps/`, `placeholder/skills/`, `data/assets.json`, `tests/`에 전투와 보상, 보스를 구현했다. 모두 미커밋이다. | 실제 게임에서 다시 검사한다. 도장 좌우 판정, 보상 8종 각각의 효과, 보스 예고 범위와 피격 범위 일치, 같은 시드의 방·보상 재현성도 확인한다. 묶음별로 커밋하고 보고한다. |
| A5 | `scripts/archive_hud.gd`, `scripts/archive_audio.gd`, `tools/generate_sounds.py`와 WAV 파일이 있다. | 주 장면에서 HUD를 생성하고 소리를 재생하도록 연결한 뒤 창 모드에서 확인한다. |
| A-S | 그림 자리에서 G0 요청을 인계받기 전이다. | 그림 자리와 요청 경로를 확인하고 재질·프롭부터 진행한다. 그림 확인은 `docs/game-cycles/confirm-queue.md`에 남긴다. |
| A6–A8 | 미착수. | 전략의 A 담당 매트릭스와 마감 시각을 따른다. |

## A0b 재개

1. `~/agent-lab/games/.wb-overnight/README.md`와 앱 잠금 소유자를 확인한다. 그림 자리가 앱을 쓰고 있으면 기다린다. 차례가 오면 `node /tmp/ink-archive-connect.cjs addons`로 L1 설치를 진행한다. 드라이버가 잠금을 직접 획득·반환한다.
2. 아래 명령으로 실제 프로젝트를 임포트하고 smoke와 loop를 실행한다. JSON의 ok 값과 이벤트를 확인한다.
3. 실제 전투 배선이 확인되면 `node /tmp/ink-archive-connect.cjs scene`으로 앱에서 L1 3단계를 확인하고 4단계의 전투 장면으로 `archive.tscn`을 선택한다. 드라이버는 파일 선택 창의 반환 경로만 지정한다. 나머지 단계는 실제 앱 화면에서 검증한다. 대리 확정은 게임의 `CONFIRMATIONS.md`에 기록한다.

```sh
game=~/agent-lab/games/ink-archive
godot=/Applications/Godot_mono.app/Contents/MacOS/Godot
"$godot" --headless --editor --path "$game" --import
"$godot" --headless --fixed-fps 60 --path "$game" -- --check=smoke --seed=1234 --out=/tmp/ink-actual-smoke.json
"$godot" --headless --fixed-fps 60 --path "$game" -- --check=loop --seed=1234 --out=/tmp/ink-actual-loop.json
```

임시 복사본 `/tmp/ink-integration.ITMa8W`에서는 실제 애드온으로 smoke 시드 16개와 loop 시드 2개가 통과했다. 시드 1234와 22 모두 smoke에서 사망 뒤 재시작했고, loop에서는 156프레임에 보스 단계가 바뀌고 168프레임에 승리했다. 결과는 `/tmp/ink-{smoke,loop}{1234,22}.json`에 있다. 실제 게임의 A0b 완료 판정은 남아 있다.

게임 저장소의 `STATUS.md`에는 A1까지 기록했다. 커밋할 때 그림 자리가 만드는 파일은 별도로 둔다. 각 묶음이 끝나면 커밋, 검사 결과, 새 빈 곳 수와 다음 묶음을 `agent-team send claude-a-5`로 보낸다. 03:30에는 그림 진행을 점검하고 06:00에는 새 기능을 멈춘다. A8 마감은 06:30이다.
