# 리뷰 요청: 2차 V5 새 기능 다섯 (리드 claude-a-5, 2026-11-26)

읽기 전용. 코드는 worktree `/Users/iyeonghyeon/agent-lab/game-workbench-ux2-v5`(브랜치 `ux/redesign-2-v5`). 결과는 본 저장소 `docs/design/ux-redesign/reviews/V5-review.md`에 씁니다.

- 범위: `git diff 96c50d4 852be05` (커밋 10개). 줄 번호는 `852be05` 기준.
- 구현 보고: `/private/tmp/game-workbench-ux2-v5-Augdpa/report.md`
- 지시서: `r2-v5-brief.md`("정한 것" 포함), `impl-plan-r2.md` "진행 중 정한 것"(V5 항목: 재등록 막기와 경고, 지난 시도는 다시 요청한 그 단계에서만, 작업 중 확정 버튼 없음, 투사체 발사점과 긴 경로). 디자인: `design-notes-r2.md` 10–14번과 "1차 남은 차이에서 더한 것", 아트보드 `Make-Done-Redo`, `Make-Progress-Redo`, `Skill-New-Stage`, `Dropdown`, `Part-Names`.

## 늘 보는 네 가지

1. 기능이 빠지거나 바뀐 곳(1차 제작 화면, 새 스킬, 위 메뉴, 새 에셋의 기존 동작).
2. 지시서 목표 네 가지.
3. 단언을 지우거나 약하게 바꿔 통과시킨 테스트(`maker.spec.ts`를 많이 고쳤습니다. 보고서에 "타일셋과 맵의 재요청 상태를 새 문구로 검사하도록 바꿨다"는 곳 포함).
4. 새 `any`.

## 이번에 위험한 곳

- **완성 단계 다시 요청(`RedoRequest.tsx`, `Progress.tsx`)**: 고른 단계부터 다시 요청하는 호출이 main의 기존 `makerRedo`와 같은 뜻인지. 등록한 캐릭터를 디자인·픽셀 그림부터 다시 할 때의 경고가 `transfer.ts` `updateRegistered`의 실제 판정과 맞는지(부위·관절만 다시 할 때 거짓 경고가 없는지). 부위 없는 캐릭터와 다른 에셋 종류에서 없는 단계를 고를 수 없는지. R과 Enter.
- **다시 그리는 동안의 무대(`main/maker/usecases.ts` `getMake`, `shared/contracts/maker.ts`)**: 지난 시도 그림을 찾는 경로(`_attempt-<번호>/`, prepare 전후)가 맞는지, 파일을 읽기만 하는지. 지난 그림을 보이는 것이 다시 요청한 그 단계뿐이고 뒤따르는 단계는 앞 단계 확정 그림인지.
- **새 결과 도착 뒤 설명 문장 13개**: 보고서 표에서 "같은 무대에 새 결과 도착"이 설명 문장 3 → 13, 스크롤 영역 0 → 1이 됐습니다. 무엇이 문장으로 세어졌는지(에이전트가 쓴 글인지, 화면 안내인지), 스크롤 영역이 옆 패널인지 확인하고, 안내 문장이 늘었다면 "?"로 옮길 대상인지 적어 주세요.
- **새 스킬 무대(`SkillNewStage.tsx`, `newSkillLayout.ts`)**: 그리는 위치와 거리가 판정 엔진(공격 상자, 돌진 거리, 투사체 속도·발사점, 바닥 범위)과 같은 값에서 나오는지, 정수 배율과 1배 초과 때 비례 축소.
- **펼침 목록(`ui/Dropdown.tsx`)**: 키보드(↑↓, Enter, Esc, 글자로 찾기, 한글 조합), 바깥 누르기, 포커스 돌려주기, 화면 읽기 프로그램용 역할(listbox/option, aria-activedescendant 등). 게임 고르기에서 게임을 바꾸는 흐름과 "게임 추가"가 전과 같은지, 그림체 참고의 "없음"(빈 값). 다른 키 처리(할 일의 ↑↓, 무대 Space)와 섞이지 않는지.
- **부위 이름(`helpers.ts` `partLabel`)**: 규칙 세 단계, 숫자 붙은 id, 일부만 아는 id. 에이전트·도구 문장 속 id는 바꾸지 않는지.
- **공통 부품과의 겹침**: 이 브랜치는 `ux/redesign-2`의 `96c50d4`에서 갈라졌고, 그 뒤 `ux/redesign-2`에는 V3 고침과 V4가 쌓였습니다(`git log 96c50d4..ux/redesign-2`). 합칠 때 충돌하거나 뜻이 어긋날 곳(같은 파일, 같은 키 처리, `ui/`)이 보이면 적어 주세요.

발견 사항은 [P1]~[P3], 파일:줄, 재현 조건, 영향. 없으면 "없음"과 항목별 확인. 다 쓰면 `agent-team send claude-a-5`로 경로와 P1/P2/P3 수를 보냅니다.
