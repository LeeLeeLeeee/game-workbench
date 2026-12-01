P1 0건, P2 2건, P3 2건

### P2 · 범위 공격의 반경은 여전히 JSON을 고쳐야 합니다

**재현**　새 스킬에서 ‘바닥에 깔림’을 고르면 유지 시간만 입력할 수 있습니다. 먹물 서고에 필요한 반경 40px를 지정할 칸이 없어 `skill.json`에는 기본값 6px가 들어갑니다. 다시 연 ‘값 → 기본’에도 반경 입력란이 없습니다. [SkillFields.tsx:50](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/assets/play/SkillFields.tsx:50) · [먹물 서고 실측 기록:35](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/docs/game-cycles/gaps.md:35)

**고칠 방향**　생성과 편집이 공유하는 범위 공격 입력란에 반경(1~120px)을 추가하고, 40px로 저장한 스킬을 다시 열어 같은 값이 표시되는지 검사하세요.

### P2 · 범위기를 투사체로 바꾸면 장판 유지 시간이 투사체 수명으로 넘어갑니다

**재현**　유지 시간 40ms인 범위기를 저장한 뒤 ‘값 → 기본’에서 ‘날려서 맞힘’으로 바꾸면 투사체 수명도 40ms가 됩니다. 속도 160px/s에서 사거리는 6.4px이고, 투사체 편집란에는 수명이 보이지 않습니다. ‘한 번 맞히기’ 시뮬레이션에서 52px 떨어진 대상에 이 투사체는 빗나갔고, 같은 속도로 새로 만든 투사체는 213ms에 맞았습니다. [SkillFields.tsx:85](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/assets/play/SkillFields.tsx:85) · [playAssets.ts:374](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/shared/playAssets.ts:374)

**고칠 방향**　기존 v2 스킬도 공격 방식을 바꿀 때는 새 방식의 기본값으로 `combat.delivery`를 구성하세요. 같은 방식의 수치를 편집하거나 옛 파일을 변환할 때는 기존 값을 유지하세요.

### P3 · 실험 결과를 적용하면 근접 스킬에 투사체 관통 값이 남습니다

**재현**　관통을 끈 투사체로 실험을 시작합니다. 사용자가 그 스킬을 ‘직접 때림’으로 바꾼 뒤, 에이전트가 관통만 켠 결과를 적용하면 `skill.json`에 `kind: "melee"`와 `pierce: true`가 함께 들어갑니다. 이 조합은 저장 검사를 통과하고, 나중에 투사체로 되돌리면 관통이 켜집니다. [experiments.ts:470](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/main/gym/experiments.ts:470) · [arena.ts:195](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/shared/arena.ts:195)

**고칠 방향**　실험 시작 후 공격 방식이 달라졌다면 이전 방식에 대한 제안을 충돌로 표시하세요. 적용할 때는 선택한 방식에서 쓰는 필드만 저장하세요.

### P3 · 돌진 거리 0px를 입력하면 어느 입력란을 썼는지에 따라 저장 여부가 달라집니다

**재현**　돌진 스킬의 ‘값 → 기본’에서 0을 입력하고 Enter를 누르면 1px로 보정됩니다. 같은 스킬의 ‘값 → 이동과 피격’에서는 0px가 그대로 남아 유효성 검사에서 자동 저장이 막힙니다. [SkillFields.tsx:55](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/assets/play/SkillFields.tsx:55) · [CombatLab.tsx:25](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/renderer/gym/CombatLab.tsx:25) · [combat.ts:54](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/app/src/shared/combat.ts:54)

**고칠 방향**　돌진 방식에서는 두 입력란 모두 저장 검사가 허용하는 1~256px를 쓰도록 맞추세요.

### 확인한 동작

- 저장용 JSON으로 변환한 뒤 메모리에서 다시 읽었을 때 투사체 속도 310px/s와 관통, 범위 유지 시간 40ms, 돌진 거리 96px가 유지됐습니다. `combat`이 없는 기존 v1 스킬도 읽혔습니다.
- 맵 전투 시뮬레이션에서 일렬로 선 두 대상은 관통을 끄면 첫 대상만, 켜면 둘 다 맞았습니다. Godot 검사 입력을 만드는 함수에도 다시 읽은 속도·관통·유지 시간·돌진 거리가 그대로 전달됐습니다.
- 저장 검사는 속도 10~600px/s, 유지 시간 40~6000ms, 돌진 거리 1~256px의 양 끝 정수를 허용하고 범위 밖 값과 소수를 거부했습니다. 같은 투사체에서 사용자가 속도를 바꾸고 에이전트가 관통을 바꾼 경우에는 두 변경이 모두 유지됐습니다.
- `8f83f50a`의 E2E 코드는 생성·수정 후 실제 `skill.json`을 읽어 검사합니다. 이번 읽기 전용 리뷰에서는 Electron E2E와 Godot 엔진을 재실행하지 않았습니다. C4와 가1 원문은 `main` 작업 트리에서 대조했습니다.