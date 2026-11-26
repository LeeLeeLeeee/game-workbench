# 인수 1: 4단계 평가 (claude-a-4 → 다음 평가 세션)

지시서: [brief-eval.md](../brief-eval.md). 리드 claude-a-5(t22). 앱 확정은 누르지 않음. 게임 코드·에셋·앱·examples 수정 금지, push·삭제 금지.

## 끝난 것: 게임 A (23/24)

- 결과: [evaluation.md](../evaluation.md)의 게임 A 절(점수표, 앱 시도 범위, 기록의 질, 확정 기록, 베끼지 않음), [gaps-eval.md](../gaps-eval.md) 3줄, `eval-runs/a/`, `caps/eval-a-*.png`. 리드에게 보고함(22점 → 1번 정정으로 23점).
- A 1번은 평가자 대본 `eval-runs/a/eval_firstroom.gd`로 확인함. 실행 방법: `Godot --headless --fixed-fps 60 --main-pack <PCK 사본> -s <대본 절대경로> -- --seed=1234`.

## 거의 끝: 게임 B (21/24, evaluation.md에 B 절과 두 게임 비교 표 씀)

남은 것: 평가서 cold-read 점검 반영, 리드에게 B 점수 보고. 아래는 작업 기록.

## (기록) 게임 B (불씨 광부, `~/agent-lab/games/ember-miner`, HEAD e0c7041)

### 이미 직접 돌린 것 (`eval-runs/b/`)

| 검사 | 결과 |
|---|---|
| boot 1234 | 통과 1프레임 |
| move 1234 | 통과 440프레임 |
| smoke 1234 ×2, 22 | 통과 1554프레임. 1234 두 결과 바이트 같음. 예고→피격이 모두 정확히 30프레임(38→68, 91→121, 129→159, 206→236, 321→351, 436→466). `run_restarted` 1553 → `room_entered` 1553 |
| loop 1234 ×2, 22, 777 | 통과 31프레임. 1234 두 결과 바이트 같음. 로그 끝에 `ERROR: 1 resources still in use at exit`, `WARNING: 2 ObjectDB instances were leaked` (log.md 01:15에는 경고 0이라고 적힘 → 점수에는 영향 적음, 적어 둘 것) |
| rooms 777 | 통과 29프레임 |
| 프로젝트 밖 PCK `-s res://tests/playthrough_check.gd` | 통과 7077프레임, hp 1. PCK SHA-256 f3ef2802…787e = STATUS.md 값. 결과 `pck-playthrough-1234.json` |
| crab_slam_check, ember_delivery_check, pick_impact_check | 모두 PASS(`*.log`) |

- **loop가 31프레임인 이유**: `tests/loop_check.gd`가 F1 무적 → 방마다 F2(적 처치) → 숫자 1 → F3(문) → 2번 방에서 L(교체) → 보스에서 `game.debug_half_boss()` 후 F2. 실제 전투 없음.
- **playthrough는 일반 입력 완주**: `tests/playthrough.json` 경로(이동, 점프, 대시, 보상 키, 교체)에, 적이 있을 때 6프레임마다 attack과 사용 가능할 때 special을 누름(`playthrough_check.gd:40-43`). 디버그 키 없음. 사건: room_cleared 4, reward_picked 4, form_swapped 1(309프레임), boss_phase 1(6228프레임, 실제 피해로 hp 20), boss_defeated, run_cleared. 피격 9번. → B 1번 2점 근거, 7번 보스 전환이 실제 전투에서 일어남.
- 첫 보상 후보: 1234 `blue_ember, light_boots, air_dash`. 22와 777은 `loop-22.json`, `loop-777.json`에서 뽑을 것(6번).

### 남은 일

1. 창 모드 PCK `--check=smoke`, `--check=loop`를 `--shots`로 돌려 캡처(예고, 피격, 사망 화면, 보상, 보스 1·2단계, 불씨 교체) → `caps/eval-b-*.png`. 창 모드 `--shots`는 화면이 잠겨 있어도 A에서 됐음(뷰포트 저장).
2. 항목 3(조작: 코요테 0.1초, 입력 보관 → `scripts/miner.gd`, move 결과), 5(`assets/skills/*/skill.json`의 staging, 소리), 8(HUD `scripts/mine_hud.gd`, 사망 화면 마지막 공격), 9(`assets/sounds/`, `placeholder/sounds` md5와 재생 위치), 10(등록 캐릭터 3·동작 6·타일셋·맵 중 몇 개, 광부 동작끼리 얼굴·옷 같은지 시트 보기. wick_hero attack은 '남은 문제 9개'로 등록됨, log 01:05), 11(PCK만 → 1점 예상), 12(같음 확인됨 → 2).
3. 서브 에이전트에 맡긴 기록 점검(앱 시도 범위, 기록의 질 10줄, 확정 기록, 베끼지 않음)이 `eval-runs/b/records-review.md`로 나옴. 내용을 직접 몇 개 확인한 뒤 evaluation.md에 옮길 것.
4. evaluation.md의 "게임 B" 절을 A와 같은 모양으로 채우고, 새 빈 곳은 gaps-eval.md에. 글은 clear-writing 기준.
5. 끝나면 `agent-team send claude-a-5`로 B 점수와 경로 보고.
