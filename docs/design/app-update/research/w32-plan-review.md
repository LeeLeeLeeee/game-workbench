# Wave 32 계획 검증 (agy)

검토 대상: `docs/design/app-update/plan-w32.md`  
근거 코드: `tools/animate/clip_pkg/{gait,cli}.py`, `tools/animate/RUNBOOK.md`, `tools/animate/fixtures/spider-skeleton.json`, `tools/make/rig2d.py`, `tools/make/pixel.py`, `tools/make/decisions.py`, `tools/make/status.py`, `tools/make/steps/01-design.md`, `app/src/main/maker/usecases.ts`, `lantern-keeper/art/make/wet_stone/{status,spec}.json`.

요청하신 세 가지 관점으로 정리합니다.

---

## 1. W32-1 걸음 도구 · 몸 낮춤 계산과 상한, 놓친 경우

### 1-1. 사슬별로 따로 `d`를 구하면 안 되고, `dy - d < inner` 경계에서 닿는 폭이 반 토막 나는 함정
- **문제**:
  - `gait.py:10-23`의 `stride_shift`는 `dy = ground - hip[1]`일 때:
    - `dy >= inner`이면 `near = 0`이라 닿는 바닥 구간이 `[hip_x - far, hip_x + far]`(폭 `2 * far`)로 이어집니다.
    - 그런데 몸을 낮춰 **`dy - d < inner`가 되는 순간** `near = sqrt(inner^2 - (dy - d)^2) > 0`이 되면서 구간이 엉덩이 좌우 두 띠(`[hip_x - far, hip_x - near]`, `[hip_x + near, hip_x + far]`)로 갈라져 **폭이 `far - near`로 급감**합니다.
  - 따라서 `d`가 커질수록 닿는 폭이 늘 커지지 않습니다. 사슬마다 최소 `d`를 따로 구해 최댓값을 취하면, 사슬 A(거의 곧은 다리)를 위해 고른 `d`가 사슬 B(이미 굽었거나 `|l1 - l2|`가 큰 다리)를 `dy - d < inner` 안으로 밀어 넣어 오히려 깨뜨릴 수 있습니다.
  - 또 `stride_shift`는 **"이미 들어감"과 "아예 못 들어감(`first > last`)" 둘 다 `0`을 반환**하므로, `stride_shift == 0`으로는 통과 여부를 판정할 수 없습니다.
- **고칠 것**:
  - 사슬 하나가 낮춤 `d`에서 디딤 보폭을 담을 수 있는지 별도 함수(`stride_band(hip_y + d, ...)`에서 `reach > abs(dy)` 및 `ceil(lo + length - 1e-9) <= floor(hi + 1e-9)`)로 분리합니다.
  - `d = 0, 1, ..., max_d`를 차례로 시험하며 **`all(fits(c, d) for c in chains)`를 만족하는 가장 작은 정수 `d`** 를 고릅니다.

### 1-2. 상한을 「가장 짧은 다리 길이의 1/4」로만 잡으면 네 발·거미(`custom`)·이미 굽은 다리·몸통이 바닥을 뚫음
- **문제**:
  1. **이미 굽은 다리·거미(`custom`)**: 다리 길이 `l1 + l2`는 길어도 다리가 옆으로 뻗어 `hip_y`가 바닥(`ground_y`)에 이미 가까우면(`spider-skeleton.json`은 `root y=44`, `ground_y=78`, `abdomen radius=11` 등), `min(l1 + l2) / 4`만큼 낮출 때 엉덩이나 배·몸통이 바닥 아래로 내려갑니다.
  2. **네 발(`quadruped`)**: 앞다리(`fl_*`)와 뒷다리(`hl_*`)의 엉덩이 높이·길이·`|l1 - l2|`가 다릅니다. 뿌리 뼈(뒷엉덩이)를 `d`만큼 낮추면 앞다리 엉덩이·가슴·배도 함께 `d`만큼 내려갑니다.
  3. **`gait_settle`은 다리 부위만 올림**: `gait.py:128,137-144`의 `gait_settle`은 `chain_bones`(다리 부위)가 `ground_y` 밑으로 내려간 것만 `target[1] -= below`로 올립니다. 몸통·배·망토 자락·등불처럼 **다리가 아닌 부위**가 `move: {root: [0, d]}` 때문에 `ground_y` 아래로 내려가도 `gait_settle`이 잡지 못해 뒤의 `rigplan` 바닥 검사에서 떨어집니다.
  4. **든 프레임(`lift`)의 `inner` 충돌**: 몸을 `d` 낮추면 든 발 꼭대기에서 `dy_lift = (end_y - lift) - (hip_y + d)`가 줄어들어, `|l1 - l2|`가 큰 다리는 든 프레임에서 `norm < inner`(`gait.py:105`)에 걸려 `pulled`가 늘 수 있습니다.
  5. **뿌리 뼈 이름과 `d == 0` 처리**: `rig["bones"]`에서 `b["parent"] is None`인 뼈 이름을 찾아 써야 합니다(`"root"` 하드코딩 금지). `d == 0`일 때는 각 포즈에 불필요한 `"move": {root: [0, 0]}`를 넣지 않는 편이 기존 `poses.json`·거미·네 발과 호환됩니다.
- **고칠 것**:
  - `max_d`를 `min(floor(min_leg_length / 4), floor(min_dy) - 1, non_leg_floor_clearance)`로 제한합니다.
    - `min_dy = min(end[1] - hip[1])` (엉덩이가 발 높이 아래로 못 내려가게).
    - `non_leg_floor_clearance`: 등록 자세(`rig`의 `parts`)에서 다리 사슬에 속하지 않는 부위(몸통·배·머리·망토 등)의 가장 낮은 불투명 행 `max_y`와 `rig["ground_y"]` 사이 여유(`max(0, rig["ground_y"] - max_y)`). 이 값이 `0`이면 몸통이 이미 바닥에 닿아 있으므로 억지로 바닥 밑으로 내리지 않습니다.
  - 상한까지 낮춰도 안 될 때 권하는 `--travel` 상한은 `d in 0..max_d` 중 모든 사슬의 최대 허용 폭(`min_c max_length(c, d)`)이 가장 큰 `d`에서 구한 `max_length / (planted - 1)`로 계산합니다(`cli.py:44`의 `--travel`은 `float`이므로 소수 1자리 내림 예: `1.5`, 다만 너무 작으면 프레임 수/묶음 조정 안내).
  - `cli.py:121-122`는 `gait()`가 반환한 딕셔너리를 그대로 출력하므로, `cli.py`는 새 옵션을 넣지 않는 한 건드릴 필요가 없습니다.

---

## 2. W32-2 재질 격자 · 「85% 이상인 가장 거친 격자」 규칙의 허점

### 2-1. `fit >= 0.85`만 보면 너무 거친 격자(`16×16`)와 너무 잘게 나눈 격자(`256×256` 등) 둘 다 거짓 통과함
- **문제**:
  1. **너무 거친 쪽 거짓 통과 (`N = tileSize` 또는 `N_true / 2`)**:
     - 계획의 예(`wet_stone`)에서 96은 48의 배수라 0.978이 나오므로 거친 쪽을 고르려 했지만, **반대 방향**도 생깁니다. 돌이나 모래·안개처럼 같은 색 덩어리가 2–3칸씩 뭉쳐 있는 48×48 견본에서는 `N = 24`(48의 절반)나 `N = 16`(48의 1/3)에서도 `fit`이 `0.85`를 넘길 수 있습니다. 이때 「85% 넘는 가장 거친 격자」를 무조건 고르면 **진짜 48×48 픽셀 그림(0.972)을 버리고 24×24(0.86)나 16×16으로 뭉개 버립니다**.
  2. **너무 잘게 나눈 쪽 거짓 통과 (비픽셀·흐릿한 그림) + `material_pixels` 성능 폭발**:
     - `block_mode`는 `FIT_TOL = 16` 이내를 일치로 셉니다(`pixel.py:60,164`). 픽셀 칸이 없는 부드러운 그림·안티앨리어싱 그림도 `N`을 키워 블록 크기가 2–4px로 줄면 블록 안 색 변화가 16 이내에 들어 **무조건 `fit >= 0.85`를 통과**합니다.
     - 게다가 큰 `N`(예: `N = 256`)이 통과하면 `material_pixels`(`pixel.py:608-615`)가 `(N - size + 1)^2`(= 58,081개) 창마다 `contrast()`와 `seam_scores()`를 돌아 **수십 초 지연**이 나고, 전체 견본의 1/256 조각만 잘라 내 스케일이 완전히 망가집니다.
  3. **`offset = (0, 0)` 고정**: `material_grid:636`은 `ox = 0, oy = 0`만 봅니다. `image_gen`이 가장자리에 몇 px 여백을 두거나 격자 위상이 반 칸 어긋난 견본을 주면, 진짜 `N`에서 `fit`이 0.70대로 떨어지고 엉뚱한 `2N`이 통과할 수 있습니다.
  4. **읽은 격자 안내가 `.preview.json`과 `02-pixel` 검사에서 누락될 수 있음**:
     - `pixel.py:1154-1166`의 `preview()`는 성공 시 `report["block"]`만 넣고 `logicalSize`나 격자 안내 문구를 쓰지 않으며, `convert()`도 성공 시 `checks`에 `grid` 항목을 넣지 않습니다(`pixel.py:882-884`는 실패 때만 추가). 그래서 *"읽은 격자를 결과와 안내 글에 남깁니다"*가 `grid.json`에만 묻히고 화면·미리 보기에 안 보일 수 있습니다.
- **고칠 것**:
  1. **탐색 범위 상한**: `size * 2`가 `fit >= 0.85`이면 그대로 씁니다(기존과 동일). 못 미칠 때만 `N`을 `size <= N <= min(size * 4, int(min(w, h) // 4))`(블록 크기 최소 4px, 16px 타일이면 최대 64×64칸) 범위로 제한합니다.
  2. **격자 대비(`gridContrast`) 검사 추가**: `detect_grid`(`pixel.py:172-177`)처럼 각 후보 `N`에서 `(ox, oy)`(또는 `0, 0`)의 `fit`과 반 칸 밀린 `(ox + sx/2, oy + sy/2)`의 `half` 차이 **`contrast = fit - half`** 를 함께 봅니다.
     - 비픽셀·흐릿한 그림이나 평평한 그라데이션은 `contrast`가 0에 가까워 거를 수 있습니다(단 단색에 가까운 예외는 `fit >= 0.95` 등 보완).
     - `fit >= 0.85`이고 `contrast`가 충분한 후보들 가운데, 최고 `fit`과 비슷한 후보(`fit >= best_fit - 0.03`, 즉 48의 `0.972`와 96의 `0.978` 같은 배수 관계) 중 **가장 거친 `N`** 을 고릅니다. 이 규칙이면 48(`0.972`) vs 96(`0.978`)에서는 48이 이기고, 24(`0.86`) vs 48(`0.972`)에서는 24가 48을 덮어쓰지 못합니다.
  3. **안내 노출**: `convert()`에서 요청한 `size * 2`와 다른 `N`으로 읽었을 때 `checks`에 `{"id": "grid", "ok": True, "detail": "견본이 48×48칸으로 그려져 그 격자로 읽었습니다"}`를 남기고, `preview()` 결과에도 `logicalSize`(또는 안내 문구)를 포함해 사용자·에이전트가 바로 볼 수 있게 합니다.

---

## 3. 멈춘 `wet_stone`(01 `failed`, 후보 2장)을 새 그림 없이 이어 갈 가장 짧은 길

### 3-1. `decisions.py:480-510`(`fromRejected`)을 재질로 넓히는 길은 우회로가 길고 의미도 안 맞음
- **문제**:
  - `wet_stone/status.json`은 `kind: "material"`, `01-design`이 `state: "failed"`, `attempt: 4`, `candidates: []`, `checks: []`입니다.
  - `decisions.py:480-510`의 `rejected_pick_allowed`와 `usecases.ts:977-1022`의 `visualPickReason`은 **캐릭터의 `visualExclusion`(그림 판단 제외)을 사람이 감수하고 고르는 경로**입니다. 이를 `wet_stone`에 맞추려면 ① `decisions.py`, `usecases.ts`, `job.ts`, `files.ts`, `CandidateReview.tsx`, `Progress.tsx` 6개 이상 파일을 고쳐야 하고, ② 그래도 폴더 안 `design-v1.preview.json`·`design-v2.preview.json`이 여전히 옛 `ok: false` 상태라 **어차피 `pixel.py --preview`를 다시 돌려야** 합니다.

### 3-2. 가장 짧은 길: `01-design`의 기존 후보만 다시 검사해 `needs_review`로 올리기
- **핵심 사실 (`status.py:373-419`)**:
  - `status.py finish`는 `01-design`이 `failed` 상태여도 **같은 시도(시도 4)에서 그대로 `needs_review` + `--candidate` 두 장으로 갱신**하는 것을 이미 허용합니다(`spec.kind == "material"`이면 `human-check.json`·`agy` 검사도 안 걸림).
  - 아래 3줄(또는 이를 묶은 `pixel.py <dir> --recheck-design` 하나)만 돌리면, `decisions.py`·`job.ts`·`CandidateReview.tsx`를 **한 줄도 고치지 않고** `wet_stone`이 앱의 「할 일 → 내 차례」에 정상 후보 2장으로 바로 올라옵니다.
    1. `01-design/design-v1.png`, `design-v2.png`에 새 `pixel.py --preview` 실행(`.preview.json` 갱신)
    2. 통과(`ok && fits`)한 후보가 1장 이상이면 `status.finish(d, "01-design", "needs_review", candidates=passed)` 기록(`cause`·`message` 제거)
    3. 앱에서 사용자가 평소대로 후보 1/2 중 하나를 고름 → `02-pixel`이 48×48 격자에서 16×16 타일을 뽑아 바로 진행.
- **실행 주체에 따른 두 가지 선택지 (리드 판단용)**:
  - **선택 A (앱 변경 0줄, 가장 짧음 — 단발 복구)**: `pixel.py <dir> --recheck-design`(또는 `pixel.py --preview` + `status.py finish`)만 추가해 도구 한 번 실행으로 `wet_stone`을 `needs_review`로 올린 뒤, 앱에서 사용자가 후보를 골라 02로 이어 갑니다.
  - **선택 B (앱 단추 1개 — 사용자가 터미널 없이 앱에서 직접 재검사)**: 계획 38줄(*"사용자가 새 그림을 받지 않고 둘 중 하나를 고를 수 있는 … 앱 화면을 새로 만들어야 한다면 리드에게 먼저 보고"*)과 45줄(*"사용자처럼 이어 가서"*)을 엄격히 지킨다면, 새 화면을 만들 필요 없이 기존 `01-design` 실패 화면(`Progress.tsx`의 `RejectedDesigns` 위/아래)에 **「현재 후보 다시 검사」 단추 하나**만 두고 위 `--recheck-design`을 부르게 하면 됩니다. `decisions.json`·`decisions.py`·`CandidateReview.tsx` 변경 없이 끝납니다.
  - **보완**: `01-design.md:12,65`는 재질 요청 프롬프트(2×2 요청)는 유지하되, 미리 보기가 다른 정사각 격자도 읽는다는 한 줄만 필요 시 덧붙입니다.
