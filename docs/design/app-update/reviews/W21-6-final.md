막을 것 0, 고칠 것 1, 넘길 것 0

# Wave 21-6 최종 리뷰 (경고 좌표 접기, 무기에서 제안 막기)

- 대상: `app/w21-6` af50334a, `git diff main...app/w21-6`
- 기준: 리드가 보낸 두 묶음 설명과 `notes/W21-6.md`. (1) 6313e457 애니메이션 확인 화면의 경고 좌표 접기, (2) 404dd402 판정 구간 밖 상자가 있으면 「무기에서 제안」 끄기
- 방법: diff와 브랜치 파일(`git show app/w21-6:…`)만 읽었습니다. 작업 폴더는 건드리지 않았고, 시험과 앱은 돌리지 않았습니다.
- 줄 번호는 `app/w21-6` 기준입니다.

## 고칠 것

### 1. 「부위에서 제안」도 같은 오류 경로를 타는데 켜진 채로 남습니다

판정 구간 밖 상자가 있을 때 「부위에서 제안」을 누르면, 내부 경로가 붙은 오류(「hitboxes[0].from: …」)가 사람에게 그대로 보입니다.

스킬의 공격 상자가 판정 구간(`activeStart`–`activeEnd`) 밖으로 나가면, 이번 변경은 「무기에서 제안」만 끄고 이유 한 줄을 보입니다(`AgentBoxProposal.tsx:84-92`). 그런데 「부위에서 제안」도 같은 스킬 값을 main 프로세스에 보내고, 같은 검사에서 막힙니다. 아래는 단추를 누른 뒤 main 프로세스에서 불리는 순서입니다.

- 「무기에서 제안」: `proposeSkillBoxes` → `registeredMotion` → `parseSkill`(`skillBoxProposal.ts:135-139`, `56-58`)
- 「부위에서 제안」: 처음에는 `gymSkillBoxParts` → `skillBoxParts` → `source` → `registeredMotion` → `parseSkill`이고, 다음 요청은 `proposeSkillBoxes` → `source` → `registeredMotion`입니다(`AgentBoxProposal.tsx:70-74`, `skillBoxProposal.ts:82-83`, `65-66`, `141`).

`parseSkill`은 상자의 `from`과 `to`가 판정 구간 밖이면 거절합니다(`playAssets.ts:483`). 그래서 「부위에서 제안」을 누르면 「hitboxes[0].from: …」처럼 내부 경로가 붙은 오류가 그대로 나옵니다. 「부위에서 제안」 단추에도 「무기에서 제안」에 넘기는 같은 조건(`outsideAttackSpan`, 값은 `outsideBoxes(...).length > 0`)과 이유 한 줄을 붙이면 됩니다. 이유 문구는 지금 것(「판정 구간을 상자가 있는 프레임까지 늘리면 제안할 수 있습니다.」)을 그대로 써도 맞습니다.

## 리드가 특히 보라고 한 것

| 물은 것 | 결과 | 근거 |
| --- | --- | --- |
| (2)가 실제 오류 경로(프레임 범위 오류)를 막는지 | 「무기에서 제안」의 경로는 막습니다. 단추를 끄는 조건 `outsideBoxes`(상자의 `from < activeStart` 또는 `to > activeEnd`)가 `parseSkill`이 거절하는 범위와 같습니다. 단추에 넘기는 상자도 main에 보낼 스킬과 같은 편집 중 상자(`editableBoxes(skill)`)입니다. 「부위에서 제안」은 위 고칠 것 1 | `RangeEditor.tsx:339`, `skillRange.ts:139-141`, `playAssets.ts:483` |
| 단추를 너무 넓게 끄지 않는지 | 넓지 않습니다. 판정 구간 밖 상자가 하나라도 있을 때만 끕니다. 이 상태는 공격 범위 카드가 이미 「저장 못 함 · 판정 구간 밖 상자」로 알리는 상태와 같습니다. 상자를 구간 안으로 옮기거나 구간을 늘리면 바로 다시 켜집니다. 옛 형식(v1) 스킬은 상자를 판정 구간 그대로 만들어 이 조건에 걸리지 않습니다 | `RangeEditor.tsx:411`, `425`, `skillRange.ts:139-141`, `combatPrimitives.ts:3-4` |

## 그 밖에 확인한 것

- **(1) 경고 좌표 접기:** 「기준 그림과 다른 점」과 「남은 문제」가 같은 `ReviewWarning`으로 그립니다. 글에 「 — 칸(x,y): 」가 있으면 앞부분만 보이고, 좌표는 「좌표 보기」를 펼쳐야 보입니다. 동작 전체에 대한 경고(`frame === 0`)는 「전체: 」를 앞에 붙인 뒤 같은 방식으로 나눕니다(`AnimationPanel.tsx:841`, `857-864`, `873`).
- **이유 한 줄:** `Button`의 `disabledReason`은 단추가 꺼졌을 때만 이유를 보입니다(`ui/Button.tsx:40`).
- **코드 규칙:** 더한 TS 줄에 `any`는 없습니다.
