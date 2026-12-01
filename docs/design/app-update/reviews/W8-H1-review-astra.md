P1 2건, P2 5건, P3 3건

## P1

1. **피격자를 바꾸면 A의 편집값으로 B의 피격 상자를 덮어쓸 수 있다.** A의 `idle`에서 **발밑으로 옮기기**를 누르고, 저장 전에 피격자를 B로 바꾼 뒤 **저장**을 누른다. 저장 함수에 대상은 `B/idle`, 내용은 A에서 만든 16×16 상자가 전달됐다. B의 원래 상자는 12×12였다. 편집값과 마지막 저장값을 캐릭터·동작별로 보관하고, 저장할 때도 편집을 시작한 대상을 써야 한다. [RangeEditor.tsx:332](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/RangeEditor.tsx:332) · [SkillSheet.tsx:402](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/SkillSheet.tsx:402)

2. **공격 방식을 원래대로 돌리면 직접 그린 공격 상자가 기본값으로 바뀐다.** 위보기 v2 근접 스킬에 `(x 40, y −36, 폭 60, 높이 12)` 상자를 둔 뒤, 같은 화면에서 투사체를 골랐다가 근접을 다시 고른다. **발밑으로 옮기기**를 누르지 않아도 `(8, −14, 24, 28)`로 바뀐다. `withDelivery`가 기억해 둔 상자의 위치만 보고 기본값을 대입하기 때문이다. 이전 상자가 있으면 위치와 크기를 그대로 복원하고, 복원할 상자가 없을 때만 기본값을 써야 한다. [playAssets.ts:411](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/shared/playAssets.ts:411)

## P2

1. **위보기 v1 근접 스킬은 전투에서 맞아도 미리보기에 빗나감으로 나온다.** 파일 검사를 통과한 v1 공격 상자 `(8, −40, 24, 28)`와 기본 피격 상자를 26px 간격에 두었다. 미리보기는 “닿지 않습니다”였지만 앱 전투 계산은 두 번째 그림인 100ms에 명중을 냈다. 편집기는 상자의 윗변을 파일의 `y = −40`에 두고, 전투는 위보기 v1에서 `y = −높이/2`, 즉 `−14`에 둔다. 그리기와 첫 명중 계산에 전투와 같은 v1 좌표 변환을 적용하면 저장값을 보존하면서 두 결과를 맞출 수 있다. [RangeEditor.tsx:87](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/RangeEditor.tsx:87) · [arenaCombat.ts:267](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/shared/arenaCombat.ts:267)

2. **미리보기의 첫 명중 계산은 피격자의 애니메이션과 공격자의 돌진을 반영하지 않는다.** 피격 상자를 두 번째 그림에서만 켜고 26px에 서면 미리보기는 빗나감, 앱 전투 계산은 100ms 명중이다. 16px 거리에서 돌진 중에 상자가 닿는 사례도 미리보기는 빗나감, 전투 계산은 176ms 명중이었다. 편집기는 피격자의 첫 그림에 있는 상자와 시작 거리만 `firstContact`에 넘긴다. 첫 명중 표시는 전투 계산이 각 시점에 사용하는 피격 상자와 공격자 위치를 따라야 한다. [RangeEditor.tsx:92](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/RangeEditor.tsx:92) · [skillRange.ts:158](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/skillRange.ts:158)

3. **피격 상자를 저장한 직후에도 조건 반복표는 이전 상자로 판정한다.** 피격 상자 `(-12, −44, 24, 16)`을 발밑 16×16으로 옮기면 24px에서 반복표의 계산 결과가 빗나감에서 명중으로 바뀐다. 하지만 저장 성공 시 범위 카드의 `savedHurt`만 갱신되고, 같은 화면의 반복표에는 처음 읽었던 피격자 `tView`가 계속 전달된다. 저장 성공 시 공통 피격자 데이터를 갱신하고 그 값으로 표를 다시 계산해야 한다. [RangeEditor.tsx:334](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/RangeEditor.tsx:334) · [SkillSheet.tsx:418](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/SkillSheet.tsx:418)

4. **투사체·장판 스킬에서는 피격 상자를 고쳐도 저장할 수 없다.** 옛 피격 상자가 있는 같은 캐릭터를 대상으로 근접 스킬을 열면 **발밑으로 옮기기**가 보이고 편집 후 **저장**이 나타난다. 투사체나 장판에서는 무대의 **맞는 범위** 도구로 상자를 움직일 수 있지만, 카드가 공격 물체 설명만 반환해 두 버튼이 모두 사라진다. 공격 상자 부분만 공격 방식에 따라 숨기고, 피격 상자 편집·저장은 공통으로 표시해야 한다. [RangeEditor.tsx:182](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/RangeEditor.tsx:182) · [RangeEditor.tsx:305](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/RangeEditor.tsx:305)

5. **‘부위에서 제안’은 머리·몸통 높이가 위보기 전투에서 어디에 놓일지 보여주지 않는다.** 위보기 스킬에서 그림 위쪽의 부위를 골라 상자를 제안받으면, 부위가 발보다 높은 만큼 음수 `y`가 만들어진다. 오른쪽을 겨눈 공격에서 이 값은 발밑 줄보다 화면 위쪽으로 떨어진 거리다. 제안 화면은 원본 그림 위에 상자를 표시하고, 피격 상자까지 수락하면 그 좌표를 캐릭터 동작에 바로 저장한다. H0에서 정한 대로 수락 전에 위보기 `y`의 뜻을 알리고, 바닥에서의 실제 위치를 확인할 수 있게 해야 한다. [skillBoxProposal.ts:84](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/main/gym/skillBoxProposal.ts:84) · [AgentBoxProposal.tsx:148](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/AgentBoxProposal.tsx:148) · [W8-H0.md:86](/Users/iyeonghyeon/agent-lab/game-workbench-rev/docs/design/app-update/notes/W8-H0.md:86)

## P3

1. **높이가 홀수인 v1 공격 상자는 v2로 옮길 때 명중 경계가 0.5px 움직인다.** 높이 5px인 상자의 윗변은 v1 전투에서 `−2.5`지만 변환 후에는 `−3`이다. 26px 거리에 피격 상자 `(-8, −3, 16, 1)`을 두면 같은 공격이 변환 전에는 맞고 변환 후에는 빗나간다. 현행 정수 좌표로 정확히 옮길 수 없는 경우에는 변환 전에 반올림 방향과 경계 변화를 알려야 한다. [playAssets.ts:371](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/shared/playAssets.ts:371)

2. **실제로 명중하는 상자에도 “게임에서 빗나갑니다”라는 경고가 뜬다.** 공격 상자 `(8, −8, 24, 7)`과 기본 피격 상자를 26px 간격에 두면 미리보기와 앱 전투 계산 모두 명중이다. 그런데 공격 상자의 아래쪽 끝이 `−1`이라 경고 조건도 참이다. 경고에는 상자가 발밑 줄 한쪽에 있다는 사실만 적고, 명중 여부는 실제 계산 결과로 표시해야 한다. [RangeEditor.tsx:358](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/RangeEditor.tsx:358)

3. **양의 `y`에 놓인 피격 상자가 캔버스 위로 잘려 선택할 수 없다.** 두 캐릭터의 그림 높이가 16px이고 피격 상자가 `(-8, 32, 16, 8)`이면 발밑 줄은 캔버스의 `y = 22`다. 피격자가 공격자를 바라보도록 상자를 뒤집으면 상자 전체가 `y = −18`부터 `−10`에 놓인다. 현재 무대는 아래쪽 여백만 늘린다. 공격 상자와 뒤집은 피격 상자의 위·아래 끝을 모두 반영해 발밑 줄과 캔버스 높이를 정해야 한다. [RangeEditor.tsx:67](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/RangeEditor.tsx:67) · [RangeEditor.tsx:93](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/skills/RangeEditor.tsx:93)

## 확인한 동작

- **관련 단위 시험 40개 중 통과 38, 실패 2, 건너뜀 0.** 새 `top-view-boxes` 시험 8개는 모두 통과했다. 실패 2개는 `skill-range.test.ts`가 준비 단계에서 임시 폴더를 만들 때 읽기 전용 환경의 `EPERM`으로 중단됐다. 새 명중 비교 시험은 고정된 v2 상자끼리 대조하므로 위의 v1·프레임 전환·돌진 사례를 검출하지 못한다. [skill-range.test.ts:95](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/unit/skill-range.test.ts:95) · [top-view-boxes.test.ts:87](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/unit/top-view-boxes.test.ts:87)
- **TypeScript 검사 2개 통과.** Node와 렌더러 구성이 모두 통과했고, `git diff --check ec0a76f8..6f1eee1c`도 통과했다.
- **추가 재현은 메모리에서 실행했다.** 미리보기 함수와 앱 전투 시뮬레이터의 명중 결과, 공격 방식 왕복 후 좌표, 공격 방식별 카드 버튼을 대조했다. 다른 피격자에게 저장되는 경로는 저장 함수에 전달된 캐릭터·동작·상자 값까지 확인했다.
- **신규 E2E 2개 미실행.** 두 시험 모두 임시 프로젝트를 작성한다. 이번 읽기 전용 리뷰에서는 Electron 화면 조작과 Godot 직접 대조를 건너뛰었다.