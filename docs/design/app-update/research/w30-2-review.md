# W30-2 최종 리뷰

`app/w30-2`의 `f468f0dc`를 `git diff main...app/w30-2`로 검토했습니다.

## 합치기 전 고칠 것

### 1. 06에서 칸을 옮기거나 지울 수 없는 시도가 「내 차례」에 올라옵니다

- **문제** `failedStageUserTask`는 저장된 검사에서 `crumbs`만 실패하고 `recompose`와 `aseprite`가 통과하면 칸을 옮기거나 지우라고 안내합니다. 할 일 목록은 이 안내가 나오면 기존 실패 처리보다 먼저 「내 차례」에 넣습니다. 그러나 검사 뒤 사용자가 06 작업본을 Aseprite에서 고쳐 저장하면, 검사 기록은 그대로인 채 파일 해시가 달라집니다. 이때 부위 화면은 칸 옮기기와 지우기를 끄고, 저장 처리도 작업을 거절합니다. (`app/src/shared/maker/stages.ts:215`, `app/src/main/maker/agentTarget.ts:173`, `app/src/main/maker/partEdits.ts:43`, `app/src/main/maker/ipc.ts:452`, `app/src/renderer/assets/maker/Progress.tsx:894`)
- **고칠 것** 부위 화면에서 현재 시도의 편집을 허용할 때만 칸을 옮기거나 지우라는 안내를 씁니다. 할 일 목록과 에셋 머리글이 같은 판단을 쓰도록 연결합니다. 옛 시도에서 준비 단추만 쓸 수 있으면 먼저 준비하라고 안내하고, 둘 다 할 수 없으면 기존 실패 처리로 돌려보냅니다.

### 2. 부위를 나누지 않는 조립 자세의 겹침 허용이 단계 지침에 분명하지 않습니다

- **문제** 요청문은 팔다리와 몸통이 겹쳐도 된다고 명시합니다. 01·04 지침은 「참조의 겹침을 유지합니다」라고 하고, 01 후보 거르기도 「뼈대 참조와 맞는 겹침」만 명시합니다. 참조에서 떨어진 팔다리가 그림에서는 몸통에 닿으면, 예전처럼 후보를 빼거나 손질해야 한다고 읽힐 수 있습니다. (`app/src/shared/maker/requests.ts:125`, `tools/make/steps/01-design.md:9`, `tools/make/steps/01-design.md:54`, `tools/make/steps/04-touch.md:34`)
- **고칠 것** 부위를 나누지 않는 캐릭터는 조립 자세에서도 뼈대의 자세와 비율을 따르며 팔다리·무기가 몸통과 겹쳐도 된다고 적습니다. 겹침 자체로 01 후보에서 빼거나 04 결함으로 기록하지 않는다고 명시합니다.

## 확인한 갈래

- `parts: true`와 `parts`가 없는 옛 요청에서 `POSE`의 무기와 팔다리 지시, `SILHOUETTE`, `poseLabel`은 기존 문장 그대로입니다. 01·04 지침도 두 경우를 부위 제작으로 보고 조립 자세에서 팔다리·무기를 몸통과 분리하는 기준을 유지합니다. (`app/src/shared/maker/steps.ts:189`, `app/src/shared/maker/requests.ts:123`, `app/src/shared/maker/requests.ts:149`, `app/src/shared/maker/requests.ts:239`, `tools/make/steps/01-design.md:9`, `tools/make/steps/04-touch.md:34`)
- 01은 `visualExclusion`만 실패하고 실제로 고를 수 있는 후보가 있을 때 「내 차례」에 들어갑니다. 후보를 보여 줄 때와 선택을 저장할 때 현재 후보 파일, 미리보기 통과 여부, 그림 판단 제외 사유를 함께 봅니다. 앞의 조건을 충족해도 실행 중에는 「작업 중」입니다. 나머지 실패는 기존 「막힘」 또는 「멈춤」으로 돌아갑니다. (`app/src/shared/maker/stages.ts:218`, `app/src/main/maker/usecases.ts:791`, `app/src/main/maker/usecases.ts:1005`, `app/src/main/maker/agentTarget.ts:173`)
- W30-3을 합칠 때 에셋 머리글에 01의 후보 선택 가능 여부와 06의 현재 편집 가능 여부를 연결해야 합니다. 이 검토판의 에셋 머리글은 `stageTask`에 선택 인자를 넘기지 않습니다. (`app/src/renderer/assets/maker/Progress.tsx:366`)
