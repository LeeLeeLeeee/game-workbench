# W32-1 코드 리뷰 (agy)

대상: `../game-workbench-w32-1` 브랜치 `app/w32-1` `9d0d292f` (바탕 `0402c437`)  
지시서: `docs/design/app-update/brief-w32-1.md`  
바뀐 파일: `tools/animate/clip_pkg/gait.py`, `tools/animate/RUNBOOK.md`

---

## 합치기 전 고칠 것

### 1. `body_bottom`이 네 발 캐릭터의 뒷발(`hl_*_foot`)을 몸통 부위로 세어 `max_drop`이 항상 0이 됨
- **위치**: `tools/animate/clip_pkg/gait.py:41-49`, `86`, `108-112`
- **원인**:
  - `gait.py:86`의 `held`는 `bones[1]`의 **직계 자식**(`b["parent"] == rig["ik"][c]["bones"][1]`)만 모읍니다.
  - 그런데 네 발 템플릿(`app/src/shared/maker/templates.ts:138-144`, `projection.ts:143-154`)의 뒷다리는 `hl_*_thigh → hl_*_shin → hl_*_meta → hl_*_foot` 구조이고, IK 사슬은 첫 두 뼈(`[hl_*_thigh, hl_*_shin]`)입니다.
  - 따라서 `held`에는 `hl_*_meta`만 들어가고, 손자 뼈인 `hl_far_foot`·`hl_near_foot`은 `chain_bones`(`leg_bones`)에서 빠집니다.
  - 그 결과 `body_bottom()`(`gait.py:44`)이 바닥(`ground_y`)에 닿아 있는 뒷발 두 개를 몸통 부위로 취급해 `bottom == rig["ground_y"]`가 되고, `max_drop = max(0, ground_y - bottom) = 0`으로 막혀 **모든 네 발 캐릭터(및 3마디 이상 커스텀 다리)에서 몸 낮춤이 동작하지 않습니다.**
- **고칠 것**:
  - `body_bottom`에 넘기는 `leg_bones`를 `bones[1]`의 직계 자식까지만이 아니라, 각 걷는 사슬의 `bones[0]` 아래에 매달린 **모든 자손 뼈**로 모읍니다(부모 맵을 따라 걷는 짧은 루프). `held`(`world: {b: 0}`)나 `gait_settle`의 기존 범위는 건드리지 않아도 됩니다.

---

## 확인한 항목 (이상 없음)

- **몸 낮춤 판정 (`stride_band`, `shift_in_band`, `drop` 루프, `gait.py:10-33, 115-127`)**: `None`(못 들어감)과 `0`(이미 들어감)을 분리했고, `drop = 0..max_drop`에서 모든 사슬이 동시에 들어가는 가장 작은 정수 `drop`을 고르므로 `dy - d < inner` 경계에서 다른 사슬이 깨지는 문제를 피합니다.
- **`warning` 때 원래 `shifts` 복원 (`gait.py:120-132`)**: `drop == 0`의 `original_shifts`를 보존했다가 `for ... else:`에서 `lowered = 0`과 함께 복원하므로 기존 `stride_shift` 결과로 안전하게 돌아갑니다. `best_length` 기반 `--travel` 상한 계산과 `limit <= 0` 분기도 맞습니다.
- **뿌리 `move`의 `rigplan`·`rigbuild` 호환**: `rig_partrig.py:108-109`(`rigbuild`)와 `motion_check.py:266-269`(`rigplan`) 모두 포즈의 `'move'`를 `rig2d.sample` → `rig2d.solve`로 전달하며, `rig2d.py:148-154`가 `parent is None`인 뿌리 뼈 이동을 모든 자손 뼈에 상속합니다.
- **`d = 0`일 때 기존 거미·네 발 결과 보존**: `lowered == 0`이면 `root_move`가 비어 포즈에 `"move"` 키를 추가하지 않고 `warning` 키도 생략하므로 `poses.json`이 기존과 같습니다.
- **`RUNBOOK.md:136`**: `lowered`, `warning`, 「걸음에 맞는 몸 오르내림은 낮춘 높이에서 더하고」 설명이 `gait.py` 출력과 일치합니다.

---

## 넘길 것

- **등불지기 6번 컷이 바닥 보정(`gait_settle`) 뒤 1px 뜨는 현상**: W32-1에서 생긴 회귀가 아니라 기존 `gait_settle`과 `rig_partrig` 변형 각도 반올림(`tol = 2.5°`)의 상호작용입니다(`target[1]`을 1px 올릴 때 각도 변형이 바뀌어 발 바닥이 2px 올라갈 수 있고, `gait_settle`은 바닥 아래만 올립니다). `rig_partrig`/`gait_settle`은 이번 범위 밖이며, 에이전트가 `rigplan` 확인에서 보정하면 됩니다.
- **포즈 간 `root_move` 딕셔너리 참조 공유 (`gait.py:170`)**: 현재는 직후 JSON으로 저장만 해 문제가 없지만, 추후 인메모리 수정이 붙을 때를 대비해 `{k: list(v) for k, v in root_move.items()}`로 복사해 두어도 됩니다(지금은 안 고쳐도 무방).
- **몸 낮춤 뒤 든 발(`lift`)의 `inner` 충돌 가능성**: `dy - lift - d`가 줄어 `|l1 - l2|`가 큰 다리의 든 프레임에서 `pulled`가 늘 수 있으나, 지시서 기준상 디딘 프레임 미끄러짐 방지가 목적이므로 넘깁니다.
