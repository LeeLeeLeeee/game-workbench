닫는 확인 · 안 고쳐짐 3건, 새 P1 1건, 새 P2 3건

`6f1eee1c..b40233e9`를 대조했다. 기존 지적 12건 중 9건이 고쳐졌다. **수정 대상에서 남은 건은 Astra P1-2와 P2-2**다. 첫 줄의 3건에는 의도적으로 보류한 Astra P3-1도 포함했다.

## 기존 지적 · Astra

| 지적 | 판정 | 확인 근거 |
|---|---|---|
| P1-1 · 다른 피격자에게 저장 | 고쳐짐 | A의 피격 상자를 16×16으로 옮긴 뒤 B로 전환하자 B의 원래 12×12가 보였고 **저장** 버튼은 사라졌다. 저장 함수도 현재 캐릭터와 동작에 속한 편집값만 받는다. [RangeEditor.tsx:327](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/RangeEditor.tsx:327) |
| P1-2 · 공격 방식 왕복 후 상자 소실 | **안 고쳐짐** | 근접에서 투사체로 바꿨다가 즉시 돌아오면 직접 그린 상자가 복원된다. 그러나 투사체 상태로 자동 저장한 값을 다시 읽고 근접을 고르면 `(x 40, y −36, 폭 60, 높이 12)`가 기본값 `(8, −14, 24, 28)`로 바뀐다. v2 저장 형식에서 이전 상자가 빠지므로, 같은 화면에서 저장값을 다시 읽어도 복원할 수 있게 이전 상자를 보관해야 한다. [playAssets.ts:419](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/shared/playAssets.ts:419) · [SkillSheet.tsx:199](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/SkillSheet.tsx:199) |
| P2-1 · 위보기 v1 공격 상자의 위치 | 고쳐짐 | 파일의 `y = −40`을 유지하고, 높이 28px인 상자를 그리거나 명중을 셀 때는 윗변을 `−14`에 둔다. 두 캐릭터의 발을 26px 떨어뜨리고 기본 피격 상자를 쓰자 미리보기도 공격자의 2번 그림에서 처음 닿는다고 표시했다. [RangeEditor.tsx:98](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/RangeEditor.tsx:98) |
| P2-2 · 피격자 애니메이션과 돌진의 첫 명중 | **안 고쳐짐** | v2에는 전투 계산을 연결했지만, 화면은 공격 방식이 지정된 v1도 정지 상태로 계산한다. 유효한 v1 근접 스킬에서 피격자의 상자를 2번 그림에만 켜고 거리를 26px로 두자 전투는 100ms에 명중했고 화면은 “닿지 않습니다”였다. 화면에서도 공격 방식이 지정된 v1은 전투 계산을 사용해야 한다. [RangeEditor.tsx:267](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/RangeEditor.tsx:267) · [skillSweep.ts:55](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/skillSweep.ts:55) |
| P2-3 · 저장 직후 조건 반복표가 옛 상자를 사용 | 고쳐짐 | 저장한 피격 상자가 캐릭터와 동작별로 반복표에 전달된다. 상자가 바뀌면 표가 이전 결과를 비우고, 다시 돌릴 때 새 상자로 계산한다. [SkillSheet.tsx:235](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/SkillSheet.tsx:235) · [SweepTable.tsx:29](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/SweepTable.tsx:29) |
| P2-4 · 투사체와 장판에서 피격 상자 저장 불가 | 고쳐짐 | 투사체와 장판 카드에서 각각 피격 상자를 발밑으로 옮기자 **저장**과 **되돌리기**가 모두 나타났다. 두 카드가 같은 피격 상자 저장 함수를 쓴다. [RangeEditor.tsx:345](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/RangeEditor.tsx:345) |
| P2-5 · 부위 제안의 위보기 좌표 설명 누락 | 고쳐짐 | 수락 전에 `y`가 발밑에서 겨눈 방향의 오른편으로 잰 거리라고 설명한다. 제안 상자도 무대에서 공격자의 발을 기준으로 그려져 실제 바닥 위치를 확인할 수 있다. [AgentBoxProposal.tsx:80](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/AgentBoxProposal.tsx:80) · [AgentBoxProposal.tsx:176](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/AgentBoxProposal.tsx:176) |
| P3-1 · 홀수 높이의 v1 변환 경계 | **안 고쳐짐 · 보류** | 높이 5px인 상자를 v2로 옮기면 윗변이 `−2.5`에서 `−3`으로 움직인다. 노트의 ‘남긴 것’에 이 0.5px 차이를 기록했다. [playAssets.ts:371](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/shared/playAssets.ts:371) · [W8-H1.md:94](/Users/iyeonghyeon/agent-lab/game-workbench-rev/docs/design/app-update/notes/W8-H1.md:94) |
| P3-2 · 맞는 공격 상자에도 빗나감 경고 | 고쳐짐 | 공격 상자 경고에서 “게임에서 빗나갑니다”를 없앴다. 경고는 발밑 줄을 기준으로 한 위치를 알려 주고, 명중 결과는 무대 아래에 표시한다. [RangeEditor.tsx:401](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/RangeEditor.tsx:401) |
| P3-3 · 양의 `y`에 둔 피격 상자가 잘림 | 고쳐짐 | 피격자가 공격자를 향하도록 상자를 뒤집은 뒤 위아래 여백을 계산한다. `y = 32`, 높이 8px인 피격 상자로 확인하니 발밑 줄이 캔버스 `y = 46`에 놓였고, 상자 전체가 `y = 6~14`에 들어왔다. [RangeEditor.tsx:104](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/RangeEditor.tsx:104) |

## 기존 지적 · Opus

| 지적 | 판정 | 확인 근거 |
|---|---|---|
| P3-1 · 피격 상자 그리기와 끌기의 뒤집기 시험 | 고쳐짐 | 그리기, 끌기, 화살표 이동이 판정과 같은 `facingBack`을 쓴다. 추가된 E2E는 화면 아래로 4px 끌고 저장한 뒤 파일의 `y`가 `−8`에서 `−12`로 줄었는지 검사한다. 이번에는 시험 코드까지 확인했다. [RangeEditor.tsx:122](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/RangeEditor.tsx:122) · [skill-range-top.spec.ts:115](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/e2e/skill-range-top.spec.ts:115) |
| P3-2 · `save_skill`의 몸 높이 예시 | 고쳐짐 | 예시가 `(x 0, y −14, 폭 40, 높이 28)`로 바뀌었다. 위보기에서 공격자의 발을 지나 정면으로 뻗는 선 양쪽에 14px씩 걸친다. [mcpSchemas.ts:193](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/shared/mcpSchemas.ts:193) |

## 새 P1

1. **B의 피격 상자를 클릭하기만 해도 A의 미저장 편집이 사라진다.** A의 상자를 24×30에서 16×16으로 옮기고 저장 전에 B로 전환했다. **맞는 범위** 도구로 B의 상자를 끌지 않고 한 번 클릭한 뒤 A로 돌아오자 원래 24×30이 보였고 **저장** 버튼도 사라졌다. 같은 조작에서 기준 커밋은 A의 16×16 편집값을 유지했다. 수정본은 누르는 순간 하나뿐인 편집값을 B의 상자로 교체한다. 미저장 편집도 캐릭터와 동작별로 보관해야 한다. [RangeEditor.tsx:184](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/RangeEditor.tsx:184) · [RangeEditor.tsx:201](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/RangeEditor.tsx:201)

## 새 P2

1. **설정한 프레임보다 늦게 맞아도 “맞는 프레임과 같음”이라고 표시한다.** v2 근접 공격의 **맞는 프레임**을 1번으로 설정하고 피격자의 상자를 2번 그림에만 켰다. 전투는 100ms에 처음 맞혔고, 화면은 “처음 닿는 그림 2번 · 맞는 프레임과 같음”이라고 표시했다. 두 번호가 다를 때는 첫 명중과 설정한 프레임을 각각 표시해야 한다. [RangeEditor.tsx:267](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/RangeEditor.tsx:267)
2. **피격 상자 경고가 무대에서 보이는 방향을 거꾸로 알려 준다.** 위보기에서 피격 상자의 `y`를 `−40`, 높이를 30px로 두면 공격자를 마주 본 피격자의 상자는 발밑 줄 **아래 10~40px**에 그려진다. 카드는 같은 상자가 “통째로 발밑 줄 위쪽”에 있다고 한다. 경고도 무대와 같은 방향을 기준으로 표시해야 한다. [RangeEditor.tsx:122](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/RangeEditor.tsx:122) · [RangeEditor.tsx:349](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/RangeEditor.tsx:349)
3. **부위 제안에서 받은 피격 상자를 옮기라고 안내하지만, 단추가 다른 동작을 편집한다.** A가 공격하고 B가 대기하는 장면에서 **캐릭터의 맞는 범위도 받기**를 선택하면 제안은 `A/attack`에 저장된다. 안내가 가리키는 카드의 피격 상자 단추는 `B/idle`을 편집한다. B의 상자가 이미 발밑에 있으면 그 단추도 나타나지 않는다. 수락한 피격 상자의 캐릭터와 동작에 맞는 편집 방법을 안내해야 한다. [AgentBoxProposal.tsx:148](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/AgentBoxProposal.tsx:148) · [AgentBoxProposal.tsx:177](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/AgentBoxProposal.tsx:177) · [SkillSheet.tsx:301](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/SkillSheet.tsx:301)

## 확인한 동작

- 관련 단위 시험 5파일에서 **통과 32, 실패 0, 건너뜀 0**. Node와 렌더러 TypeScript 검사 2개 및 `git diff --check 6f1eee1c..b40233e9`도 통과했다.
- 화면 컴포넌트와 전투 계산을 메모리에서 실행해 대상 전환과 클릭, v1·v2 첫 명중, 투사체·장판 카드의 저장 버튼을 확인했다. 공격 방식 왕복은 실제 저장·읽기 함수에 같은 값을 통과시켜 좌표를 대조했다. 기존 단위 시험은 즉시 왕복과 명중 계산 함수를 직접 검사해, 저장 후 복원과 화면의 v1 분기에서 남은 문제를 잡지 못한다. [top-view-boxes.test.ts:51](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/unit/top-view-boxes.test.ts:51) · [top-view-boxes.test.ts:77](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/unit/top-view-boxes.test.ts:77)
- 읽기 전용 조건에 따라 임시 프로젝트를 쓰는 Electron E2E와 Godot 직접 대조는 이번 확인에서 건너뛰었다.