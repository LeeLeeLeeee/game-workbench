틀린 곳 3, 빠진 것 4, 겹침 3, 줄일 것 3

기준: `docs/design/app-update/plan-wave27.md`(main `64c626a3`), 조사 셋(`w27-rejected-picks.md`, `w27-parts-split.md`, `w27-detail-focus.md`), 실제 코드(`app/src`, `tools/make`). 방침은 「완벽 말고 어느 정도까지만, UI/UX 개선 집중」입니다.

## 1. 틀린 곳

1. **27-3 D1 — `shown` ref가 결정 뒤에도 남아 새 확인 항목이 안 열림** (`plan-wave27.md:77`, `w27-detail-focus.md:28-38`, `app/src/renderer/todo/TodoTab.tsx:215-218, 257`)
   - 제안식 `items.find((i) => i.key === selected) ?? items.find((i) => i.key === shown.current) ?? newestReview(items)`는 제작 항목이 결정 뒤 `items`에서 빠지지 않고 `group: 'running'`이나 `'idle'`로 남는 점을 놓쳤습니다.
   - 마지막 확인 항목을 결정해 `decided()`(257줄)가 `selected`를 `null`로 돌리면 `shown.current`가 방금 결정한 항목을 계속 붙잡습니다. 그 뒤 다른 에셋의 새 확인 결과가 와도 `newestReview`로 넘어가지 않습니다. `decided`·`recordPublication`에서 `shown.current = null`로 비우거나, `shown.current` 폴백을 `item.group === 'review'`인 경우에만 써야 합니다.

2. **27-3 D4 — 공용 `mcpWarning`에 「Codex가 partrig 도구를…」 문구를 고정한 점** (`plan-wave27.md:89`, `app/src/main/agents/activity.ts:154-162, 280, 333`)
   - `mcpWarning(tool, output)`은 Claude Code(280줄)와 Codex(333줄)가 함께 쓰는 공용 함수입니다. 여기에 Codex와 partrig 이름을 박으면 다른 에이전트나 다른 MCP 도구 실패에도 틀린 안내가 뜹니다. Codex의 `partrig`일 때만 그 문구를 쓰거나 「`${tool}` 도구 사용 승인을 받지 못해 멈췄습니다.」처럼 일반화해야 합니다.

3. **27-1 R2·R3 — 실패한 01의 `pick` 뒤 실패 메타 정리 누락과 `agentTarget.ts` 일괄 실행 불일치** (`plan-wave27.md:31-35`, `tools/make/decisions.py:591-592`, `app/src/main/maker/agentTarget.ts:61-63`)
   - `decisions.py:591-592`는 `pick` 적용 시 `outputs`와 `state = "done"`만 바꿀 뿐 실패했던 01의 `message`·`cause`·`diagnosis`를 지우지 않습니다(조사 28줄에는 적혔으나 계획 R3 35줄에는 빠짐).
   - `agentTarget.ts:62`(`pendingContinuation`)는 `held.candidates.includes(choice)`를 검사하므로, 떨어진 후보를 고른 `pick`은 자동 실행이 꺼졌을 때 할 일의 「모두 실행」 후보에서 빠집니다. 개별 실행만 둘지 `pendingContinuation`도 맞출지 정해야 합니다.

## 2. 빠진 것

1. **27-1 R2 — `RejectedDesigns`의 「고름」 상태 표시와 `makerPick`·`job.ts` 계약 변경** (`plan-wave27.md:30-32`, `app/src/renderer/assets/maker/Progress.tsx:377, 1063`, `app/src/shared/maker/job.ts:85, 275-279`, `app/src/main/maker/ipc.ts:449`)
   - 01이 실패해 `candidates.length === 0`이면 `Progress.tsx:1063`은 `CandidateReview` 대신 `RejectedDesigns`를 그립니다. 현재 `RejectedDesigns`에는 `waiting` 상태(「고름」 배지·단추 비활성화) 처리가 없어, 고른 직후 01 화면에 돌아왔을 때 상태가 어긋납니다.
   - `makerPick`(`ipc.ts:449`)은 인자 4개뿐이고 `job.ts:85, 277`은 `needs_review`와 `candidates.includes(choice)`를 강제하므로 `shared/contracts/api.ts`·`preload/index.ts`·`shared/maker/files.ts`·`job.ts` 변경 범위를 명시해야 합니다.

2. **27-2 P4 — `usePartReview`의 `identity`에 `version` 누락과 첫 로딩 중 탭 바뀜** (`plan-wave27.md:64-66`, `app/src/renderer/assets/maker/PartReview.tsx:80-108`, `app/src/renderer/assets/maker/progress/PartsReview.tsx:53-65`)
   - `PartReview.tsx:81`의 `identity`에는 `version`(시도·종료 시각)이 빠져 있습니다. 늦게 온 이전 시도의 레이어 응답을 버리려면 `identity`에 `version`을 넣어야 합니다.
   - `usePartReview`가 첫 로딩 중(`data === null`)일 때 `PartsReview.tsx:58-65`는 검토 PNG 탭을 먼저 그렸다가 로딩이 끝나면 `부위 색`/`원래 색`/`겹쳐 보기` 탭으로 갈아탑니다. 66줄의 「첫 읽기 전에도 보기 줄과 무대 자리 고정」을 지키려면 로딩 중 상태를 따로 구분해야 합니다.

3. **27-3 D3 — `codexRunArgs`에서 `-c shell_environment_policy` 인자 위치** (`plan-wave27.md:85`, `app/src/main/agents/launch.ts:102, 105`)
   - `codexArgs`(102줄)는 `l.prompt`를 마지막에 둡니다. `codexRunArgs`(105줄)에 `-c shell_environment_policy.set.WB_AGENT_SCOPE=…`를 붙일 때 `...codexArgs(l, c).slice(1)` 뒤가 아니라 `--skip-git-repo-check` 바로 뒤(`l.prompt` 앞)에 넣어야 옵션으로 인식됩니다.

4. **27-1 R4 — `material_grid`의 85% 외 실패 원인(칸 크기·비율) 구분** (`plan-wave27.md:39`, `tools/make/pixel.py:637, 877-879`)
   - `pixel.py:637`은 칸 크기(`sx, sy >= 1`), 가로세로 비율(`SQUARE_TOL`), 일치율(`fit >= 0.85`)을 한 불리언으로 묶습니다. 비율이나 크기 문제로 실패한 그림에 「85% 이상이어야 합니다」가 뜨지 않도록 실패 원인을 나눠야 합니다(조사 29줄에는 있으나 계획 39줄에 빠짐).

## 3. 겹침

1. **`app/src/renderer/assets/maker/Progress.tsx`와 `CandidateReview.tsx` (27-1·27-2·27-3)**
   - 계획(20줄)이 짚은 대로 세 묶음이 모두 `Progress.tsx`를 고칩니다. 특히 **1040줄(`CandidateReview` 자리)**은 27-1(제외 후보·주의 기준 안내)과 27-3(「<에셋 이름> 디자인 후보」 한 줄)이 바로 맞닿습니다. 27-3의 제목 줄은 `Progress.tsx`에서 `CandidateReview`/`RejectedDesigns` 바깥으로 두고 `CandidateReview.tsx`는 27-1만 맡도록 경계를 나누는 편이 안전합니다.
2. **`app/tests/unit/maker-review-screens.test.ts` (27-1 vs 27-3 — 계획 20줄 누락)**
   - 27-1(48줄)과 27-3(95줄) 모두 케이스를 추가합니다.
3. **`tools/make/tests/test_status.py` (27-1 vs 27-2 — 계획 20줄 누락)**
   - 27-1(R3 새 `pick` 재확인, 48줄)과 27-2(P3 실패한 06 기록, 72줄) 모두 케이스를 추가합니다.

## 4. 줄일 것

1. **27-1 R2·R3 — `pick`의 시도·해시·입력 이중 재검증 축소** (`plan-wave27.md:31-35`)
   - 이미 `status.py load`가 `specSha256`과 입력 해시를 확인하고, 미처리 결정도 에셋당 1건으로 제한됩니다. 새 해시·시도 필드를 IPC와 `decisions.json`에 얹어 3단 대조하기보다, `pick`에 `fromRejected: true` + `choice` + `reason`만 두고 main과 Python이 「01이 `failed`/`needs_review`, 파일 존재 + 최신 미리보기 `ok && fits`, 뒤 단계 `pending`」만 확인하면 안전성은 유지하면서 변경 폭이 크게 줄어듭니다.
2. **27-2 P2 — `misassigned` 몸통 아래쪽 휴리스틱(10–45%, 양옆 2px) 축소 또는 보류** (`plan-wave27.md:56-57`)
   - P1이 몸통 침식을 직접 고치고 기존 `boneOnPart`가 이미 몸통 0%를 경고합니다. P3·P4로 실패 화면에서 부위 색 지도까지 바로 볼 수 있으므로, 등불지기 한 사례 수치에 맞춘 새 영역 측정 로직은 넘기거나 `boneOnPart` 경고 시 몸통 뼈 위 최다 점유 부위 이름 한 단어만 덧붙이는 선으로 줄이는 편이 방침에 맞습니다.
3. **27-1 R1 — 원본 시트 읽기 전용 표시는 자른 후보가 0장일 때만** (`plan-wave27.md:26`)
   - R1대로 시트를 자르고 미리보기를 돌리면 대부분 자른 후보 카드가 보입니다. 원본 시트 전용 보기까지 모든 01 화면에 붙이지 말고, 자른 후보(`candidates` + `rejected`)가 0장일 때만 현재 시트 PNG를 보여 주는 선에서 멈추면 화면과 코드가 단순해집니다.
