# 먹물 서고 · codex-a 세 번째 인계

2026-11-27 00:23 KST. 게임 저장소는 `~/agent-lab/games/ink-archive`, A6 구현은 `4c08a40`, P6 입력·P8 검사 기록 정정은 `927ed77`이다. 워커 codex-a(t2h)의 본 대화는 지시와 결과 확인을 맡고 읽기와 구현은 서브 에이전트에 맡긴다. 리드는 claude-a-5, 그림 담당은 claude-a-2다. 팀 상태에서 현재 대화의 컨텍스트 사용률은 확인하지 못했다.

## 다시 시작할 곳

1. 그림 담당의 G6 등록 통지와 게임의 `assets/characters/archive_tiles`, `assets/characters/archive_room`을 확인한다. 00:23에는 두 등록 폴더가 없었다. G6의 타일셋 16장과 16×12 첫 방 맵은 그림 담당이 만든다. 공유 앱은 A6 뒤 그림 담당에게 반납했다. 이후 차례는 `docs/game-cycles/app-turn.md`에서 확인한다. 그림·동작의 요청과 대리 확정은 `brief-common.md` 맨 위 예외 및 확인 큐를 따른다.
2. G6가 들어오면 A7에서 첫 방을 실제 창으로 검증한다. `scripts/room.gd`의 등록 맵 로더와 `data/rooms/room_1.json`의 맵·solid를 대조한다. 바닥, 맵 미리보기 원점, 발밑, 벽·책더미 충돌, 프롭이 미리보기와 별도 노드에 이중으로 그려지는지 확인한다. G3에서 주인공 idle·walk가 등록되면 실제 이동·대기에서 확인한다. 종이학은 idle만 등록됐고 보스는 임시 그림이다. A7 최종 상태는 실제 도착한 그림 기준으로 남긴다.
3. A8은 A7 최종 커밋에서 다시 내보낸다. `README.md` 수정본과 `export_presets.cfg` 초안은 게임 작업 트리에 있다. macOS 내보내기 템플릿이 없어 현재 가능한 산출물은 Godot 4.7로 실행하는 PCK다. `/tmp/ink-a8-stage-dwBbi9/evidence/`의 PCK·JSON은 G5 시점 72bb948의 사전 검사다. 최종 검사는 아래 명령으로 실행하고 결과 JSON, PCK 경로·크기·대상 커밋, 남은 임시 그림을 README·STATUS와 리드 보고에 남긴다. 일반 입력 시드 22로는 두 방을 깬 뒤 세 번째 방에서 사망했다. 강제 진행하는 loop의 승리 기록과 구분한다. 관찰한 빈 곳과 출시 추론 10줄은 `docs/game-cycles/gaps-a.md`에서 확인한다.

## 실제 게임 커밋과 검사

| 묶음 | 커밋 | 확인한 결과 |
|---|---|---|
| A0·A1·A0b | 1baaf09, 18f1ed5, 2c67a90, ce46c62 | 부팅·이동, 실제 앱 애드온 2개 및 archive.tscn 연결, 시드 22·1234 검사 |
| A2·A3·A4·A5 | 8e5ff54, dfbc836, b4b11f4, 940ecfb | 첫 방 전투 → 네 방·보상 → 보스·결말 → HUD·효과음. 실제 창에서 사망·재시작·클리어 및 효과음 4개 확인 |
| A-S·A7 일부 | 53b35ef, 1dcbade, e52e53c | 바닥·책더미·도장 등록과 게임 연결. 제작 폴더 임포트 제외 |
| A7 L2·L3 | e24a8c8 | 시드 1234 예고 19, 첫 피해 67프레임. 직접 조작 157프레임 중 오른쪽 99–142, 회피 120–127. 캡처는 docs/game-cycles/caps/a-L*.png |
| G1·G4·G5 | cb34d85, f24acca, 72bb948, a517a75 | 주인공 기준 그림과 공격, 먹물방울 기준 그림·대기·공격, 종이학 기준 그림·대기 등록. 적 공격 뒤 대기 복귀 수정 |
| A6 | 4c08a40 | 등록 스킬 4개 적중, 도장·먹물 튐·투사체의 구운 그림과 CoreAudio WAV 2개 재생. 도장 타격 프레임 3, 돌진 120px, 폭발 반경 40px. T3 도장 흔들림 170ms. 최종 P6 실제 장면 4상황 및 공통 6건, mechanics 및 시드 22·1234 smoke/rooms/loop 통과 |

A6 최종 P6 보고서는 게임의 `.workbench/combat-runs/2026-11-26T15-22-11-981Z-ec580a09/report.json`에 있다. P6 직접 전투 창에서는 D로 이동하고 Space로 발사했다. P8에서 A의 구운 이펙트 연결·재생을 검사했고 P9의 추가 PNG 시트 가져오기는 B 담당이다. 이미 끝난 A2–A6, A-S, G1·G4·G5, L2·L3는 다시 생성하거나 커밋할 필요가 없다. 에셋 제작 브리지와 다른 담당자의 변경은 그대로 두고 해당 묶음 파일만 커밋한다.

## 재검사 명령

게임 폴더에서 실행한다. `/tmp` 보조 도구가 없는 환경에서는 게임 README의 Godot 명령을 따른다.

```sh
cd ~/agent-lab/games/ink-archive
g=/Applications/Godot_mono.app/Contents/MacOS/Godot
"$g" --headless --editor --path . --import
"$g" --headless --path . --script res://tests/mechanics.gd
"$g" --headless --fixed-fps 60 --path . -- --check=smoke --seed=1234 --out=/tmp/ink-final-smoke.json
"$g" --headless --fixed-fps 60 --path . -- --check=loop --seed=1234 --out=/tmp/ink-final-loop.json
"$g" --display-driver headless --audio-driver CoreAudio --path . --script /tmp/ink-a6-combat.gd
python3 /tmp/ink-a8-packcheck.py
```

PCK 검사 스크립트는 실행할 때마다 `/tmp/ink-a8-actual-*`에 PCK와 boot/move/smoke/rooms/loop 결과를 새로 만든다. 새 맵의 실제 포함 여부와 첫 방 창 화면도 확인한다. 03:30 그림 점검, 06:00 새 기능 중단, 06:30 마감이다. 각 묶음 뒤 리드에게 해시, 통과·실패, 새 빈 곳 수, 다음 묶음을 보낸다.
