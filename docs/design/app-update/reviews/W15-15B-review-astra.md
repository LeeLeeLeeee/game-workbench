P1 0건, P2 2건, P3 3건

`app/w15-b`의 `main...b9554345`를 리뷰했습니다. 스케치를 비운 뒤 요청을 정상적으로 다시 저장하면 이전 첨부가 정리됩니다. 04 비교에서는 선택한 디자인과 저장된 스케치를 읽었고, 저장 호출은 없었습니다.

### P2 · 스케치가 있는 01 요청에서 후보의 비율을 바꾸라는 지시와 유지하라는 지시가 함께 나갑니다

- **재현** — 스케치를 저장하고 01 요청문을 생성하면 `DRAFTS`는 세 후보의 비율·형태·재질을 달리하라고 합니다. 같은 프롬프트의 `VARIANTS`는 스케치의 외곽과 색 배치를 유지하고 장식·명암만 바꾸라고 합니다. Codex와 `gen.sh` 모두 이 프롬프트 전체를 전달합니다. [공통 후보 지시](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/shared/maker/requests.ts:199) · [스케치 후보 지시](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/shared/maker/requests.ts:275)
- **고칠 방향** — 스케치 유무에 따라 후보 차이를 설명하는 문장을 하나만 생성합니다. 스케치가 있으면 장식·명암만 달리하도록 하고, 기존 캐릭터와 아이템에는 현재 문구를 유지합니다.

### P2 · 선택한 후보로 다시 요청할 때 01 지침이 존재하지 않는 PNG를 가리킵니다

- **재현** — 기본 시트에서 두 번째 후보를 자르면 `design-v2.main.png`가 생깁니다. 이 후보를 바탕으로 다시 그리라는 지침은 `_attempt-1/design-v2.png`를 첨부하도록 합니다. `gen.sh`도 파일 존재 여부를 확인하지 않고 이 경로를 세 번째 이미지 인자로 넘깁니다. Codex가 같은 지침을 따라도 선택한 후보를 열 수 없습니다. [후보 잘라내기](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/tools/make/design_sheet.py:25) · [파생 후보 첨부 지침](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/tools/make/steps/01-design.md:86) · [gen.sh 인자 구성](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/tools/make/gen.sh:70)
- **고칠 방향** — 선택 기록에 있는 실제 파일명을 보관 폴더에서도 사용합니다. 그러면 시트에서 자른 `.main.png`와 예전 단일 후보의 `.png`를 모두 처리할 수 있습니다. 두 생성 경로 모두 호출 전에 후보 파일을 확인해야 합니다.

### P3 · 비운 스케치를 다시 저장하다 실패하면 이전 요청의 첨부가 사라집니다

- **재현** — 스케치가 있는 요청을 저장하고 초안에서 스케치를 비웠습니다. 이어서 요청을 다시 저장하면서 요청문 쓰기 오류를 발생시키자, 앱은 실패를 반환했지만 `sketch-ref.png`는 이미 삭제됐습니다. 이전 `requests/manifest.json`에는 그 파일의 해시가 남았습니다. [첨부와 요청 저장 순서](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/main/maker/usecases.ts:508) · [첨부 삭제](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/main/maker/store.ts:138)
- **고칠 방향** — 새 요청 저장이 끝날 때까지 이전 첨부를 보관하고, 실패하면 이전 manifest가 가리키는 PNG를 복원합니다. 비우기와 다른 스케치로 교체하기에 같은 처리가 필요합니다.

### P3 · 작성 화면은 해시가 달라진 초안 PNG도 정상 스케치로 엽니다

- **재현** — `.sketch/<해시>.png`의 이름을 유지한 채 내용만 다른 정상 PNG로 대체하면, 편집기가 사용하는 `makerImage`는 바뀐 그림을 반환합니다. 요청 미리보기는 같은 파일을 해시 불일치로 거부합니다. 사용자가 편집기에서 한 획을 더하고 저장하면 바뀐 그림이 새 초안이 됩니다. [편집기에서 PNG 열기](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/renderer/assets/maker/SketchCanvas.tsx:31) · [미리보기의 해시 검사](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/main/maker/usecases.ts:371)
- **고칠 방향** — 편집기에서도 PNG의 크기와 해시를 검증한 뒤 캔버스에 표시합니다. 불일치하면 기존의 ‘저장한 그림을 열 수 없습니다’ 안내를 사용할 수 있습니다.

### P3 · 제작 시작 후 첨부가 손상되면 앱이 잠긴 동작을 복구 방법으로 안내합니다

- **재현** — 제작을 시작한 뒤 `sketch-ref.png`를 지우면 요청 미리보기와 01 검사에서 “앱에서 요청을 다시 저장하세요”라고 안내합니다. 같은 상태에서 요청 저장을 호출하면 시작 후 잠금으로 거부됩니다. [앱 안내](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/main/maker/usecases.ts:79) · [01 검사 안내](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/tools/make/status.py:143) · [요청 저장 잠금](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/main/maker/usecases.ts:472)
- **고칠 방향** — 시작 전에는 요청을 다시 저장하도록 하고, 시작 후에는 `requests/manifest.json`의 `sketchRefSha256`과 일치하는 PNG를 `sketch-ref.png`로 복원하도록 안내합니다.

### 확인한 동작

작은 재현 20건 중 **통과 15건, 실패 5건, 건너뜀 0건**입니다. 실패 5건은 위 발견에 각각 대응합니다.

- **저장과 잠금 5건 통과** — PNG와 해시 저장, 옵션에서 스케치 값을 생략했을 때 기존 선택 유지, 초안만 비웠을 때 기존 요청 첨부 보존, 다시 저장했을 때 첨부 제거, 제작 시작 후 비우기 거부를 확인했습니다.
- **첨부와 호환성 9건 통과** — `gen.sh`의 인자 구성에서 뼈대 → 스케치 → 파생 후보 → 그림체 순서와 중복 제거를 확인했습니다. 스케치 없는 캐릭터와 프롭의 기존 첨부 순서도 유지됐습니다. 캐릭터·아이템·프롭의 기존 요청문은 `main`과 같았고, Python의 01 검사는 정상 첨부를 허용하고 누락·변경된 첨부를 거부했습니다.
- **04 비교 1건 통과** — 초안 PNG를 제거한 상태에서도 04는 요청에 저장된 스케치와 선택한 2번 디자인, 기존 02 픽셀 결과를 반환했습니다. 저장 호출은 0회였습니다. 화면의 펼치기·접기는 별도 이벤트 처리기가 없는 `<details>`입니다. [04 비교 화면](/Users/iyeonghyeon/agent-lab/game-workbench-w13-a/app/src/renderer/assets/maker/TouchReview.tsx:38)

전체 시험, Electron 화면 실행, 실제 이미지 생성은 생략했습니다. 작업공간이 읽기 전용이어서 리뷰는 이 답변으로 전달합니다.