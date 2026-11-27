# 실제 확인: Wave 3 등록 소유권과 맵 2판 (claude-a-4)

Wave 3(D1 등록 소유권 1·2·3a단계, D2 맵 2판 1–3단계)이 main에 들어갔고 `app/out`도 다시 빌드했습니다. 계획은 `docs/design/app-update/plan-wave3.md`, 설계는 `docs/design/registration/ownership.md`(7절)와 `docs/design/map-wall/design.md`(7절), 작업 노트는 `docs/design/app-update/notes/D1-*.md`, `D2-*.md`입니다. 한국어로 기록합니다.

**게임 원본(`~/agent-lab/games/ink-archive`, `ember-miner`)은 읽기만 합니다.** 모든 확인은 복사본에서 합니다. 원본에 이전을 적용할지는 사용자가 따로 정합니다.

## 준비

1. 복사본: `~/agent-lab/games/.wb-overnight/w3/`에 두 게임을 `cp -R`로 복사합니다(`.godot/`도 함께). 복사 직후 두 복사본의 `assets/` 아래 모든 파일의 경로와 해시 목록을 `w3/before-<게임>.txt`로 남깁니다.
2. 앱: 지난번과 같은 분리 환경입니다(`~/agent-lab/games/.wb-overnight/README.md`, 잠금, nohup 운전대). 앱이 꺼져 있을 때 잠금을 잡고 `config.json`의 `games`에 두 복사본을 `ink-archive-w3`, `ember-miner-w3`로 더합니다. 다시 빌드하지 않습니다.
3. 누를 수 있는 것: 복사본 게임에서는 재질의 **이전 승인과 게임에 넣기(등록)** 를 눌러도 됩니다. 그것이 이번 확인 대상입니다. 제작 단계의 **확정 버튼과 후보 고르기는 누르지 않습니다.**

## D1: 재질 두 개 이전과 재등록

`ink-archive-w3`의 `archive_floor`, `ember-miner-w3`의 `mine_rock` 각각에 대해:

1. **이전 미리보기**: 제작 진행 화면의 '등록 기록 이전'을 누르면 바로 쓰지 않고 이전 근거(어느 게임 파일을 인수하는지, 경로와 해시, `.import` 차이는 막지 않는다는 표시)를 먼저 보여 주는지 캡처합니다.
2. **이전 승인**: 승인 뒤 `assets/` 해시 목록을 다시 떠서 `before`와 비교합니다. 통과: 바뀐 것은 확장자 없는 표식 파일 `.workbench-registration` 하나뿐이고, 제작 쪽에 `registered-v2.json`이 생김.
3. **무변경 재등록**: 아무것도 바꾸지 않고 다시 넣습니다. 통과: 게임 파일 변화 0개.
4. **사용자 파일 남기기**: 복사본의 게임 등록 폴더에 `my-tiles.aseprite`(아무 내용)를 두고, 복사본 제작 루트의 재질 PNG 한 칸 색을 파이썬으로 바꾼 뒤 다시 넣습니다. 통과: 게임 쪽 루트 `tiles.png`만 바뀌고 `my-tiles.aseprite`와 `.import`는 그대로.
5. **보기 버튼**: '게임에 넣은 에셋 보기'가 등록을 다시 하지 않고 등록 에셋 화면만 여는지(해시 변화 0) 봅니다.
5-1. **게임에서 지운 뒤 다시 넣기**: 복사본 게임의 등록 폴더를 통째로 지운 뒤, 앱이 "게임에서 빠짐"으로 보여 주고 다시 넣을 수 있는지 봅니다. 다시 넣은 뒤 표식과 `tiles.png`가 돌아오는지 확인합니다.
6. **Godot**: 복사본 게임을 Godot으로 열어(창 모드) 바닥 재질이 전처럼 보이는지 캡처합니다. 4번에서 바꾼 한 칸이 보이면 더 좋습니다.

나머지 14개 등록 에셋은 이번 범위가 아닙니다. 앱이 그 에셋들에서 오류 없이 예전처럼 동작하는지만 에셋 화면에서 훑어봅니다.

## D2: 맵 2판과 벽 가림

저장소 루트에서 실행합니다. 두 스크립트는 실행마다 새 임시 폴더를 만들고 원본은 읽기만 합니다.

1. `bash tools/make/tests/map_wall/test_rooms.sh`: 두 게임의 첫 방을 2판으로 옮긴 복사본을 새 로더로 돌립니다. 통과: 두 게임 모두 `0 parity failures`. 그 임시 복사본을 Godot 창으로 열어 인물을 움직여 봅니다(먹물 서고: 방 안을 걷고 출구로, 불씨 광부: 발판에 올라서고 문 열림). 예전 방과 나란히 캡처합니다.
2. `bash tools/make/tests/map_wall/test_wall.sh --play`: 회색 블록 벽 시험 방. 통과: 인물이 뒷벽 뒤에서는 가려지고, 앞쪽 낮은 벽 앞에서는 보이고, 낮은 벽 뒤에서는 발이 가려짐. 세 장면을 캡처합니다.

판단은 숫자보다 그림으로 합니다. 캡처마다 무엇이 보이는지 한 줄씩 적습니다.

## 남길 것

- `docs/game-cycles/verify-app-update.md` 끝에 'Wave 3 확인' 절: 항목마다 한 일, 결과(통과, 실패, 못 함과 이유), 캡처 경로(`caps/verify4-*.png`).
- 새로 막힌 것은 `docs/game-cycles/gaps-verify.md`에 더합니다.
- 앱을 닫고 잠금을 풉니다(앱 안 에이전트가 없을 때). 복사본 게임은 앱 설정에서만 빼고 폴더는 남깁니다.
- 끝나면 `agent-team send claude-a-5`로 보고합니다.
