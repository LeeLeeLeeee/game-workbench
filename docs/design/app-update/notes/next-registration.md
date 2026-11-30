흐름 끊김 2 · 못 함 5 · 다듬기 5 · 문서 정리 5

`main` `c3571e9b`의 코드와 기존 확인 기록을 대조했습니다. 높이 있는 방의 게임 통합은 `next-height.md`, 타일셋 검사 문구는 `next-room.md`를 봅니다.

## (가) 사용자 흐름이 끊기는 것

- **할 일에서 새 동작을 다시 요청하면 새 요청을 열기.** 새 요청 ID를 받지만 화면은 다음 검토 항목으로 넘어갑니다. 자동 이어서 실행을 끈 사용자는 방금 만든 요청을 찾아야 실행할 수 있습니다.
  `notes/T7.md:120`, `app/src/renderer/assets/AnimationPanel.tsx:327–331`, `app/src/renderer/todo/TodoTab.tsx:129–137,279–283`. 작음 · 선행 없음.
- **맵을 다시 넣다가 작업 배치가 손상된 경우 05 복구로 안내하기.** `placement.json`을 읽지 못해도 등록 화면은 방 편집에서 통행 확인을 하라고 안내합니다. 방 편집도 파일을 읽지 못하므로 사용자는 제작 화면에 있는 복구 버튼을 찾아야 합니다.
  `notes/W5-C4.md:72`, `app/src/main/assets/staticRegistration.ts:1026–1037`, `app/src/main/maker/roomEditor.ts:72–80,206–212`, `app/src/renderer/assets/maker/Progress.tsx:768–772`. 작음 · 선행 없음.

## (나) 지금은 못 하는 일

- **등록 규격 밖의 재질 PNG 용도를 앱에서 정하기.** 완성 폴더에 검토용 PNG를 함께 두면 등록이 멈춥니다. 검토용으로 남길지 게임에 넣을지 미리보기에서 정할 수 없습니다.
  `followups.md:26`, `docs/design/registration/ownership.md` 2.1절, `app/src/main/assets/staticRegistration.ts:163–175,302`. 중간 · 검토용 표시를 저장하는 위치와 게임에 넣어도 되는 경로를 정함.
- **폐기한 미등록 에셋을 정리 화면에서 통째로 치우기.** 지난 시도나 대체된 동작 요청은 정리할 수 있지만, 제작을 접은 에셋 폴더는 사용자가 따로 옮겨야 합니다.
  `notes/T7.md:104–110`, `app/src/main/cleanup.ts:173–206,234–245`. 큼 · 등록 기록이 없던 옛 에셋과 다른 맵이 쓰는 재료를 식별하고, 이동 중 같은 에셋의 실행과 등록을 잠금.
- **등록한 맵에서 바탕 재질 빼기.** 등록 화면에는 완성 미리보기가 나오며, 제작 화면의 바탕 빼기는 타일셋을 하나만 쓰고 프롭 그림이 그대로일 때 열립니다. 타일셋이 여럿이거나 제작 뒤 프롭이 바뀌면 바탕을 뺀 등록 당시 모습을 볼 수 없습니다.
  `notes/T7.md:112–117`, `app/src/main/assets/staticRegistration.ts:405–431`, `app/src/renderer/assets/maker/MapOutput.tsx:103–127,181`. 중간 · 등록할 때 바탕을 뺀 그림을 함께 보관할 위치와 옛 등록본 표시를 정함.
- **배타적 게시에 필요한 파일 작업을 지원하지 않는 디스크에 등록하기(3c).** 현재 등록은 사전 검사에서 하드 링크를 만들 수 없으면 중단합니다. 해당 환경에서 사용자는 원본을 옮기기 전에 멈추라는 안내를 받습니다.
  `docs/design/registration/ownership.md` 4절 5항·7절 3c, `plan-wave6.md:36`, `app/src/main/assets/registrationTransaction.ts:261–282,501`. 큼 · 대상 파일시스템을 고르고 실제 디스크에서 게시와 복원 시험.
- **옛 방의 등록 기록만 옮기기.** 방의 ‘등록 기록 옮기고 편집하기’는 편집기를 열면서 작업 배치도 2판으로 바꿉니다. 기존 작업 배치의 판을 유지한 채 등록 기록만 옮기는 단추가 없습니다.
  `followups.md:91`, `reviews/W6-after-final.md` ‘리드가 정할 것’, `app/src/renderer/assets/maker/RoomEditor.tsx:141–147,216–219`. 작음 · 별도 이전 단추가 필요한 사례를 확인.

## (다) 다듬기와 드문 경우

- **부위를 교체하기 전에 영향받는 기존 동작 알리기.** 확정할 때는 어떤 동작에 옛 부위가 남을지 보이지 않습니다. 현재 영향받는 동작 이름과 다시 만들라는 안내는 등록 완료 후에 표시됩니다.
  `followups.md:92`, `app/src/main/assets/staticRegistration.ts:1044–1047`, `app/src/main/assets/transfer.ts:361`, `app/tests/e2e/asset-registration.spec.ts:769–773`. 작음 · 선행 없음.
- **손에 물건을 드는 쿼터뷰 캐릭터에 무기 뼈 제안하기.** 무기 뼈를 추가해야 요청문에 손 위치와 물건의 모양을 고정하는 지시가 들어갑니다. 사용자가 이를 모르고 진행하면 견본에서 무엇을 들었는지 구분하기 어려울 수 있습니다.
  `followups.md:43`, `app/src/shared/maker/requests.ts:168–179,248–252`. 중간 · 어떤 요청에서 제안할지 기준을 정함.
- **기준 그림이 없는 캐릭터의 대기 동작에서 그대로 둘 부분 보호하기.** 지금은 참조 그림을 사용하고 프레임 전체를 정리합니다. 이미 그려 둔 부분도 정리 대상에 들어갑니다.
  `followups.md:60`, `reviews/T5-review.md:86`, `tools/animate/clip_pkg/hold.py:64–66,95`. 중간 · 선택한 그림을 기준으로 삼을 조건을 정함.
- **게임과 제작본 양쪽에서 똑같이 고친 맵의 소유권 확인하기.** 재등록 미리보기는 게임 파일을 인수한다고 표시합니다. 확정하면 일치한 파일이 다시 제작기 소유로 기록되어 다음 제작본에서 교체될 수 있습니다.
  `followups.md:72`, `reviews/W5-C4map-review.md`, `app/src/main/assets/staticRegistration.ts:810–845`. 중간 · 내용이 같을 때도 사용자가 인수 여부를 고르게 할지 정함.
- **배포 묶음에 남는 옛 제작 기록 걸러내기.** 두 게임의 기존 macOS 프리셋으로 확인한 PCK에 `04-touch` JSON 26개가 남았습니다. 제작 기록을 빼려면 두 프리셋에 적용할 경로를 확인해야 합니다.
  `notes/W6-C7.md:16–27`. 중간 · 게임에서 읽는 파일과 프리셋별 제외 범위를 확인.

## 문서 정리

- **옛 등록 경고를 현재 규칙으로 갱신하기.** 맵 2판과 정적 에셋은 다시 넣을 수 있습니다. 새 등록은 계약에 든 완성 파일을 기록하고, 기존 게임 파일의 변경을 대조하며 `.import`와 새 제작 기록을 제외합니다. 옛 제작 기록은 위 PCK 항목에 남깁니다.
  `followups.md:14–18,66`, `reviews/W5-C4map-close.md:9–12`, `notes/W6-C7.md:3–27`, `app/src/main/assets/registrationOutput.ts:195–216,248–260`. 작음 · 선행 없음.
- **빈 등록 폴더 복구와 중복 등록 방지를 완료로 표시하기.** 폴더가 비었거나 없으면 복구할 수 있습니다. 같은 루트에서 이름만 바꾼 등록본이 발견되면 다시 넣기가 중단됩니다.
  `followups.md:28`, `app/src/main/assets/registrationOutput.ts:57–61`, `app/src/main/assets/registrationState.ts:236–243`, `app/src/main/assets/registrationTransaction.ts:452–460`. 작음 · 선행 없음.
- **게임 폴더에 남은 옛 부위 검사 기록의 역할 적기.** 현재 부위 등록 계약은 리그와 그림 등 게임용 파일을 다룹니다. 과거에 복사된 `checks.json`, `look.json`, `draw/`는 이전 판 기록이므로 새 부위 검토는 제작 폴더의 기록을 봅니다.
  `followups.md:93`, `app/src/main/assets/registrationOutput.ts:185–192`, `app/src/main/assets/animation.ts:175–189`. 작음 · 선행 없음.
- **등록 캐릭터 키 비교가 설정에 들어간 사실 반영하기.** 설정에서 등록 캐릭터의 높이와 평균을 새 캐릭터의 기준 키와 함께 볼 수 있습니다.
  `followups.md:77`, `app/src/renderer/settings/SettingsDialog.tsx:328–347`. 작음 · 선행 없음.
- **쿼터뷰 정수리 실험을 E4 완료 기록으로 연결하기.** 두 발 캐릭터 참조에 둥근 명암과 머리카락 결을 적용했습니다. 후속 목록의 정수리 실험 설명을 E4의 결과로 연결합니다.
  `followups.md:41–42`, `notes/E4.md:1–5,21`, `app/src/shared/maker/stickFigure.ts:474–494`. 작음 · 선행 없음.

## Wave 7에 넣자고 권하는 것

- **할 일의 새 동작 다시 요청 후 선택 유지.** 새 요청을 바로 확인하고 실행할 수 있어 목록에서 다시 찾는 단계가 줄어듭니다. `plan-wave7.md` C3에 추가할 만합니다.
- **부위 교체 확정 전에 기존 동작 안내.** 이미 만든 동작을 다시 만들지 등록 전에 판단할 수 있습니다. `plan-wave7.md` C3에 들어 있으며, 현재 등록 완료 안내에 쓰는 동작 목록을 활용할 수 있습니다.
