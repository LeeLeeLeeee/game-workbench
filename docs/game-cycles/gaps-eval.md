# 평가 중 찾은 앱의 빈 곳 (평가자 claude-a-4)

형식은 [plan.md](plan.md) "기록" 절을 따릅니다. 다른 gaps 파일에 이미 있는 것은 적지 않았습니다(예: 동작끼리 도장 크기가 다른 것은 gaps-art.md 54행).

| 게임 | 사이클 단계 | 출처 | 범위 | 하려던 일 | 앱에서 한 것과 막힌 곳 | 종류 | 우회한 방법 | 출시에 필요한 정도 | 근거 |
|---|---|---|---|---|---|---|---|---|---|
| A | 죽음과 다시 시작 | 실측 | 공통 | 한 판(방 4개 → 보스 → 클리어)을 일반 전투로 끝까지 자동 확인 | 게임의 `--check=loop`는 12프레임마다 적을 지우고 보스 HP를 직접 내려 180프레임에 끝난다. 2~4번 방 전투와 보스 2단계 공격은 한 판 검사에서 돌지 않는다. 앱의 로직 검사는 장면 하나의 판정을 보는 곳이라, 정상 입력으로 한 판 전체를 돌려 보는 자리가 없다 | 기능 없음 | 게임의 `tests/mechanics.gd`가 보상과 보스 2단계를 따로 검사 | 필수 | ink-archive `tests/checks.gd` `check_loop()`, docs/game-cycles/eval-runs/a/loop-1234.json |
| A, B | 적 | 실측 | 공통 | 제작 기록의 근거로 남긴 Aseprite 브리지 폴더 다시 보기 | 앱은 `art/make/.aseprite-bridge/`의 끝난 작업을 정해진 시간 뒤 스스로 지운다(`app/src/main/maker/asepriteBridge.ts:189-215`, 성공 10분, 실패 7일). 이 폴더는 게임 폴더 안에 있어 팀이 git에 커밋했고, 커밋된 파일이 A에서 27개, B에서 54개 작업 트리에서 이미 지워져 있다. gaps-a.md와 gaps-b.md에 이 폴더를 근거로 든 줄이 하나씩 있다. | 화면 불편 | 없음(평가 시점에 해당 폴더는 아직 있음) | 있으면 좋음 | `git -C ~/agent-lab/games/ink-archive status --short`의 ` D art/make/.aseprite-bridge/…` 27줄, ember-miner는 54줄 |
| A | 조작과 카메라 | 실측 | 공통 | 에이전트가 게임 창에 키를 넣어 첫 방을 직접 깨 보기 | 화면이 잠긴 밤에는 cua-driver가 Godot 창에 포커스를 얻지 못하고(“exact target window did not become focused”) 창 캡처도 실패했다. 앱의 “직접 해 보기”(L3)도 실제 창에 키를 보내는 방식이라 같은 조건에서 막힐 것으로 예상한다(확인하지 않음) | 기능 없음 | 게임의 입력 대본 검사(`smoke`)로 대신 | 있으면 좋음 | evaluation.md "평가 중 막힌 것" |
