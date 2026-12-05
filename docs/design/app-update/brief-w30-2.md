# W30-2 지시 · 디자인 제외 기준 + 머리글 글

2026-12-05 · 리드 claude-b → codex-a. 한국어로 씁니다. 계획: `plan-w30-polish.md`(「agy 검증 반영」 절 포함). 검증 원문: `research/w30-plan-review.md` 3, 4, 5-5, 6번.

## 일어난 일

Wave 29(`research/w29-dogfood.md`)에서:

- **디자인 후보를 모두 뺌.** 등불지기 게임에 새로 요청한 기름 도둑, 등불 도둑, 밤 도둑(`~/agent-lab/games/lantern-keeper/art/make/<oil_thief|lamp_thief|night_thief>`) 모두에서, Codex가 세 후보를 「팔과 다리가 몸통에 붙어 있어 요청한 조립 자세와 다릅니다」로 뺐습니다(예: `lamp_thief/01-design/checks.json`). 셋 다 `spec.json`의 `parts`가 false, 곧 팔다리를 따로 움직이지 않을 캐릭터입니다.
  - 원인 1: `app/src/shared/maker/requests.ts`의 `poseWords`와 `poseLabel`이 뼈대가 조립 자세이면 부위 여부와 상관없이 「every limb fully visible and separated from the torso by background」와 「조립 자세(팔다리를 몸에서 떼어 벌린 자세…)」를 씁니다. 새 캐릭터의 기본 자세가 조립 자세라서 부위를 쓰지 않는 캐릭터도 이 문장을 받습니다.
  - 원인 2: `tools/make/steps/01-design.md` 9줄과 54줄이 「조립 자세에서는 팔다리가 몸통과 떨어져야」, 「조립 자세에서는 겹침을 거르고」라고 적어, Codex가 그림 판단으로 뺍니다.
- **머리글이 고장처럼 읽힘.**
  - 06 부위: 앱 화면에서 칸을 옮겨 고칠 수 있는데도 머리글이 「막힘 · …도구를 고쳐야 합니다 · 이유를 보고 다시 요청하세요」였습니다(`app/src/main/maker/agentTarget.ts:173–177`의 `cause === 'tool'` 갈래, 할 일 쪽).
  - 06 부위: 사용자가 「적용하기」로 낸 결과가 부스러기 검사를 못 넘으면 상태가 failed가 되고, 머리글이 「멈춤 · 에이전트가 ‘부위’ 단계를 마치지 못했습니다」로 바뀝니다(`app/src/shared/maker/stages.ts:238`의 `stageTask`). 에이전트는 돌지 않았습니다.
  - 01 디자인: Codex가 모든 후보를 그림 판단으로 빼서 failed로 끝났지만, 앱에서 「이 후보로 진행」으로 고를 수 있습니다. 그런데 머리글은 「에이전트가 ‘디자인’ 단계를 마치지 못했습니다」라서 에이전트가 고장 난 것처럼 읽힙니다.

## 할 것

### 요청문과 단계 지침

- 부위 여부는 기존 함수 `wantsParts(spec)`(`steps.ts:189`, `parts !== false`)로 봅니다. `parts`가 없는 옛 요청은 부위 있음입니다. `if (spec.parts)`처럼 쓰면 옛 부위 캐릭터의 문장이 약해지니 쓰지 않습니다.
- `requests.ts`: 부위 없는 캐릭터(`!wantsParts(spec)`)는 조립 자세여도 팔다리를 몸통에서 떼라고 요구하지 않습니다. 뼈대의 자세와 비율은 따르되, 팔다리가 몸통과 겹쳐도 된다는 문장으로 씁니다. 고칠 곳은 `poseWords`, `poseLabel`(「팔다리를 몸에서 떼어 벌린」), 그리고 `designPrompt`의 `SILHOUETTE` 문장(270줄 근처, 「every limb … separated by background」)입니다. `SILHOUETTE`는 쿼터뷰처럼 겹치는 곳을 외곽선이나 명암으로 가르는 쪽으로 바꿉니다. 부위 있는 캐릭터의 `POSE`, `SILHOUETTE`, `poseLabel` 문장은 한 글자도 바꾸지 않습니다. `templates.ts`, `skeleton3d.ts`도 건드리지 않습니다.
- `01-design.md` 9줄과 54줄: 팔다리와 무기가 몸통과 떨어져야 한다는 기준을 「부위로 움직일 캐릭터의 조립 자세」에만 적용한다고 적고, 판별 기준을 못 박습니다: `spec.json`의 `parts`가 `false`가 아니거나 `requests/manifest.json`에 `06-parts`가 있는 요청. 부위 없는 캐릭터는 겹침을 이유로 빼지 않는다고 적습니다. `tools/make/steps/04-touch.md` 34줄의 「팔다리(와 무기)가 몸통과 떨어져 있나(조립 자세)」도 같은 기준으로 맞춥니다.

### 머리글 글 (`stages.ts`, `agentTarget.ts`)

- **06 부위 (한 조건):** 06이 실패했고 `recompose`와 `aseprite` 검사는 통과, `crumbs`만 실패했으면(예: `canFixPartsInApp(step)` 같은 함수 하나), 도구 탓 실패든 사용자가 부위 화면에서 적용한 뒤든 같은 안내를 씁니다. 예: 「부스러기 N칸이 남았습니다. 부위 화면에서 칸을 옮기거나 지워 고치세요」. 「막힘」이나 「에이전트가 … 마치지 못했습니다」가 아니라 사용자 차례로 보이게 합니다. `recompose`나 `aseprite`가 실패면 앱에서 고칠 수 없으니 지금 문구를 둡니다. 「앱에서 적용함」 표시 검사는 따로 만들지 않습니다.
- **01 디자인:** 그림 판단 제외(`visualExclusion`)만으로 실패했고 앱에서 고를 수 있는 후보가 있으면, 「후보를 모두 뺐습니다. 이유를 보고 직접 고르거나 다시 요청하세요」 쪽으로 씁니다. 고를 수 있는지는 `JobStep`만으로 알 수 없고 main의 `usecases.ts`(979–1028줄)가 `.preview.json`을 읽어 만든 `view.rejectedPickReasons`에 있습니다. 그래서 `stageTask`는 선택 인자(예: `options?: { canPickRejected?: boolean }`)로 받게만 열고, `Progress.tsx`에서 넘기는 것은 리드가 합니다. 할 일 줄(`agentTarget.ts`)은 main 쪽이니 같은 판단을 거기서 직접 합니다.
- 머리글은 에셋 화면(`stageTask`)과 할 일 줄(`agentTarget.ts`) 둘 다 같은 뜻으로 바뀌어야 합니다. 할 일 경로에서는 `agentTarget.ts:176`의 `blocked`가 `stageTask` 글을 덮어쓰니 거기도 고칩니다.

## 확인

`cd app && npm run typecheck`. 리드가 `Progress.tsx`를 따로 고치고 있으니, `stageTask`의 새 인자를 넘기지 않아도 타입 검사가 통과하게(선택 인자) 합니다. 요청문은 밤 도둑의 `spec.json`으로 새 요청문을 만들어 보면(앱 코드를 짧게 불러 보는 스크립트 등, 판단해서) 조립 자세 문장이 바뀌는지 봅니다. 시험(vitest, playwright)은 돌리거나 새로 쓰지 않습니다(사용자 지시). 앱 화면 확인은 리드가 합니다.

## 하지 않을 것

부위로 움직일 캐릭터의 디자인 기준과 요청문은 바꾸지 않습니다. 등불지기 게임 폴더, 원본 게임(ember-miner, ink-archive), `examples/`는 고치지 않습니다. W30-1(codex-b)이 맡은 `tools/make/split_pkg/`, `PartReview.tsx`, `progress/PartsReview.tsx`, `partReview.ts`, `usePartEdit.ts`, `helpers.ts`, `main/maker/partEdits.ts`, `ipc.ts`와 리드가 맡은 `Progress.tsx`, `StageNotes.tsx`, `CandidateReview.tsx`, `AsepriteButton.tsx`, `AnimationPanel.tsx`, `NewAsset.tsx`, `TodoTab.tsx`는 건드리지 않습니다. push하지 않습니다.

## 보고

브랜치 `app/w30-2`(main에서)에 커밋하고 `agent-team send claude-b "<브랜치>, 커밋, 바꾼 파일, 바뀐 요청문 한 줄 전후, 머리글 조건, stageTask 새 인자 이름, 남은 문제"`.
