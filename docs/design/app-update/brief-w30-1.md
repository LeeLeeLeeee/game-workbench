# W30-1 지시 · 부스러기 한 번에 + 부위 화면

2026-12-05 · 리드 claude-b → codex-b. 한국어로 씁니다. 계획: `plan-w30-polish.md`(「agy 검증 반영」 절 포함). 검증 원문: `research/w30-plan-review.md` 1, 2, 3, 5-4, 6번.

## 일어난 일

Wave 29(`research/w29-dogfood.md` 「부스러기가 끝나지 않음」)에서 등불지기 부위를 앱 화면에서 고칠 때 적용을 다섯 번 했습니다(시도 4 → 9). 부스러기 줄을 고치면 바로 옆 칸이 새 부스러기로 나왔기 때문입니다.

- 부스러기 검사 `tools/make/split_pkg/flex_review.py`의 `fragments`는 안쪽 색이 2px 안에 없는 외곽선 칸도 부스러기로 셉니다. 그래서 안쪽 칸을 치우면 둘레 외곽선 칸이 새로 걸립니다.
- 실제로 낸 고침은 `~/agent-lab/games/lantern-keeper/art/make/lamplighter/decisions.json`의 06-parts `fix` 다섯 개에 있습니다. 가까운 아래팔(`arm_near_lo`, `eraseHidden`)은 6칸을 지우자 10칸이 새로 나왔고, 머리는 2칸 → 1칸 → 다른 1칸으로 세 번 옮겼습니다.
- 시도별 보관본은 같은 캐릭터의 `06-parts/_attempt-4`…`_attempt-8`에 있습니다. 첫 고침 직전이 시도 4입니다. 등불지기 부위는 확정돼 게임에 들어갔으니 **원본 폴더는 읽기만** 합니다.

## 할 것

### 도구 (`tools/make/split_pkg/moves.py`)

- `stage_moves`가 사용자가 고른 칸을 처리한 뒤, 그 고침 때문에 새로 생긴 부스러기를 같은 방식으로 이어서 정리합니다.
  - 대상: 사용자 고침의 숨김 부위(`move["part"]`)에서, 고치기 전 `lost`에 없던 새 부스러기 칸 가운데 이번에 고친 칸(또는 이어서 정리한 칸)에 8방향으로 닿은 칸.
  - 방식: 사용자 고침과 **같은 갈래인 칸만** 정리합니다. `eraseHidden`이면 맨 위가 숨김 부위이고 그 아래 부위가 있는 칸(`source == target and len(painted) >= 2`)의 바로 아래 부위 칸을 지웁니다. 옮기기면 맨 위가 숨김 부위가 아닌 보이는 칸(`source != target`)의 색을 숨김 부위로 옮깁니다. 갈래가 다른 새 부스러기는 건드리지 않고 남깁니다(지우기 갈래에서 보이는 칸을 지우면 합친 그림에 구멍이 납니다).
  - 반복마다 바뀐 `maps`로 부위 그림(`images`)을 다시 만들고 `crumbs`를 다시 계산합니다. 시작할 때 한 번 만든 `images`를 그대로 쓰면 옛 상태를 봅니다.
  - 상한: 반복 횟수(예: 8번)와 함께 정리하는 칸 수(예: 사용자가 고른 칸 수의 몇 배, 또는 작은 고정 수)를 둡니다. 어떤 부위의 칸이 0이 되게 하는 정리는 하지 않습니다(빈 부위 방지). 세 겹 이상 겹친 같은 칸은 한 번의 적용에서 한 번만 고칩니다. 상한에 닿으면 거기까지 한 결과를 검사에 넘깁니다. 1–2px 끈, 목, 무기 자루처럼 얇은 곳에서 이웃 부위를 줄줄이 빼앗지 않는지 사본으로 봅니다.
- 합친 그림이 원래와 같아야 한다는 지금의 확인(`np.array_equal(...)`)은 그대로 둡니다. 함께 정리한 칸 때문에 이 확인이 실패하면 그 칸은 넣지 않습니다.
- 함께 정리한 칸은 저장되는 고침 기록(`edits.json`, `rig.json`의 `edits`)의 그 move `cells`에 더합니다. 보이는 칸 옮기기는 다시 자를 때(`--recut`)도 `claim()`으로 같은 결과가 나옵니다. 가려진 부스러기 지우기는 지금 구조상 다시 자를 때 재현되지 않으니(`segment.py`의 `claim`이 건너뜀), 그대로 두고 주석만 맞춥니다.
- 사용자가 고른 칸 수와 함께 정리한 칸 수를 앱이 읽을 수 있게 남깁니다. 남기는 방식은 지금 구조에 맞춰 정하세요(예: staging의 `edits.json`에서 바로 읽기, 또는 표준 출력의 JSON 한 줄).

### 앱 부위 화면

손대는 곳은 `app/src/main/maker/partEdits.ts`, `app/src/main/maker/ipc.ts`(부위 고치기 저장 `saveFix` 부분만), `app/src/renderer/assets/maker/PartReview.tsx`, `progress/partReview.ts`, `progress/usePartEdit.ts`, `app/src/renderer/assets/maker/helpers.ts`(검사 줄 글)입니다. `progress/PartsReview.tsx`는 필요할 때만 고칩니다.

- **고침 기록 대조 (가장 중요):** 지금 `applyPartMoves`는 `split.py`가 쓴 staging `edits.json`과, `saveFix()`가 결정 기록(`decisions.json`)에 저장한 사용자 입력으로 `status.py prepare`가 다시 만든 live `edits.json`이 같은지 대조합니다(`partEdits.ts:128`). 도구가 칸을 더하면 둘이 달라져 「부위 작업 폴더에 새 파일이 생겼습니다」로 매번 실패합니다. `applyPartMoves`가 staging의 실제 적용 목록을 먼저 읽어 `saveFix`에 넘기고, 결정 기록, live `edits.json`, staging `edits.json`, `rig.json`의 `edits` 네 곳이 같아지게 합니다.
- 적용 결과에 「고른 칸 N칸, 함께 정리한 칸 M칸」을 보여 줍니다. 이미 있는 `MakerActionResult.notice`로 돌려주고 `usePartEdit.ts`가 그것을 보여 주면 공유 계약(`contracts/`)은 바꾸지 않아도 됩니다. `partEdits.ts`가 `status.py finish`에 넘기는 `review` 검사 글(「앱의 부위 고치기로 바로 적용: …」)에도 함께 정리한 칸 수를 넣습니다.
- 「앱에서 적용함」을 따로 표시하는 검사는 만들지 않습니다. 머리글(W30-2)은 `recompose`, `aseprite` 통과와 `crumbs` 실패만 봅니다.
- 부스러기 줄(예: 「몸통을 숨기면 드러나는 3칸」)을 누르면 「보낼 부위」를 그 줄의 숨김 부위로 미리 고릅니다. 가려진 부스러기 지우기 줄도 같은 부위를 고릅니다(`PartReview.tsx` 212, 489줄 근처).
- 고른 칸 표시가 614% 확대에서도 작은 흰 네모라 찾기 어렵습니다(`PartReview.tsx` 470–475줄, `fillOpacity={0.06}`). 칸 자체를 눈에 띄는 색으로 칠해 바로 보이게 합니다. 테두리, 줄무늬, 깜박임은 쓰지 않습니다(사용자 규칙: 상태는 글자나 칠로, 화면이 움직이지 않게).
- `usePartEdit.ts:158`의 「몸통로 3칸 옮겼습니다」처럼 틀린 조사를 받침에 맞춰 고칩니다. ㄹ 받침은 「로」입니다: 몸통으로, 머리로, 아래팔로, 발로. 받침 번호 `(code - 0xac00) % 28`이 0이나 8이면 「로」, 그 밖이면 「으로」.
- 부스러기 줄이 옆 패널 아래로 밀려 스크롤해야 보입니다. 스크롤 없이 보이는 곳으로 옮깁니다. 다른 요소의 자리가 고를 때마다 움직이지 않게 합니다.
- 아래 검사 줄의 부위 이름이 torso, head, arm_near_lo처럼 영어입니다. 이미 저장된 `checks.json`도 있으니 도구가 아니라 앱의 `helpers.ts`(`checkSummary`, `checkReason`, 354–387줄)에서 화면의 다른 곳과 같은 한국어 이름으로 바꿔 보여 줍니다.

## 확인

- `python3 -m py_compile tools/make/split_pkg/moves.py`, `cd app && npm run typecheck`.
- 적용 흐름 전체(대조 포함)는 실제 앱으로 리드가 봅니다. 여기서는 도구까지만 봅니다.
- 등불지기를 scratchpad(`/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/15f63499-9e85-444b-b3cc-29d4897d6aee/scratchpad/w30-1/`)에 복사해 06-parts를 시도 4 상태로 되돌린 사본을 만들고, 위 `decisions.json`의 첫 `arm_near_lo` 지우기(6칸)를 `split.py --move-cells`로 돌려 그 부위의 부스러기가 한 번에 0칸이 되는지 봅니다. 머리 옮기기(2칸)도 같은 방식으로 봅니다. 사본을 만드는 방법은 판단해서 정하세요.
- 시험(vitest, playwright, pytest)은 돌리거나 새로 쓰지 않습니다(사용자 지시).

## 하지 않을 것

`flex_review.py`의 부스러기 기준 자체는 바꾸지 않습니다(다른 단계와 기록이 같은 기준을 씁니다). 등불지기 원본, 원본 게임(ember-miner, ink-archive), `examples/`는 고치지 않습니다. W30-2가 맡은 `app/src/shared/maker/stages.ts`, `app/src/main/maker/agentTarget.ts`, `requests.ts`, `01-design.md`, `04-touch.md`와 리드가 맡은 `Progress.tsx`, `StageNotes.tsx`, `CandidateReview.tsx`, `AsepriteButton.tsx`, `AnimationPanel.tsx`, `NewAsset.tsx`, `TodoTab.tsx`는 건드리지 않습니다. push하지 않습니다.

## 보고

브랜치 `app/w30-1`(main에서)에 커밋하고 `agent-team send claude-b "<브랜치>, 커밋, 바꾼 파일, 사본으로 본 결과(부스러기 칸 수 전후), 남은 문제"`.
