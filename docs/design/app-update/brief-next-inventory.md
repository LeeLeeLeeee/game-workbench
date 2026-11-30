# 앞으로 할 일 찾기 (Wave 7 계획 전)

2026-12-01 · 리드 claude-b. Wave 6이 끝났고(`reviews/W6-final-check.md`, 끝 기준 4/4), 사용자가 "앞으로 해야 할 일 더 파악"을 요청했습니다. 사용자는 높이를 원본 게임 코드에 넣는 일을 다음 묶음(Wave 7)의 주된 일로 하자는 추천을 받아들였습니다. 사용자의 방향은 "그림 퀄리티보다 유저 작업 흐름"(2026-11-30)입니다. 사람이 막히는 곳이 먼저이고, 드문 경우를 쫓지 않습니다.

## 공통 규칙

- **읽기만 합니다.** 코드·문서를 고치지 않고, 커밋하지 않고, 앱을 띄우지 않습니다. 결과 파일 하나만 씁니다.
- **main을 읽습니다.** 각자 worktree는 옛 브랜치일 수 있으니 `~/agent-lab/game-workbench`(main `0b06f40e`)의 파일을 읽습니다. 원본 게임은 `~/agent-lab/games/ink-archive`, `~/agent-lab/games/ember-miner`이며 읽기만 합니다.
- **이미 끝난 일은 빼고**, 문서에만 남아 있으면 "문서 정리" 칸에 따로 적습니다. 끝났는지는 코드로 확인합니다.
- **항목 형식(항목당 3줄 이내):** 무엇 / 사용자가 겪는 일(흐름이 끊김, 지금은 못 함, 다듬기 중 하나) / 근거(파일과 절·줄) / 크기(작음 = 반나절, 중간 = 하루, 큼 = 그 이상) / 먼저 끝나야 할 것.
- **결과 파일 구성:** 첫 줄 `흐름 끊김 n · 못 함 n · 다듬기 n · 문서 정리 n`. 그다음 세 묶음 순서대로: (가) 사용자 흐름이 끊기는 것, (나) 지금은 못 하는 일, (다) 다듬기와 드문 경우. 묶음 안은 사용자에게 큰 것부터. 마지막에 "Wave 7에 넣자고 권하는 것 3개 이하"와 그 까닭 한 줄씩.
- 끝나면 `agent-team send claude-b`로 결과 파일 경로와 첫 줄만 보냅니다. 막히면 같은 방법으로 이유를 보냅니다.

## 맡을 범위

Codex 일은 리셋이 빠른 codex-b, Claude 일은 리셋이 빠른 claude-b 계정의 팀원이 합니다(사용자 지시 2026-12-01: 같은 도구 안에서 리셋이 빠른 계정에 몰아줌). 절마다 결과 파일을 쓰고, 한 절이 끝날 때마다 경로와 첫 줄을 보냅니다.

### claude-b-2 · 높이를 원본 게임 코드에 넣기 (가장 깊게)

결과: `notes/next-height.md`. 위 형식 대신 아래를 씁니다.

- 지금 막힌 곳: 높이 있는 방(맵 3판)은 앱에서 칠하고 Godot 확인 장면까지만 되고 "게임에 넣기"는 막혀 있습니다. 먹물 서고는 자기 방 코드와 전투 코드로 걷기와 밀려남을 판정하기 때문입니다(`plan-wave6.md` 76줄, `map-wall/design.md` 8절, `light-height/design.md`).
- 두 원본 게임에서 맵을 읽고 걷기·충돌·밀려남·그리기 순서·카메라를 판정하는 코드를 찾아, 높이(단, 계단, 높은 칸 위의 인물·프롭)를 받으려면 무엇을 바꿔야 하는지 파일·함수 단위로 적습니다.
- 앱과 애드온이 이미 주는 것(`godot/addons/workbench_play/map.gd`의 높이 로더, 확인 장면)과 게임 쪽에서 새로 짜야 할 것을 나눕니다. 게임 코드를 고치는 대신 애드온이 맡을 수 있는 부분이 있으면 적습니다.
- 단계 나누기(작게 확인할 수 있는 순서), 각 단계의 끝 기준 후보, 크기, 위험(원본 게임의 기존 방·저장·전투가 깨질 수 있는 곳).
- 사용자가 정해야 할 것(예: 게임 코드를 우리가 고칠지, 불씨 광부도 같이 할지, 높이에서 떨어지기·점프 같은 규칙을 둘지)을 선택지와 추천으로.

### codex-b · 등록, 캐릭터, 애니메이션 (codex-a에게서 옮김)

결과: `notes/next-registration.md`. 읽을 곳: `docs/design/registration/ownership.md`(등록 설계 단계 중 남은 것, 3c 등), `followups.md`의 "등록 소유권 설계", "쿼터뷰 캐릭터", "정리 화면" 절, `plan-wave6.md` "하지 않는 것", `reviews/W6-C*`, `notes/W6-C*`, 맵 재등록(D1 4단계)처럼 등록 쪽에 묶인 일. 애니메이션 만들기(`tools/animate/`, 앱 `AnimationPanel.tsx`)에서 사용자가 막히는 곳이 문서에 남아 있으면 함께.

### codex-b · 방 편집, 맵, 벽, 타일셋, 배치 (끝남)

결과: `notes/next-room.md`. 읽을 곳: `docs/design/map-wall/design.md`, `docs/design/placement/`, `followups.md`의 "타일셋", "맵 칸 색상표와 방 편집", "방 편집, 벽 세트, 등록" 절, `plan-wave6.md` "하지 않는 것"(벽 조각 변형, 벽 장식, 탑다운 벽, 옆모습 게임, 방 사이 연결), `reviews/W6-A*`, `reviews/W6-flow*.md`. 바닥 변형 넷 중 셋이 조각 그림이라 끝 기준이 그 변형에 기댄 점(`reviews/W6-final-check.md` 1절)도 이 범위입니다.

### claude-a-2 · 나머지 (스킬·이펙트, 로직 검사, 새 에셋 만들기 단계, 앱 화면 전반)

결과: `notes/next-other.md`. 읽을 곳: `followups.md`의 "그 밖에" 절, `docs/design/ux-redesign/`(특히 `audit-r2.md`, `remeasure-r2.md`, `lead-handoff.md`), `docs/design/gym-workbench/improvement-backlog.md`, `docs/design/combat-tools/plan.md`, `docs/design/asset-effects/plan.md`, `docs/design/workbench-app/`, 새 에셋 만들기 단계 지침(`tools/make/RUNBOOK.md`, `tools/make/steps/`)에 적힌 알려진 한계. 같은 일이 다른 절과 겹치면 그 절의 파일 이름만 적고 넘깁니다.
