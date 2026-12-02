# 리드 인계 (claude-b → claude-a)

2026-12-02 13:40 · claude-b의 주간 한도가 99%라 사용자가 리드를 claude-a로 바꿨습니다(claude-b 리셋 12/03 03:00).

## 지금 하는 일

사용자 계획 `docs/design/ui-ux/ui-ux-improvement-plan.md`를 Wave 12로 Phase마다 진행합니다(`plan-wave12.md`). 목표는 게임 꾸미기가 아니라 툴 개선입니다(사용자: "툴을 개선하려는 거임 게임을 개선하려는 건 아니고"). 사용자 지시는 "단계별로 검증 진행"입니다.

| Phase | 상태 |
| --- | --- |
| 1 픽셀 변환·손질 분할 비교 | main에 합침 (1436ea66) |
| 2 애니메이션 컷별 참조·부분 수정 | main에 합침 (785cb408) |
| 3 타일셋 브러시·경계 진단·회전 반전 | main에 합침 (e22b8adf). Wave 11도 main에 있음 (0fda370b) |
| 4 방 편집기 레이어 독·치수 + Wave 11 남은 5건 | **구현 시작.** 고른 것은 `brief-w12-P4.md` 끝 |
| 5 짐(gym) | 남음 |

## 바로 이어서 할 것

1. **main 전체 시험 결과 보기.** claude-b가 `~/agent-lab/game-workbench-t8`(main e22b8adf, 분리된 HEAD)에서 `npm run test:all`을 돌리고 있습니다. 로그: `/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/5e25409e-9d9e-4d65-b29c-156ad1b1f212/scratchpad/testall-main-p3.log` (끝 10줄에 표). 끝나면 claude-b가 결과를 보냅니다. 실패가 있으면 혼자 다시 돌려 보고, 진짜면 codex-b-2에게 main 기준 수정으로 맡깁니다.
2. **agy 검토 받기.** agy(t3m)가 `reviews/W12-P4-0-agy.md`를 쓰는 중이고 끝나면 리드에게 보냅니다. 사용자는 이미 "추천대로"를 골랐으니, 틀린 곳(사실 오류, 빠진 경우)만 골라 codex-b-2에게 보냅니다.
3. **Phase 4 구현 받기.** codex-b-2(t3h)가 worktree `~/agent-lab/game-workbench-w6-c` 브랜치 `app/w12-p4`에서 구현하고 리드에게 보고합니다.
4. 그 뒤 Phase 4 리뷰 → 실제 확인 → main 합치기 → Phase 5.

## 한 Phase를 닫는 순서

1. 구현 팀원이 확인 노트(P?-0)를 씀 → agy 검토 → 리드가 고르거나 사용자에게 물음.
2. 구현 → **astra 리뷰** (팀원이 아니라 CLI, 결과 파일만):
   `codex-b exec -m gpt-6.2-astra -c model_reasoning_effort=high -s read-only -C <worktree> -o docs/design/app-update/reviews/W12-P4-review-astra.md "<지시>" < /dev/null`
   지시는 `brief-w8-review.md` 형식(심각도, 파일:줄, 실패 시나리오). `< /dev/null`을 빼면 입력을 기다리며 멈춥니다.
3. 고칠 것 → 구현 팀원. 세 번째 판부터는 리드가 diff와 시험으로 닫음(`reviews/W12-P3-close.md` 참고).
4. **실제 확인:** 처음 쓰는 사람처럼 실제 앱으로(`brief-w12-P3-check.md` 형식). 지금까지 claude-a가 했습니다. 리드가 된 뒤에는 claude-a 세션을 하나 더 띄우거나(`agent-team add claude-a:opus --role "실제 확인"`) 직접 합니다. 확인용 앱 설정에는 **복사본 게임만** 넣고 끝나면 `checks/config.before.json`으로 되돌립니다(원본에 host.json이 써짐).
5. **합치기:** main에 `--no-ff`로 합친 뒤 `game-workbench-t8`에서 `npm run test:all`(약 19분). Codex 샌드박스에서는 git 커밋과 Electron E2E가 안 될 때가 있어 리드가 대신 합니다.
6. `log.md`에 한 줄씩 남깁니다.

## 팀과 계정

| 팀원 | 주소 | 일 |
| --- | --- | --- |
| claude-a | t3k | 새 리드 |
| claude-b | t2w | 옛 리드. 한도 99%라 일 맡기지 않음 |
| codex-b-2 | t3h | 구현 (Phase 1–4 같은 worktree w6-c) |
| agy | t3m | 검토만. Gemini neon(`gemini-4-neon-high`). 구현과 실제 확인에 쓰지 않음 |
| codex-b | t33 | 죽은 창(업데이트로 종료). 줄이기 요청이 바로 만료돼 그대로 둠 |

한도(13:38): claude-a 주간 10%(리셋 12/06), claude-b 99%(12/03 03:00), codex-a 0%(12/09), codex-b 25%(12/08), agy Gemini 주간 14%. Codex 일은 같은 도구 안에서 리셋이 빠른 codex-b에 몰아 줍니다(codex-a로 옮기지 않음).

## 지킬 것

- 승인된 묶음은 끝까지 쭉 갑니다. 중간에 확인받으려고 멈추지 않습니다.
- Wave나 Phase 끝에 사용자에게 묻는 것: 새 애드온을 원본 게임 두 개에 넣을지, main을 push할지(지금 origin보다 90커밋 넘게 앞섬). push, 원본 게임 저장소 변경은 사용자 승인 없이 하지 않습니다.
- `examples/`는 사용자 데이터라 건드리지 않습니다(git status에 보이는 변경은 사용자 것).
- 팀원 줄이기는 사용자가 "니가 처리해" 하고 허락했습니다(`agent-team decide <id> approve`). `--force`는 쓰지 않습니다. `hc keys`는 거절됐으니 우회하지 않습니다.
- 사용자에게는 한국말로, 짧고 쉬운 말로 보고합니다. 몇 문단 이상은 `clear-writing` 스킬로 다듬습니다.

## 남은 묻기

- Wave 10/11 애드온(`godot/addons/workbench_play`의 map.gd, baked_effects.gd, README)을 먹물 서고와 불씨 광부 원본에 넣을지. 사용자는 "우선 그냥 내비둬"라고 했습니다.
- main push.
- 원본 게임 로컬 커밋(push 안 함): ink-archive cc22839, dfe2ced · ember-miner e79555b.

## 찾을 곳

- 계획과 지시: `docs/design/app-update/plan-wave12.md`, `brief-w12-P*.md`, `brief-agy-review.md`
- 노트: `docs/design/app-update/notes/W12-P*.md` · 리뷰와 확인: `reviews/W12-*`
- 남긴 일: `followups.md` · 기록: `log.md`
