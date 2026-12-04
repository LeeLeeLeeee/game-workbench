# Wave 26 main 프로세스 검수

검수 기준은 `8cf990a1`이다. `app/src/main`의 추적 파일 134개(타입스크립트 132개, 생성 JSON 2개), 27,899줄을 집계하고 등록·복원·초안 병합·할 일 목록의 읽기와 쓰기 경로를 우선 추적했다. Gym은 우선순위를 낮췄고, 예제와 의존성은 검수 범위에서 뺐다. 시험은 제안을 적용할 때 기존 동작을 고정할 근거로 읽었다. 아래 결함은 코드에서 확인한 경로다. 앱 강제 종료나 동시 저장을 직접 재현하는 대신 재현 조건을 항목마다 적었다.

기댈 단위 시험 9개 파일을 지정한 판에서 실행해 367건이 통과했다. 옛 등록 작성기와 비교하는 시험 1건은 `WB_D1_OLD_TRANSFER`가 없어 건너뛰었다. 첫 실행에서 기본 파이썬에 Pillow가 없어 실패했고, Pillow가 설치된 기존 파이썬으로 다시 실행했다. 아래에 제안한 새 회귀 시험은 구현하지 않았다.

1,000줄을 넘는 파일은 5개다. `assets/animation.ts` 1,690줄, `maker/roomEditor.ts` 1,556줄, `assets/staticRegistration.ts` 1,463줄, `assets/registrationTransaction.ts` 1,286줄, `maker/usecases.ts` 1,258줄이다. 각 파일의 분할 여부는 줄 수보다 따로 시험할 만한 책임이 있는지로 판단했다. 아래에서 S는 한 경로나 선언, M은 여러 경로를 맞추거나 외부 파일 변경을 시험해야 하는 작업, L은 재시작을 포함한 저장 규약 변경이다.

## 꼭 고칠 것

여기에는 사용자에게 보이는 동작을 바꾸는 제안만 넣었다.

### 1. 동작 등록 중 앱이 닫히면 재시도가 막히거나 영수증이 사라진다 · L

- **문제.** 등록 함수가 대상 폴더에 PNG와 Aseprite 파일을 하나씩 복사하고, `asset.json`을 쓴 뒤 요청에 `published.json`을 적는다. 첫 복사 뒤 프로세스가 강제 종료되면 정리가 실행되지 않아 다음 등록은 같은 이름의 PNG에서 거절된다. 반대로 `asset.json` 확정 뒤 영수증 기록에 실패하면 호출은 성공하지만 상세와 할 일은 영수증이 없어서 요청을 등록 완료로 읽지 않는다. [이름 확인 animation.ts:338](../../../../app/src/main/assets/animation.ts#L338) · [쓰기 순서 animation.ts:1645](../../../../app/src/main/assets/animation.ts#L1645) · [상세 animation.ts:866](../../../../app/src/main/assets/animation.ts#L866) · [목록 animation.ts:1123](../../../../app/src/main/assets/animation.ts#L1123)
- **제안과 효과.** 기존 등록 일지 방식을 참고해 동작 등록에도 요청 ID, 예상 파일 해시, 확정할 매니페스트를 작은 일지로 남긴다. 매니페스트 전에는 이 요청이 만든 파일만 정리하고, 확정 뒤에는 일치하는 영수증만 다시 만든다. 복구할 수 없던 중단 구간 2곳을 없앤다. 예상 순감은 없으며 복구 코드가 늘어난다.
- **위험과 시험.** 같은 이름을 사용자가 새로 만든 경우나 등록 직후 편집한 경우에는 복구가 그 파일을 건드리면 안 된다. 기존 동작 보존·덮어쓰기 거절 시험을 유지하고, 첫 복사 직후와 매니페스트 확정 직후 각각 실패를 주입해 재시작 뒤 결과와 영수증을 검사한다. [animation.test.ts:559](../../../../app/tests/unit/animation.test.ts#L559) · [animation.test.ts:684](../../../../app/tests/unit/animation.test.ts#L684) · [기존 등록 복원 시험 registration-state.test.ts:82](../../../../app/tests/unit/registration-state.test.ts#L82)

### 2. 뼈대 변경을 거절해도 제작 사양이 먼저 바뀔 수 있다 · M

- **문제.** 뼈대 변경은 스타일 참조를 확인한 뒤 `spec.json`을 쓴다. 요청 파일을 다시 만드는 함수가 이후에 스타일 목록과 PNG를 다시 읽는다. 그 사이 참조가 삭제·이동되면 변경 거절을 반환하는데 이미 사양은 바뀌었다. 요청 파일·매니페스트·결정은 이전 사양을 가리킬 수 있다. [쓰기와 결정 usecases.ts:586](../../../../app/src/main/maker/usecases.ts#L586) · [요청 파일 준비 usecases.ts:519](../../../../app/src/main/maker/usecases.ts#L519) · [참조 읽기 store.ts:343](../../../../app/src/main/maker/store.ts#L343)
- **제안과 효과.** 한 번 읽어 검증한 참조와 새 사양으로 요청 파일 내용 및 결정까지 준비한 뒤 기록한다. 쓰기 도중 실패하면 이번 작업이 기록한 값만 복원하고 그 사이 외부에서 바뀐 파일은 보존한다. 참조 재조회 1곳과 거절 전에 사양만 써 두는 경로 1곳을 없앨 수 있다.
- **위험과 시험.** 결정에 새 사양 해시를 남기는 동작과 이미 확정한 관절 보존을 고정한다. 스타일 파일 읽기가 실패할 때와 준비 이후 쓰기가 실패할 때, 사양·뼈대와 참조·요청·매니페스트·결정 파일이 전과 같은지 확인하는 시험을 추가한다. [maker-usecases.test.ts:914](../../../../app/tests/unit/maker-usecases.test.ts#L914) · [maker-usecases.test.ts:943](../../../../app/tests/unit/maker-usecases.test.ts#L943)

### 3. 자동 정리가 목록을 만든 뒤에 손으로 저장한 작업본을 휴지통으로 보낼 수 있다 · M

- **문제.** 동작 등록 직후 대안 요청을 모을 때는 검토 뒤 손수정을 확인한다. 이후 요청을 하나씩 비동기로 휴지통에 보내며 바로 앞에서는 에이전트 실행 여부만 확인한다. 첫 이동을 기다리는 사이 사용자가 두 번째 대안의 Aseprite 파일을 저장하면 새 편집본도 이동한다. 휴지통에는 남지만, 작업 폴더와 앱 목록에서는 사라진다. [대안 선택 animation.ts:1671](../../../../app/src/main/assets/animation.ts#L1671) · [휴지통 이동 assets/ipc.ts:84](../../../../app/src/main/assets/ipc.ts#L84)
- **제안과 효과.** 후보를 고를 때 작업본의 식별 정보와 해시를 기억하고, 각 이동 직전 같은 저장본인지와 현재의 손수정 제외 조건을 다시 확인한다. 앞선 이동을 기다리는 동안 조건이 오래되는 경로 1곳을 막는다. 이동 요청을 보낸 직후 외부 편집기가 저장하는 좁은 경합은 남는다.
- **위험과 시험.** 검토 기록이 없던 대안에도 기존 정책을 유지한다. 처음부터 있던 작업본은 현재 정책대로 다루고 이번 정리 중 바뀐 작업본만 보존한다. 첫 이동을 보류하고 두 번째 대안을 고쳐 작업 폴더에 남는지 검사한다. [animation.test.ts:711](../../../../app/tests/unit/animation.test.ts#L711) · [cleanup.test.ts:215](../../../../app/tests/unit/cleanup.test.ts#L215)

### 4. 방 초안 복구에서 같은 색으로 칠한 기록이 덮인다 · M

- **문제.** 추론된 바닥을 사용자가 같은 바닥으로 다시 칠해도 수동 지정 기록이 생기며 이후 낙서 적용으로부터 보호된다. 한 창이 이 기록을 저장하고 다른 창의 오래된 초안이 그 칸을 벽으로 바꾸면, 복구는 저장 전후의 실제 지형 값만 비교한다. 두 값이 바닥으로 같아서 충돌 없이 저장본의 의도를 덮는다. [지형 충돌 roomEditor.ts:702](../../../../app/src/main/maker/roomEditor.ts#L702) · [수동 칠하기 shared/maker/room.ts:138](../../../../app/src/shared/maker/room.ts#L138) · [낙서 가져오기 roomDoodleImport.ts:98](../../../../app/src/main/maker/roomDoodleImport.ts#L98)
- **제안과 효과.** 기존·저장·초안의 지형을 각각 실제 값과 수동 지정 값으로 비교한다. 바로 아래 통행 병합이 값과 출처를 함께 비교하는 방식과 맞춘다. 새로 감지하는 충돌 유형은 1개다. [통행 병합 roomEditor.ts:740](../../../../app/src/main/maker/roomEditor.ts#L740)
- **위험과 시험.** 수동 지정이 없던 옛 파일은 그대로 열리고, 두 창이 같은 지형과 같은 수동 지정을 저장했으면 합쳐져야 한다. 두 창 시나리오를 기존 복구 시험에 더해 어느 쪽을 고르든 그쪽의 지정이 남는지 확인한다. [room-editor.test.ts:1066](../../../../app/tests/unit/room-editor.test.ts#L1066) · [room-editor.test.ts:1087](../../../../app/tests/unit/room-editor.test.ts#L1087)

### 5. 먼저 발견한 망가진 요청 하나가 그 에셋의 할 일 목록을 가린다 · S

- **문제.** 할 일은 해시 폴더마다 처음 JSON으로 읽힌 요청에서 에셋 이름을 뽑고 반복을 끝낸다. 첫 파일이 `{}`이거나 다른 에셋을 가리키면 같은 폴더의 유효한 형제 요청도 할 일과 모두 실행에서 빠진다. 에셋을 직접 열었을 때는 그 이름으로 요청 폴더를 찾아 목록을 만들기 때문에 두 화면이 달라진다. [에셋 찾기 animationTarget.ts:16](../../../../app/src/main/assets/animationTarget.ts#L16) · [에셋별 목록 animation.ts:1114](../../../../app/src/main/assets/animation.ts#L1114)
- **제안과 효과.** 기존 해시 계산을 공유하고 폴더 해시와 맞는 등록 에셋 이름을 확인했을 때만 탐색을 끝낸다. 유효하지 않은 JSON 객체에 의한 무조건 종료 1곳이 사라진다.
- **위험과 시험.** 소유자를 알아낼 수 있으면 잘못된 요청의 기존 멈춤 표시는 유지한다. 빠른 이름의 폴더에 `{}` 또는 다른 에셋 이름을 놓고, 뒤의 유효 요청이 할 일 목록과 일괄 실행 후보에 남는지 시험한다. [animation.test.ts:722](../../../../app/tests/unit/animation.test.ts#L722) · [animation.test.ts:1151](../../../../app/tests/unit/animation.test.ts#L1151)

## 리팩터링

### 1. 등록 파일의 처리 결정을 한곳에서 만든다 · L

- **문제와 제안.** 정적 등록의 계획 함수가 약 1,127줄이다. 파일을 유지할지 교체할지 내리는 결정이 검사·쓰기·등록 목록 구성에 흩어져 있고 일부 선택은 계획을 두 번 만든다. 현재의 파일 결정 타입을 바탕으로 파일마다 유지·교체·인수 중 하나와 필요한 원본을 한 번 기록하고, 검사와 쓰기 목록을 거기서 도출한다. 현재 두 번 읽어 확인하는 시점은 먼저 유지한다. [staticRegistration.ts:253](../../../../app/src/main/assets/staticRegistration.ts#L253) · [계획 함수 staticRegistration.ts:337](../../../../app/src/main/assets/staticRegistration.ts#L337) · [파일 선택 staticRegistration.ts:594](../../../../app/src/main/assets/staticRegistration.ts#L594)
- **줄어드는 것과 시험.** 중복한 쓰기 선택 분기 약 2곳, 30–60줄 감소 추정이다. 사용자 파일 보존, 선택 충돌, 미리 보기 승인값과 파일 읽기 순서는 그대로인지 본다. 특히 확인 뒤 바뀐 파일을 재등록할 때 거절하는 시험이 기준이다. [registration-file-choices.test.ts:12](../../../../app/tests/unit/registration-file-choices.test.ts#L12) · [registration-writers.test.ts:129](../../../../app/tests/unit/registration-writers.test.ts#L129)

### 2. 동작의 멈춤 사유는 상태를 계산하는 곳에서 정한다 · S

- **문제와 제안.** 작업 메시지의 `20분` 접두어가 상세와 할 일에서 상태 판정에도 쓰인다. 상태를 계산할 때 지연을 내부 사유로 남기고, 상세와 할 일 둘 다 이 사유를 읽게 한다. 기존 메시지와 IPC 계약을 유지한다. [상태와 설명 animation.ts:816](../../../../app/src/main/assets/animation.ts#L816) · [상세 animation.ts:934](../../../../app/src/main/assets/animation.ts#L934) · [할 일 animationTarget.ts:62](../../../../app/src/main/assets/animationTarget.ts#L62)
- **줄어드는 것과 시험.** 화면 문구를 해석하는 조건 2곳을 제거한다. 현행 대기열·사용자 멈춤·실행 실패·오래된 작업의 우선순위와 문구를 고정한다. [animation.test.ts:515](../../../../app/tests/unit/animation.test.ts#L515) · [animation.test.ts:1151](../../../../app/tests/unit/animation.test.ts#L1151)

### 3. 방 복구에서 프롭과 배우의 목록 갱신을 공유한다 · M

- **문제와 제안.** 프롭과 배우는 이미 개별 항목 충돌 판단을 공유하지만, 복구한 항목의 삽입 순서와 삭제·교체 기록은 서로 비슷한 코드를 반복한다. 목록 적용과 삽입 순서만 모은다. 프롭 위치만 바뀐 경우의 병합과 배우의 에셋·순서 판정은 기존 규칙을 유지한다. [roomEditor.ts:762](../../../../app/src/main/maker/roomEditor.ts#L762)
- **줄어드는 것과 시험.** 목록 갱신 코드 두 벌을 하나로, 약 10–20줄 감소로 추정한다. 순서를 가리는 시험과 오래된 초안의 프롭·배우 충돌 시험을 고정한다. [room-editor.test.ts:344](../../../../app/tests/unit/room-editor.test.ts#L344) · [room-editor.test.ts:1129](../../../../app/tests/unit/room-editor.test.ts#L1129) · [room-editor.test.ts:1159](../../../../app/tests/unit/room-editor.test.ts#L1159)

### 4. 등록 일지 검증 결과를 두 상태의 타입으로 받는다 · M

- **문제와 제안.** 공통 표지만 확인한 레코드를 준비 일지로 단언한 뒤, 검사 중 일지는 다시 별도 타입으로 단언한다. 공통 필드 검증 결과에 검사 중·준비 완료를 구분하는 상태를 두고, 분기마다 확인한 값만 사용한다. 잠금 안에서 다시 읽어 비교하는 원본과 파일 검증 시점, 옛 `probe.source` 호환은 유지한다. [registrationTransaction.ts:934](../../../../app/src/main/assets/registrationTransaction.ts#L934) · [상태별 검증 registrationTransaction.ts:957](../../../../app/src/main/assets/registrationTransaction.ts#L957)
- **줄어드는 것과 시험.** 검증을 앞서는 타입 단언 2곳을 없애고 일지 상태마다 타입 하나를 대응시킨다. 줄 수는 비슷할 수 있다. 중단된 검사 일지와 준비 일지에서 외부 편집본 보존 및 두 번 복원 결과를 확인한다. [registration-state.test.ts:82](../../../../app/tests/unit/registration-state.test.ts#L82) · [registration-writers.test.ts:112](../../../../app/tests/unit/registration-writers.test.ts#L112)

### 5. 제작 참조 파일 쓰기에서 일회용 함수 층을 걷는다 · S

- **문제와 제안.** 종류별 참조 쓰기는 사양을 받은 함수가 저장소를 받는 함수를 돌려주고, 그 결과를 다시 실행한다. 쓰지 않는 캐릭터·아이템·재질은 빈 함수 세 겹을 등록했다. 참조를 쓰는 한 지점에서 사양의 종류를 분기하고, 필요한 쓰기만 직접 호출한다. [함수 표 usecases.ts:468](../../../../app/src/main/maker/usecases.ts#L468) · [호출 usecases.ts:549](../../../../app/src/main/maker/usecases.ts#L549)
- **줄어드는 것과 시험.** 함수 층 2개와 빈 항목 3개가 사라진다. 요청의 파일명, 쓰기 순서와 선택한 참조를 유지한다. [maker-usecases.test.ts:318](../../../../app/tests/unit/maker-usecases.test.ts#L318) · [maker-usecases.test.ts:336](../../../../app/tests/unit/maker-usecases.test.ts#L336)

### 6. 동작 등록과 화면용 상세 조립을 떼어낸다 · M

- **문제와 제안.** 등록을 검사할 때 화면에 보낼 동작 상세를 만들어 이전 시도, 요청 설명과 첨부, 미리 보기까지 읽는다. 검토 결과 확인을 화면 조립 앞에 두고, 양쪽이 확인된 값에 의존하게 한다. 현재 승인값과 SHA 비교, 잠금 범위, 이미 있는 읽기 오류의 처리 순서를 고정한 뒤 상세 자료 조립을 렌더러 응답 경로로 한정한다. [상세 조립 animation.ts:917](../../../../app/src/main/assets/animation.ts#L917) · [등록의 상세 호출 animation.ts:1608](../../../../app/src/main/assets/animation.ts#L1608)
- **줄어드는 것과 시험.** 등록에서 전체 상세 객체 조립 1회가 사라진다. 줄 수의 순감은 미정이다. 요청 설명이나 참조가 없는 옛 요청이 어디서 거절되는지 먼저 시험으로 고정한다. 해당 거절을 없애려면 별도 동작 변경으로 다룬다. [animation.test.ts:559](../../../../app/tests/unit/animation.test.ts#L559) · [animation.test.ts:575](../../../../app/tests/unit/animation.test.ts#L575) · [animation.test.ts:731](../../../../app/tests/unit/animation.test.ts#L731)

## 죽은 코드

### 1. 사용하지 않는 가져오기 5개 · S

- **문제와 제안.** 엄격한 미사용 검사로 가져오기 5개를 확인했다. `exportExclusions`의 `dirname`, `transfer`의 `sep`·`writeSettings`, `config`의 `normalizeSettings`, `combatCases`의 `ARENA_W`다. 같은 모듈의 다른 가져오기는 남으므로 모듈 초기화 순서는 유지된다. [exportExclusions.ts:2](../../../../app/src/main/assets/exportExclusions.ts#L2) · [transfer.ts:3](../../../../app/src/main/assets/transfer.ts#L3) · [transfer.ts:15](../../../../app/src/main/assets/transfer.ts#L15) · [config.ts:15](../../../../app/src/main/config.ts#L15) · [gym/combatCases.ts:2](../../../../app/src/main/gym/combatCases.ts#L2)
- **줄어드는 것과 시험.** 심벌 5개 실측. `tsc --noEmit --noUnusedLocals --noUnusedParameters -p tsconfig.node.json`으로 해당 진단이 사라졌는지 보고, 일반 타입 검사와 연결된 등록·정리 시험을 기댈 근거로 삼는다.

### 2. 시험만 부르는 옛 재질 등록 이름 3개 · S

- **문제와 제안.** 재질 전용이던 이름 3개는 이제 일반 등록 함수의 별칭이며 사용처가 시험과 픽스처에만 남았다. 그 호출을 일반 등록 이름으로 옮기고 별칭을 걷는다. [transfer.ts:302](../../../../app/src/main/assets/transfer.ts#L302) · [material-registration.test.ts:11](../../../../app/tests/unit/material-registration.test.ts#L11) · [material-registration-process.ts:3](../../../../app/tests/unit/fixtures/material-registration-process.ts#L3) · [asset-registration.spec.ts:8](../../../../app/tests/e2e/asset-registration.spec.ts#L8)
- **줄어드는 것과 시험.** 별칭 3개, 3줄 실측. 앱 동작 위험은 낮다. 단위와 별도 프로세스에서 사용하는 픽스처, 등록 E2E까지 같은 함수를 부르는지 확인한다.

### 3. v1 등록 쓰기는 현재 정상 제작 경로에서 쓰이지 않는 삭제 후보다 · M

- **문제와 제안.** 현재 종류의 정상 완료 단계는 전부 v2 등록으로 들어간다. 남은 v1 작성 분기는 사양과 매니페스트의 종류·완료 단계가 어긋난 오래된 폴더에서도 잘못 진입할 수 있다. 먼저 정상 완료 단계 전체와 어긋난 조합을 고정한 뒤, 잘못된 조합을 설명과 함께 거절하고 v1 신규 작성 분기를 지울지 판단한다. 옛 v1을 읽고 v2로 옮기는 길과 제작 에이전트가 보는 기존 등록 확인은 계속 쓰인다. [transfer.ts:373](../../../../app/src/main/assets/transfer.ts#L373) · [transfer.ts:384](../../../../app/src/main/assets/transfer.ts#L384) · [v2 대상 registrationOutput.ts:12](../../../../app/src/main/assets/registrationOutput.ts#L12) · [등록 확인 maker/agentTarget.ts:163](../../../../app/src/main/maker/agentTarget.ts#L163)
- **줄어드는 것과 시험.** v1 전용 쓰기 시작점 1개와 본체·전용 보조 함수 약 100줄이 삭제 후보다. 매니페스트와 사양이 어긋난 요청을 이전에 받을 수 있었다면 거절 추가는 동작 변경이다. 그 차이를 확인하기 전에는 삭제를 권하지 않는다. 종류별 정상 등록, 잘못된 조합의 거절, 기존 v1 등록 읽기와 이행을 따로 검사한다. [asset-transfer.test.ts:144](../../../../app/tests/unit/asset-transfer.test.ts#L144) · [asset-transfer.test.ts:163](../../../../app/tests/unit/asset-transfer.test.ts#L163)

## 적용한 원칙

- **Fix Root Causes.** 동작 영수증의 오류를 화면에서만 감추면 첫 파일 복사 뒤의 중단은 풀리지 않는다. 파일 쓰기와 확정 경계를 함께 복구하는 쪽을 먼저 뒀다.
- **Model the Domain.** 방 지형의 실효 값과 수동 지정을 별개로 보고, 동작의 지연 사유를 표시 문장에 기대지 않게 했다. 지형은 충돌 처리 결함이고 문구 의존은 같은 동작을 유지하는 정리다.
- **Boundary Discipline.** 등록의 검토 자료와 화면에 보낼 상세를 구분했다. 현재 오류 처리에 영향을 주는 읽기는 시험으로 고정하기 전까지 보존한다.
- **Subtract Before You Add / Minimize Reader Load.** 일회용 참조 쓰기는 새 서비스 없이 함수 층을 제거하고, 긴 등록 함수는 서로 다른 파일 책임이 실제로 엮인 지점부터 다룬다.
- **Laziness Protocol.** 근거를 갖춘 사용처가 남은 v1 읽기와 이행은 보존한다. 파일 길이만으로 위치를 옮기거나 Gym 경로를 먼저 정리할 이유는 없었다.
- **Test Behavior, Not Implementation.** 새 시험은 내부 호출 횟수보다 중단 직후 재시작, 등록된 파일의 바이트, 사람이 남긴 편집과 선택 결과를 본다.
