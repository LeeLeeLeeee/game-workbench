# Wave 19-3b 최종 리뷰

- 대상: `app/w19-3b` 0a4de839 (`git diff 673e093e...app/w19-3b`, 커밋 하나)
- 기준: `notes/W19-3-design.md`의 19-3b 줄과 파일 목록, 3·4·5절, 데이터 형식, 리드 결정, agy 검증 반영, B0 뒤 리드 결정 4, `notes/W19-3b.md`
- 리뷰어: claude-a, 2026-12-03
- 결과: 꼭 고칠 것 0건, 고치면 좋은 것 2건. 시험은 직접 돌리지 않았고, 아래에서 시험을 말할 때는 시험 코드를 읽은 것입니다. 줄 번호는 모두 브랜치 기준입니다.

## 꼭 고칠 것

없습니다.

## 고치면 좋은 것

### 1. 캐릭터를 열면 무기 목록을 읽은 뒤 무대 크기가 한 번 바뀜

`app/src/renderer/assets/equipment/EquipmentPanel.tsx:51`

`pad`는 무기 목록(`items`)을 읽기 전에는 무기가 없을 때의 값인 16이고, 읽은 뒤에는 가장 큰 무기 크기가 됩니다. 등록된 무기 중 가장 큰 것이 32px이면, 「장비」 탭이 있는 캐릭터를 열 때마다 무대와 실제 크기 칸이 16px 여백으로 그려졌다가 곧바로 32px 여백으로 커집니다. `scaleOptions`도 이 값으로 배율을 다시 고르므로 배율이 바뀔 수도 있습니다.

고르기, 프레임 넘기기, 손 위치 고치기에서는 크기가 그대로입니다. E2E(`equipment.spec.ts`)도 무기 목록을 다 읽은 뒤부터 무대 상자를 재므로 이 한 번의 변화는 잡지 않습니다. 목록을 읽는 동안 무대를 그리지 않거나, 캐릭터 화면이 처음 받는 자료(`getCharacter`의 결과)에 가장 큰 무기 크기를 함께 실어 처음부터 같은 값을 쓰면 됩니다.

### 2. 기준 그림에 손 정보가 없으면 `hold`가 손 정보를 쓰지 않고 아무 말도 하지 않음

`tools/animate/clip_pkg/hold.py:113-121`

`hold`는 기준 그림의 손(`hand-reference.json`이나 등록된 `기준그림.hand`)이 없고 `move` 프레임도 없으면 `hand.json`을 만들지 않습니다. 부위가 없는 캐릭터에서 사용자가 아직 장비 칸에서 기준 그림의 손을 찍지 않았다면 늘 이렇게 됩니다. 그런데 RUNBOOK의 새 단락은 "`rigbuild`와 `hold`가 프레임별 손 정보를 `hand.json`에 씁니다"라고만 적습니다. 에이전트는 검토(`review`)에서야 "손 정보가 없거나…"를 보고 초안 판정을 받습니다. `hold`의 출력에 "기준 그림에 손 정보가 없어 hand.json을 쓰지 않았습니다. clip.py hand --set으로 찍으세요." 한 줄을 넣거나, RUNBOOK에 이 경우를 적으면 됩니다.

## 확인했지만 문제없던 것

- 손 점 계산, `rig`(`hand.py:51-71`)
  - `at`은 `rig2d.ik_ends(rig, W)["arm_near"]`를 반올림한 값입니다. 아래팔은 `rig["ik"]["arm_near"]["bones"][1]`에서 읽습니다.
  - 무기 각도는 `held`(−30)에 아래팔의 `W[lower][0]`을 더합니다. `W[lower][0]`은 `rig2d.solve`가 돌려주는 아래팔의 회전량으로, 기본 자세에서 0이고 화면에서 반시계 방향이 양수입니다. `POSE_ANGLES`와 `hand-check.png`의 막대도 같은 방향이라 부호가 맞습니다.
  - 가장 가까운 자세는 원형 거리 `abs(((a - b + 180) % 360) - 180)`로 고릅니다. 시험의 `world: 410`이 `swing_a`(20°)로 가는 경우가 360°를 넘는 각도를 다룹니다.
  - `layer`는 그 프레임의 `order`(키는 슬롯 이름)와 슬롯 순서로 아래팔 슬롯이 몸통 슬롯보다 먼저 그려지면 `back`, 아니면 `front`로 정합니다.
  - 시험(`test_hand.py`)이 리그 자세 셋에서 `at`이 `ik_ends` 값과 같은지 확인합니다.
- 계획의 `hand`가 자동값을 이김: `poses[].hand`의 `{pose, layer}`가 자동값 대신 들어가고, `null`이면 무기를 숨깁니다. 형식이 틀리면 거절합니다. 시험의 세 번째 자세가 자동값과 다른 `raised`, `back`을 덮어쓰는 경우입니다. 부분 수정에서는 `pose_keys`에 `hand`가 들어가(`rig_ops.py:127`), 에이전트가 고르지 않은 프레임의 `hand`를 바꾸면 범위 검사에 걸립니다.
- `hold`(`hold.py`, `hand.py:74-81`)
  - `move` 프레임은 `rig`와 같이 풀고, `rows` 프레임은 기준 손에 줄 묶음의 `dy`를 더합니다. 빈 프레임(`{}`)은 기준 손 그대로입니다.
  - `row_hand`는 묶음을 차례로 적용하면서 바뀐 `y`로 다음 묶음을 봅니다. 그림 쪽 `move_rows`도 앞 묶음이 옮긴 그림 위에 다음 묶음을 적용하므로 둘이 같습니다. 시험이 `rows` 두 경우를 확인합니다.
  - 요청 때 찍어 둔 `hand-reference.png`와 `hand-reference.json`이 있으면 둘을 함께 써서, 그림과 손이 같은 판의 기준 그림에서 나옵니다.
- `hand-check.png`(`hand.py:123-176`): 프레임마다 십자와 고른 무기(무기가 없으면 자세 각도의 막대)를 겹치고, `back`은 프레임 뒤, `front`는 앞에 그립니다. `--set`은 요청 범위 밖 프레임을 거절합니다.
- 검토와 등록
  - `review.py`는 `hand: true`일 때 `hand.json`이 없거나 틀리면 초안으로 바꾸고, 맞으면 `result.json`에 `handSha256`을 남깁니다(리드 결정 8: 등록은 막지 않음). 부분 수정이면 바뀐 손 프레임이 고른 범위 안인지 봅니다.
  - `installAnimation`(`animation.ts:1311-1315`)은 `reviewedHand`로 `hand.json` 바이트의 해시가 `handSha256`과 같고 형식이 맞을 때만 동작 항목에 `hand`를 씁니다. 단위 시험이 검토한 바이트, 바뀐 바이트, 없는 파일 세 경우를 확인합니다.
  - 부분 수정은 `hand.json`을 이어받고, 기준 사본(`saveBaseline`)에도 넣습니다.
- 요청의 `hand`: `swapWeapon` 캐릭터의 새 요청은 기본으로 켜지고, 「이 동작은 무기를 들지 않음」으로 끕니다. 다시 요청은 부모 값을 이어받습니다. IPC로 들어온 `hand`가 boolean이 아니면 요청을 거절합니다.
- `saveHand`(`hand.ts:14-44`): 등록 잠금 안에서 `motions.<동작>.hand`만 바꾸고, 다른 필드는 그대로 둡니다. 저장할 때 `source`는 `marked`입니다. 중단된 등록이 있으면 거절합니다.
- 장비 칸
  - 「장비」 탭은 `swapWeapon` 캐릭터나 손 정보가 있는 동작이 있는 캐릭터에만 보이고, 노멀맵이 없는 게임에서도 탭 줄이 그려집니다(agy 검증 반영의 요구대로).
  - 무기 목록은 `poseSet`이 있고 자세 시트 크기가 `size × 4` × `size`인 등록 아이템만 받습니다. 고른 무기는 `.workbench/equipment.json`에 씁니다.
  - `FrameCanvas`는 `back` 무기를 프레임 전에, `front` 무기를 뒤에 그리고, 위치는 `at − grip`입니다. 실제 크기 칸과 빛 위치(`LightOverlay`)도 같은 `pad`를 씁니다.
  - E2E가 무기 고르기, 프레임 넘기기, 손 위치와 자세 고치기, 무기 빼기 전후에 무대와 두 캔버스의 상자가 같은지 봅니다.
- `held.gd`(앱 계산과 비교)
  - 위치는 앱과 같은 `at − grip`입니다. 뒤집기는 앱의 장비 칸에 없고 Godot에만 있으며, `frameWidth − size − (at − grip)`으로 설계의 `frameWidth − size − at.x + grip.x`와 같습니다.
  - 무기는 따라갈 스프라이트의 자식이라 `position`과 `scale`은 저절로 따라갑니다. `offset`과 `centered`는 `get_rect()`(Sprite2D)와 같은 식(AnimatedSprite2D)으로 왼쪽 위를 구합니다.
  - 손 정보가 `null`인 프레임, `hand`가 없는 동작, `poseSet`이 없는 아이템이면 무기를 숨깁니다. `poseSet`이 없으면 경고를 아이템마다 한 번 냅니다. `layer: back`이면 `show_behind_parent`입니다.
  - Godot 시험이 너비 8과 9, Sprite2D와 AnimatedSprite2D, 뒤집기, `null` 프레임, 무기 바꾸기와 빼기를 모두 지납니다.
  - 홀수 너비를 가운데 맞춤하면 왼쪽 위가 반 칸(0.5)에 놓이고, `held.gd`는 무기 위치를 반올림합니다(`floor(v + 0.5)`). 시험은 이 계산값만 비교하고, Godot이 스프라이트를 실제로 그린 칸과는 비교하지 않습니다. 저도 그린 결과를 확인하지 않았으므로, 홀수 너비의 반 칸 맞춤은 확인하지 못한 한계로 남깁니다.
- 애드온: `playAddonVersions.json`에 더한 해시가 브랜치의 `held.gd`, `README.md`의 SHA-256과 같습니다. RUNBOOK에 B0 결정 4(자동 자세는 시작값, `hand-check.png`를 보고 `poses[].hand`로 고침)가 들어갔습니다.
- 공통: 추가된 TS 줄에 `any`와 중첩 if는 없습니다.
