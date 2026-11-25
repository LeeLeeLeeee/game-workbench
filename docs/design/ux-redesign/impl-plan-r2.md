# 2차 구현 지시서: 남은 화면

2026-11-26 · 리드 claude-a-5. 2차 요청은 `round2-request.md`, 디자인 결정은 `design-notes-r2.md`, 아트보드는 `canvas/project/`(캔버스: https://claude.ai/artifact/EAYWBLVuYYDvNDBoYRStZc), 지금 모습과 숫자는 `audit-r2.md`와 `captures/r2/`에 있습니다. 사용자는 design-notes-r2 "사용자가 골라야 할 것" 1–14번을 모두 그린 대로 가기로 정했습니다.

## 목표와 규칙

1차 `impl-plan.md`의 "목표", "진행 중 정한 것", "지켜야 할 것", "확인", "보고"를 그대로 따릅니다. 다른 점만 적습니다.

- **새 기능 다섯 가지는 이번에 더합니다**(사용자 결정, 2026-11-26): U1-2 완성 단계 다시 요청, U3-3 새 스킬 무대의 피격자와 공격 상자, U2-1 에이전트 작업 중 앞 단계 그림, U0-3·U2-4 펼침 목록, U2-7 부위 이름. 디자인은 `design-notes-r2.md` "1차 남은 차이에서 더한 것"과 `Make-Done-Redo`, `Make-Progress-Redo`, `Skill-New-Stage`, `Dropdown`, `Part-Names`. 이 다섯 말고는 1차처럼 기능을 더하거나 빼지 않습니다.
- 캡처 B(53–68)는 임시 복사본에서 찍은 것입니다. 이 화면들을 앱에서 확인할 때도 `examples/`나 실제 사용자 데이터가 아니라 E2E 픽스처나 임시 복사본을 씁니다(`audit-r2.md` "어떻게 찍었나").
- 진단에서 찾은 버그(`audit-r2.md` 60): 스킬을 지운 뒤 남은 실험을 누르면 화면 전체가 멈춥니다(bundleDiff TypeError). V3에서 고치고 E2E를 둡니다.

## 순서와 단위

| WP | 범위 | 아트보드 | 캡처 |
|---|---|---|---|
| V1 등록 에셋 | 등록 에셋 한 장(캐릭터, 기준 그림만, 새 동작, 프롭·재질·타일셋·맵, 1100), "쓴 색과 팔레트" 창을 옆 패널로, 애니메이션 만들기 창을 옆 패널 요청 폼으로, 새 동작 확인을 `Todo-Anim` 확인 화면으로, 소리 한 장 | `Asset-Sheet`, `Asset-Sheet-1100`, `Asset-Base`, `Asset-Static`, `Asset-Pending`, `Asset-MotionReview`, `Asset-AnimNew`, `Sound-Sheet` | 12–15, 13b, 21–26, 62–63 |
| V2 스킬·이펙트 | 스킬 목록 줄 보기, 이펙트 한 장(옛 형식, 새 형식), 자유 실험 | `Skill-List`, `Effect-Sheet`, `Effect-Edit`, `FX-Lab` | 38, 47–50 |
| V3 할 일 | 스킬 실험 결정(스킬, 로직), 할 일 빈 화면, 위 버그 | `Todo-Experiment`, `Todo-Experiment-Logic`, `Todo-Empty` | 53–61, 68 |
| V4 로직 검사·정리·설정 | 로직 검사(애드온 없을 때, 검사 장면), 정리, 게임 설정 창, 제작 화면 맵·프롭의 보기 전환과 설명 문장(design-notes-r2 "제작 화면의 맵과 프롭") | `Logic-Setup`, `Logic-Scene`, `Cleanup`, `Settings` | 10, 27, 28, 51, 52, 64–67 |
| V5 새 기능 | 위 다섯 가지 | `Make-Done-Redo`, `Make-Progress-Redo`, `Skill-New-Stage`, `Dropdown`, `Part-Names` | — |
| V6 마무리 | 전체 테스트, 다시 재기, 남은 차이 목록 | — | 전체 |

WP마다 커밋하고(`feat(ux-V1): …`) 보고합니다. 리드가 codex-b에게 리뷰를 맡기고, 고칠 것은 `fix(ux-Vn): …` 커밋으로 따로 합니다.

## 작업 방식

- 새 worktree: `git worktree add ../game-workbench-ux2 -b ux/redesign-2 main`. 1차처럼 `app/node_modules`와 `examples/`는 본 저장소 것을 심볼릭 링크로 씁니다(지울 때는 링크를 먼저 풀고 `git worktree remove`).
- 앱은 worktree의 `app/`에서 9334로 띄웁니다. 9333은 건드리지 않습니다.
- 디자인 문서와 아트보드는 본 저장소(`/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/ux-redesign/`)에서 읽습니다. worktree에서는 고치지 않습니다.
- 테스트: WP마다 바꾼 화면의 vitest와 playwright spec만. V6에서 전체 한 번(`npx vitest run --exclude 'tests/unit/gym-*'`, `npx playwright test --grep-invert "gym:"`).
- 다시 재기: 1차 remeasure 방식 그대로, 그 WP의 화면을 1440×928과 1100×800으로 재서 `audit-r2.json`(지금 값)과 비교한 표를 보고에 넣습니다.

## 진행 중 정한 것 (2차)

- 게임에 넣은 캐릭터를 완성 단계에서 다시 요청해 기준 그림이 바뀌면(디자인, 픽셀 그림부터 다시), 지금 앱처럼 게임에 다시 넣지 않습니다(`main/assets/transfer.ts` `updateRegistered`: 등록한 동작이 맞지 않게 되므로). 새 규칙을 만들지 않고, `Make-Done-Redo`의 "어디부터 다시"에서 그런 단계를 고르면 다시 요청 칸의 경고 줄이 이를 알립니다. (V5, 2026-11-26)
- 아트보드에 자리가 없는 등록 에셋 기능(V1 질문, claude-a-4 권함대로): 빛 미리보기는 노멀맵 있는 게임에서만 보기 줄 오른쪽 "그린 명암 / 빛 계산" 전환과 옆 패널 둘째 탭 "빛". 프레임 시간이 없는 옛 동작은 읽는 줄의 시간 글자 자리에 `FPS` 입력. 애니메이션 만들기 창의 "새로고침"은 더 보기 "동작 요청 다시 읽기". 게임에 넣지 않은 요청의 "요청 삭제"는 새 동작 확인 화면의 더 보기에 두고, 옆 패널 알림 칸에서 한 번 더 묻습니다. 목록 칸 "새 동작"에는 게임에 넣지 않은 요청을 옛 그림 기준인 것까지 모두 넣고 둘째 글자에 상태를 씁니다(창의 요청 탭이 없어져도 요청이 사라지지 않게). (V1, 2026-11-26)
- 다시 그리는 동안의 무대(`Make-Progress-Redo`): 지난 시도를 보이는 것은 사용자가 다시 요청한 그 단계뿐입니다. 그 뒤로 따라서 다시 하는 단계(예: 픽셀 그림부터 다시 할 때의 관절, 부위)는 처음 하는 단계처럼 앞 단계에서 새로 확정한 그림을 보입니다. 그 단계들의 지난 시도는 옛 그림을 바탕으로 한 것이라서입니다. (V5, 2026-11-26)
