# aixel 가져오기 약속 (M3)

> game-workbench는 aixel에서 보낸 에셋과 동작을 설치합니다. 방은 앱에서 직접 등록합니다. 이전에 등록한 에셋의 위치와 게임 소유 필드는 이어서 사용합니다.

가져오기 화면(M3-import-ui)과 합치기 코어(M3-merge)가 함께 쓰는 타입입니다. 타입은 `app/src/shared/aixelImport.ts`에 있습니다. 기획 5-4절과 묶음 규격 `export-bundle-spec.md`를 따릅니다. 이 문서는 타입만으로는 알 수 없는 규칙을 적습니다.

## 누가 무엇을 만드는가

| 타입 | 만드는 쪽 | 쓰는 쪽 |
|---|---|---|
| `AixelImportPlan`, `AixelImportResult` | M3-merge의 `planAixelImport(bundle, game)`, `applyAixelImport(game, request)` (`app/src/main/assets/aixelImport.ts`) | 가져오기 화면, 명령 줄 `aixel-import.js` |
| `AixelLibraryView`, `AixelNotices` | M3-import-ui (라이브러리 `exports/`를 훑고, 설치한 에셋마다 등록 기록과 견줌) | 가져오기 화면 왼쪽 목록, 에셋 목록, 등록 화면 |
| `AixelGameProfile`, `AixelProfileWrite` | M3-import-ui (라이브러리 `profiles/<gameId>.json`을 씀) | aixel(읽기만) |
| `AixelManagedLock` | 개별 이전은 aixel `migrate`, 일괄 이전은 game-workbench (`art/make/<제작 이름>/aixel-managed.json`) | 제작 화면 잠금, M3-merge의 이어받기 |

## 비교의 기준(지난 설치)

셋을 비교합니다. 지난 설치, 지금 게임 파일, 새 묶음입니다. 지난 설치는 두 곳에서 옵니다(`AixelBase`).

- `import`: 지난 aixel 가져오기의 완료 일지 `files[].after`. M3-merge는 설치할 때 설치한 파일의 기준 사본을 `.workbench/aixel-imports/<assetId>/` 아래에 남기고, 그 사본으로 그림의 칸 수를 셉니다. 사본이 없는 옛 설치는 `pixels`와 `images.base`가 `null`이고, 화면은 칸 수 없이 「둘 다 고침」만 보입니다.
- `migrate`: 게임 파일은 잠금 파일의 `gameFiles`와, 새 묶음 파일은 이전 때 내보낸 `bundleFiles`와 비교합니다. 옛 잠금 파일에 `bundleFiles`가 없으면 양쪽에 `gameFiles`를 씁니다. 기준 그림 바이트가 없으면 `pixels`와 `images.base`는 `null`입니다.

## 파일마다 비교 (`AixelFileCompare.state`)

| 상태 | 조건 | 설치 때 |
|---|---|---|
| `unchanged` | 게임 = 기준, 묶음 = 기준 | 그대로 |
| `game-changed` | 게임만 바뀜 | 게임 것 지킴 |
| `bundle-changed` | 묶음만 바뀜 | 새 판으로 씀 |
| `both-changed` | 둘 다 바뀌었고 서로 다름 | 고를 것(`file`) |
| `bundle-added` | 묶음에만 있음 | 새로 씀 |
| `bundle-removed` | 기준에 있었는데 묶음에 없음 | 그 동작의 `removed-motion` 답을 따름 |
| `game-owned` | 짝 그림, 묶음의 `keyPoses.file`로 쓰이지 않는 `references/` 파일, 게임이 더한 파일 | 손대지 않음 |

둘 다 바뀌었지만 결과 바이트가 같으면 `unchanged`로 봅니다. `asset.json`은 파일로 고르지 않습니다. 제작 필드는 새 판으로, game-workbench 필드는 게임 것으로 합치고(5-3절 표), 동작 단위 결정만 고를 것으로 냅니다.

## 동작 짝 (`AixelMotionPair`)

동작은 `motionId`로 맞춥니다. 게임 쪽 `motionId`는 등록 표식 `.workbench-registration`의 `motions`나 잠금 파일의 `motions`에서 읽습니다. `motionId`가 없는 게임 동작은 게임에서 만든 것(`game-only`)이고 그대로 둡니다.

- `renamed`: 같은 ID, 다른 이름. 이름만 바꾸고, 그 동작 이름을 쓰는 스킬과 반응도 새 이름으로 고칩니다.
- `removed`: 지난번에 설치했는데 새 판에 없음. 고를 것(`removed-motion`)을 냅니다. `uses`에 그 동작을 쓰는 스킬과 반응, 그림 경로를 저장한 방의 판과 게시본을 담아, 지우면 무엇이 끊기는지 화면이 보여 줍니다.
- `frameMap`: 게임의 몇 번째 컷이 새 판의 몇 번째 컷인지(0부터). 사라진 컷은 `null`. 코어가 알 수 없으면 배열 대신 `null`을 넣고, 화면은 두 줄을 화살표 없이 보입니다. 묶음 v1에는 컷 ID가 없으므로 같은 순번을 같은 컷으로 봅니다(8컷 → 6컷이면 `[0, 1, 2, 3, 4, 5, null, null]`). 컷 ID는 M4에서 넣습니다.

## 고를 것 (`AixelImportChoice`)

설치 전에 사용자가 필수 항목에 모두 답해야 합니다. 필수 답이 빠지면 `applyAixelImport`는 아무것도 쓰지 않고 `needs-choices`를 돌려줍니다.

| 종류 | 언제 냄 | 답 |
|---|---|---|
| `file` | 파일이 `both-changed`. 단, 그 동작에 `lost-frames`가 있으면 내지 않음 | `keep-game` / `take-bundle` |
| `file` (`propLayers`) | 정지 또는 레이어 소품의 새 판을 받을 때, 어느 한 판에 레이어가 있고 게임에서 첫 컷, 소품 정보나 레이어를 고침 | `keep-game`(기본값, 설치한 판 유지) / `take-bundle`(「묶음 판으로 바꾸기」) |
| `file` (`tileMotion`) | 타일셋의 지난 판이나 새 판에 `motion/`이 있고 게임에서 첫 컷 그림, `tileset.json`이나 `motion/` 파일을 고침. 파일마다 따로 묻지 않고 이 한 줄만 냄 | `keep-game`(기본값, 설치한 판을 통째로 유지) / `take-bundle`(「묶음 판으로 바꾸기」, 첫 컷과 `motion/`을 모두 새 판으로) |
| `lost-frames` | 새 판의 동작 컷이 줄었고, 게임 값(`AixelFrameValue`)이 사라질 컷을 가리킴. 게임에서 그 시트를 고치지 않았어도 냄 | `keep-game`(옛 시트와 값을 모두 지킴) / `move`(값마다 새 컷 번호) / `drop`(새 판으로 바꾸고 그 값을 지움) |
| `removed-motion` | 동작이 `removed` | `keep` / `delete` |
| `hand` | 게임에서 `hand`를 고쳤고 새 판의 `hand`와 다르며, 새 판에서도 `hand`를 고쳤거나 게임의 손 위치가 새 컷 수 또는 크기에 맞지 않음 | `keep-game` / `take-bundle`. `keepGameDisabledReason`이 있으면 이유를 표시하고 `take-bundle`만 허용 |

`hand` 답은 새 판의 동작을 적용할 때 쓰입니다. `file`이나 `lost-frames`에서 기존 동작 전체를 유지하면 그 동작의 손 위치도 유지합니다.

가져온 아이템을 방에 놓으면 「해 보기」에서 주인공 발밑 점이 배치점에서 반 칸 이내(32px 타일에서 이웃 칸 중심까지 거리의 절반인 16px)에 올 때 줍습니다. 그림 크기와 투명 여백은 이 거리에 영향을 주지 않습니다.

가져오기는 동작의 `hand.hands`, 선택 필드 `hand.sideUnknown`, 아이템의 `item.json.hold`를 등록 데이터에 저장합니다. 삭제 컷의 손 위치는 `hand.frames`, `hands.left`, `hands.right` 모두에서 찾습니다. 삭제 컷을 옮기면 그 컷에 좌표가 있는 배열에서 목적지의 좌표를 덮어씁니다. 기본 손 좌표가 이동할 때 해당 컷의 좌우 미상 표식도 이동합니다. 새 묶음의 손 데이터를 쓰는 경우에도 명시한 컷 이동을 적용합니다. 아이템의 이전 묶음 `hold`는 설치값과 따로 기록합니다. 그 뒤 잡는 점 등 다른 정보만 바뀌면 `keep-game`으로 남긴 손과 앞뒤 순서를 유지합니다.

장비를 그릴 때 게임에서 찍은 손(`hand.source: "marked"`)은 위치, 자세, 앞뒤 순서까지 우선합니다. 자동 손은 먼저 아이템이 고른 손의 좌표를 찾습니다. `hands` 객체에서 고른 손의 좌표를 찾지 못했을 때 해당 컷의 `sideUnknown`이 `true`이면 `hand.frames`를 씁니다. 배열이 없거나 해당 값이 `false`이면 그 컷에서 아이템을 숨깁니다. `hands` 필드가 없는 옛 묶음과 손을 고르지 않은 아이템은 `hand.frames`를 씁니다. 아이템의 `hold.layer`는 자동 손의 앞뒤 순서를 덮어씁니다.

`AixelFrameValue`가 가리키는 게임 값은 `asset.json` 동작의 `hurtboxes`(`from`, `to`), 스킬 파일의 `activeStart`·`activeEnd`·`hitFrame`과 `hitboxes[].from`·`to`, 소리와 이펙트의 `frame`입니다. 컷 번호는 모두 0부터 세고, 끝 컷을 포함합니다.

`move`의 `moves`에는 그 고를 것에 든 값마다 새 컷 번호가 있어야 합니다. 새 판의 컷 수를 넘는 번호는 `needs-choices`로 거절합니다. 옮긴 범위의 자리와 크기는 가져온 뒤 게임에서 다듬습니다(시안 4-1b).

## 계획 해시

`planHash`는 묶음 해시, 계획을 만들 때 읽은 게임 파일 모두(등록 폴더 파일, 등록 기록, 잠금 파일, 동작을 가리키는 스킬 파일, 설정)의 해시, 고를 것 목록으로 만듭니다. `applyAixelImport`는 계획을 다시 만들어 해시를 견주고, 다르면 아무것도 쓰지 않고 `stale`을 돌려줍니다. 화면은 그때 계획을 다시 읽고, 같은 `id`의 고를 것이 남아 있으면 아직 유효한 답을 이어 씁니다.

캐릭터 묶음의 `goal`과 옛 묶음의 `shadow`는 묶음 해시에 넣지 않습니다. 그림에 구운 발밑 그림자는 그림 파일 해시에 반영됩니다.

## 설치와 결과

설치는 지금 등록 트랜잭션과 복구를 그대로 씁니다. 설치 중 앱이 꺼지면 다음에 라이브러리 목록을 읽을 때 복구하고, 끝낸 것을 `AixelLibraryView.recovered`에 담습니다.

| `status` | 뜻 | 화면 |
|---|---|---|
| `installed` | 첫 설치. `gameValues`의 이름, 역할, 게임 배율을 함께 씀 | 4-2c |
| `updated` | 더 높은 판을 합쳐 씀. `received`, `kept`는 4-1c의 두 칸에 그대로 보일 한국어 줄 | 4-1c |
| `kept-installed` | 사용자가 게임의 소품 판이나 타일셋 판을 유지해 설치한 판 번호와 파일을 그대로 둠 | 첫 컷을 고친 경우 「게임에서 고친 첫 컷이 있어 새 레이어를 받지 않았습니다」, 타일 그림을 고친 경우 「게임에서 고친 타일 그림이 있어 움직임을 받지 않았습니다」 |
| `already-installed` | 같은 판, 같은 내용 | 4-1d |
| `stale` | 계획을 본 뒤 게임이나 묶음이 바뀜 | 계획 다시 읽기 |
| `needs-choices` | 답이 빠졌거나 맞지 않음 | 남은 고를 것 표시 |
| `needs-room-approval` | 새 판으로 규격이 바뀌며, 바뀐 규격이 에셋을 쓰는 방과 다름 | 방 이름과 칸 크기·시점 차이를 확인한 뒤 가져오기 |
| `failed` | 설치 거절이나 되돌림. `unchanged: false`면 게임을 다시 읽어야 함 | 4-4, 「다시 시도」 |

처음 가져오는 캐릭터는 aixel 목표가 `move`이고 걷기 이름의 동작이 있으면 주인공을 제안합니다. 나머지는 적을 제안합니다. `goal`이 없거나 알려진 값이 아니면 「aixel 목표 모름」으로 표시합니다. 이미 가져오거나 이전한 캐릭터의 게임 값은 이어받습니다.

새 캐릭터 묶음은 발밑 그림자를 굽지 않습니다. Workbench는 옛 묶음에 `shadow: "baked"`가 있으면 게임의 `asset.json`에 `bakedShadow: true`를 기록합니다. 이 표식은 게임에 설치한 그림에 발밑 그림자가 이미 그려져 있음을 나타냅니다.

게임과 묶음 중 한쪽에만 발밑 그림자가 있으면 모든 방향 그림과 동작을 함께 교체해야 합니다. 게임에 남는 그림이 있으면 가져오기를 막고 파일 이름을 보여 줍니다. 빠진 방향 그림과 동작은 aixel에서 함께 보내야 합니다. 이전에 남겨서 게임에서만 관리하는 동작은 같은 이름으로 다시 보내도 덮어쓰지 않습니다.

모두 교체할 수 있으면 가져오기 화면에서 어느 쪽에 그림자가 있는지 알려 주고, 교체할 그림에서는 「게임 쪽 선택」을 막습니다. 취소하면 손수정과 등록본을 그대로 둡니다. 「가져오기」를 눌러야 묶음의 그림과 발 줄을 함께 설치하고 표식도 맞춥니다. 그림자를 굽지 않은 묶음을 받으면 표식을 지웁니다.

캐릭터 가져오기 결과의 「게임 연결」은 게임이 남긴 동작을 포함해 실제로 설치된 동작을 보여 줍니다. 이동과 공격에는 게임의 동작 이름 설정을, 대기에는 Godot과 같은 대기 이름 목록을 씁니다.

탑뷰와 쿼터뷰에서 대기 그림은 보는 방향의 대기 동작, 그 방향의 `기준그림-<방향>`, 기준 방향 대기 동작 순으로 찾습니다. 방향 세트의 반전도 적용합니다.

이펙트는 가져올 때 그림도 굽습니다. 한 이펙트의 값과 구운 그림은 같은 트랜잭션으로 설치합니다. 스킬 그림 묶음은 이펙트를 하나씩 설치하고 모두 끝난 뒤 묶음을 등록합니다. 도중에 실패하면 이미 설치한 이펙트는 남고, 다시 시도하면 그 이펙트를 건너뜁니다.

레이어 소품은 첫 컷, `prop.json`, 레이어 목록과 모든 시트를 한 트랜잭션에서 설치합니다. 새 판을 받으면 이전에 설치한 시트 중 새 목록에서 빠진 것만 지웁니다. 게임에서 고친 첫 컷은 트랜잭션의 원본 보관 위치에 남깁니다.

레이어 이펙트(M38, 갈래 `layers`)는 값 이펙트 설치 길(`buildValueEffectPlan`, `persistValueEffect`)로 설치합니다. 스킬 그림 묶음 속 레이어 이펙트도 같습니다. 규칙은 aixel 약속 `docs/contracts/m38-effect-layers.md` 6-1, 6-2절이 기준입니다.

- 게임에서 `effect.json`을 고쳤으면 값 이펙트처럼 `file` 하나(`file:effect.json`)를 냅니다. 답은 `effect.json`과 `layers/*.png` 한 묶음에 걸립니다. `keep-game`(기본값)은 설치한 판을 통째로 두고, `take-bundle`은 둘 다 새 판으로 바꿉니다. 새 `effect.json`과 옛 레이어 그림이 섞인 상태는 만들지 않습니다. 바꿀 때 게임이 고친 `effect.json`은 트랜잭션의 원본 보관 위치에 남깁니다.
- 설치 기록 `record.files`에 `effect.json`과 모든 `layers/*.png`를 적습니다. 값 이펙트는 지금처럼 비워 둡니다.
- 지난 기록에 있고 새 판에 없는 `layers/*.png`는 지웁니다. 새 판이 값 이펙트(`values`)로 바뀌어도 같은 규칙이라 옛 레이어 파일이 남지 않습니다. 게임이 `layers/`에 따로 넣은 파일은 지우지 않습니다.
- 굽기 결과 `baked/latest.json`에 `layerFileHashes`와 `nativeValues: true`를 적습니다. 레이어 그림만 바뀐 판도 다시 굽습니다.
- 굽기는 `layers/` 시트의 컷 길이, `sheet.anchor`, 레이어 `scale`을 읽습니다. 픽셀 시트는 부착점을 기준으로 최근접 방식으로 크기를 바꾸고 한 변 4096px 이내에 컷을 다시 배치합니다. 게임 재생은 레이어 오프셋을 진행 방향에 맞춰 적용합니다. 투사체 몸통에 붙은 반복 시트는 비행이 끝날 때까지 재생합니다.

쿼터뷰 타일셋의 `tileset.json.quarterSides`는 [묶음 규격의 옆면 규칙](export-bundle-spec.md#쿼터뷰-바닥-옆면)으로 검사합니다. 다른 시점에 이 항목이 있거나 밝기·덮개 길이·색이 규격을 벗어나면 설치 전에 거절합니다. 원본 `tileset.json`을 그대로 설치하고 기존 파일별 손수정 선택과 이전 판 보관 절차를 유지합니다. 조각 크기, 기준점, 시트 파일 목록은 바뀌지 않습니다.

게임 설정의 두께가 바뀌면 해당 방을 다시 게임에 넣어 적용합니다. Workbench는 평지의 옆면을 `map-ground.png` 아래 여백까지 그리고 `map.json`의 `ground.size`에 실제 크기를 씁니다. 적용할 때만 `ground.floor`에 `{ thickness, styles }`를 기록합니다. `styles`는 지형 ID별 `quarterSides`입니다. Godot은 이 값으로 높은 바닥과 벽 밑단을 그립니다. 기존 게임에서는 이 동작을 지원하는 애드온(`map.gd`의 `QUARTER_FLOOR_API` 1 이상)으로 갱신합니다. 방 배치와 원본 묶음에는 게임 두께를 복사하지 않습니다.

움직이는 타일셋은 첫 컷 파일, `tileset.json`, `motion/` 파일을 한 트랜잭션에서 설치합니다. 첫 컷과 `motion/`이 다른 판인 상태는 만들지 않습니다. 새 판에서 빠진 `motion/` 파일과 `variants.png`는 지웁니다. 방 자료는 `motion/`을 컷마다 잘라 `RoomTiles.motion`으로 넘기고, 재료 해시에는 `tileset.json`, `tiles.png`, `lower.png`(47장), `variants.png` 다음에 `motion/` 파일을 같은 순서로 넣습니다. 옆면은 첫 컷에서 굽습니다. `quarterSides`가 있는 움직이는 타일셋의 노출될 앞 가장자리는 [묶음 규격](export-bundle-spec.md#쿼터뷰-바닥-옆면)에 따라 모든 컷에서 같은 위치와 RGBA를 유지합니다. 이 조건은 에셋 제작에서 확인합니다.

`status: 'blocked'` 계획(낮은 판, 같은 판의 다른 내용, 다른 라이브러리의 같은 ID, 읽을 수 없는 묶음)은 `why`를 그대로 보이고 가져오기 버튼을 끕니다.

가져오기 목록은 묶음에 든 타일셋·벽 세트의 칸 크기와 시점, 소품·재질의 칸 크기를 게임의 현재 제작 설정과 비교합니다. 차이를 알리고 가져오기는 허용합니다. 옛 방에서는 그 방의 규격에 맞는 에셋을 쓸 수 있습니다.

벽 세트는 `wall.json`의 `version`, `view`, `shape`를 함께 봅니다(`wallFormat`). [형식 판별 표](export-bundle-spec.md#형식-판별)에 없는 조합이나 판 1·2에 `shape`를 붙인 묶음은 「가져오기 불가」로 표시합니다. 세 값과 까닭, 앱을 새로 받으라는 안내를 보입니다. 한꺼번에 가져오기는 그 묶음만 건너뜁니다.

- 기존 쿼터뷰는 판 1, 위에서 본 「앞면만」은 [판 2](export-bundle-spec.md#위에서-본-벽-세트-w93)입니다. 기존 쿼터뷰 묶음을 자동 변환하지 않습니다. 이미 설치한 벽 세트와 `wallFormat`이 다르면 칸 크기가 같아도 교체를 막습니다. aixel에서 다른 이름의 새 세트로 만들어 보내야 합니다.
- [위에서 본 상자 벽](export-bundle-spec.md#위에서-본-상자-벽-세트-w95)은 판 3, `view: "top-down"`, `shape: "box"`입니다. `boxWallPictureSizes`로 `walls.png`(12T × nT)와 선택 그림 `shade.png`(4T × T)를 검사합니다. T는 칸 크기, n은 변형 수입니다. `shade`를 적었으면 그림이 있어야 합니다.
- [쿼터뷰 상자 벽](export-bundle-spec.md#쿼터뷰-상자-벽-세트-w96)은 판 3, `view: "quarter"`, `shape: "box"`입니다. `readQuarterBoxWallOutput`이 짝수 칸 크기, 두 높이, 기준점, 12열의 순서와 변형을 검사합니다. `quarterBoxWallPictureSizes`에 맞춰 `walls.png`(12T × 4Tn)를 검사합니다. 옛 묶음에 `shade`가 있으면 네 조각과 `shade.png`(4T × T/2)를 검사하고 보존합니다. 새 묶음은 두 항목을 생략합니다.

가져오기 목록은 벽 세트의 시점이 게임 시점과 다르면 「이 게임의 지금 제작 설정과 다릅니다 · 시점(묶음 탑다운, 게임 쿼터뷰)」처럼 알리고, 가져오기는 허용합니다. 그런 벽 세트는 가져온 뒤 「방에 놓기」 대신 같은 까닭과 다음 할 일(aixel에서 다시 만들기)을 보입니다. 방 편집은 시점이나 칸 크기가 방과 다른 벽 세트를 지금처럼 까닭(「시점이 방과 다릅니다」)과 함께 쓰지 않습니다. 옆보기 게임에는 벽 세트가 없습니다. 위에서 본 방의 벽과 출구의 `frameFlip`은 이를 그리는 애드온(`map.gd`의 `TOP_WALL_API` 1 이상)이 있어야 게임에서 보입니다. 위에서 본 상자 벽, 벽 그늘, 바닥 층 문틀(`exitLayer: "floor"`)은 `BOX_WALL_API` 1 이상이 있어야 보입니다. 쿼터뷰 상자 벽이나 그 그늘을 쓰는 방은 `BOX_WALL_API` 2 이상이 필요합니다. 앱은 방이 실제로 쓰는 것만 따져(`wallAddonNeeds`) 모자란 표식이 있는 게임에 방을 넣을 때 애드온 갱신을 먼저 안내합니다. W93 방은 `BOX_WALL_API`가 없는 지금 애드온으로 계속 열립니다([맵 설계 2-6절](../map-wall/design.md#위에서-본-상자-벽-w95)).

W96 쿼터뷰 문틀은 `exitWallHeight`(high 또는 low)와 방향, 상태를 한 벌 안에서 함께 구분합니다. 현재 `quarterBoxExitFrames`가 높이별로 검색합니다. `exitWallHeight`가 있는 소품의 가져오기와 방 리소스 연결은 다음 GW 작업에서 지원합니다. 그림 크기와 기준점, 누락된 그림 처리는 [문틀 규격](export-bundle-spec.md#쿼터뷰-상자-벽-세트-w96)을 따릅니다. 문틀 소품의 `exitSide`는 `side-right`까지 네 값을 받고, `exitLayer`는 `"floor"`만 받습니다. 다른 값은 그 소품을 「가져오기 불가」로 막습니다. 문틀 벌을 다시 가져와 `side-right` 그림이 더해져도 이미 방에 놓인 출구의 문틀은 바꾸지 않습니다([맵 설계 2-4절](../map-wall/design.md#2-4-출구와-문틀)).

설치한 에셋을 바꿀 때는 고른 파일을 합친 뒤 지금 설치된 판과 규격을 비교합니다. 규격이 바뀌면 그 에셋을 쓰는 작업 중인 방과 게임에 넣은 방을 확인합니다. 새 규격이 방과 다르면 방 이름과 차이를 알리고, 사용자가 확인한 뒤에 씁니다. 확인할 때 읽은 차이가 설치 직전 달라졌으면 다시 확인합니다. 한꺼번에 가져오기는 확인이 필요한 에셋을 건너뛰고, 나머지를 가져온 뒤 건너뛴 항목과 까닭을 표시합니다.

명령 줄 `aixel-import.js`도 같은 두 함수를 씁니다. 필수로 고를 것이 있으면 목록을 JSON으로 보이고 멈춥니다. 새 판으로 규격이 바뀌고 그 규격이 사용 중인 방과 다르면 방 이름과 차이를 보이고 앱의 가져오기 화면에서 확인하도록 안내합니다. 그 외에는 기본값을 적용합니다.

## 새 판 알림

`AixelNotices`는 설정의 라이브러리 폴더에서 기존 묶음과 아래 받는 게임별 묶음을 읽고, 설치한 aixel 에셋(등록 표식의 `source`나 잠금 파일)보다 높은 `exportVersion`이 있는 것만 담습니다. 에셋 목록과 등록 화면은 「aixel 새 판 v3 · 가져오기에서 보기」처럼 글로 보입니다. 라이브러리가 없거나 읽을 수 없으면 `library: null`, 알림은 없습니다.

## 게임 프로필

`floorThickness`는 쿼터뷰 게임의 선택 항목입니다. 1~64px이면 게임 프로필에 쓰고, 0이거나 다른 시점이면 생략합니다. aixel은 누락된 값을 0으로 읽습니다.

`AixelGameProfile`은 묶음 규격의 「게임 프로필」 절과 같습니다. 제작 내용이 바뀌면 `version`을 올려 쓰고, 제작 내용과 표시 이름이 모두 같으면 `unchanged`를 돌려줍니다. 게임 설정이 바뀌거나 캐릭터가 새로 등록되면 다시 쓰고(설정에서 자동을 끌 수 있음), 버튼으로도 씁니다.

`name`과 `folderName`은 선택 항목입니다. Workbench는 기존 프로필 쓰기 시점에 빠진 `folderName`을 채웁니다. 표시 이름만 추가되거나 바뀌면 같은 `version`으로 저장합니다.

## 이전 잠금

개별 이전의 `aixel migrate`는 `aixel-managed.json` v1을 씁니다. 등록에 aixel `source`가 아직 없으면 첫 가져오기는 표식의 `gameFiles`로 기존 폴더를 이어받습니다(`base: 'migrate'`).

일괄 이전에서는 game-workbench가 기존 폴더를 채택하고 재생을 확인한 뒤 같은 v1 표식을 씁니다. `gameFiles`는 채택한 등록 기준 해시이며 `bundleFiles`는 발행한 묶음의 해시입니다. 이미 `source`와 등록 기록이 있으므로 다음 가져오기는 그 기록을 기준으로 비교합니다.

미등록 제작 폴더는 일괄 이전 때 별도의 `aixel-draft.json`을 씁니다. 제작 화면과 자동 실행은 두 표식 모두 「aixel에서 관리」로 읽습니다. 가져오기는 초안 표식을 이어받기 대상으로 읽지 않으므로, 나중에 aixel에서 내보낸 첫 판은 새로 등록합니다.

## 받는 게임을 지정한 캐릭터

목록·새 판 알림·바로 열기와 가져오기는 `exports-by-game/<현재 gameId>/<assetId>/export.json`을 우선합니다. 같은 캐릭터의 기존 `exports/<assetId>/`는 중복 표시하지 않습니다. 별도 묶음이 없을 때에는 기존 방식대로 제작 프로필이 없거나 현재 게임과 같은 묶음을 표시합니다. 기존 자료는 옮기지 않습니다.

`targetProfile`은 받는 게임이고 `profile`은 제작 출처입니다. 받는 게임과 현재 게임 또는 저장 경로가 다르면 직접 경로로 요청해도 설치하지 않습니다. 등록 출처는 기존 `libraryId`와 `assetId`를 유지합니다. CLI는 게임 폴더의 `.workbench/game-id.json`에서 받는 게임을 확인합니다. 대상이 지정된 묶음은 이 ID가 없거나 다르면 설치하지 않습니다. 등록 표시에는 제작 프로필과 받는 게임을 모두 남깁니다. 같은 묶음 번호에서 몸 설정 번호나 대상이 달라지면 내용이 바뀐 것으로 봅니다.

첫 설치 배율은 현재 게임 설정의 사람 기준 키를 제작 당시 기준 키로 나눈 값입니다. 예를 들어 48px를 기준으로 그린 60px 보스를 32px 게임에 설치하면 40px로 보입니다. 제작 기준 키는 `bodySize.personHeight`, `creationHeight`, 제작 프로필의 같은 판 순으로 찾습니다. 셋 다 없을 때만 그림에서 잰 키나 길이를 사용합니다. 정수배가 아니면 경고합니다. 갱신은 설치한 이름·역할·배율과 게임 손수정 비교 절차를 유지합니다.
