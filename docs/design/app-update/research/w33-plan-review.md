# Wave 33 계획 검증

대상: `docs/design/app-update/plan-w33.md`
대조 코드: `tools/make/pixel.py`, `app/src/shared/maker/stages.ts`, `app/src/shared/maker/job.ts`, `app/src/main/maker/agentTarget.ts`, `app/src/main/maker/usecases.ts`, `app/src/main/maker/ipc.ts`, `app/src/renderer/assets/maker/Progress.tsx`, `app/src/renderer/assets/maker/progress/CandidateReview.tsx`, `app/src/main/todoItems.ts`

---

## 1. W33-1: 잘게 그려진 견본을 요청 격자로 줄이는 방법 (48→32, 1.5배)

### 현재 계획안(칸 묶음 대표색 / `block_mode`)의 허점

1. **1.5배 비정수 분할의 불균일 묶음 + `lexsort` 어두운 색 편향**
   - `pixel.py:132-141`의 `block_index(48, 1.5, 0)`은 출력 32×32의 칸마다 **1×1, 1×2, 2×1, 2×2** 입력 칸을 2칸 주기로 번갈아 묶습니다.
   - 1×2·2×1(2칸)과 2×2(2:2 또는 1:1:1:1)에서는 동률이 자주 나는데, `pixel.py:153`의 `np.lexsort((u, -cnt, ub))`는 동률일 때 색 키가 가장 작은 색(**가장 어두운 색**)을 기계적으로 고릅니다.
   - 젖은 돌바닥처럼 **1px 어두운 돌 틈새·이끼선**과 **1px 밝은 물기 하이라이트**가 핵심인 재질에서는 틈새가 2칸 주기로 두꺼워지거나, 밝은 하이라이트가 어두운 돌과 1:1로 맞서다 지워집니다.
2. **`to_palette` 전에 축소하면 같은 색이 다른 5-bit 버킷으로 갈라짐**
   - 현재 순서가 `material_grid`(`pixel.py:890`) → `to_palette`(`pixel.py:917`)입니다.
   - `material_grid` 안의 `logical`은 아직 팔레트 전의 **미양자화 RGB 평균**이므로, 같은 돌 색이라도 칸마다 값이 살짝 다르면 `pixel.py:149`의 `(oc >> 3)` 버킷 경계에서 다른 색으로 갈라집니다. 2×2에서 다수여야 할 돌 색이 1:1:1:1 동률로 깨져 위 편향이 더 심해집니다.
3. **`N > requested` 전체 구간의 위상 어긋남과 진단값 덮어쓰기 위험**
   - 33~36칸처럼 32칸보다 조금만 큰 견본에 `block_mode`를 쓰면 16칸마다 2칸씩 뭉개지는 주기 왜곡이 생깁니다.
   - 축소 과정에서 새 `block_mode`의 `fit`이나 `blockSize`로 원본 읽은 격자의 `fitScore`·`blockSize`를 덮어쓰면 안 됩니다(`pixel.py:1191-1198` 미리보기와 `CandidateNote`가 실제 원본 블록 크기를 보여 줌). `blockSize`와 `fitScore`는 읽은 `N×N` 격자 값을 유지하고, `logicalSize: [requested, requested]`와 `drawnSize: [N, N]`으로 분리해야 합니다.
4. **(참고) 3×3 타일로 넓게 그려진 견본의 한계**
   - `wet_stone`처럼 2×2 타일 구도를 1.5배 촘촘히 그린 `48×48`에는 `32×32` 축소가 맞지만, 반대로 16px 타일을 지키고 3×3 타일을 그려 `48×48`이 된 견본은 줄이면 돌이 작아집니다. 01 미리보기와 02 사람 확인을 거치므로, 계획대로 안내 글에 읽은 크기와 줄인 크기를 같이 적는 선에서 충분합니다.

### 더 나은 방법

- **공통 원칙**: 축소는 **`to_palette(logical, colors)` 뒤**에 수행합니다. `material_grid`는 원본 `N×N` 격자만 읽고, `convert()`의 `to_palette` 직후(`pixel.py:917` 다음)에서 `N > requested`이면 축소한 뒤 `result["logical"]`와 `grid["logicalSize"]`·`grid["drawnSize"]`·`grid["notice"]`를 갱신합니다. 그래야 `02-pixel/recovered.png`도 32×32로 맞고 팔레트 버킷 분산이 사라집니다.
- **방법 A (추천 — `requested < N < requested * 2` 구간): 기존 `choose_lines` DP(`pixel.py:273-311`)**
  - 48→32는 48줄 중 16줄(33.3%)을 빼는 작업이라 `choose_lines`의 제약(연속 두 줄 삭제 금지, 최대 50% 미만) 안에 넉넉히 들어갑니다(`33~63` 전 구간 동작).
  - `line_costs(fig, None)`는 위아래·좌우와 같은 평평한 돌 안쪽 줄을 먼저 빼고, 1px 틈새·이끼·하이라이트(`lost`, `small` 비용이 높음)를 지킵니다. 비정수 비율의 2칸 주기 번짐과 동률 편향이 없습니다.
  - 주의: 캐릭터용 `shrink()`(`pixel.py:314`)는 `drop_specks`와 투명 여백 자르기를 하므로 쓰지 말고, 불투명 `fig`의 행과 열에 `choose_lines(line_costs(..., None), n - requested)`를 직접 적용합니다. `N >= requested * 2`(예: 64→32)일 때만 2단계 반복이나 아래 방법 B로 넘깁니다.
- **방법 B (대안 및 `N >= requested * 2` 겸용): 팔레트 뒤 ‘겹침 면적 가중 대표색’**
  - 출력 칸 `[j*s, (j+1)*s]`와 겹치는 입력 칸들의 **실제 겹침 면적**을 가중치로 더해 가장 큰 팔레트 색을 뽑습니다.
  - 48→32(`s = 1.5`)에서 모든 출력 칸이 대칭 가중치 **`1.0, 0.5, 0.5, 0.25`**를 받아 1×1/1×2/2×1/2×2 불균일 주기가 없어집니다. 동률(`0.5 + 0.5 == 1.0`)은 `lexsort` 대신 가중치가 가장 큰 주 칸(`1.0`)의 색을 우선해 어두운 색 편향을 없앱니다.
- **실행 제안**: W33-1 확인 단계(계획 27줄)에서 어차피 `wet_stone` 비교 그림을 만들므로, `to_palette` 뒤 **방법 A(`choose_lines`)와 방법 B(면적 가중 대표색)** 결과를 `wet_stone` 두 후보로 나란히 뽑아 보고 16×16 타일에서 돌 틈새와 물기 표현이 더 잘 읽히는 쪽을 고르는 편이 안전합니다.

---

## 2. W33-2: 멈춘 화면 안내 누락·함정과 세 곳 조건 통일

### 놓치면 버그가 되는 3가지

1. **`stages.ts:227-228` `failedStageUserTask`의 `checks: []` 함정과 「멈춤」 vs 「내 차례」 결정**
   - `failedStageUserTask`(`stages.ts:227-228`)는 `failures.length === 0`이면 바로 `null`을 돌려줍니다. 그런데 멈춘 `wet_stone`의 `01-design`은 `checks: []`입니다. 재질 다시 검사 분기를 228줄 아래에 넣으면 `wet_stone`에서 아예 타지 않습니다.
   - 더 중요한 부수효과: `failedStageUserTask`가 non-null을 돌려주면
     - `Progress.tsx:973`에서 머리글 상태 낱말(`word`)이 「멈춤」이 아니라 **「내 차례」**로 바뀌고,
     - `agentTarget.ts:178`에서 할 일 묶음도 「멈춤(`stopped`)」이 아니라 **「내 차례(`review`)」**로 옮겨집니다.
   - 계획 32–33줄은 머리글을 **「멈춤 · 지금 후보를 다시 검사하거나…」**, 할 일 줄을 **「디자인 실패 · 지금 후보를 다시 검사할 수 있습니다」**로 적었습니다.
   - **결정이 필요합니다**:
     - 계획 글대로 **「멈춤」을 유지**하려면 `failedStageUserTask`에 넣지 말고, `stageTask`(`stages.ts:267`)의 `failed` 분기에서 `failedStageUserTask(...) ?? ...` 다음으로 처리하고, `agentTarget.ts:179-182`의 `stopped(...)` 경로에서 처리해야 합니다.
     - 반대로 W30-2(부스러기·그림 판단 제외)처럼 앱에서 바로 풀 수 있으니 **「내 차례」로 올릴 의도**라면 `failedStageUserTask` 228줄 **위**에서 처리하고, 계획 문구의 「멈춤」을 「내 차례」에 맞게 고쳐야 합니다.

2. **Sync 101 수정 시 레이아웃이 밀리는 함정 (`Progress.tsx:385, 412, 446`)**
   - 후보를 고른 뒤에도 「후보 2장 통과. 계속할 후보를 고르세요.」가 남는 이유는, 선택 직후 `design.waiting = { kind: 'pick' }`만 생길 뿐 `design.attempt`와 `design.state === 'needs_review'`가 그대로여서 `recheckKey`(`Progress.tsx:385`)가 안 바뀌고 `savePick`(`Progress.tsx:446`)·`useEffect`(`Progress.tsx:618-634`)도 `designRecheck`를 지우지 않기 때문입니다.
   - **함정**: 여기서 단순히 후보를 고를 때 `setDesignRecheck(null)`을 호출하면, `Progress.tsx:412`의
     ```ts
     const materialReview = view.materialDesignFiles?.length
       && (showRecheck || (step.id === '01-design' && step.state === 'needs_review' && recheck))
     ```
     가 즉시 `null`이 됩니다. 그러면 `.mk-material-recheck` 줄 자체가 언마운트되고 `<MaterialCandidateReview>`가 `<CandidateReview>`로 갈아끼워지면서 **화면이 위로 밀립니다**(계획 36줄 위반).
   - **고칠 방법**: **자리 유지(`materialReview`)와 문구 표시를 분리**합니다.
     - `designRecheck`는 후보 선택 때 지우지 않고 유지(또는 `materialReview`가 `step.id === '01-design' && ['failed', 'needs_review'].includes(step.state)` 동안 유지)하되,
     - `<p id={reasonId + '-recheck'} className="caption mk-lines-2">`에 넣는 문자열만 `step.waiting !== null`이면 비웁니다. 그러면 미리 잡아 둔 2줄 높이는 그대로 유지되면서 문구만 사라지고, 후보 카드도 `<MaterialCandidateReview>` 안에서 단추 → `고름` 배지로 제자리 전환됩니다.
     - 추가로 다른 단계로 넘어가거나 `design.state`가 `'failed' | 'needs_review'`를 벗어나면 `materialReview`와 `recheck`가 자연히 끝나게 둡니다.

3. **머리글 파란 주 단추(`Progress.tsx:1091`)와의 어긋남**
   - 「멈춤」을 유지하면 `userFix === null`이므로 `Progress.tsx:1091`의 머리글 오른쪽 파란 주 단추(`variant="primary"`)가 여전히 **「디자인 다시 요청」**입니다. 반면 「현재 후보 다시 검사」는 본문 안의 보조 단추(`Progress.tsx:1129`)입니다.
   - 머리글 문구는 다시 검사를 먼저 가리키는데 바로 옆 파란 주 단추는 다시 요청이면 시선과 글이 어긋납니다. `canMaterialRecheck`일 때는 1091줄의 「디자인 다시 요청」을 보조 단추(`variant={... || canMaterialRecheck ? undefined : 'primary'}`)로 내리고, 필요하면 「현재 후보 다시 검사」 쪽을 강조하는 편이 일관됩니다.

### 바꿀 곳 중 빠진 것·불필요한 것

- **`shared/maker/job.ts:202` (`nextHint`)는 안 바꾸는 편이 낫습니다**
  - `MakeJob`은 `status.json`·`decisions.json`만 읽고 디스크의 `materialDesignFiles` 목록을 모릅니다. 게다가 `view.job.hint`는 실제 UI에서 `view.stale`일 때만 쓰입니다(`Progress.tsx:481`, `agentTarget.ts:120`, `CriteriaForm.tsx:116`). `stale` 상태에서는 다시 검사를 못 하므로(`!view.stale`) `job.ts:202`를 고칠 필요가 없고, 파일 존재 확인 없이 고치면 후보 PNG가 없을 때도 잘못된 안내를 낼 수 있습니다.
- **`agentTarget.ts:182`의 `stopped(...)` 앞 문구 길이**
  - 현재 `stopped(target, title, `${stage.label} 실패: ${reason}`, action, ...)`은 `todoItems.ts:22-23`의 `stoppedTask`를 거쳐 `디자인 실패: <긴 reason> · <action>`을 만듭니다. `wet_stone`처럼 `reason`이 길면 뒤의 `action`이 잘릴 수 있습니다.
  - 계획 33줄처럼 「디자인 실패 · 지금 후보를 다시 검사할 수 있습니다」를 짧게 보여 주려면, `canMaterialRecheck`일 때 앞 문구를 `${stage.label} 실패`로 줄이고 `action`에 `'지금 후보를 다시 검사할 수 있습니다'`를 넘겨야 합니다.
- **실패 화면의 단추 옆 한 줄 (`Progress.tsx:1129-1131`)**
  - 새 `<p>`를 추가하지 말고, 이미 2줄 높이가 잡혀 있는 `<p id={reasonId + '-recheck'}>`에
    - 다시 검사 전(`showRecheck && !recheck`): `'검사 기준이 바뀌었으면 새로 그리지 않고 지금 후보로 다시 검사할 수 있습니다'`
    - 다시 검사 중/후(`recheck && !step.waiting`): `recheck.message`
    - 후보 선택/결정 저장 뒤(`step.waiting !== null`): 빈 값(`undefined`)
    을 넣으면 화면이 밀리지 않고 안내·결과·지우기가 한 자리에서 매끄럽게 이어집니다.

### 세 곳(+ IPC 실행 가드)이 같은 조건을 쓰는 방법

`app/src/shared/maker/stages.ts`에 순수 판정 함수 하나를 둡니다.

```ts
export function canRecheckMaterialDesign(
  step: Pick<JobStep, 'id' | 'state' | 'waiting'> | null | undefined,
  kind: ReadyAssetKind,
  materialDesignFiles?: readonly string[],
): boolean {
  return kind === 'material'
    && step?.id === '01-design'
    && step.state === 'failed'
    && step.waiting === null
    && Boolean(materialDesignFiles?.length)
}
```

이 함수 하나를 아래 네 곳이 그대로 공유합니다.

1. **머리글 (`stages.ts` `stageTask` + `Progress.tsx:479-481`)**: `StageTaskOptions`에 `canRecheckMaterial?: boolean`을 추가하고, `Progress.tsx`가 `canRecheckMaterialDesign(active.step, job.kind, view.materialDesignFiles)`를 넘깁니다(`fileProblem`·`broken`·`stale`은 `Progress.tsx:481`에서 이미 먼저 걸러짐).
2. **할 일 줄 (`main/maker/agentTarget.ts:174-183`)**: `agentTarget.ts`는 이미 `view.job.kind`와 `view.materialDesignFiles`를 갖고 있고 119–120줄에서 `fileProblem`·`broken`·`stale`을 먼저 걸렀으므로, 같은 `canRecheckMaterialDesign(stage.step, view.job.kind, view.materialDesignFiles)`를 호출합니다.
3. **실패 화면·단추 (`Progress.tsx:388-389`)**: `showRecheck`가 `canRecheckMaterialDesign(step, job.kind, view.materialDesignFiles)`를 쓰고, `canRecheck`는 여기에 화면 런타임 잠금(`!rechecking && !frozen && !view.stale && !waiting && run?.state !== 'running'`)만 덧붙입니다. (`step.waiting === null`이 들어가므로 이미 다시 요청을 저장한 뒤에는 머리글·할 일·단추가 모두 같이 꺼집니다.)
4. **실행 가드 (`main/maker/ipc.ts:276-277`)**: `makerRecheckMaterialDesign`도 같은 `canRecheckMaterialDesign(design, view.job.kind, view.materialDesignFiles)`를 쓰면 안내와 실제 허용 조건이 어긋나지 않습니다.
