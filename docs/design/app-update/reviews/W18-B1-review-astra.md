P1 1건, P2 2건, P3 1건

리뷰 범위는 `main 76c1e914..ffa46bd4`의 B1 커밋 1개입니다. 작업공간이 읽기 전용이어서 `docs/design/app-update/reviews/W18-B1-review-astra.md`는 저장하지 못했습니다.

### P1. 낙서 없는 맵에서 잘린 바닥을 정상으로 받아들여 절반의 지형이 바뀝니다

- **재현** — 낙서 없이 32×16칸 바닥을 두 색의 체커판으로 만들고 타일 폭을 32px로 둡니다. `y=1, x=2..29`에 32px 높이의 뒤벽을 세운 뒤 그림 맨 아래 8px를 투명하게 지웁니다.
- **결과** — `main`은 경계 오류로 중단합니다. B1은 잘린 마지막 줄을 아래 꼭짓점으로 인정해 `front` 상자 `[9, 89, 766, 383]`을 기록하고, 512칸 중 256칸을 원래와 다른 지형으로 변환합니다. 꼭짓점의 허용 오차를 판 전체 너비의 3.5%로 잡아 이 입력에서는 약 27px까지 허용합니다. [map_geometry.py:192](/Users/iyeonghyeon/agent-lab/game-workbench-t8/tools/make/map_geometry.py:192)
- **수정 방향** — 앞쪽 두 변을 연장한 교점과 마지막 줄의 위치·폭을 타일 크기 기준으로 대조하세요. 아래 꼭짓점이 잘렸으면 01에서 중단하고 `--box` 지정을 안내해야 합니다.

### P2. 비정사각 맵에서는 뒤벽을 바닥 경계로 채택해 앞쪽 세 꼭짓점을 쓰지 않습니다

- **재현** — 128×8칸 체커판에 타일 폭을 16px로 두고 `y=1, x=2..125`에 뒤벽을 세웁니다. 벽 높이가 16px이면 01은 `rim` 상자 `[9, 93, 1062, 531]`을 채택해 1,024칸 중 545칸을 잘못 변환합니다. 높이만 24px로 바꾸면 “맵 안에 빈 영역이 있습니다”로 중단합니다. 두 입력 모두 기존 `front_box`가 찾은 `[9, 97, 1086, 543]`으로 변환하면 틀린 칸이 0개입니다.
- **영향** — 반대 비율인 16×32칸에서도 타일 폭 16px, `x=0` 전체에 높이 8px인 벽을 두면 `rim`은 512칸 중 207칸을 잘못 변환하고 `front`는 전부 맞춥니다. `rim_box`가 두 검사 행의 폭만 대조하고 상자를 반환하면, 이후 셀 검사에 실패해도 `front_box`를 시도하지 않습니다. [map_geometry.py:179](/Users/iyeonghyeon/agent-lab/game-workbench-t8/tools/make/map_geometry.py:179) · [map_geometry.py:246](/Users/iyeonghyeon/agent-lab/game-workbench-t8/tools/make/map_geometry.py:246)
- **수정 방향** — 자동 추정에서는 `rim` 상자가 실제 앞쪽 꼭짓점과 양쪽 변에도 맞는지 확인하세요. 경계나 셀 검사가 실패하면 `front` 상자로 다시 검사하세요.

### P2. 쿼터뷰 낙서를 다시 편집할 수 있는 상태에서도 앱이 편집 가능 표시를 누락합니다

- **재현** — B0 쿼터뷰 맵을 01 검토 대기, 02 시작 전으로 두고 `getMake()`를 호출합니다. 매니페스트의 `roomDoodleEditable`과 `canEditRoomDoodle()`은 모두 `true`지만 응답에는 `roomDoodleEditable`이 없습니다.
- **원인과 수정 방향** — 저장할 때는 쿼터뷰에도 편집 가능 표시를 쓰지만 읽을 때는 `view !== 'quarter'`인 맵만 검사합니다. 화면은 이 응답으로 재요청 편집기 노출을 결정합니다. 읽기 경로의 시점 제한을 제거하고 같은 상태의 쿼터뷰 응답을 테스트하세요. 직접 재현한 범위는 `getMake()` 응답까지입니다. [usecases.ts:767](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/main/maker/usecases.ts:767)

### P3. 앱은 다른 후보나 교체 전 PNG의 미리보기 상자를 그대로 반환합니다

- **재현** — 1번 후보의 `preview.json` 내용을 2번 후보 보고서로 읽히게 하면 `getMake()`는 `design-v2.png` 항목에 출처가 `design-v1.png`인 상자를 반환합니다. 같은 파일명에서 SHA-256만 실제 PNG와 다르게 바꿔도 상자가 남습니다. 02의 `pixel.py`는 두 경우 모두 재사용을 거부합니다. [usecases.ts:867](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/main/maker/usecases.ts:867) · [files.ts:733](/Users/iyeonghyeon/agent-lab/game-workbench-t8/app/src/shared/maker/files.ts:733)
- **수정 방향** — 앱 응답에 `mapBoundary`를 넣기 전에 보고서의 원본 경로와 해시를 현재 후보 PNG와 대조하고, 불일치하면 해당 상자를 제외하세요.

### 확인한 동작

- 경계·수동 상자 관련 기존 pytest는 **통과 14, 실패 0, 건너뜀 0**입니다. 필터 밖 154개는 실행하지 않았습니다. 앱의 Node·Web TypeScript 검사도 모두 통과했습니다. 별도 재현에서 위 결함 4건을 확인했습니다.
- `main`과 비교해 옆모습·탑다운 낙서의 PNG 바이트, 범례, 01 요청문이 같았습니다. 낙서 없는 맵의 01 요청문도 세 시점 모두 같았습니다.
- 쿼터뷰 `layout-ref.png`의 꼭짓점과 요청문 비율이 일치했습니다. 위 꼭짓점의 가로 위치는 16×32칸에서 **66.67%**, 128×8칸에서 **5.88%**였습니다. 요청문의 뒤벽 문장도 확인했습니다.
- B0 매니페스트에서 낙서 JSON·PNG의 해시 검증과 `gen.sh`의 참조 두 장 선택을 확인했습니다. B0 원본 두 후보는 `front`, 뒤벽 없는 입력은 `rim`으로 검출했습니다. 01의 출처·해시 기록과 02의 상자 선택을 메모리에서 검사했고, 해시·후보명·이미지 크기 불일치 시 재사용 거부 및 수동 `--box` 우선을 확인했습니다.