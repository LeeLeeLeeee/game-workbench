# 불씨 광부 제작 2차 인계

codex-a-2(t2j)는 1차 인계 파일의 지시서 순서와 B2~B8 묶음별 파일 목록을 그대로 사용한다. B0, B1까지 커밋했다. 게임 작업 경로는 ~/agent-lab/games/ember-miner다.

1. 그림 자리 claude-a-2가 G0 동안 앱 잠금을 보유한다. B0b는 반납 연락 뒤 시작한다. 실행 방법은 ~/agent-lab/games/.wb-overnight/driver/wb-driver.mjs, wb.sh와 그림 자리가 작성할 docs/game-cycles/app-launch.md에 있다. log.md의 원자적 mkdir 잠금을 사용한다.
2. B-S 광차(ore_cart) 2안과 불씨 아이콘(ember_icon) 3안의 01-design 미리보기가 통과했다. needs_review로 마치고 confirm-queue.md에 적어 그림 자리에 알렸다. mine_rock 두 안은 64×64 격자 색 일치율 70%, 72%로 실패 처리했다. 그림 자리에 다시 요청을 부탁했다. 앱에서 다시 요청이 들어오면 prepare부터 이어간다. 5개 원본, 프롬프트, 생성 메타데이터는 각 01-design에 있다. 그림 자리가 디자인을 고른 뒤 02 제작을 진행한다.
3. B4만 반영한 main은 /tmp/ember-main-b4-before-hud.gd에 있다. 실제 scripts/main.gd에는 B5 HUD와 효과음을 연결했다. scripts/mine_hud.gd는 headless에서 음성 재생을 건너뛴다. /tmp/ember-combat-stage가 가리키는 사본에서 seed 1234로 smoke 1554프레임, rooms 29프레임, loop 31프레임을 통과했다. rooms 두 번의 JSON이 같았다. 창 모드 loop 32프레임도 통과했다. 창 캡처 위치는 /tmp/ember-b5-shots-path. 헤드리스 음성 수정 뒤 rooms 결과는 /tmp/ember-b5-rooms.json. B0b로 실제 게임에 애드온을 넣은 뒤 이 검사들을 다시 돌리고 묶음별로 커밋한다. 공동 에셋 작업 중이므로 git add -A를 피한다.
4. 이후 B6은 G2 wick_hero 등록을 기다린다. B7은 첫 실패와 수정 요청을 앱에서 기록한다. B8 패키징은 최종 게임으로 재검사한다. 상세 명령·기존 검사 경로는 1차 인계에 있다.
