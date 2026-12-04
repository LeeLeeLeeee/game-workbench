# W29-3 지시 · agy가 그린 그림을 이름과 상관없이 찾기

2026-12-05 · 리드 claude-b → codex-a. 한국어로 씁니다.

## 일어난 일

Wave 29 실제 앱 사용에서 새 캐릭터 「등불 도둑」(`~/agent-lab/games/lantern-keeper/art/make/lamp_thief`)을 「agy 후보도 만들기」를 켜고 요청했습니다. W29-2(c99f833e) 덕분에 Codex는 `collect`를 끝까지 기다렸지만, agy 후보는 `"agy 그림을 300초 안에 받지 못했습니다."`로 실패했습니다.

- agy는 1분 만에(01:40) 그림 두 장을 brain 폴더에 그렸습니다: `~/.gemini/antigravity-cli/brain/75c489ce-3be5-4fb3-a41f-db78e07b8d83/lamp_thief_concepts_1796402411323.jpg`, `…/lamp_thief_concepts_v2_1796402438982.jpg`.
- 이어서 agy가 v2를 작업 폴더의 `candidate.jpg`로 복사하려던 `cp` 명령은 `--mode accept-edits`에서 `user denied permission to run command`로 거절됐습니다. agy의 마지막 응답에는 그림 경로가 없습니다.
- `tools/make/agy_design.py`의 `reported_artifact`는 이름이 `candidate*`인 파일만 찾으므로, 이 두 장을 끝까지 보지 못하고 시간 초과로 끝났습니다.
- 실행 기록(읽기만): `~/agent-lab/games/lantern-keeper/art/make/lamp_thief/.agy-design/20261204163908906-a7d4c78e/events.ndjson`(거절된 `cp`의 원본 경로가 6번 단계 `tool_info.parameters.CommandLine`에 있음), 같은 폴더의 `result.json`, `collection-failure.json`.

## 할 것

agy가 그림을 어떤 이름으로 저장해도, 복사가 거절돼도 도구가 그림을 찾게 합니다.

- image-generator 세션(그리고 init 세션)의 brain 폴더에서 실행 시작 뒤 생긴 그림 파일(jpg, jpeg, png)을 이름과 상관없이 후보로 봅니다. 지금의 심볼릭 링크 제외, 시작 시각 이후, 일반 파일 조건은 그대로 둡니다.
- 여러 장이면 고르는 순서: agy 응답이 가리킨 경로 → agy가 마지막으로 부른 명령(거절된 것 포함)의 인자에 들어 있는 brain 경로 → agy가 끝났을 때 가장 늦게 만들어진 한 장. 그래도 정할 수 없을 때만 지금처럼 「어느 것이 최종인지 확인하지 못했습니다」.
- agy에게 주는 지시문(`generate`의 `instruction`)은 복사를 시키지 말고 「마지막에 최종 그림의 절대 경로만 한 줄로 쓰라」로 바꿔도 됩니다. `accept-edits`에서 명령이 거절되므로 복사 단계는 시간만 씁니다. 판단해서 정하세요.
- 확인: 위 실제 `events.ndjson`과 brain 폴더를 읽기만 해서(복사본으로) 새 찾기 함수가 `lamp_thief_concepts_v2_….jpg`를 고르는지 봅니다. 그리고 `python3 -m py_compile`.

## 하지 않을 것

시험을 돌리거나 새로 쓰지 않습니다(사용자 지시). agy를 실제로 다시 돌리지 않습니다(리드가 앱에서 다시 해 봅니다). 등불지기 게임 폴더, brain 폴더, 원본 게임(ember-miner, ink-archive), `examples/`는 고치지 않습니다. 앱 코드(`app/`)는 건드리지 않습니다.

## 보고

브랜치 `app/w29-3`에 커밋하고 `agent-team send claude-b "<브랜치>, 바꾼 파일, 실제 기록으로 무엇을 골랐는지, 남은 문제"`.
