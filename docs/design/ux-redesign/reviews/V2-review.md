# V2 스킬·이펙트 리뷰

대상: `cfe3ee6..05599f1`, worktree `/Users/iyeonghyeon/agent-lab/game-workbench-ux2`. 줄 번호는 `05599f1` 기준입니다.

P1 0건, P2 6건, P3 4건.

## 발견 사항

### [P2] 1. 머리에서 굽기가 실패해도 오류가 보이지 않음

위치: `app/src/renderer/skills/EffectSheet.tsx:281`, `app/src/renderer/skills/EffectSheet.tsx:317`, `app/src/renderer/skills/EffectBakeCard.tsx:37`, `app/src/renderer/skills/EffectBakeCard.tsx:74`

이펙트 한 장에서 기본 탭인 ‘층’을 둔 채 머리의 ‘Godot용 시트 굽기’를 눌렀을 때 굽기가 실패하면, 오류는 숨겨진 ‘굽기’ 탭에만 표시됩니다. 도움말이 열린 경우에도 마찬가지입니다. 머리의 상태는 잠시 ‘굽는 중…’이었다가 이전의 ‘굽기 기록 없음’ 또는 ‘지금 값과 같음’으로 돌아가므로 방금 실행이 실패한 사실을 알 수 없습니다. 전에는 굽기 버튼과 오류가 같은 카드에 있었습니다. 머리 동작의 결과는 탭과 도움말 위에서 보여야 합니다.

### [P2] 2. 자유 실험 머리의 실험 만들기 실패와 자동 저장 오류가 가려짐

위치: `app/src/renderer/gym/EffectsLab.tsx:85`, `app/src/renderer/gym/EffectsLab.tsx:261`, `app/src/renderer/gym/EffectsLab.tsx:319`, `app/src/renderer/gym/EffectsLab.tsx:353`, `app/src/renderer/gym/EffectsLab.tsx:398`, `app/src/renderer/gym/EffectsLab.tsx:565`

‘장면’ 탭에서 동작이 없는 등록 캐릭터를 공격자나 피격자로 고르고 머리의 ‘이 장면으로 에이전트와 다듬기’를 누르면 ‘캐릭터를 불러온 뒤 실험을 만들 수 있습니다’가 `notice`에 들어가지만 보이지 않습니다. 자유 실험에서는 이 알림이 ‘저장’ 탭에만 있고, 스킬을 고른 경우에는 그 탭에도 출력되지 않습니다. 머리 동작이 아무 반응 없이 끝난 것처럼 보입니다. `localStorage` 쓰기가 실패했을 때도 자유 실험에서 ‘저장’ 탭이 아니면 오류가 가려져 값이 저장되지 않은 사실을 놓칠 수 있습니다. 패널 상단에 전달하는 `warnings`에는 이 `notice`가 포함되지 않습니다.

### [P2] 3. 도움말을 연 채 값 저장을 누르면 입력과 결과가 가려짐

위치: `app/src/renderer/gym/EffectsLab.tsx:301`, `app/src/renderer/gym/EffectsLab.tsx:321`, `app/src/renderer/gym/EffectsLab.tsx:547`, `app/src/renderer/ui/SidePanel.tsx:54`

자유 실험에서 `?`를 연 상태로 머리의 ‘값 저장’을 누르면 저장 탭으로 바꾸고 이름 입력란에 포커스하려 합니다. 그러나 도움말이 패널 본문을 숨기므로 빈 이름의 오류와 입력란이 보이지 않고 포커스도 갈 수 없습니다. 이미 이름이 있으면 저장 결과 역시 가려집니다. 스킬을 고른 경우 머리의 ‘값을 스킬에 저장’ 결과도 같은 방식으로 숨습니다. 도움말을 닫거나, 머리 동작의 안내와 결과를 도움말 위에 보이게 해야 합니다.

### [P2] 4. 이펙트와 자유 실험에서 Enter가 머리의 주 버튼을 실행하지 않음

위치: `app/src/renderer/skills/EffectSheet.tsx:285`, `app/src/renderer/gym/EffectsLab.tsx:301`, `app/src/renderer/gym/EffectsLab.tsx:316`, `app/src/renderer/gym/StageView.tsx:258`, `app/src/renderer/assets/play/EffectFields.tsx:361`

편집 입력이나 다른 조작 요소에 포커스하지 않은 상태에서 Enter를 눌러도 새 형식의 ‘Godot용 시트 굽기’, 옛 형식의 ‘복제해서 편집’, 자유 실험의 ‘값 저장’ 또는 스킬 저장이 실행되지 않습니다. 각 화면의 재생 키 처리와 머리에는 Enter 연결이 없고, 자유 실험에서는 이름 입력란 안의 Enter만 처리합니다. 요청서와 지시서가 요구한 ‘Enter = 주 버튼’이 빠졌습니다. 입력칸·버튼·도움말·열린 메뉴의 고유 Enter 동작은 함께 보호해야 합니다.

### [P2] 5. ‘거미와 기사’ 보기에서 Space로 ‘모든 값’을 펼칠 수 없음

위치: `app/src/renderer/skills/EffectSheet.tsx:307`, `app/src/renderer/assets/play/EffectFields.tsx:396`, `app/src/renderer/gym/StageView.tsx:258`, `app/src/renderer/gym/keys.ts:5`

스킬과 캐릭터 동작이 준비된 이펙트에서 ‘거미와 기사’ 보기를 고르고 ‘값’ 탭의 ‘모든 값’에 키보드 포커스를 둔 뒤 Space를 누르면, 접힌 영역이 펼쳐지는 대신 무대 재생이 바뀝니다. 새 `<summary>`는 `StageView`의 조작 요소 예외에 포함되지 않아 전역 Space 처리에서 `preventDefault()`됩니다. 다른 보기에서 사용하는 재생 키 처리는 `controlTarget`을 확인하지만 이 경로는 확인하지 않습니다. 이전의 ‘모든 값’ 버튼은 버튼 예외에 들어갔습니다.

### [P2] 6. 자유 실험의 공격자·피격자 픽셀 크기가 사라지고 관련 테스트도 약해짐

위치: `app/src/renderer/gym/StageView.tsx:305`, `app/src/renderer/gym/EffectsLab.tsx:343`, `app/src/renderer/gym/EffectsLab.tsx:370`, `app/src/renderer/gym/EffectsLab.tsx:404`, `app/tests/e2e/effects-lab.spec.ts:318`

자유 실험은 `under` 모드를 쓰므로 이전 무대 아래의 공격자·피격자 프레임 크기 줄을 그리지 않습니다. 이를 옮기기로 한 ‘장면’ 탭의 고르기 옆에도 크기가 없어, 예를 들어 `80×64`와 `92×72`를 확인할 수 없습니다. 스킬을 고른 때의 공격자 표시도 같습니다. `impl-plan-r2.md:41`은 이 정보를 지우지 않고 옆 패널에 남기기로 정했습니다. 기존 E2E의 두 크기 단언은 이름 단언으로 대체돼 숫자 정보가 사라져도 통과합니다.

### [P3] 7. 이펙트 시트 저장 경합 테스트가 무대의 이미지를 확인하지 않음

위치: `app/tests/unit/codex-skills-renderer.test.ts:91`, `app/tests/unit/codex-skills-renderer.test.ts:467`, `app/src/renderer/skills/EffectSheet.tsx:225`, `app/src/renderer/assets/play/EffectFields.tsx:404`

기존 단언은 미리보기의 `sheet`가 새 이미지인지 확인했지만, 바뀐 단언은 트리의 어느 노드든 새 `sheet`를 받으면 통과합니다. `nodes()`는 숨겨진 옆 패널도 순회하고 그 안의 `LayerCurves` 역시 `sheet`를 받습니다. 따라서 실제 무대의 `EffectCanvas`에 새 이미지가 전달되지 않아도 테스트가 통과할 수 있습니다. 새 이미지가 무대에 나타나는지와 이전 이미지가 덮어쓰지 않는지를 무대 노드에서 확인해야 합니다.

### [P3] 8. 스킬에서 여는 이펙트 편집 창에 십자 표시의 설명이 없음

위치: `app/src/renderer/assets/play/EffectFields.tsx:318`, `app/src/renderer/skills/EffectSheet.tsx:26`, `app/src/renderer/skills/EffectSheet.tsx:110`, `app/src/renderer/skills/EffectSheet.tsx:240`

스킬에서 ‘이펙트 원본 편집’을 열면 원본 크기 미리보기의 십자는 계속 보이지만, 이것이 이펙트가 붙는 위치라는 설명은 더 이상 찾을 수 없습니다. 설명이 `EFFECT_PREVIEW_HELP`로 옮겨졌는데 embedded 화면은 빈 도움말을 등록하고 바깥 스킬 도움말에도 이 설명이 없습니다. 이전에는 미리보기 옆에 설명이 있었습니다.

### [P3] 9. 1100px에서 고른 시작 사건의 글자가 잘림

위치: `app/src/renderer/assets/play/EffectFields.tsx:118`, `app/src/renderer/assets/play/EffectFields.tsx:124`, `app/src/renderer/assets/play/play.css:12`, `app/src/renderer/skills/EffectSheet.tsx:302`

제공된 1100×800 캡처 `scratchpad/v1/caps/48b-effect-edit-1100.png`에서 고른 층의 시작 사건 ‘이펙트를 부른 사건’이 선택 상자 안에서 잘립니다. 메뉴를 열어야 고른 값 전체를 읽을 수 있어 고른 것을 바로 보여 주는 목표에 미치지 못합니다. 구현 보고에도 남은 항목으로 기록돼 있습니다.

### [P3] 10. 동작 없는 등록 캐릭터에서는 잔상 미리보기 경고가 빠짐

위치: `app/src/renderer/assets/play/EffectFields.tsx:416`, `app/src/renderer/assets/play/EffectFields.tsx:435`, `app/src/renderer/skills/EffectSheet.tsx:65`

잔상 층만 있는 이펙트에서 기본 공격자로 읽은 등록 캐릭터에 동작이 하나도 없으면 잔상을 그릴 이미지가 없습니다. 내부 경고 조건은 동작이 없는 경우를 포함하지만, 바깥 조건은 캐릭터 객체 자체가 없을 때만 통과하므로 ‘잔상을 미리 보려면 등록 캐릭터가 필요합니다’가 나오지 않습니다. 먼지·파편·선 층이 함께 있는 경우에는 바깥 조건이 참이어서 경고가 나옵니다. 이전에는 미리보기용 동작이 없으면 경고했습니다.

## 확인 범위와 방법

- 구현 보고의 리드 승인 항목 1–6, 8–10은 다시 지적하지 않았고, 7은 별도로 기록된 크기 표시 결정을 기준으로 확인했습니다.
- 코드와 변경된 단언을 대조했습니다. 위 두 테스트 단언의 문제 외에 검토한 변경에서 단언을 지워 기능 손실을 숨기는 사례는 발견하지 못했습니다. 새 `any` 추가도 발견하지 못했습니다.
- `ReviewLayout`과 `StageView`의 기존 사용 조건, 옮긴 `view-seg`와 삭제된 CSS의 참조, 자유 실험의 A/B 전환·저장 대상·돌아가기, embedded 미리보기와 굽기 경로를 확인했습니다. 실행하지 않은 경로에 대한 확인은 코드 검토입니다.
- `git diff --check cfe3ee6 05599f1`은 통과했습니다. 제공된 1100×800 캡처를 살펴봤으며, 1440px 화면과 테스트는 이번 리뷰에서 별도로 실행하지 않았습니다. 구현 보고에 적힌 기존 테스트 통과 결과를 재검증한 것은 아닙니다.
- 리뷰 중 worktree에 다른 작업의 미커밋 변경이 생겨, 발견 사항과 줄 번호는 지정 커밋의 내용으로 확인했습니다.
