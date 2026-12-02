P1 2건, P2 4건, P3 2건

`app/w15-a`의 `main...70cdc029`를 리뷰했습니다.

### P1

1. **계산 규칙 없이 저장한 경로는 다시 열면 칼 베기 시트를 내보낼 수 없습니다.** 옆모습·발 기준 경로에 뜻을 직접 적어 저장하고 같은 판을 다시 열면, 아무것도 고치지 않아도 미리보기가 사라지고 내보내기 버튼이 비활성화됩니다. 저장 파일에는 `preset` 속성이 없고 편집기 초안에는 `preset: undefined`가 있어 두 경로를 다르게 비교합니다. 같은 경로에 계산 규칙을 지정하면 버튼이 활성화됐습니다. 저장 여부를 비교할 때 선택 속성을 파일에 쓰는 방식과 동일하게 정리해야 합니다. 기존 화면 시험은 첫 저장 직후에만 내보내고, 다시 연 뒤에는 이름을 바꿔 새 판을 저장하므로 이 결함을 놓칩니다. [PathEditor.tsx:217](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/renderer/assets/play/PathEditor.tsx:217) · [skills.spec.ts:1759](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/tests/e2e/skills.spec.ts:1759)

2. **판을 전환하거나 그리기 창을 닫으면 저장하지 않은 편집을 잃습니다.** 1판에서 이름을 고치고 **그린 순서 뒤집기**를 누른 뒤, **새 경로**를 골랐다가 1판으로 돌아오면 이름과 선의 순서가 모두 원래대로 돌아갔습니다. 판 전환은 입력값과 점 목록을 즉시 교체하고, 창 닫기는 편집기를 바로 제거합니다. 두 동작 모두 초안이 바뀌었으면 저장·폐기·계속 편집을 선택할 수 있어야 합니다. [PathEditor.tsx:245](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/renderer/assets/play/PathEditor.tsx:245) · [EffectSheet.tsx:285](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/renderer/skills/EffectSheet.tsx:285)

### P2

3. **왼쪽을 보는 원화를 쓰면 스킬 참고선이 공격 반대쪽에 그려집니다.** 스킬 무대는 원화를 뒤집어 공격자가 오른쪽을 보게 합니다. 참고선도 이 원화 보정값을 받아, 발에서 오른쪽으로 10px 떨어진 첫 점이 베기 시트에서는 `+10px`, 스킬 무대에서는 `−10px`에 찍혔습니다. 공격 상자는 그대로여서 참고선과 판정을 대조하기 어렵습니다. 참고선에는 무대에서 공격자가 실제로 보는 방향을 적용해야 합니다. [StageView.tsx:38](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/renderer/gym/StageView.tsx:38) · [effects.ts:465](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/renderer/gym/effects.ts:465)

4. **대상 캐릭터의 키를 읽는 중에 저장하면 잘못된 배율이 남습니다.** 원본 키가 64px이고 대상 키가 32px일 때, 대상 이미지를 읽기 전에 **참고선 저장**을 누르면 `0.5배`여야 할 참고선이 `1배`로 저장됩니다. 이미지가 도착한 뒤에도 저장값은 `1배`였습니다. 같은 조건에서 **칼 베기 시트 내보내기**도 `1배`로 실행됐습니다. 캐릭터를 선택했다면 자동 측정이 끝나거나 사용자가 대상 키를 직접 입력한 뒤 저장과 내보내기를 허용해야 합니다. [SkillSheet.tsx:686](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/renderer/skills/SkillSheet.tsx:686) · [PathEditor.tsx:207](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/renderer/assets/play/PathEditor.tsx:207)

5. **설정에서 ‘제작 시점’을 쿼터뷰로 바꿔도 옆모습 경로를 적용할 수 있습니다.** ‘전투 시점’을 기본값인 옆보기로 두고 ‘제작 시점’만 쿼터뷰로 저장하자, 옆모습 경로의 시트 내보내기와 스킬 참고선 저장이 모두 성공했습니다. 화면과 저장 함수가 전투 시점만 검사해 설계에서 잠그기로 한 쿼터뷰를 통과시킵니다. 화면과 두 저장 함수에서 제작 시점까지 반영한 동일한 적용 조건을 사용해야 합니다. [SettingsDialog.tsx:353](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/renderer/settings/SettingsDialog.tsx:353) · [pathEffect.ts:14](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/assets/pathEffect.ts:14) · [pathStore.ts:138](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/assets/pathStore.ts:138)

6. **스킬을 삭제한 뒤 새 스킬을 만들면 이전 스킬의 참고선이 나타납니다.** `skill-1`에 ‘반달’ 참고선을 저장하고 스킬을 삭제한 뒤 다른 스킬을 만들자, 새 스킬이 `skill-1`을 재사용하면서 ‘반달’을 불러왔습니다. 삭제 함수가 스킬 폴더만 지우고 `.paths/.skill-links/skill-1.json`을 남기기 때문입니다. 스킬 삭제 시 그 스킬 전용 참고선 사본도 함께 정리해야 합니다. [playAssets.ts:343](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/assets/playAssets.ts:343) · [pathStore.ts:128](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/assets/pathStore.ts:128)

### P3

7. **홀수 너비 원화는 경로 편집 화면과 베기 미리보기 사이에서 1px 움직입니다.** 너비 5px 원화의 왼쪽 끝이 같은 발 기준점에서 편집 화면은 `−3px`, 베기 미리보기는 `−2px`였습니다. 한쪽은 `round`, 다른 쪽은 `floor`로 원화의 절반 너비를 계산합니다. 두 화면이 같은 픽셀 경계에 원화를 놓도록 계산을 통일해야 합니다. [PathEditor.tsx:119](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/renderer/assets/play/PathEditor.tsx:119) · [PathEditor.tsx:383](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/renderer/assets/play/PathEditor.tsx:383)

8. **경로 이름으로 허용한 문자열을 이펙트 내보내기에서 거절합니다.** `🌙` 21개를 이름으로 쓰면 경로는 21자로 세어 저장하지만, 내보내기는 UTF-16 코드 단위 42개로 세어 40자 제한 오류를 냅니다. 경로 이름을 이펙트 이름으로 그대로 넘기므로 두 검증기의 글자 수 기준을 맞춰야 합니다. [paths.ts:30](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/shared/paths.ts:30) · [pathEffect.ts:27](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/assets/pathEffect.ts:27) · [playAssets.ts:175](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/shared/playAssets.ts:175)

### 확인한 동작

**통과 5건, 실패 8건, 건너뜀 3종.** 실제 저장·내보내기 함수는 메모리 파일시스템에서, 화면 동작은 해당 컴포넌트의 이벤트 처리 함수로 작게 재현했습니다. 실패 8건은 위 항목입니다.

- 같은 1판에서 두 저장 요청이 2판 파일을 게시하는 순간을 겹치게 했습니다. 먼저 게시한 2판과 기존 1판의 해시는 보존됐고, 늦은 요청은 충돌로 거절됐습니다.
- 내보낸 뒤 `.paths`를 제거해도 앱이 `effect.json`과 `sheet.png`를 다시 열었습니다. PNG 8개 프레임의 모든 픽셀이 미리보기와 일치했습니다.
- 너비 9px 시트의 8개 프레임 모두 왼쪽 보기의 픽셀 열이 오른쪽 시트를 한 번 뒤집은 결과와 일치했습니다.
- 참고선을 저장하기 전후의 `skill.json` 바이트가 같았습니다. 코드에서도 참고선은 무대에 그리는 함수에만 전달되고, 공격 상자·이동·명중 계산은 기존 입력을 사용합니다. [stagePaint.ts:113](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/renderer/gym/stagePaint.ts:113)
- 감시 범위 분류에서 경로 판과 스킬 참고선 사본은 `effects`, 일반 제작 상태 파일은 `maker`였습니다. 기존 이펙트·스킬 JSON도 종전과 같이 `effects`였습니다. [watch.ts:60](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/watch.ts:60)

전체 시험, 실제 Electron 화면 실행, Godot 런타임 재생은 건너뛰었습니다. 작업 공간이 읽기 전용이어서 리뷰는 이 답변에만 남겼습니다.