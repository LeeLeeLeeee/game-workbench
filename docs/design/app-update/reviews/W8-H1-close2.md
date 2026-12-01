닫는 확인 2 · 안 고쳐짐 1건, 새 P1 0건, 새 P2 2건

## 기존 지적

**P1-2 · 안 고쳐짐 — 투사체 상태에서 발동 끝을 줄이면 직접 그린 상자가 말없이 빠진다.** v2에서 판정 구간을 그대로 두면, 투사체로 자동 저장한 값을 다시 읽은 뒤에도 같은 화면에서 직접 때림으로 돌아올 때 상자가 모두 복원된다. 그러나 A 상자를 2~4번 그림에, B 상자를 2번 그림에 두고 투사체 상태에서 **발동 끝**을 4번에서 3번으로 줄이자 B만 복원됐다. A는 2~3번에서 여전히 유효하지만 복원 함수가 상자 전체를 제외했다. 화면은 두 상자를 되살린다고 안내한 뒤 누락을 알리지 않았다. [SkillSheet.tsx:320](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/SkillSheet.tsx:320)

옛 형식(v1)에서는 판정 구간을 바꾸지 않아도 재현된다. 직접 그린 상자가 있는 스킬을 **기본**에서 투사체로 바꾸면 알림이 없고, 저장값을 다시 읽은 뒤 직접 때림으로 돌아오면 기본 상자 `(8, −14, 24, 28)`가 들어간다. 파일 형식은 그대로 두고 v1 상자도 화면에 보관해야 한다. 복원할 때는 새 판정 구간과 겹치는 프레임을 살리고, 되살릴 수 없는 상자가 있으면 알려야 한다. [SkillSheet.tsx:316](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/SkillSheet.tsx:316) · [playAssets.ts:419](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/shared/playAssets.ts:419)

| 지적 | 판정 | 확인 근거 |
|---|---|---|
| P2-2 · 피격자 애니메이션과 돌진의 첫 명중 | 고쳐짐 | 공격 방식이 지정된 v1도 피격자의 프레임별 상자와 돌진 이동을 반영하는 전투 계산을 쓴다. v1 직접 때림에서 피격자를 26px 앞에 두고 피격 상자를 2번 그림에만 켜자 화면도 첫 명중을 2번으로 표시했다. [RangeEditor.tsx:275](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/RangeEditor.tsx:275) |
| 직전 새 P1 1 · B의 상자를 누르면 A의 미저장 편집 소실 | 고쳐짐 | A의 16×16 편집을 남겨 두고 B의 상자를 한 번 눌러도 두 대상의 편집값이 함께 남았다. 이어서 B를 저장하거나 되돌리는 두 경우 모두 A의 편집값을 유지했다. [RangeEditor.tsx:43](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/RangeEditor.tsx:43) |
| 직전 새 P2 1 · 늦게 맞아도 설정 프레임과 같다고 표시 | 고쳐짐 | v2에서 맞는 프레임을 1번으로 설정하고 2번에 처음 맞히자 화면에 “처음 닿는 그림 2번 · 맞는 프레임 1번보다 늦음”이 표시됐다. [RangeEditor.tsx:282](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/RangeEditor.tsx:282) |
| 직전 새 P2 2 · 피격 상자 경고 방향이 무대와 반대 | 고쳐짐 | 위보기에서 피격자가 공격자를 마주 보면 상자의 위아래도 뒤집힌다. `y = −40`, 높이 30px인 상자는 무대의 발밑 줄 아래 10~40px에 그려지고, 경고도 “아래쪽”이라고 표시한다. [RangeEditor.tsx:129](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/RangeEditor.tsx:129) · [RangeEditor.tsx:360](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/RangeEditor.tsx:360) |
| 직전 새 P2 3 · 부위 제안 안내가 다른 동작을 가리킴 | 고쳐짐 | A가 공격하고 B가 대기할 때, 받기 항목에 `A attack`이 표시된다. **발밑으로 옮겨 받기**를 선택해도 저장 함수에는 공격자 `A`와 동작 `attack`이 전달됐다. [AgentBoxProposal.tsx:152](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/AgentBoxProposal.tsx:152) · [AgentBoxProposal.tsx:185](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/AgentBoxProposal.tsx:185) |

## 새 P2

1. **발밑으로 옮겨 받을 피격 상자가 미리보기에는 몸 높이로 남는다.** 위보기에서 `x −12, y −40, 24×30`인 제안의 **맞는 범위도 받기**와 **발밑으로 옮겨 받기**를 켰다. 무대와 변경 목록에는 원래 좌표와 크기가 그대로 보였지만, **제안 받기**를 누르자 저장 함수에는 발밑으로 옮긴 `x −8, y −8, 16×16`이 전달됐다. 옵션을 바꾸면 무대와 변경 목록도 실제로 받을 상자를 보여 줘야 한다. [AgentBoxProposal.tsx:83](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/AgentBoxProposal.tsx:83) · [AgentBoxProposal.tsx:140](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/AgentBoxProposal.tsx:140) · [AgentBoxProposal.tsx:177](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/AgentBoxProposal.tsx:177)
2. **상자를 모두 복원한 뒤에도 파일에서 빠진다는 알림이 남는다.** 판정 구간을 그대로 두고 투사체에서 직접 때림으로 돌아오면 두 상자가 모두 저장값에 들어간다. 그런데 화면에는 여전히 “이 화면을 닫기 전에 직접 때림이나 돌진으로 돌아오면 되살립니다”가 남아 있어 지금 닫으면 상자를 잃는 것처럼 읽힌다. 돌아오는 시점에 알림을 실제 복원 결과로 바꿔야 한다. [SkillSheet.tsx:323](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/SkillSheet.tsx:323) · [SkillSheet.tsx:595](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/SkillSheet.tsx:595)

## 확인한 동작

- `b40233e9..0ec84905`의 전환 함수와 파일 저장·읽기 함수를 메모리에서 연결해 v2 기본 왕복, 발동 끝을 줄인 왕복, v1 왕복을 재현했다. 화면 컴포넌트로 첫 명중 문구, A·B 편집 유지, 경고 방향, 부위 제안의 표시값과 저장 함수 인자를 대조했다.
- 관련 단위 시험 5개 파일에서 **통과 35건, 실패 2건, 건너뜀 0건**. 실패한 `saveHurtboxes` 시험 2건은 읽기 전용 환경에서 임시 폴더 생성이 거부돼 검증 본문에 진입하지 못했다. 임시 게임 파일을 만드는 Electron E2E 3건은 실행하지 않았다.
- 렌더러·Node TypeScript 검사 2건과 `git diff --check b40233e9..0ec84905`는 통과했다.