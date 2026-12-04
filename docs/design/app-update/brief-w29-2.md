# W29-2 지시 · agy 후보를 받기 전에 디자인 단계를 끝내지 못하게

2026-12-05 · 리드 claude-b → codex-b. 한국어로 씁니다.

## 일어난 일

Wave 29 실제 앱 사용에서 새 캐릭터 「기름 도둑」(`~/agent-lab/games/lantern-keeper/art/make/oil_thief`)을 「agy 후보도 만들기」를 켜고 요청했습니다.

- 앱이 띄운 Codex는 `sheet-v1`을 그린 뒤 세 후보를 모두 그림 판단으로 제외하고, `agy_design.py collect`를 한 번도 부르지 않은 채 `status.py finish … 01-design failed`로 끝냈습니다(실행 시작부터 약 90초).
- agy 쪽(`.agy-design/20261204162908670-c610c7d3/result.json`)은 `"01 디자인이 멈췄거나 다른 시도로 바뀌었습니다."`로 끊겼습니다. agy 그림은 하나도 남지 않았고, 두 번째 시도부터는 agy가 다시 붙지 않으므로 이 캐릭터에서는 agy 후보를 볼 길이 없습니다.
- `tools/make/steps/01-design.md` 46–49줄과 요청문 15줄은 「그리기에 실패했어도 collect를 부른다」고 적었지만 에이전트가 지키지 않았습니다. 이 저장소의 원칙대로(글로 적은 것은 지켜졌다고 가정하지 않음) 도구가 막아야 합니다.
- 실행 기록: `/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/15f63499-9e85-444b-b3cc-29d4897d6aee/scratchpad/w29-ud/agent-runs/c1ca76467c9d04c8/20261204162908670-c610c7d3/activity.log`

## 할 것

`status.py finish <D> 01-design <상태>`가, 이 실행에 agy가 붙어 있고 `collect`가 아직 끝을 내지 않았으면 거절하게 합니다.

- 거절할 때 종료 코드는 0이 아니고, 마지막 줄에 할 일을 한 줄로 씁니다. 예: `agy 후보를 아직 받지 않았습니다. 먼저 tools/agent/run python3 tools/make/agy_design.py collect <D>를 부르고, pending이면 다시 부르세요.`
- 「끝을 냈다」는 collect가 성공해 시트를 올렸거나, 실패(300초 지남, agy 실패, 앱이 agy를 멈춤 등)를 확정해 경고를 남길 수 있게 된 상태입니다. collect가 그 사실을 남기는 방식은 `agy_design.py`의 지금 구조에 맞춰 정하세요(지금은 성공하면 `.agy-design`을 지웁니다).
- 영향이 없어야 하는 경우: 터미널에서 복사한 명령으로 시작한 실행, 두 번째 이후 시도, `agyCandidates`가 꺼진 요청, 01이 아닌 단계. 즉 `.agy-design/<이 실행>`이 없으면 지금과 똑같이 동작합니다.
- 오래된 `.agy-design` 폴더(다른 시도나 지난 실행)가 남아 있어도 finish를 막지 않아야 합니다.
- 필요하면 `steps/01-design.md`의 collect 줄을 이 거절에 맞게 한두 줄 고칩니다. 앱 코드(`app/`)는 건드리지 않습니다.

## 하지 않을 것

시험을 돌리거나 새로 쓰지 않습니다(사용자 지시). 확인은 `python3 -m py_compile`과, 임시 폴더에 만든 가짜 에셋 폴더로 finish가 거절·허용되는 것을 직접 돌려 보는 정도로 합니다. 등불지기 게임 폴더와 원본 게임(ember-miner, ink-archive), `examples/`는 건드리지 않습니다.

## 보고

브랜치 `app/w29-2`에 커밋하고 `agent-team send claude-b "<브랜치>, 바꾼 파일, 거절·허용을 어떻게 확인했는지, 남은 문제"`.
