# 아침 이어 하기: 게임 연결 자리 (claude-a-4, 2026-11-27 07:00)

사용자가 아침에 "끝까지 하라니까"라고 지시했습니다. 밤에 확정을 기다리던 그림이 07:00 전후로 게임 폴더에 들어왔고, 맵 둘은 그림 자리(claude-a-2)가 앱으로 만드는 중입니다. 이 자리는 들어온 그림을 게임 코드에 연결하고 검사와 PCK를 다시 만듭니다. codex-a 계정이 주간 97%라 밤의 Codex 제작 자리 대신 맡습니다. 평가 때 두 게임 코드를 읽었으니 그 지식을 씁니다.

## 지금 들어온 것

- 게임 B `~/agent-lab/games/ember-miner/assets/characters/wick_hero/`: `idle.png`·`idle.aseprite`(4장, 240/160/240/160ms, 반복), `run.png`·`run.aseprite`(6장, 90ms, 반복), `asset.json`에 프레임 정보. run은 앱이 "남은 문제 5개"(두 장화가 같은 색이라 앞발이 헷갈림, 5→6 보폭 튐, 외곽선 두 칸 등)를 보인 채 넣었습니다.
- 게임 A `~/agent-lab/games/ink-archive/assets/characters/archive_tiles/`: 16장 쿼터뷰 타일셋(`tileset.json`, `tiles.png`, `lower.png`).
- 곧 들어올 것: B `mine_tiles16`(마무리 중), 맵 A `archive_room`(16×12), 맵 B `mine_room`(30×8), B `wick_hero` idle 빛 번짐 머티리얼. 들어오면 리드가 알립니다.

## 할 일 (순서대로)

1. **B 주인공 동작 연결**: 서 있을 때 idle, 땅에서 움직일 때 run, 공격은 지금처럼 attack. 프레임 시간은 `asset.json` 값을 읽어 씁니다(코드에 숫자를 따로 적지 않음). 세 동작과 기준 그림의 발밑이 바닥선(y=224, `21e06e3`)에 맞는지 캡처로 확인합니다.
2. **A 타일셋**: 손으로 쓴 첫 방(`e2042ea`)의 바닥을 `archive_tiles`로 바꿀 수 있으면 바꾸고, 아니면 맵 `archive_room`이 들어올 때 쓸 로더를 준비합니다. 맵 파일 형식은 game-workbench의 `docs/character-maker-architecture.md` 4-9절만 봅니다.
3. **맵 연결**(맵이 들어오면): 전략대로 첫 방은 앱으로 만든 맵을 씁니다(`strategy-a.md` 53행, `strategy-b.md` 68행). 맵의 막힌 칸(`solid`)과 프롭 위치를 게임 충돌과 배치에 씁니다. B는 `mine_tiles16`도 함께.
4. **E1 노드 연결**: A `archive_hero` idle의 빛 번짐 머티리얼(`ink-archive/generated/asset-effects/…`, `5984fba`)과, 들어오면 B `wick_hero` idle 머티리얼을 주인공 스프라이트에 연결합니다. 셰이더 파일 머리의 "supported connections" 주석을 따릅니다.
5. **검사와 PCK**: 각 게임에서 시드 1234로 `--check=boot|move|smoke|rooms|loop`를 돌리고, B는 일반 입력 완주(playthrough)도 다시 돌립니다. 끝날 때 ERROR·WARNING 줄이 없는지 로그에서 직접 확인합니다(밤의 기록 차이 참고). PCK를 다시 만들고 프로젝트 밖에서 smoke와 loop를 돌립니다. 창 캡처를 `docs/game-cycles/caps/wire-a-*.png`, `wire-b-*.png`로 남깁니다.
6. **기록**: 각 게임 저장소에 작은 단위로 커밋하고, `STATUS.md`를 고칩니다. 앱 쪽 빈 곳(그림 형식이 게임 코드와 안 맞음, 맵 형식 불편 등)은 `gaps-a.md`, `gaps-b.md`에 실측으로 적습니다.

게임 B 보스 2단계 전환 표시(평가 7번 감점)는 이 일 뒤 여유가 있으면 고칩니다. 앱으로 할 수 있는 방법(효과 탭, 스킬 화면)을 먼저 찾아보고, 앱으로 안 되면 게임 코드로 고치고 그 사실을 gaps에 적습니다.

## 지킬 것

- 앱(game-workbench `app/`)과 `examples/`는 고치지 않습니다. 앱 화면은 그림 자리가 쓰므로 이 자리는 앱을 띄우지 않습니다.
- 등록된 그림 파일(`assets/characters/*`)은 고치지 않고 읽기만 합니다. 그림이 이상하면 리드에게 알립니다.
- 지우기와 push는 하지 않습니다. 두 게임 저장소에는 원격이 없습니다.
- 컨텍스트가 60%에 가까우면 `handoff/claude-a-4-wire-2.md`에 이어 할 곳을 쓰고 리드에게 알립니다.
- 하나 끝날 때마다 한 일, 커밋, 검사 결과, 남은 문제를 `agent-team send claude-a-5`로 짧게 보고합니다. 맵을 기다리는 동안은 기다린다고 보고하고 멈춥니다.
