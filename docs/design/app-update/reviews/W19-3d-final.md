# Wave 19-3d 최종 리뷰

- 대상: `app/w19-3d` a94ddfcc (`git diff afdf7acc...app/w19-3d`, 19-3b afdf7acc 위의 커밋 하나)
- 기준: `notes/W19-3-design.md`의 19-3d 줄과 파일 목록, 6절, 데이터 형식의 경로 줄, `notes/W19-3d.md`
- 리뷰어: claude-a, 2026-12-03
- 결과: 꼭 고칠 것 0건, 고치면 좋은 것 2건. 시험은 직접 돌리지 않았고, 아래에서 시험을 말할 때는 시험 코드를 읽은 것입니다. 줄 번호는 모두 브랜치 기준입니다.

## 꼭 고칠 것

없습니다.

## 고치면 좋은 것

### 1. 끝 길의 0ms가 동작의 첫 프레임이 아니게 되는데, 건너뛴 시간이 어디에도 남지 않음

`app/src/renderer/assets/play/PathEditor.tsx:234-235`

`weaponTipTrack`은 설계 6절 「무기 끝의 길」대로 점마다 그 프레임이 시작하는 시각을 `tMs`로 주고, 손 정보가 `null`인 프레임은 건너뜁니다. 경로 검사(`paths.ts:48`)는 첫 시각이 0이어야 하므로, `WeaponTipButton`의 `create`가 저장 전에 모든 점에서 첫 점의 시각을 뺍니다(234-235줄).

- 예: 시험(`tip-track.test.ts`)과 같은 6프레임 동작에서 첫 프레임(40ms)이 `null`이면, 첫 점이 40ms에서 0ms로 옮겨집니다. 저장한 경로의 0ms는 동작의 0ms가 아니라 두 번째 프레임이 시작하는 때입니다.
- 이 40ms, 곧 "끝 길은 2번 프레임부터"라는 사실은 경로 이름, `meaning`, 화면 글 어디에도 남지 않습니다. 스킬의 이펙트는 시작 프레임을 고를 수 있어(`at: 'frame'`, `frame`), E2E가 하듯 첫 무기 프레임(화면의 2번, 0부터 세는 `frame: 1`)에서 이펙트를 시작하게 붙이면 무기와 맞습니다. 하지만 사용자는 몇 번 프레임에 붙여야 하는지 화면에서 알 수 없고, 1번 프레임에 붙이면 끝 길이 무기보다 40ms 앞서 갑니다.

옮긴 시간이 0보다 크면 저장 뒤 「끝 길은 2번 프레임부터입니다. 이펙트를 2번 프레임에 붙이세요」처럼 알리거나, 경로 이름에 시작 프레임을 넣으면 됩니다.

### 2. 「무기 끝 길로 칼 베기」가 장착한 무기가 없어도 늘 보임

`app/src/renderer/assets/play/PlayLibrary.tsx:155`, `app/src/renderer/skills/EffectSheet.tsx:291`

두 화면 모두 단추를 조건 없이 그립니다. 무기 아이템이 하나도 없는 게임에서도 에셋 목록의 스킬 알림 줄에 이 단추가 따로 한 줄 생기고, 누르면 「장비 칸에서 캐릭터에게 무기를 골라 주세요.」만 나옵니다. 이번 변경의 「무기에서 제안」(`AgentBoxProposal.tsx:81`, 같은 파일 90줄)은 스킬 캐릭터에게 무기가 장착됐을 때만 보이고, 19-3b의 「장비」 탭도 조건이 맞을 때만 보입니다. 이 단추도 `equipment`와 `weaponItems`를 먼저 읽어 장착된 캐릭터가 있을 때만 보이게 하면 화면끼리 맞습니다. 두 IPC는 비동기라, 결과를 받기 전에는 단추 줄을 그리지 않아야 줄이 생겼다 사라지지 않습니다.

## 확인했지만 문제없던 것

- 끝 길 계산(`shared/tipTrack.ts`)
  - 점은 `at + (tip − grip)`에서 프레임 아래 가운데(`frameWidth / 2`, `frameHeight`)를 뺀 `actorFeet` 기준입니다. 홀수 너비면 x가 0.5 단위가 되는데, 경로 형식의 점은 실수를 받습니다(`paths.ts:24`).
  - `tMs`는 앞 프레임 `durations`의 합이고, 동작에 `durations`가 없거나 틀리면 `motionDurations`가 `fps`로 채워 정수 ms가 됩니다.
  - 시험이 `null` 프레임 둘이 섞인 6프레임에서 네 자세의 점과 시각, 뒤집기를 확인합니다.
- 저장(`WeaponTipButton`)
  - 경로는 `kind: 'timed'`, `preset: 'weaponTip'`, `anchor: 'actorFeet'`, `backdrop.characterId`로 저장하고, 이름은 「<아이템> <동작> 끝」을 40자 안으로 자릅니다(데이터 형식의 경로 줄과 같음).
  - 점이 둘 미만이거나 모두 같은 자리면 저장 전에 이유를 보입니다. 옆에서 보기 게임이 아니면 막습니다.
  - 스킬 화면(`EffectSheet`)에서는 스킬의 캐릭터와 동작을 그대로 쓰고, 에셋 목록에서는 무기를 장착한 캐릭터와 무기 프레임이 둘 이상인 동작을 고르는 창을 띄웁니다.
  - 저장한 뒤 그 경로로 `PathEditor`를 엽니다. 에셋 목록은 경로 편집 중 `inert`라, 편집 중에 단추를 다시 눌러 편집 내용을 덮는 일은 없습니다. 스킬 화면에서는 편집 중 단추가 비활성입니다.
- `PathEditor`의 `initialPath`: 열 때 그 판을 읽어 `installRevision`으로 넣고, 읽는 동안 `working`입니다. 손보기, 저장, `exportPathEffect`는 전과 같은 길입니다. 이름만 바뀐 `useRevision` → `installRevision`은 새 판 열기에서 `initialCharacter`를 전처럼 넘깁니다.
- 「무기에서 제안」(`skillBoxProposal.ts:112-140`)
  - `attackPart`가 `{ item }`이면 리그와 부위 목록을 거치지 않는 따로 된 갈래로, 등록 동작의 `hand`와 `weaponItem`이 검사한 자세 시트(크기 `size × 4` × `size`)를 씁니다.
  - 공격 구간(`activeStart`–`activeEnd`) 안이고 손 정보가 있는 프레임마다, 그 자세 칸의 불투명 픽셀을 `at − grip`만큼 옮겨 감싸는 상자를 만듭니다. 시작값을 첫 점으로 바꾼 `bounds`는 프레임 밖으로 나간 무기 픽셀까지 감쌉니다. 프레임 안의 점만 넘기는 기존 부위 제안의 결과는 전과 같습니다.
  - 받을 때 `proposedAttack`은 제안이 없는 프레임의 공격 상자를 그대로 두고, 무기 제안에서는 바닥점과 맞는 범위를 바꾸지 않습니다. 단위 시험이 공격 구간의 모든 불투명 무기 픽셀이 상자 안인지, E2E가 받은 뒤 바닥점과 맞는 범위가 그대로인지 봅니다.
  - 새 IPC 없이 `SkillBoxProposalInput.attackPart`의 타입만 넓혔고, `SkillSheet.tsx`와 IPC 파일은 고치지 않았습니다(agy 검증 반영의 요구대로).
- 공통: 추가된 TS 줄에 `any`와 중첩 if는 없습니다.
