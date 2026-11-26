# 아침 재평가 (새 평가자, 2026-11-27 07:30–07:50)

두 게임을 만들지 않았고 밤 평가도 하지 않은 평가자가 아침에 바뀐 두 게임을 [strategy.md](strategy.md) 7-2절의 12항목으로 다시 매겼습니다. 숫자는 모두 이번에 직접 돌려 얻었습니다. 결과 JSON, 로그, 사건 화면은 `eval-runs/morning/a/`, `eval-runs/morning/b/`에 있습니다. 평가자는 게임 코드, 에셋, 앱을 고치지 않았고 공유 앱도 쓰지 않았습니다. smoke, loop, 시드, PCK 같은 말은 [evaluation.md](evaluation.md)의 "읽는 법"과 같은 뜻입니다. 두 게임의 3, 5, 9번은 관련 코드가 밤 평가 시점 커밋 이후 바뀌지 않았음을 `git diff`로 확인하고, 밤의 코드 근거를 이어 썼습니다.

## 요약

| 게임 | 밤 | 아침 | 바뀐 항목 |
|---|---|---|---|
| A 먹물 서고 (`~/agent-lab/games/ink-archive`, HEAD 2be1c4b) | 23 | **23** | 없음. 10번(핵심 그림)은 게임에 들어간 꼭 만들 그림이 9/11개에서 11/11개로 늘었지만 밤에도 2점이었음 |
| B 불씨 광부 (`~/agent-lab/games/ember-miner`, HEAD 2346de3) | 21 | **23** | 7번(보스) 1 → 2, 10번(핵심 그림) 1 → 2 |

- 두 게임에 남은 감점은 11번(실행 파일) 하나입니다. PCK를 다시 만들었지만 여전히 Godot 프로그램이 있어야 실행됩니다.
- **ERROR, WARNING 줄:** A는 로그 21개 모두 0줄입니다. B는 README 명령처럼 `--audio-driver CoreAudio`로 돌린 headless 실행과 창 모드 실행 23개가 0줄입니다. 그러나 오디오 드라이버를 지정하지 않은 headless `loop`는 다섯 번 모두 끝날 때 ERROR 1줄과 WARNING 1줄을 남깁니다. 밤 평가는 B `loop` 로그에서 이 두 줄을 봤고, 게임 쪽 보고는 0줄이라고 적었습니다. 밤 평가자가 쓴 명령은 기록에 없어서, 드라이버 차이가 그 원인이라는 것은 이번 결과로 미룬 추정입니다.
- **맵:** 두 맵 모두 첫 방에 보입니다. A는 주인공과 글상자가 가린 곳 말고는 앱 미리보기와 픽셀까지 같고, B는 배경을 게임 것으로 바꾼 채 바위 칸의 자리와 모양이 미리보기와 같습니다. 바닥 점 격자, A 오른쪽 아래 변의 베이지 톱니, 이번에 새로 본 B의 검은 점은 점수에 넣지 않았습니다(아래 "그림 남은 문제").

## 돌린 것

모든 실행에 `/Applications/Godot_mono.app/Contents/MacOS/Godot`(4.7.stable.mono)를 썼습니다. headless 실행에는 `--headless --fixed-fps 60`을 붙였습니다. B는 README대로 `--audio-driver CoreAudio`도 붙였고, 비교를 위해 드라이버를 빼고 일곱 번 더 돌렸습니다.

PCK는 각 게임 `build/`에서 scratchpad 폴더로 복사해, 프로젝트 밖인 그 폴더에서 `--main-pack`으로 열었습니다. 사본의 SHA-256은 A `e966351f…889695e`, B `f24a78e1…6983807`이고, 각 게임 STATUS.md 아침 줄에 적힌 값과 같습니다.

### 게임 A (`eval-runs/morning/a/`)

| 검사 | 시드 | 방식 | 결과 | 파일 |
|---|---|---|---|---|
| boot | 1234 | 프로젝트, headless | 통과, 6프레임 | `boot-1234.*` |
| move | 1234 | 프로젝트, headless | 통과, 115프레임 | `move-1234.*` |
| smoke | 1234 두 번, 22 | 프로젝트, headless | 세 번 통과, 691프레임 | `smoke-*` |
| loop | 1234 두 번, 22, 777 | 프로젝트, headless | 네 번 통과, 180프레임 | `loop-*` |
| rooms | 777 | 프로젝트, headless | 통과, 144프레임 | `rooms-777.*` |
| mechanics | – | 프로젝트, `-s res://tests/mechanics.gd` | `{"ok":true,"failed":[]}` | `mechanics.log` |
| map_tiles_check | – | 프로젝트, headless와 창 모드 | PASS. 책더미 밖 91,136픽셀 중 다른 픽셀 0 | `map_tiles_check.log`, `win-map_tiles_check.log` |
| hero_glow_check | – | 프로젝트, 창 모드 | PASS. idle에만 빛 번짐 머티리얼이 붙음 | `win-hero_glow_check.log` |
| smoke, loop | 1234 | PCK, 창 모드, `--shots` | 둘 다 통과 | `pck-win-*-1234.*`, `shots/win-smoke/`, `shots/win-loop/` |
| loop, smoke | 4321 | PCK, headless | 둘 다 통과 | `pck-loop-4321.*`, `pck-smoke-4321.*` |
| 첫 방 입력 대본 | 1234, 4321, 22 | PCK, 창 모드 | 1234와 4321은 첫 방을 깨고 보상을 고름. 22는 첫 방에서 쓰러짐 | `pck-win-firstroom-*`, 대본 `eval_firstroom.gd` |

### 게임 B (`eval-runs/morning/b/`)

| 검사 | 시드 | 방식 | 결과 | 파일 |
|---|---|---|---|---|
| boot | 1234 | 프로젝트, headless | 통과, 1프레임 | `boot-1234.*` |
| move | 1234 | 프로젝트, headless | 통과, 440프레임. 코요테, 대시, 가변 점프, 벽, 3칸 틈, 5칸 틈, 카메라 7항목 모두 true | `move-1234.*` |
| smoke | 1234 두 번, 22 | 프로젝트, headless | 세 번 통과, 1554프레임 | `smoke-*` |
| loop | 1234 두 번, 22, 777 | 프로젝트, headless | 네 번 통과, 31프레임 | `loop-*` |
| rooms | 777 | 프로젝트, headless | 통과, 29프레임 | `rooms-777.*` |
| 일반 입력 완주(`playthrough_check.gd`) | 1234 | 프로젝트 headless, PCK headless, PCK 창 모드 `--shots` | 세 번 통과. 모두 7077프레임, 끝날 때 체력 1 | `playthrough-1234.*`, `pck-playthrough-1234.*`, `pck-win-playthrough-1234.*`, `shots/win-play-key/` |
| boss_phase_check, mine_map_check | – | 프로젝트, headless와 창 모드 | 모두 PASS | `boss_phase_check.log`, `mine_map_check.log`, `win-*.log` |
| hero_motion_check | – | 프로젝트, 창 모드 | PASS | `win-hero_motion_check.log` |
| crab_slam_check, ember_delivery_check | – | 프로젝트, headless | PASS | `*_check.log` |
| smoke, loop | 1234 | PCK, 창 모드, `--shots` | 둘 다 통과 | `pck-win-*-1234.*` |
| loop | 4321 | PCK, headless | 통과 | `pck-loop-4321.*` |
| 드라이버 비교 | loop 1234 세 번, loop 22, smoke 1234, PCK loop 1234, PCK 완주 | headless, 오디오 드라이버 지정 없음(Dummy) | 모두 통과 | `*-dummy*` |

### ERROR, WARNING 줄 수

로그마다 `grep -c ERROR`, `grep -c WARNING`으로 셌습니다.

| 게임 | 로그 | ERROR 줄 | WARNING 줄 |
|---|---|---|---|
| A | 21개 전부(headless 14, 창 모드 7) | 0 | 0 |
| B | CoreAudio headless 17개, 창 모드 6개 | 0 | 0 |
| B | Dummy 드라이버 `loop` 5개(프로젝트 4, PCK 1) | 5 (한 번에 1줄) | 5 (한 번에 1줄) |
| B | Dummy 드라이버 smoke 1개, PCK 완주 1개 | 0 | 0 |

B의 줄은 밤과 같은 `ERROR: 1 resources still in use at exit`와 `WARNING: 2 ObjectDB instances were leaked at exit`입니다. 결과 JSON은 이때도 통과입니다. B STATUS.md의 밤 줄(B8)은 Dummy 드라이버에서 이 경고가 "간헐적"으로 난다고 적었지만, `loop`에서는 다섯 번 모두 났습니다. 아침 줄들은 "오류·경고 0줄"이라고만 적고 드라이버를 밝히지 않았는데, 이번 결과로는 CoreAudio에서만 맞는 말입니다.

## 게임 A · 먹물 서고

**한 줄 총평: 23/24점(밤과 같음).** 앱으로 만든 타일셋과 맵이 첫 방에 들어가 핵심 그림 11개가 모두 게임에 있습니다. 실행 파일이 PCK뿐이라 11번만 1점입니다.

| # | 항목 | 밤 | 아침 | 근거 |
|---|---|---|---|---|
| 1 | 한 판이 이어짐 | 2 | 2 | `loop`가 시드 1234(두 번), 22, 777, PCK 4321에서 통과했습니다. 창에서 손으로 하는 플레이는 이번에도 못 했습니다. 화면이 잠겨 있었습니다(`ioreg`의 `IOConsoleLocked`가 true, `screencapture` 결과가 검은 화면). 대신 밤 평가자의 입력 대본 `eval_firstroom.gd`를 그대로 가져와, 밤과 달리 PCK 창 모드에서 돌렸습니다. 이 대본은 디버그 훅 없이 이동과 공격 액션, 숫자 1, Enter만 보냅니다. 시드 1234에서는 487프레임에 첫 방을 깨고(체력 1), 보상 `long_slide`를 골라 489프레임에 2번 방에 들어갔습니다. 4321에서는 `two_drops`를 골랐습니다. 22에서는 434프레임에 쓰러졌습니다. 이 대본은 회피 키를 보내지 않고 적에게 걸어가 때리기만 합니다. 같은 대본이 두 시드에서 첫 방을 깼으므로, 22의 실패는 대본의 한계로 보고 감점하지 않았습니다. 밤과 같은 기준으로 2점입니다 |
| 2 | 첫 방 전투, 피격, 사망, 재시작 | 2 | 2 | `smoke` 세 번과 PCK 창 모드, PCK 4321이 통과했습니다. `run_restarted` 690 → `room_entered` 690으로 0프레임입니다. 사망 화면은 `eval-runs/morning/a/shots/win-smoke/0020_player_died.png` |
| 3 | 조작 반응 | 2 | 2 | `move` 통과. 입력을 처리하는 `scripts/librarian.gd`는 밤 이후 바뀌지 않았습니다(5984fba..2be1c4b에서 바뀐 스크립트는 `actor.gd`, `map_tiles.gd`, `room.gd`). 1프레임 반응은 밤처럼 코드로만 본 것이고 이번에 다시 재지 않았습니다 |
| 4 | 적 공격을 읽을 수 있음 | 2 | 2 | `smoke-1234`에서 예고 뒤 피격까지 50, 48, 49, 48, 48, 52프레임으로 모두 30프레임 이상입니다 |
| 5 | 타격이 느껴짐 | 2 | 2 | `assets/skills/`와 전투 코드는 밤 이후 바뀌지 않았습니다. 적중 화면은 `shots/win-smoke/0005_player_attack_hit.png` |
| 6 | 보상이 다음 방을 바꿈 | 2 | 2 | 첫 보상 후보: 1234 `long_slide, counter_stamp, quick_hand` / 22 `dry_paper, quick_hand, double_stamp` / 777 `double_stamp, two_drops, dry_paper` / 4321 `two_drops, dry_paper, quick_hand`. 보상 효과는 `mechanics`가 확인합니다 |
| 7 | 보스 | 2 | 2 | `loop`의 156프레임에 `boss_phase`(2단계)가 있고, 창 모드 캡처에서 보스가 남색에서 붉은색으로 바뀝니다 [reeval-a-boss-phase](caps/reeval-a-boss-phase.png). 2단계 공격(웅덩이)은 `mechanics`가 확인하며, 화면에서는 이번에도 보지 못했습니다 |
| 8 | 화면에서 상태가 읽힘 | 2 | 2 | 왼쪽 위에 체력 칸과 "K 먹물 던지기 준비", 오른쪽 위에 "방 1 / 5 · 낱장 12"가 있습니다. 쓰러진 화면에 "마지막 피격 납작 박치기"가 나옵니다 [reeval-a-first-room](caps/reeval-a-first-room.png) |
| 9 | 소리 | 2 | 2 | 서로 다른 WAV 4개(md5가 모두 다름)가 그대로 있습니다. 귀로 들어 확인하지는 못했습니다 |
| 10 | 핵심 그림 | 2 | 2 | 꼭 만들 11개가 모두 앱으로 만들어져 게임에 있습니다. 캐릭터 3(archive_hero, ink_blob, paper_crane), 동작 6(주인공 idle, walk, attack, 먹물방울 idle, attack, 종이학 idle), 타일셋 `archive_tiles`, 맵 `archive_room`입니다. `strings`로 PCK 안의 파일 경로를 보니 이 그림 파일이 모두 들어 있습니다. 주인공 세 동작의 얼굴, 안경, 머리, 앞치마가 같습니다 [reeval-a-hero-motions](caps/reeval-a-hero-motions.png). attack의 도장이 작은 것은 밤과 같습니다(gaps-art.md 54행). 밤에는 9/11개로 2점이었습니다 |
| 11 | 실행 파일 | 1 | 1 | 바뀌지 않았습니다. PCK를 다시 만들었을 뿐 Godot 없이 도는 앱은 없습니다. README의 실행 명령은 그대로 됩니다. README "바로 플레이" 절은 아직 옛 PCK 정보(커밋 e2042ea, 342,124바이트, SHA-256 `448b0d8d…`)를 적고 있습니다. 실제 파일은 570,288바이트, `e966351f…`입니다. 또 PCK에 등록 폴더의 제작 기록과 밤의 작업본 `archive_tiles/05-tileset/_stale-0054/`가 들어 있습니다(gaps-eval.md에 적음) |
| 12 | 같은 시드, 같은 결과 | 2 | 2 | `loop-1234.json`과 `loop-1234b.json`, `smoke-1234.json`과 `smoke-1234b.json`이 각각 바이트 단위로 같습니다. 방 순서는 room_1 → 4 → 3 → 2 → boss입니다 |

합계 2+2+2+2+2+2+2+2+2+2+1+2 = **23점**.

## 게임 B · 불씨 광부

**한 줄 총평: 23/24점(밤보다 2점 오름).** 보스 2단계 전환이 화면에 보이게 됐고, 주인공 idle과 run, 타일셋, 맵이 들어와 핵심 그림 11개가 모두 게임에 있습니다. A처럼 11번만 1점입니다.

| # | 항목 | 밤 | 아침 | 근거 |
|---|---|---|---|---|
| 1 | 한 판이 이어짐 | 2 | 2 | `loop`가 시드 1234(두 번), 22, 777, PCK 4321에서 통과했습니다. 디버그 키를 쓰지 않는 게임의 일반 입력 완주가 PCK 창 모드에서도 통과했습니다. 261프레임에 첫 방을 깨고, 보상 `blue_ember`를 골랐고, 7077프레임에 클리어했습니다. 손으로 하는 플레이는 A와 같은 이유로 못 했습니다 |
| 2 | 첫 방 전투, 피격, 사망, 재시작 | 2 | 2 | `smoke` 세 번과 PCK 창 모드가 통과했습니다. `run_restarted` 1553 → `room_entered` 1553으로 0프레임입니다. 쓰러진 화면에 "마지막 순간 집게 내려치기"가 나옵니다 [reeval-b-died-reward-swap](caps/reeval-b-died-reward-swap.png) |
| 3 | 조작 반응 | 2 | 2 | `move` 7항목이 모두 통과했습니다(대시 96px, 12프레임). 점프와 코요테를 다루는 `scripts/miner.gd`는 밤 이후 바뀌지 않았습니다. `hero_motion_check`는 공중에서 움직일 때 run이 아니라 idle을 고르는 것까지 확인합니다 |
| 4 | 적 공격을 읽을 수 있음 | 2 | 2 | `smoke-1234`의 피격 여섯 번이 모두 예고 뒤 정확히 30프레임입니다(38→68, 91→121, 129→159, 206→236, 321→351, 436→466). 기준선과 같은 값입니다 |
| 5 | 타격이 느껴짐 | 2 | 2 | `assets/skills/`는 밤 이후 바뀌지 않았습니다. `scripts/main.gd`는 아침에 바뀌었지만 보스 전환 표시와 동작 고르기 부분뿐이고, 적중 때 흔들림과 번쩍임 코드는 그대로입니다. 적중 화면은 `eval-runs/morning/b/shots/win-smoke/00046-player_attack_hit.png` |
| 6 | 보상이 다음 방을 바꿈 | 2 | 2 | 첫 보상 후보: 1234 `blue_ember, light_boots, air_dash` / 22 `blue_ember, light_boots, sharp_pick` / 777 `blue_ember, thick_wick, light_boots` / 4321 `blue_ember, light_boots, thick_wick`. 불씨 교체는 모든 `loop`와 완주(309프레임)에 있습니다. `ember_delivery_check` PASS |
| 7 | 보스 | **1** | **2** | 일반 입력 완주에서 실제 피해로 보스 HP가 20이 되자 6228프레임에 2단계가 됐고, 다음 예고(6250프레임)가 "불바람"에서 "불기둥"으로 바뀌었습니다. 바뀌는 순간 화면 가운데에 "큰 풀무가 달아오른다"가 뜨고, 보스 둘레에 주황 고리가 퍼지고, HP 막대 이름이 금색 "큰 풀무 · 2단계"로 바뀝니다. 그 뒤로도 보스는 붉은 주황빛으로 남습니다 [reeval-b-boss-phase](caps/reeval-b-boss-phase.png). `boss_phase_check`도 headless와 창 모드에서 PASS입니다. 밤의 감점 이유(전환 순간 표시 없음)가 사라졌습니다. 보스는 여전히 임시 그림이고, 불기둥 예고는 바닥의 작은 주황 표시입니다 |
| 8 | 화면에서 상태가 읽힘 | 2 | 2 | 왼쪽 위에 불씨 이름, 체력, "K 기술 준비", "L 교체 잠김"(보스전 캡처에서는 "K 기술 3.9초"), 오른쪽 위에 "갱도 1 / 5"와 "숯돌 0"이 있습니다. 보스 방에는 보스 HP 막대가 있습니다 |
| 9 | 소리 | 2 | 2 | 서로 다른 WAV 4개(md5가 모두 다름)가 그대로 있습니다. 귀로 들어 확인하지는 못했습니다 |
| 10 | 핵심 그림 | **1** | **2** | 꼭 만들 11개가 모두 게임에 있습니다(밤 7개). 캐릭터 3(wick_hero, rock_crab, coal_thrower). 동작 6(심지 idle, run, attack, 돌게 idle, attack, 숯쟁이 idle). idle과 run은 07:00에 등록됐고 `hero_motion_check` PASS로 게임에서 재생됩니다(프레임 시간은 `asset.json` 값, 서 있으면 idle, 땅에서 움직이면 run). 타일셋 `mine_tiles16`는 strategy.md 5-7절의 "늦어질 때 줄이는 순서" 4번(47장 → 16장)이 허락한 판입니다. 맵 `mine_room`은 첫 방입니다. 심지의 기준 그림과 세 동작은 등불 머리, 불꽃 얼굴, 흰 셔츠, 갈색 멜빵바지가 같습니다 [reeval-b-hero-motions](caps/reeval-b-hero-motions.png), [reeval-b-hero-ingame](caps/reeval-b-hero-ingame.png). run에는 등록 때 알고 넣은 문제(두 장화가 같은 색이라 앞발이 헷갈림, 5→6 보폭 튐 등)가 남아 있지만, 같은 캐릭터로 읽히는 데는 지장이 없습니다 |
| 11 | 실행 파일 | 1 | 1 | 바뀌지 않았습니다. PCK뿐이고, README의 실행 명령과 완주 명령은 그대로 됩니다 |
| 12 | 같은 시드, 같은 결과 | 2 | 2 | `loop-1234`와 `loop-1234b`, `smoke-1234`와 `smoke-1234b`가 각각 바이트 단위로 같습니다. 완주 세 번(프로젝트, PCK headless, PCK 창 모드)도 모두 7077프레임에 같은 방 순서입니다 |

합계 2+2+2+2+2+2+2+2+2+2+1+2 = **23점**.

## 맵이 게임에 보이는지, 앱 미리보기와 같은지

**A `archive_room`.** PCK 창 모드의 첫 방이 이 맵입니다 [reeval-a-first-room](caps/reeval-a-first-room.png). 첫 방을 비운 뒤의 화면을 앱의 `map-preview.png`와 직접 겹쳐 봤습니다. 화면 좌표 (16, 23)에 놓았을 때 미리보기의 불투명 픽셀 49,152개 가운데 48,272개(98.2%)가 같은 색이었습니다. 다른 880픽셀은 왼쪽 위 주인공 자리(808)와 화면 아래 "Enter 다음 방으로" 글상자 자리(72)에 있습니다 [reeval-a-room-vs-preview](caps/reeval-a-room-vs-preview.png). 게임 자체 검사도 책더미 밖 91,136픽셀이 모두 같다고 냈습니다.

**B `mine_room`.** 첫 방이 이 맵이지만, 미리보기 그림을 통째로 쓰지는 않습니다. 게임은 원래 갱도 배경(기둥, 등불) 위에 바위 칸만 `mine_tiles16`으로 그립니다. 천장 y0, 바닥 y7, 발판 y5(x10–17), 광차 (24, 6)의 자리와 모양은 미리보기와 같습니다 [reeval-b-room-vs-preview](caps/reeval-b-room-vs-preview.png). 게임 화면과 미리보기를 픽셀 단위로 겹치면, 게임이 빈 칸을 자기 배경으로 칠하므로 바위가 아닌 자리는 당연히 다릅니다. 평가자는 이 차이와 바위 자체의 차이를 나눌 방법이 없어, 바위 픽셀이 같은지는 게임 검사(`mine_map_check`, 바위 68,268픽셀 중 다른 픽셀 0)를 근거로 삼았습니다. strategy-b.md 68행은 "미리보기 그림을 배경으로 씀"이라고 했지만, 게임은 불씨 점 격자를 피하려고 일부러 다르게 했습니다(gaps-b.md 33행).

## 그림 남은 문제와 점수 반영

세 문제 모두 점수에 넣지 않았습니다. 10번의 2점 기준은 앱으로 만들어 게임에 넣은 수와, 한 캐릭터의 동작끼리 얼굴, 눈 색, 옷차림이 같은지만 봅니다. 그림 품질은 기준에 없습니다. 또 세 문제 모두 바닥, 벽, 프롭, 적을 구분하는 데는 지장이 없습니다. 다만 그림 품질을 따로 매긴다면 가장 먼저 걸릴 곳입니다.

- **바닥 점 격자.** A는 게임에서도 그대로 보입니다. 바닥 타일마다 같은 먹물 점이 있어 첫 방 바닥 전체가 대각선 바둑판 무늬가 됩니다 [reeval-a-room-edge](caps/reeval-a-room-edge.png). B는 게임이 배경을 바꿔 불씨 점이 보이지 않습니다. 이미 gaps-art.md 66, 67행에 있습니다.
- **A 오른쪽 아래 변의 베이지 톱니.** 게임에서 보입니다. 오른쪽 아래 두 변에만 옅은 베이지 조각이 일정한 간격으로 붙어, 다른 변과 테두리가 다릅니다 [reeval-a-room-edge](caps/reeval-a-room-edge.png). gaps-art.md 67행에 있습니다.
- **B 검은 점(새로 봄).** 바닥 윗면과 발판 위아래에 1픽셀 검은 점이 32px 간격으로 떠 있습니다 [reeval-b-room-edge](caps/reeval-b-room-edge.png). B 게임의 STATUS.md("아침 연결 3")가 `mine_map_check` 결과로 적은 "남은 검정 819픽셀, 가장자리 타일의 외곽선"이 이 점입니다. 허공에 떠 있어 부스러기처럼 보입니다. 앱 미리보기는 바탕이 검어서 이 점이 보이지 않고, 게임 배경 위에서만 드러납니다. gaps-eval.md에 적었습니다.

점수와 관계없이 화면에서 본 것이 둘 더 있습니다.

- A 첫 방은 둥근 섬 모양 나무 바닥에 남색 테두리이고, 2~5번 방은 손으로 쓴 배치에 줄무늬 바닥과 베이지 테두리입니다. 맵을 하나만 만들기로 한 strategy.md 5-7절의 상한 때문이라 예상된 차이지만, 방을 넘어가면 다른 게임처럼 보입니다.
- A 첫 방에는 문 그림이 없습니다. 방을 비우면 화면 아래에 "Enter 다음 방으로"만 뜹니다 [reeval-a-room-cleared](caps/reeval-a-room-cleared.png). 앱의 맵에 문 자리를 적을 곳이 없어서입니다(gaps-eval.md에 적음).

## 그 밖에 본 것

- 두 게임 저장소의 아침 확정 줄(A 4줄, B 7줄)은 `CONFIRMATIONS.md` 작업 트리에만 있고 커밋되지 않았습니다.
- 두 게임의 `project.godot`가 07:28에 Godot 편집기 형식으로 다시 쓰여 커밋되지 않은 채 있습니다. 누가 다시 썼는지는 확인하지 못했습니다(07:28은 두 PCK를 내보낸 시각과 같습니다). 빠진 줄은 `physics_ticks_per_second=60`과 `window/stretch/aspect="keep"`로 둘 다 Godot 기본값입니다. 이번 프로젝트 실행은 이 작업 트리로 돌렸지만, 커밋된 내용으로 만든 PCK와 검사 결과가 같아 점수에는 영향이 없습니다.
- 점수와 관계없는 기록 정리 거리입니다. `docs/game-cycles/caps/`에 `00000-boss_entered.png`, `00050-boss_phase.png` 같은 파일 8개가 있습니다. 이름이 B `boss_phase_check`를 `--shots`로 돌렸을 때 나오는 사건 화면과 같아, 누군가 이 검사를 `caps/`에 대고 돌린 것으로 추정합니다. 확인하지는 않았습니다.

## 확인하지 못한 것

- 창에서 손으로 하는 플레이(두 게임의 1번). 화면이 잠겨 있었습니다.
- 소리는 귀로 듣지 못했습니다(9번).
- 입력 뒤 1프레임 반응은 다시 재지 않았습니다(3번).
- A 보스 2단계의 웅덩이 공격이 화면에 그려지는 모습, B 맵 바위 픽셀의 평가자 직접 비교.
- 앱 시도 범위, 기록의 질, 베끼지 않음은 이번 지시서 범위가 아니라 다시 보지 않았습니다.

## 새로 적은 빈 곳

[gaps-eval.md](gaps-eval.md)에 3줄을 더했습니다. A 맵의 문 자리, B 맵 미리보기에서 안 보이는 검은 점, 등록 폴더의 제작 기록이 PCK에 들어가는 것입니다.
