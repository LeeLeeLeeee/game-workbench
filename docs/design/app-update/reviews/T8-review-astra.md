P1 1건, P2 6건, P3 1건

### P1 · 쿼터뷰 참조와 픽셀 변환이 서로 다른 키를 사용합니다

**재현** — 쿼터뷰에서 기본 거미를 고릅니다. 바닥과 접촉 표시를 제외한 참조 몸체는 논리 픽셀로 **161×102**입니다. 그런데 01 요청은 키를 **60px**로 지시하고, 02도 옆모습 뼈대의 키인 60px에 맞춰 축소합니다. 모델이 참조의 비율을 정확히 따라도 완성된 거미는 참조에서 바닥 한 칸과 비교한 크기의 약 59%가 됩니다. [usecases.ts:351](/Users/iyeonghyeon/agent-lab/game-workbench-w1-settings/app/src/main/maker/usecases.ts:351) · [requests.ts:259](/Users/iyeonghyeon/agent-lab/game-workbench-w1-settings/app/src/shared/maker/requests.ts:259) · [pixel.py:439](/Users/iyeonghyeon/agent-lab/game-workbench-w1-settings/tools/make/pixel.py:439)

**고칠 방향** — 쿼터뷰에서 투영한 몸체의 크기와 접지 위치를 한 번 계산해 참조 PNG, 01의 크기 지시, 02의 배치에 함께 쓰세요. 거미처럼 다리가 깊이 방향으로 넓게 퍼지는 견본으로 변환 뒤에도 바닥 한 칸 대비 크기가 유지되는지 검사할 수 있습니다.

### P2 · 사람 견본에서 몸통과 팔이 합쳐지고 무릎·팔꿈치 표식이 사라집니다

**재현** — `T8-side.png`와 `T8-quarter.png`의 편한 자세를 비교합니다. 쿼터뷰에서는 두 발이 서로 다른 높이에 놓여 깊이 차이가 읽힙니다. 반면 머리와 어깨의 경계가 희미하고 가까운 팔은 몸통과 같은 회색 덩어리로 이어집니다. 뼈 18개의 빨간 관절 표식 중 최종 그림에 남는 것은 중앙의 3개뿐입니다. 요청은 모델에게 이 그림의 몸 두께와 팔다리 위치를 따르라고 합니다. 현재 테스트는 윗면 색이 한 픽셀이라도 있고 접촉 표시가 여러 행에 걸치면 통과합니다. [T8-quarter.png](/Users/iyeonghyeon/agent-lab/game-workbench-w1-settings/docs/design/app-update/notes/T8-quarter.png) · [stickFigure.ts:215](/Users/iyeonghyeon/agent-lab/game-workbench-w1-settings/app/src/shared/maker/stickFigure.ts:215) · [maker-quarter-characters.test.ts:46](/Users/iyeonghyeon/agent-lab/game-workbench-w1-settings/app/tests/unit/maker-quarter-characters.test.ts:46)

**고칠 방향** — 몸의 면을 먼저 그린 뒤, 카메라 쪽에서 보여야 하는 어깨·팔꿈치·무릎의 경계와 관절을 표시하세요. 같은 자세에서 정수리, 가까운 어깨, 무릎이 구분되는지 검사하면 지금 견본의 문제를 잡을 수 있습니다.

### P2 · 정상적인 쿼터뷰 네발·여덟발 캐릭터에 다리 누락 경고가 뜹니다

**재현** — 기본 네발짐승과 거미의 쿼터뷰 참조에서 바닥과 접촉 표시를 제거하고 몸체를 `feet_check`에 넣었습니다. 결과는 각각 **뼈대 4개 / 그림 1덩어리**, **뼈대 8개 / 그림 1덩어리**였습니다. 검사가 그림 맨 아래 네 줄만 훑어서, 화면 위쪽에서 땅에 닿은 발은 세지 못합니다. 후보 선택은 가능하지만 검토자에게 다리가 빠졌다는 경고를 줍니다. [quality.py:183](/Users/iyeonghyeon/agent-lab/game-workbench-w1-settings/tools/make/quality.py:183) · [quality.py:233](/Users/iyeonghyeon/agent-lab/game-workbench-w1-settings/tools/make/quality.py:233)

**고칠 방향** — 쿼터뷰에서는 각 발끝을 화면에 투영한 위치 주변에서 접촉을 검사하세요. 모든 발이 있는 거미와 한 발을 지운 거미를 짝으로 테스트하면 오경고와 실제 누락을 함께 확인할 수 있습니다.

### P2 · ‘팔다리 없음’에서 몸통 뼈를 하나 추가하면 다리를 그리라는 지시가 돌아옵니다

**재현** — ‘팔다리 없음’을 고르고 뼈대 편집에서 몸통에 자식 뼈 하나를 추가합니다. 두 뼈 모두 `torso`인데, 뼈가 정확히 하나여야 한다는 조건 때문에 ‘팔다리 없음’ 판정이 풀립니다. 01 요청에 `grounded leg tips`와 `near and far limbs`가 들어가고, 참조도 관절과 뼈 선을 그립니다. [templates.ts:36](/Users/iyeonghyeon/agent-lab/game-workbench-w1-settings/app/src/shared/maker/templates.ts:36) · [requests.ts:234](/Users/iyeonghyeon/agent-lab/game-workbench-w1-settings/app/src/shared/maker/requests.ts:234)

**고칠 방향** — 몸통을 여러 뼈로 나눠도 실제 팔다리를 추가하기 전까지는 선택한 몸 모양을 유지하세요. 몸통 두 마디짜리 먹물방울로 요청문과 참조를 함께 검사하세요.

### P2 · 게임의 한 칸 크기를 바꾸면 미리보기와 실행에 쓰는 참조가 달라집니다

**재현** — 쿼터뷰 24px에서 캐릭터 요청을 저장한 뒤, 실행 전에 게임 설정의 한 칸 크기만 64px로 바꿉니다. 미리보기는 64px로 다시 그리지만 저장한 `skeleton-ref.png`는 24px입니다. 앱과 실행 전 검사 모두 시점만 비교하므로 재저장 안내 없이 이전 그림으로 실행할 수 있습니다. [usecases.ts:343](/Users/iyeonghyeon/agent-lab/game-workbench-w1-settings/app/src/main/maker/usecases.ts:343) · [usecases.ts:550](/Users/iyeonghyeon/agent-lab/game-workbench-w1-settings/app/src/main/maker/usecases.ts:550) · [status.py:128](/Users/iyeonghyeon/agent-lab/game-workbench-w1-settings/tools/make/status.py:128)

**고칠 방향** — 쿼터뷰 요청을 저장할 때 한 칸 크기도 기록하고, 실행 전에는 변경 여부를 비교하세요. 이미 시작한 요청의 미리보기는 그 요청에 저장한 그림을 보여 주면 됩니다.

### P2 · 바닥 마름모가 같은 게임에서 공통 크기 기준이 되지 못합니다

**재현** — 한 칸을 24px로 놓고 편한 자세를 비교하면 마름모의 좌우 꼭짓점 간 거리가 사람 **24px**, 팔다리 없는 몸 **48px**, 거미 **240px**입니다. 모두 내부 칸 표시가 없는 마름모 하나로 보입니다. 허용값인 26px에서는 사람 마름모의 폭이 **28px**가 되어 한 칸의 배수도 맞지 않습니다. [stickFigure.ts:176](/Users/iyeonghyeon/agent-lab/game-workbench-w1-settings/app/src/shared/maker/stickFigure.ts:176) · [stickFigure.ts:193](/Users/iyeonghyeon/agent-lab/game-workbench-w1-settings/app/src/shared/maker/stickFigure.ts:193)

**고칠 방향** — 설정값 크기의 한 칸을 식별할 수 있게 그리고, 여러 칸을 차지하는 캐릭터에는 칸 경계를 표시하세요. 24px와 26px 양쪽에서 실제 꼭짓점 간 거리까지 검사하세요.

### P2 · 첫 에셋 양식을 연 뒤 만든 게임 팔레트가 양식에 반영되지 않습니다

**재현** — 팔레트 없는 새 게임에서 ‘새로 만들기’를 열고, 게임 설정에서 기본 24색 팔레트를 만든 뒤 설정을 닫습니다. 열려 있던 양식은 계속 ‘팔레트 없음’으로 표시하고 ‘만들기 시작’을 막습니다. 초기 팔레트는 양식을 열 때만 읽고, 설정 변경 구독에서는 시점과 한 칸 크기만 갱신합니다. [NewAsset.tsx:216](/Users/iyeonghyeon/agent-lab/game-workbench-w1-settings/app/src/renderer/assets/home/NewAsset.tsx:216) · [NewAsset.tsx:225](/Users/iyeonghyeon/agent-lab/game-workbench-w1-settings/app/src/renderer/assets/home/NewAsset.tsx:225) · [NewAsset.tsx:622](/Users/iyeonghyeon/agent-lab/game-workbench-w1-settings/app/src/renderer/assets/home/NewAsset.tsx:622)

**고칠 방향** — 게임 팔레트를 저장하면 열려 있는 새 에셋 양식도 기본값을 다시 읽게 하세요. 사용자가 그 에셋에서 직접 고른 팔레트는 유지해야 합니다.

### P3 · ‘탑다운’을 선택해도 캐릭터는 옆모습 요청을 받습니다

**재현** — 게임 설정의 ‘제작 시점’에서 ‘탑다운’을 고르고 캐릭터 요청을 엽니다. 설정은 저장되지만 캐릭터 요청에서는 `top-down`을 `side`로 바꿉니다. 설정 화면에는 이 적용 범위가 표시되지 않습니다. [SettingsDialog.tsx:274](/Users/iyeonghyeon/agent-lab/game-workbench-w1-settings/app/src/renderer/settings/SettingsDialog.tsx:274) · [usecases.ts:339](/Users/iyeonghyeon/agent-lab/game-workbench-w1-settings/app/src/main/maker/usecases.ts:339)

**고칠 방향** — 기존 탑다운 게임 설정을 그대로 읽으면서, 해당 선택이 캐릭터에 어떻게 적용되는지 선택란 옆에 표시하세요.

### 확인한 동작

- **옆모습 호환성** — ‘불씨 광부’의 실제 `wick_hero`, `coal_thrower`, `rock_crab` 사양으로 부모 커밋과 `fa82751`의 출력을 대조했습니다. 세 캐릭터의 요청문 **14개**와 참조 PNG **3개**가 각각 바이트 단위로 일치했습니다.
- **기존 설정과 부위 리그** — `tileSize`가 없는 기존 `_game.json`과 홀수 크기가 이미 저장된 파일은 읽힙니다. 쿼터뷰 부위 리그는 화면에 ‘옆모습에서 지원’이라는 이유를 표시하고, 요청 저장도 파일 쓰기 전에 막습니다. 이미 시작한 옆모습 캐릭터는 저장된 요청에 `view`가 없어도 옆모습으로 이어집니다.
- **카메라와 기본 먹물방울** — 01 지시는 몸 방향 45°와 카메라 하향 30°를 구분하고, 참조에서도 두 발의 깊이 차이가 보입니다. 편집하지 않은 ‘팔다리 없음’ 견본은 윗면·몸통·접촉면을 보여 주며 요청에서 팔·다리·손·발을 명시적으로 제외합니다. 실제 그림 모델의 생성 결과는 이번 리뷰에서 검증하지 않았습니다.
- **검증 범위** — 타입 검사와 요청·템플릿 단위 테스트 76개가 통과했습니다. 지정된 13개 테스트 파일 전체 실행은 394개 중 221개 통과, 173개 실패였습니다. 읽기 전용 환경에서 임시 폴더 생성이 `EPERM`으로 막혀 파일 기반 통합 테스트의 통과 여부는 확인하지 못했습니다. 변경분에 추가된 TypeScript `any` 타입은 없었고 작업 트리는 깨끗합니다.