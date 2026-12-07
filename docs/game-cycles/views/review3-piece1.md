# 3차 조각 1 리뷰 · 이름과 복사

조각 1 `8fcc01b6`과 조각 2 `518d30b2`를 검토했다.

## 고쳐야 함

1. **v1 등록 기록이 남아 있으면 다른 곳에서 가져온 같은 ID 에셋의 이름도 바뀐다.** `wick_hero`의 v1 등록 기록에 `assets/characters/wick_hero`가 적힌 상태에서, 등록 폴더를 `assets/imported`로 바꾸고 거기에 같은 ID의 외부 에셋을 둔다. 제작 화면에서 이름을 바꾸면 외부 에셋의 `displayName`이 바뀐다. v1 판정은 제작 폴더에 `registered.json`이 있는지만 확인한다. 등록본 화면에서도 같은 판정으로 제작본을 찾아 이름을 쓴다. 양쪽 이름을 함께 바꾸기 전에 v1 기록의 에셋 ID와 등록 경로가 일치하는지 확인해야 한다. [이름 변경의 연결 판정](/Users/yhlee/agent-lab/gw-r3-names/app/src/main/maker/management.ts:52) · [v1 상태 판정](/Users/yhlee/agent-lab/gw-r3-names/app/src/main/assets/registrationState.ts:249)
2. **역할을 옮길 때 다른 곳에서 가져온 에셋의 역할을 지울 수 있다.** 옛 주인공을 역할 옮기기로 복사한 뒤, 같은 ID의 외부 주인공이 있는 폴더로 등록 설정을 바꾸고 복사본을 처음 등록했다. 외부 에셋의 `role`이 지워졌고 복사 원본의 `role`은 남았다. `_copy.json`에는 원본 ID와 기준 그림 해시, 역할을 저장하며, 등록할 때 현재 폴더에서 ID와 역할만 일치하면 지운다. 복사 당시 등록본의 경로와 등록 표식을 확인한 뒤 그 등록본의 역할을 옮겨야 한다. [복사 정보 저장](/Users/yhlee/agent-lab/gw-r3-names/app/src/main/maker/characterRegistration.ts:267) · [원본 역할 삭제](/Users/yhlee/agent-lab/gw-r3-names/app/src/main/assets/transfer.ts:345)
3. **역할 옮기기가 끝나지 않았는데 첫 등록은 성공으로 처리된다.** 옛 등록본이 다른 작업으로 잠긴 상태에서 복사본을 주인공으로 처음 등록하면, 경고와 함께 `ok: true`가 반환되고 두 등록본에 `player`가 남는다. 잠금이 풀린 뒤에는 복사본이 이미 등록된 상태라 화면의 등록 흐름이 역할을 다시 보내지 않는다. 원본 그림을 다시 손봐 역할 옮기기 복사본을 두 개 만든 뒤 차례로 등록해도, 두 번째 복사본까지 주인공으로 등록된다. 반대로 적으로 먼저 등록한 복사본에 `player`를 담아 등록 함수를 다시 호출하면, 복사본은 적인 채 옛 주인공의 역할만 지워진다. 역할 옮기기는 새 등록본에 실제로 해당 역할을 쓰는 첫 등록에 묶고, 원본 역할을 지울 수 없으면 두 등록본의 역할을 다시 맞출 수 있어야 한다. [등록 후 역할 이동](/Users/yhlee/agent-lab/gw-r3-names/app/src/main/assets/transfer.ts:369) · [등록 완료 조기 반환](/Users/yhlee/agent-lab/gw-r3-names/app/src/main/assets/transfer.ts:417) · [화면에서 역할을 보내는 조건](/Users/yhlee/agent-lab/gw-r3-names/app/src/renderer/assets/maker/Progress.tsx:224)

   조각 2는 등록본의 `asset.json`에서 역할을 읽고, 주인공이 한 명일 때 방의 옛 주인공을 바꾸는 버튼을 띄운다. 정상적으로 옮긴 경우 새 주인공을 찾고 기존 배치에서 에셋 ID만 바꾼다. 위 재현처럼 주인공이 둘이거나 없으면 버튼이 뜨지 않는다. [방에서 읽는 역할](/Users/yhlee/agent-lab/gw-r3-room/app/src/main/maker/roomResources.ts:189) · [주인공 한 명 조건](/Users/yhlee/agent-lab/gw-r3-room/app/src/renderer/assets/maker/RoomEditor.tsx:502) · [배치에서 에셋 ID 교체](/Users/yhlee/agent-lab/gw-r3-room/app/src/renderer/assets/maker/RoomEditor.tsx:771)
4. **이름 저장이 실패해도 한쪽 이름이 바뀐다.** 연결된 제작본의 `_display.json`이 심볼릭 링크일 때 이름을 바꾸면 앱은 실패를 표시하지만 등록본의 `displayName`은 이미 새 이름이다. 두 화면 모두 등록본 이름을 먼저 쓴다. 두 파일에 쓸 수 있는지 먼저 확인하고, 한쪽 저장이 실패하면 이미 바꾼 이름을 복구해야 한다. [제작 화면 저장 순서](/Users/yhlee/agent-lab/gw-r3-names/app/src/main/maker/management.ts:77) · [등록본 화면 저장 순서](/Users/yhlee/agent-lab/gw-r3-names/app/src/main/maker/management.ts:94)

## 사소

- 이름 변경 창은 등록본과 제작 화면이 같은 이름을 쓴다고 설명한다. 단독 등록본이나 아직 등록하지 않은 제작 에셋에서도 같은 문구가 나온다. 연결된 경우에만 두 화면의 이름이 함께 바뀐다고 안내하면 된다. [이름 변경 창 안내](/Users/yhlee/agent-lab/gw-r3-names/app/src/renderer/assets/maker/MakerActions.tsx:85)

## 검증

- 조각 1의 에셋 관리 단위 시험 12개, 수정 캐릭터 복구·복사 단위 시험 23개, `npm run typecheck`가 통과했다.
- 임시 게임 사본에서 위 문제를 확인하는 재현 시험 6개를 실행했다. 조각 2는 소스와 기존 E2E 시험의 교체 시나리오를 읽어 확인했다. [방의 주인공 교체 E2E](/Users/yhlee/agent-lab/gw-r3-room/app/tests/e2e/room-editor.spec.ts:162)
