# D1. 등록 에셋의 파일 소유권

기준은 Workbench `main`의 `755ecff`와 2026-11-27의 `ink-archive`, `ember-miner` 등록본이다. 두 게임과 재현 코드, 리뷰가 남긴 PCK를 읽기 전용으로 대조했다. 아래의 v2 동작과 통과 조건은 구현할 설계다.

## 1. 결론

**Workbench는 등록 대상을 확인한 뒤, 자신이 설치하거나 근거를 확인해 인수한 파일만 관리한다. 교체하려면 게임 파일의 현재 SHA-256이 마지막 설치값과 같아야 한다.** 파일을 게임에서 회수하려면 완전한 새 결과에서 그 파일이 의도적으로 빠졌고 기존 사용처도 보호된다는 근거가 더 필요하다. 이 규칙을 최초 등록, 재등록, ‘할 일’에 함께 적용한다. 그러면 정적 에셋의 루트 그림이 낡은 채 반영 완료로 표시되는 문제를 풀면서, 게임에서 손질한 Aseprite 파일과 기존 동작, Godot이 다시 쓴 `.import`를 보존할 수 있다. [현재 등록 코드](/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/assets/transfer.ts:113) · [등록 소유권 후속 과제](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/followups.md:5)

## 2. 무엇을 어디에 넣는가

### 2.1. 종류별 출력 계약 1판

제작 쪽 경로는 `<게임>/art/make/<이름>/`, 게임 쪽 경로는 `<게임>/<등록 폴더 설정>/<이름>/`을 기준으로 한다. `<이름>`은 제작 에셋의 ID다. 표에서 **같은 경로**는 단계 폴더까지 포함한 상대 경로 전체를 유지한다는 뜻이다. 예를 들어 `ore_cart`의 완성 그림은 게임 에셋 폴더 바로 아래 `ore_cart.png`에 들어간다.

| 종류와 마지막 단계 | 제작 쪽 → 게임 쪽 | 역할 | 게임에 새로 넣지 않는 예 |
|---|---|---|---|
| 부위 없는 캐릭터 `04-touch` | `04-touch/base.png` → `기준그림.png`<br>`04-touch/base.aseprite` → `04-touch/base.aseprite` | 확정 기준 그림, 편집본 | 단계 안의 중복 `base.png`, `checks.json`, `defects.md`, `hints.json`, `patches.json`, `outline-patches.json`, `references.json`, `touch.json` |
| 부위 있는 캐릭터 `06-parts` | `06-parts/recompose.png` → `기준그림.png`<br>`06-parts/rig.json`, `06-parts/parts/<부위>.json`, `06-parts/layers/<부위>.png`, `06-parts/<이름>.aseprite` → 각각 같은 경로 | 확정 기준 그림, 리그, 현재 슬롯의 부위와 레이어, 편집본 | 단계 안의 중복 `recompose.png`, `draw/`, `look/`, `edits.json`, `look.json`, `look-accepted.json`, 검토 그림 |
| 아이템 `05-item` | 루트 `<이름>.png`, `item.json`, `<이름>.aseprite` → 게임 루트의 같은 파일명 | 완성 그림, 아이템 정보, 편집본 | 단계 검사 기록 |
| 소품 `05-prop` | 루트 `<이름>.png`, `prop.json`, `<이름>.aseprite` → 게임 루트의 같은 파일명 | 완성 그림, 기준점·충돌 정보, 편집본 | 단계 검사 기록 |
| 재질 `05-material` | 루트 `tiles.png`, `material.json` → 게임 루트의 같은 파일명 | 완성 타일, 재질 정보 | `05-material/tiles.png`, 검사 기록, 지난 시도 |
| 타일셋 `05-tileset` | 루트 `tiles.png`, `lower.png`, `tileset.json`, `tiles.aseprite` → 게임 루트의 같은 파일명 | 완성 타일과 하단 그림, 타일셋 정보, 편집본 | `05-tileset/tiles.png`, `05-tileset/lower.png`, `harmonize.json`, `_stale-0054/` |
| 맵 `05-map` | 루트 `map.json`, `map-ground.png`, `map-preview.png` → 게임 루트의 같은 파일명 | 배치 결과, 바닥 그림, 맵 미리보기 | `05-map/placement.json`, 검사 기록. 타일셋은 원래 에셋이 관리하고 `generated/rooms/`의 확인 장면은 Godot 애드온이 관리한다. |

표의 파일과 확정 상태를 함께 검사한다. 필요한 파일이 빠졌거나 마지막 단계의 `outputs`가 비었으면 불완전한 결과로 멈춘다. 반대로 `outputs`에 이름이 실렸다는 이유만으로 검토 그림을 설치하지 않는다. `04-touch/base.aseprite`처럼 앱이 경로를 정해 여는 필수 편집본은 출력 목록에 따로 적히지 않아도 검사한다. `06-parts`의 `<부위>`는 `rig.json`의 `slots[].part`에서 구한다. `null` 슬롯에는 부위 파일이 필요하지 않다. [기준 그림 복사](/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/assets/transfer.ts:209) · [등록 편집본을 여는 경로](/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/assets/aseprite.ts:44) · [슬롯 검증](/Users/iyeonghyeon/agent-lab/game-workbench/tools/make/rig2d.py:63) · [정적 에셋의 사용처](/Users/iyeonghyeon/agent-lab/game-workbench/docs/asset-layout.md:49)

**참조 파일은 실제로 사용하는 경로를 보존한다.** `asset.json`의 `keyPoses.file`이 `references/walk/front.png`나 `references/_stale-walk.png`를 가리키면 그 상대 경로가 계약에 추가된다. 슬롯 이름이 `patches`면 `06-parts/parts/patches.json`도 실제 부위다. `05-material/_attempt-guide.png` 같은 추가 그림은 확정된 배포용 참조로 용도가 명시되면 그 경로로 설치하고 해시를 남긴다. 기존 완료 목록만으로 검토 그림과 구별할 수 없으면 미리보기에서 용도를 확인한다. 디렉터리 이름이나 파일명 접두어로 용도를 추정하지 않는다. [핵심 자세의 경로 계약](/Users/iyeonghyeon/agent-lab/game-workbench/docs/asset-layout.md:31) · [이름 때문에 손수정을 잃은 재현](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/reviews/T2-last-astra.md:11)

### 2.2. 최초 등록과 재등록의 권한

| 게임 쪽 파일 | 최초 등록 | 재등록 |
|---|---|---|
| 계약에 들어 있는 완성본·편집본·참조 | 새 에셋 경로에 설치하고 목적지별 해시를 기록한다. | 마지막 설치값과 같을 때만 교체한다. 관리 파일이 사라졌으면 `누락`으로 표시하고, 사용자가 복구를 선택하면 빈 경로만 채운다. |
| 등록 후 게임에서 손질한 파일 | 기존 동명 에셋은 먼저 연결 근거를 확인한다. | 게임본과 제작본을 모두 남긴다. 해당 경로를 바꾸거나 회수해야 하면 쓰기 전에 충돌을 표시한다. 무관한 손질은 그대로 두고 그 파일의 마지막 설치값도 유지한다. |
| 사용자 파일·출처 불명 파일 | 이미 있는 폴더를 이름이나 그림만 보고 인수하지 않는다. | 예정 경로 밖이면 보존한다. **새 결과가 그 경로를 요구하면 내용이 같아도 충돌**이다. 자동 인수는 3.2절의 검증된 v1 이전에만 허용한다. |
| Godot의 일반 `*.import` 파일 | 복사와 해시 기록에서 제외한다. | 변경·누락을 등록 차이로 세지 않는다. PNG를 옮겨도 옆의 `.png.import`는 제자리에 둔다. 짝이 없어진 `.import`도 재등록기가 정리하지 않는다. `portraits.import/`처럼 이름이 같은 디렉터리의 내용은 정상적으로 검사한다. |
| 제작 기록·중간본·옛 등록이 남긴 중복 파일 | 제작 폴더에 둔다. | 게임에 이미 있는 `checks.json`, `_stale-0054/`, 중복 기준 그림 등은 현재 바이트 그대로 둔다. 옛 해시가 있다는 사실만으로 회수하지 않는다. |
| 별도 등록한 동작 PNG·Aseprite, 효과 설정, 사용자 참조 | 최초 에셋 등록은 자기 출력만 설치한다. | 동작과 `asset-effects.json`은 각 기능이 관리한다. 에셋 등록기는 이들이 쓰는 경로를 보호하고 자신의 파일 목록으로 편입하지 않는다. |
| 공동 파일 `asset.json` | 제공된 레이아웃을 반영한다. 등록기가 직접 계산한 칸만 따로 기록한다. | 게임의 현재 JSON을 읽고 관리하는 칸만 병합한다. 수동 필드 판정은 3.3절을 따른다. |

새 리그에서 빠진 팔을 기존 `walk.keyPoses.file`이 여전히 쓰면, 게임 경로와 마지막 설치 해시를 v2 기록에 **기존 참조용**으로 남긴다. 새 동작은 현재 리그의 슬롯만 읽는다. 같은 팔이 다시 등장하면 게임본과 새 결과가 모두 마지막 설치값과 같을 때만 활성 부위로 되돌린다. 내용이 달라 기존 동작의 그림까지 바뀌면 충돌이다. 참조가 없고 회수가 승인된 파일은 보관소로 옮긴 뒤 활성 목록에서 뺀다. 이후 같은 이름을 다시 쓰려면 목적지가 비어 있어야 한다. [기존 동작의 레이어 유실 재현](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/reviews/T2-rereview-astra.md:9) · [현재 새 동작의 부위 복사](/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/assets/animation.ts:172)

## 3. 등록 기록과 v1 이전

### 3.1. 기록 위치와 판독 순서

| 위치 | 기록할 내용 |
|---|---|
| 제작 폴더 `art/make/<이름>/registered-v2.json` | `version: 2`, `outputContractVersion: 1`, 제작 에셋의 지속 ID `sourceId`, 해당 게임 등록의 `registrationId`, `asset`, `kind`, 게임 기준 상대 경로 `dir`, 최초·최근 완료 시각, 마지막 성공 세대 `revision`과 `transactionId` |
| 같은 기록의 `files` | 키는 **게임 에셋 폴더 기준 상대 경로**다. 값은 마지막 설치 또는 인수 시점의 `sha256`, 역할, 작성 기능, 제작 쪽 상대 경로나 생성 근거, 설치·인수 구분, 활성 또는 기존 참조용 상태다. 예를 들어 `기준그림.png`의 출처는 `04-touch/base.png`다. |
| 같은 기록의 `asset.json` 관리 필드 | 동작 이름, 필드 경로, 마지막 값과 자동 판정 근거를 남긴다. 파일 전체에 대한 영구 소유권 해시는 두지 않는다. |
| 게임 에셋 폴더의 `.workbench-registration` | **확장자 없는 파일**에 표식 형식 버전, `sourceId`, `registrationId`를 JSON으로 쓴다. 에셋 폴더를 옮기면 표식도 따라간다. 기존 동명 파일이나 다른 ID가 있으면 덮지 않는다. |
| 제작 폴더의 기존 `registered.json` | v1 원본이다. 새 앱은 이전 과정에서도 이 파일을 고치지 않는다. 신규 v2 등록에는 호환용 가짜 v1을 만들지 않는다. |

새 앱은 **미완료 작업 → v2 기록과 게임 표식 → v1** 순서로 확인한다. v2 기록 손상, 알 수 없는 버전, 짝이 없는 표식, ID 불일치는 `복구 필요` 또는 `연결 확인`이다. 이 상태에서 v1 폴더 교체로 내려가면 안 된다. 신규 v2만 있는 에셋도 동작 제작에서 제작 명세를 찾고, 효과 재료 생성에서 등록 폴더를 보호해야 한다. `made_spec`의 `*/registered.json` 검색과 `protectRegisteredAssets`의 v1 존재 검사를 함께 갱신한다. 기존 v1 전용 에셋의 조회도 유지한다. [동작 제작의 등록 기록 검색](/Users/iyeonghyeon/agent-lab/game-workbench/tools/animate/clip_pkg/request.py:73) · [효과 재료의 등록 폴더 보호](/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/assets/effectMaterial.ts:94)

**파일명을 분리하는 이유는 실제로 구버전이 같은 게임을 열기 때문이다.** 현재 코드는 `registered.json`의 버전을 확인하지 않는다. 재현의 세 에셋을 대조하면 `ore_cart`의 제작·게임 단계 내용은 같고, `mine_tiles16`과 `rock_crab`의 게임 단계에는 각각 일반 `.import` 두 개와 한 개가 더 있다. 첫 경우 같은 파일명에 둔 v2 기록은 구버전의 성공 분기에서 `version: 1`과 `checks.json` 해시 하나로 다시 쓰인다. 뒤의 두 경우는 손수정 충돌 분기로 들어간다. 세 경우 모두 ‘할 일’은 미반영으로 판정한다. 별도 파일명은 **v2 기록**을 지킨다. 구버전이 v1 권한으로 게임 파일을 건드릴 가능성은 남으므로 새 앱은 다음 실행 때 게임 실물을 대조한다. 구버전이 지운 미관리 파일까지 v2로 복구할 수 있다고 가정하지 않는다. [D1 재현 코드](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/reviews/D1-repro.test.ts:27) · [구버전 할 일 판정](/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/assets/transfer.ts:98) · [v1 재작성과 충돌 분기](/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/assets/transfer.ts:124)

두 게임의 내보내기 필터는 각각 `*.json`과 `assets/*.json`을 포함한다. 리뷰의 Godot 4.7 내보내기에서 두 설정 모두 `.workbench-registration.json`을 담았다. 남아 있는 PCK에서도 그 파일과 대조용 `asset.json`이 들어 있고 확장자 없는 표식과 점 디렉터리의 JSON은 빠진 것을 확인했다. 등록기가 게임의 `export_presets.cfg`를 수정할 필요는 없다. [ember-miner 프리셋](/Users/iyeonghyeon/agent-lab/games/ember-miner/export_presets.cfg:7) · [ink-archive 프리셋](/Users/iyeonghyeon/agent-lab/games/ink-archive/export_presets.cfg:7) · [두 필터의 내보내기 재현](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/reviews/D1-review.md:11)

### 3.2. v1에서 어떤 파일을 인수하는가

여기서 **인수**는 게임 파일을 복사하거나 바꾸지 않고, 확인한 현재 바이트를 v2의 마지막 설치값으로 기록하는 일이다.

1. **제작본과 등록 폴더의 연결을 확인한다.** v1의 `asset`, `dir`, 경로와 해시 형식을 검사한다. v1에는 마지막 단계 이름이 없다. 제작 종류와 단계 순서, `status.json`의 마지막 완료 단계로 후보를 잡고, 게임에 실제로 있는 단계 폴더에서 v1 키와 해시를 대조한다. 예를 들어 재질 v1의 `files["tiles.png"]`는 게임의 `05-material/tiles.png`를 뜻한다. 이 해시를 루트 `tiles.png`에 쓰지 않는다. 단계가 둘 이상으로 해석되거나 기록이 손상됐으면 자동 이전을 멈춘다. [v1 기록을 쓰는 위치와 키](/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/assets/transfer.ts:227) · [실제 재질 기록](/Users/iyeonghyeon/agent-lab/games/ink-archive/art/make/archive_floor/registered.json:6)
2. **단계 안에서 현재 계약에 필요한 파일만 인수한다.** 해당 게임 경로와 v1 해시가 같아야 한다. 필요한 파일의 변경·누락은 손질·누락으로 따로 표시한다. `.import`의 해시 차이는 이전을 막지 않는다. 제작 기록은 해시 일치 여부와 관계없이 게임에 남기고 관리 목록에서 뺀다.
3. **옛 기록에 없는 표준 루트 파일은 역할로 대조한다.** 유효한 v1이 바로 그 등록 폴더를 가리키고, 2.1절에서 제작 원본과 게임 목적지가 하나로 정해지며, 현재 확정 제작본과 게임의 일반 파일이 바이트까지 같으면 자동 인수한다. 결과 화면에 경로와 근거를 보여 준다. 최초 등록 코드가 쓰던 자리까지 확인하는 규칙이다. 아무 폴더에서 같은 해시를 찾거나, 같은 내용의 `parts/extra.json`에 권한을 주는 규칙으로 확장하지 않는다. [기존 최초 등록의 폴더·출력 처리](/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/assets/transfer.ts:188)
4. **이미 다시 만든 에셋은 과거 원본을 확인한다.** 현재 제작본이 게임 파일과 다르면 해당 등록 시점의 `_attempt-N` 보관본을 후보로 제시한다. 역할, 원래 경로, 시도와 등록의 대응, 게임 해시가 확인된 후보만 사용자가 인수할 수 있다. 보관 과정에서 basename만 남을 수 있어 `tiles.png`라는 이름이나 수정 시각만으로 고르지 않는다. 근거가 부족하면 기존 파일을 보존하고 자동 교체를 막는다. v1 자체가 없는 폴더도 제작본과 게임 경로를 사람이 먼저 연결해야 한다. [지난 시도의 파일 보관 방식](/Users/iyeonghyeon/agent-lab/game-workbench/tools/make/status.py:174) · [루트 해시 없는 재제작 사례](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/reviews/T2-rereview-astra.md:25)
5. **쓰기 직전에 다시 대조한다.** 이전 작업이 영구히 추가하는 파일은 제작 쪽 `registered-v2.json`과 게임 쪽 `.workbench-registration`이다. 기존 그림, 편집본, `asset.json`, v1 원본에는 쓰지 않는다. 도중 종료는 4절 일지로 복구한다. 이전과 실제 변경 등록은 별개 작업이며, 해당 종류의 재등록까지 가능한 빌드에서만 이전을 연다.

먹물 서고의 기존 v1 맵은 `map.json`과 `map-preview.png`를 대조해 인수한다. 바닥 그림은 새로 확정한 v2 맵을 다시 넣을 때 설치한다.

### 3.3. 기존 `asset.json`에서 자동 칸을 정하는 방법

현재 최초 등록기는 제작 레이아웃에 동작 정보가 있으면 그 값을 쓰고, 없으면 PNG 전체를 한 프레임으로 기록한다. 반면 동작 등록기는 나중에 게임 `asset.json`을 읽어 새 동작과 시간을 추가한다. 따라서 전체 파일 해시가 최초 등록 때와 다르다는 사실은 손수정이나 충돌의 증거가 아니다. [최초 프레임 값 생성](/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/assets/transfer.ts:215) · [별도 동작 등록의 JSON 병합](/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/assets/animation.ts:513)

- **신규 등록**에서는 등록기가 PNG로부터 직접 계산한 `frameWidth`, `frameHeight`, `frameCount`만 자동 칸으로 기록한다. 제작자가 제공한 레이아웃은 수동이다.
- **v1 이전**에서는 먼저 해당 PNG가 3.2절에서 인수한 표준 루트 그림인지 확인한다. 게임의 원본 JSON에서 그 동작의 키가 정확히 위 세 개이고, 값이 각각 **현재 게임 PNG**의 폭, 높이, 정수 `1`이며, 명시적으로 제공된 수동 레이아웃 근거도 없을 때만 세 칸을 자동으로 분류한다. v2에는 각 필드 경로와 값, `v1 기본 모양 일치`라는 근거를 남긴다. 별도 게시한 동작, `hurtboxes`나 `durations` 등 추가 키가 하나라도 있는 기존 동작, 판정이 모호한 동작은 수동으로 둔다. 이 분류만으로 게임 JSON을 다시 쓰지 않는다.
- **다음 재등록**에서 자동 세 칸이 마지막 값 그대로면 새 PNG와 함께 갱신한다. 사람이 그중 하나라도 고쳤으면 그 동작의 프레임 설정 세 칸을 수동으로 돌린다. 현재 설정으로 새 PNG를 올바르게 읽을 수 있으면 보존하고, 크기·프레임 수 또는 관련 좌표가 맞지 않으면 해당 경로를 보여 주고 등록을 멈춘다. 별도로 추가한 동작이나 알 수 없는 필드는 게임 원문에 병합해 보존한다. 병합 직전의 원문 해시는 **그 작업 중 동시 저장을 감지하는 데만** 쓴다.

두 게임의 정적 에셋 10개에 있는 동작 12개를 직접 대조했다. 모두 세 필드만 있고 해당 게임 PNG와 크기가 같았다. 예를 들어 `archive_room/map-preview`는 448×224, `mine_tiles16/tiles`는 256×64, `lower`는 32×32다. 반면 `archive_hero`의 `기준그림`에는 `hurtboxes`가 있어 수동으로 남는다. [archive_room 프레임 정보](/Users/iyeonghyeon/agent-lab/games/ink-archive/assets/characters/archive_room/asset.json) · [mine_tiles16 프레임 정보](/Users/iyeonghyeon/agent-lab/games/ember-miner/assets/characters/mine_tiles16/asset.json) · [archive_hero 수동 설정](/Users/iyeonghyeon/agent-lab/games/ink-archive/assets/characters/archive_hero/asset.json:35)

## 4. 재등록 순서와 중단 복구

1. **등록 대상을 고정한다.** 제작 ID, 등록 ID, 기록의 `dir`과 게임 표식을 확인한다. 같은 등록본에 쓰는 새 앱의 등록, 동작 게시, 경로 설정 변경, 보관본 정리를 직렬화한다. 설정이 A에서 B로 바뀌었다는 이유만으로 쓰기 대상을 옮기지 않는다. A가 없어지고 B에 같은 ID의 표식이 하나 있으면 `옮긴 등록본 연결`을 제시한다. A와 B가 모두 있으면 표식도 복사됐을 수 있으므로 둘 다 자동 갱신하지 않는다. 별도 에셋은 비어 있는 새 에셋 경로와 새 등록 ID로 시작한다. [현재 경로 불일치 후 PNG 비교](/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/assets/transfer.ts:164)
2. **경로마다 세 값을 비교한다.** 마지막 설치 해시, 현재 게임 해시, 새 확정 제작본 해시를 구한다. 셋이 같으면 `그대로`, 게임본이 마지막 설치값과 같고 제작본만 달라졌으면 `교체`, 새 경로가 비었으면 `추가`다. 관리 경로가 사라졌으면 `누락`이다. 게임본이 바뀌었으면 `게임에서 변경`이며, 새 제작본과 우연히 같아도 자동으로 기준 해시를 올리지 않는다. 새 결과와 일치하는 게임본을 기준으로 삼으려면 명시적으로 인수한다. 미관리 파일이 예정 경로를 차지하면 2.2절에 따라 충돌이다. 할 일, 미리보기, 쓰기 버튼은 이 판정을 공유한다. [현재 할 일 판정](/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/assets/transfer.ts:92) · [제작 화면의 등록 상태](/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/maker/agentTarget.ts:66)
3. **전체 결과와 참조를 먼저 검증한다.** 종류별 필수 파일, 슬롯과 부위, 레이어, 편집본, PNG 크기와 레이아웃을 검사한다. 새로 지정한 자세가 없거나 이번 변경으로 정상 참조가 끊기면 첫 파일을 쓰기 전에 멈춘다. 등록 전부터 빠져 있던 선택 자세는 경고하고, 검증한 원본이 있으면 빈 경로 복구를 제안한다. 그 누락과 무관한 리그 갱신은 허용한다. 기존 동작이 있는 캐릭터의 기준 그림이 바뀌면 일반 재등록을 멈추고 어떤 동작이 영향을 받는지 보여 준다. [선택 자세의 표시 규칙](/Users/iyeonghyeon/agent-lab/game-workbench/docs/asset-layout.md:37) · [기준 그림 변경에 대한 현재 보호](/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/assets/transfer.ts:115)
4. **게임의 숨김 폴더에 준비한다.** `<게임>/.workbench/registration/<등록 ID>/<작업 ID>/` 아래 `staged/`, `originals/`, `journal`을 둔다. 일지에는 제작·게임 경로, 이전·다음 세대, 경로별 동작, 예상 해시, 원본 위치, 진행 상태를 남긴다. 최초 등록·이전처럼 표식이 아직 없는 작업도 제작 경로와 목적지로 일지를 찾을 수 있어야 한다. 준비본을 검산하고 일지를 디스크에 동기화한 뒤에만 게임 원본을 옮긴다. 보관소와 목적지가 다른 파일시스템이면 원본 이동 전에 멈춘다. 제작·게임·표식·보관 경로의 모든 부모에서 심볼릭 링크, 경로 이탈, 파일·폴더 충돌, 대소문자·유니코드 별칭을 검사하고 실제 쓰기 때도 같은 부모인지 확인한다.
5. **원본을 확보하고 빈 경로에 게시한다.** 교체·회수할 게임 파일 자체를 작업별 보관 위치로 옮긴 뒤, 실제로 옮긴 파일의 해시를 다시 읽는다. `asset.json`은 병합에 쓴 게임 원문과도 대조한다. 목적지에 다른 파일이 생기면 덮지 않는다. 게시와 복구 모두 대상이 있으면 실패하는 이름 변경을 사용한다. 이를 지원하지 않는 디스크에서는 배타적 생성 후 복사·동기화·해시 확인을 사용한다. 하드 링크는 필수가 아니다. 복사 도중 끊겨 파일 일부만 보이면 일지와 파일 식별 정보로 이번 작업의 것임을 확인하고 회수한다. 외부 저장과 구별할 수 없으면 목적지와 보관본을 모두 남겨 수동 복구로 넘긴다.
6. **v2 기록을 마지막에 확정한다.** 게시한 파일, 보관한 원본, 표식을 다시 확인한 뒤 제작 쪽 v2 기록을 같은 디렉터리에서 원자적으로 교체하고 동기화한다. 이때 세대가 확정된다. 변경이 없으면 새 세대를 만들지 않는다. 이후 설정 저장이 실패하면 설정만 다시 적용한다. 최초 등록 실패 때도 게임 에셋 폴더를 재귀 삭제하지 않는다. 작업이 만들어 둔 파일만 식별해 회수하고, 그 사이 추가된 외부 파일은 남긴다. [현재 최초 등록 실패 시 폴더 삭제](/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/assets/transfer.ts:224)
7. **재시작하면 세대와 작업 ID로 복구한다.** v2 기록이 아직 이전 세대라면 중단된 작업이 게시한 파일만 보관소로 회수하고, 확보해 둔 원본을 빈 목적지에 복원한다. 다음 세대와 작업 ID가 이미 확정됐으면 새 게임본을 검증하고 남은 후처리만 마친다. 복구 동작도 일지에 남겨 두 번 연속 끊겨도 이어갈 수 있게 한다. 외부에서 새로 쓴 파일, 일지와 맞지 않는 세대, 어느 작업 것인지 모르는 백업이 있으면 `복구 필요`와 실제 경로를 보여 준다. 시간순으로 백업을 고르거나 현재 파일을 덮지 않는다.

여기서 원자성의 범위는 **Workbench가 어느 세대를 완료로 보고 어떻게 되돌릴 수 있는가**다. 실행 중인 게임은 여러 파일이 교체되는 사이 중간 상태를 읽을 수 있다. 또 편집기가 이미 열어 둔 파일에 늦게 저장하면 그 쓰기가 이동된 원본에 닿을 수 있다. 그래서 등록 성공 직후에도 원본 보관본을 유지한다. 완료된 작업의 원래 경로와 크기를 앱의 **정리** 탭에 표시하고, 사용자가 확인한 것만 휴지통으로 보낸다. 미완료 작업의 보관본은 복구가 끝날 때까지 정리 대상에서 제외한다. [열린 파일 핸들의 늦은 저장 재현](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/reviews/T2-rereview-astra.md:13) · [기존 정리 탭의 동작](/Users/iyeonghyeon/agent-lab/game-workbench/docs/asset-layout.md:41)

## 5. T2에서 발견한 경우별 판정

‘현재’는 `755ecff`다. 병합하지 않은 T2 수정안에서 발생한 문제는 표에 따로 표시했다. [후속 과제와 병합 범위](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/followups.md:7)

| 발견 | 현재 또는 T2 재현에서 일어난 일 | D1 적용 뒤 |
|---|---|---|
| G-110·G-113. 검사 JSON, `_stale-0054/`, `draw/`, 타일 작업본, 맵 배치 기록 | 현재는 마지막 단계 폴더를 복사한다. T2에서 몇 가지 이름을 제외해도 다른 제작 기록이 따라갔다. | 신규는 2.1절 경로만 설치한다. 이미 게임에 들어간 기록은 재등록 때 손대지 않는다. |
| G-016·026·065. 제작·게임의 `.import` | 현재 해시 비교로 거짓 할 일과 충돌이 생긴다. 기준 버전의 복제본 재등록에서는 성공한 에셋 7개에서 `.import` 35개가 사라졌다. | 일반 `.import`를 복사·비교·회수에서 제외한다. 게임 파일이 다시 생성돼도 할 일이 생기지 않는다. |
| E2. 정적 루트 결과와 할 일 | 단계만 교체하면 루트 PNG·JSON이 낡은 채 성공한다. 루트만 바꾸면 할 일이 뜨지 않을 수 있다. | 게임이 읽는 루트 경로를 비교하고 실제 게시가 끝난 뒤 완료로 표시한다. |
| 정적 그림 폭 448→896 | T2 수정안에서는 그림만 바뀌고 자동 프레임 폭이 448로 남았다. | 기존 v1도 3.3절로 자동 세 칸을 판정한다. PNG와 프레임 폭을 한 작업으로 갱신한다. |
| 필수 리그·편집본 누락, 빈 `outputs` | 단계 교체로 정상 게임 파일이 빠지거나, T2 수정안에서 정적 에셋에 `asset.json`만 남았다. | 완전한 종류별 결과를 검증할 때까지 게임과 기록을 바꾸지 않는다. |
| E4. 팔 제거·재추가, 옛 `arm.json` 혼입 | T2 수정안은 잔여 부위 때문에 재추가를 막았다. 현재 새 동작은 게임 `parts/` 전체를 복사해 쓰지 않는 JSON도 읽는다. | 새 동작은 현재 슬롯만 읽는다. 제거·기존 참조용 보존·동명 재추가는 2.2절의 마지막 해시와 목적지 상태로 판정한다. |
| 기존 `walk`가 팔 레이어를 참조, 사용자가 둔 `extra.json`이 제작본과 일치 | T2 수정안이 정상 자세를 끊거나, 우연히 같은 사용자 파일을 인수했다가 지웠다. | 참조 중인 PNG는 경로와 기록을 유지한다. 미관리 `extra.json`이 필요해지면 같아도 충돌이다. |
| `references/walk/front.png`, `_stale-walk.png`, `parts/patches.json` | T2 수정안의 깊이·이름 필터가 유효한 자세와 부위를 제외했다. | `keyPoses.file`과 현재 슬롯이 가리키는 상대 경로를 검증하고 보존한다. |
| 옛 등록에서 빠뜨린 선택 자세, 등록 전부터 끊긴 참조 | 현재는 복구하지 않고, 마지막 T2 수정안은 무관한 갱신까지 거부했다. | 기존 누락은 경고와 선택 복구, 새로 깨지는 참조는 등록 전 충돌로 구별한다. |
| R1~R3. 단계 전체·레이어 하나·루트 `tiles.aseprite` 누락 | 현재는 단계 전체와 개별 파일 누락을 다르게 처리한다. 루트 누락을 놓친 채 성공하기도 한다. | 게임 경로마다 누락을 표시한다. 복구가 선택된 경로가 여전히 비어 있는지 확인하고 채운다. |
| R5. 루트 해시가 없는 상태에서 먼저 재제작 | 현재는 옛 루트를 남긴다. T2 수정안은 `_attempt-1`에 같은 옛 결과가 있어도 막았다. | 등록 시점과 역할이 확인된 보관본을 인수 후보로 보여 준다. 유효한 v1과 잘못된 해시는 구별한다. |
| 손질한 `checks.json`, 게임 전용 `my-tiles.aseprite`, 예전 `_attempt-guide.png` | T2 수정안에서 제외 목록 밖의 게임 파일이 지워지거나, 옛 해시가 없는 안내 그림의 손수정이 덮였다. | 단계 전체를 교체하지 않는다. 기존 미관리 파일을 보존하고 새로 설치한 배포용 참조는 처음부터 해시를 기록한다. |
| A→B 실제 이동, A를 남겨 둔 채 B의 동명 캐릭터 선택 | PNG 비교가 실제 이동을 거부하거나 B의 다른 캐릭터를 같은 등록본으로 받아 팔을 지웠다. | `dir`, 표식, 원래 폴더 존속 여부로 구별한다. 실제 이동은 연결 확인 후에만 반영한다. |
| 게임 밖 제작 폴더나 다른 자세를 가리키는 백업 링크 | T2 수정안이 경계 밖에 기록하거나 링크가 가리키는 다른 파일을 복구에 썼다. | 제작·게임·보관 경로의 실체와 작업 ID를 검사한다. 해시만 같은 다른 파일은 복구 원본이 될 수 없다. |
| 검사 직후 저장, 복구 중 새 저장, 열린 핸들의 늦은 저장 | 검사와 교체 사이의 저장을 놓치거나, 나중에 수정된 원본이 백업과 함께 사라졌다. | 실제 확보한 원본 재검사, 빈 경로 게시·복원, 성공 뒤 원본 보관으로 각 시점의 편집본을 지킨다. |
| E3·R6. 일부 게시 후 종료, 오래된 백업, 두 번 연속 중단 | T2 수정안이 신·구 파일 혼합을 손수정으로 보거나 다른 작업의 백업을 골랐다. | 세대·작업별 일지로 복구한다. 증거가 부족하면 자동 완료하지 않고 원본과 현재 파일의 위치를 표시한다. |
| R4. 하드 링크 `ENOTSUP`, 복사 도중 실패 | T2 오류 주입에서 게시와 되돌리기가 모두 실패해 정상 리그가 백업에만 남았다. | 원본을 옮기기 전에 게시·복구 양쪽의 지원 방식을 확인한다. 배타적 복사 실패도 같은 일지로 복구한다. |
| 최초 공개 직후 외부 파일 추가, 등록 기록 쓰기 실패 | 현재는 공개한 폴더를 재귀 삭제한다. | 이번 작업이 설치한 것으로 확인되는 파일만 회수하고 외부 파일을 남긴다. |
| 감시 시작 중 PNG 교체와 `.import` 생성·삭제, 빈 폴더 교체, `portraits.import/` | T2 수정안에 따라 PNG 변경 또는 디렉터리 감시를 놓쳤다. 현재도 부모 폴더 시각 변경으로 알림이 올 수 있다. | 감시는 재검사를 요청한다. 등록 권한과 완료 여부는 현재 파일을 다시 읽어 정한다. 빈 폴더 재감시와 `.import/` 안의 PNG 변경을 따로 검증한다. |
| 사운드·Gym 애드온의 Godot 가져오기 응답 | 사운드 응답 변경은 병합됐고 Gym·런타임 응답은 T4 후속이다. | D1 완료는 파일 등록 완료를 뜻한다. Godot 가져오기 완료는 해당 기능의 응답으로 표시한다. |

재현 근거는 [T2 최초·반복 리뷰](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/reviews/T2-review.md:17), [경로·게시 경합 리뷰](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/reviews/T2-review-astra.md:7), [재시작·참조·프레임 리뷰](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/reviews/T2-rereview-astra.md:7), [기존 파일·감시 리뷰](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/reviews/T2-review-astra-3.md:3), [두 게임 최종 재현](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/reviews/T2-last-astra.md:3)에 있다.

## 6. 현재 막힌 세 에셋

두 게임에서 v1 기록은 각각 8개, 모두 16개였다. 16개 모두 마지막 단계 폴더를 하나로 식별할 수 있었다. v1 파일 키 **136개 중 133개**는 게임 파일과 SHA-256이 같았다. 다른 세 개는 아래의 일반 `.import`다. 해시는 앞 12자리다.

| 게임·에셋 | v1 해시 → 현재 게임 해시 | v2에서 할 일 |
|---|---|---|
| `ink-archive/archive_floor` | `05-material/tiles.png.import`에서 `cc499f0a7622` → `d779c4d753a1` | 제작 루트와 일치하는 게임 루트 `tiles.png`, `material.json`을 인수한다. 이후 제작 루트의 재질을 바꾸면 해당 게임 루트를 갱신한다. [v1 기록](/Users/iyeonghyeon/agent-lab/games/ink-archive/art/make/archive_floor/registered.json:6) |
| `ink-archive/archive_hero` | `04-touch/base.png.import`에서 `8ce9ab7afc07` → `44a5e31ff261` | `기준그림.png`는 확정 `04-touch/base.png`와 같고 `04-touch/base.aseprite`는 v1 해시와 같다. 둘을 인수한다. `attack`, `idle`, `walk`, 동작 편집본, 효과와 기준 그림의 `hurtboxes`를 보존한다. [v1 기록](/Users/iyeonghyeon/agent-lab/games/ink-archive/art/make/archive_hero/registered.json:7) · [게임 레이아웃](/Users/iyeonghyeon/agent-lab/games/ink-archive/assets/characters/archive_hero/asset.json:35) |
| `ember-miner/mine_rock` | `05-material/tiles.png.import`에서 `0c449b7c44cd` → `54d80553c086` | 게임 루트 `tiles.png`, `material.json`을 인수한다. 단계 작업본과 `.import`는 제자리에 둔다. [v1 기록](/Users/iyeonghyeon/agent-lab/games/ember-miner/art/make/mine_rock/registered.json:6) |

**현재 상태라면 세 에셋 모두 사용자가 파일을 고르거나 해시를 고칠 필요가 없다.** 종류별 v2 전환 후 앱이 등록 직전에 다시 대조하고, 기존 게임 파일 교체 0개·삭제 0개로 이전한 결과를 보여 준다. `archive_hero`도 기존 그림이 그대로여서 이전할 수 있다. 이후 기준 그림 자체를 바꿀 때부터 기존 동작 보호가 적용된다.

16개 전체에서도 정적 에셋 10개의 표준 루트 파일 28개와 캐릭터 6개의 `기준그림.png`가 각각 계약상 원본과 바이트까지 일치했다. 정적 에셋 중 6개는 v1에 `checks.json` 또는 `placement.json` 한 개만 있고, 나머지 4개도 게임 루트 해시가 없다. 따라서 **정적 에셋 10개 모두 표준 루트 인수가 정상 이전 경로**다. [실제 기록별 대조 결과](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/reviews/D1-review.md:35)

## 7. 구현 순서와 통과 조건

**한 종류의 최초 등록·이전·재등록·할 일 판정이 모두 준비된 시점에만 그 종류의 v2 쓰기를 연다.** 아직 전환하지 않은 종류는 기존 진입점을 유지한다. 이미 v2인 에셋은 어떤 실패에서도 v1의 폴더 교체로 우회하지 않는다. 이 순서라면 현재 재등록 가능한 13개가 기록만 먼저 이전돼 다시 넣을 수 없는 배포 구간이 생기지 않는다.

| 단계 | 배포 단위 | 통과 조건 |
|---|---|---|
| 1. 읽기 전용 출력 판정 | 2.1절의 경로 계약, 세 값 비교, 충돌 이유를 구현한다. | 실제 v1 키 136개를 **유지할 단계 파일 31개, 루트와 중복인 단계 PNG 6개, 제작 기록·중간본 96개, 일반 `.import` 3개**로 모두 분류한다. 표준 루트 28개와 기준 그림 6개는 별도로 확인한다. E2·E4·R1~R5에서 경로, 해시, 할 일 상태를 단언한다. |
| 2. 이전 미리보기와 혼용 판독 | v1 단계 복원, v2·표식·미완료 작업 탐지, 동작 제작과 효과 재료의 판독을 연결한다. 아직 실제 에셋을 이전하지 않는다. | 두 게임 16개를 읽은 뒤 파일 변경 0개. v1 전용·v2 전용·둘 다 있는 경우와 손상·복제·이동을 구별한다. D1 재현 세 건에서 구버전 실행 뒤 별도 v2 기록이 보존되고, 구버전이 바꾼 관리 파일을 새 앱이 다시 검출하는지 확인한다. |
| 3a. 재질 두 개에서 처음부터 다시 넣기까지 | 원본 보관, 배타적 게시, 세대 확정의 최소 경로를 재질에 붙인다. 이 종류에서만 신규 등록·이전·재등록과 할 일을 함께 연다. 중단 시 다음 쓰기를 막고 보관 경로와 수동 복원·재시도 기능을 제공한다. | `archive_floor`, `mine_rock`이 무복사 이전과 무변경 재등록을 마친다. 제작 루트의 픽셀을 바꾸면 게임 루트만 갱신된다. `my-tiles.aseprite`와 `.import`가 남는다. 원본 확보·파일 게시·기록 확정 각각의 전후에 종료해도 원본과 외부 파일을 찾고 수동 복원할 수 있다. |
| 3b. 자동 복구 | 3a의 일지를 사용해 재시작 시 되돌리기 또는 후처리를 자동화한다. | 여섯 중단 지점, 두 번 연속 중단, 예전 백업 혼재, 복구 중 외부 저장, 열린 핸들의 늦은 저장을 검증한다. 다른 작업의 파일을 쓰거나 지우지 않는다. |
| 3c. 파일시스템별 게시·복원 | 배타적 이름 변경을 쓸 수 없는 디스크에 배타적 복사를 연결한다. 지원을 확인하지 못한 경로는 원본 이동 전에 중단한다. | 하드 링크 `ENOTSUP`, 복사 중단, 다른 볼륨, 잘못된 백업 링크를 검사한다. 오류 주입 결과와 실제 지원 디스크에서의 게시·복원 결과를 구분한다. |
| 4. 나머지 정적 에셋 | 아이템·소품·타일셋·맵의 최초 등록과 재등록을 종류별로 연다. | 각 종류가 게임 루트의 정확한 파일만 바꾼다. 448→896 그림과 자동 프레임 폭이 함께 갱신되고, 수동 레이아웃 불일치는 게시 전에 표시된다. |
| 5. 부위 없는 캐릭터 | `04-touch` 기준 그림·편집본, 기존 동작 보호를 연결한다. | `archive_hero`가 기존 동작·효과·피격 영역을 보존하며 이전된다. 기준 그림이 같은 편집본 재등록은 가능하고, 기준 그림이 바뀌면 영향을 받는 동작을 표시한다. |
| 6. 부위 있는 캐릭터와 새 동작 입력 | `06-parts` 재등록과 슬롯별 새 동작 입력을 함께 연다. | `wick_hero`의 부위 재제작, 팔 제거·재추가, 참조용 레이어, `parts/patches.json`, 중첩 자세, 이미 빠진 자세를 실제 등록과 동작 생성 진입점에서 검사한다. |
| 7. 두 게임 인수 검사 | 두 게임 복제본에서 16개 이전, 무변경 재등록, 실제 제작본 변경, PCK 내보내기를 검증한다. | 이전 때 표식 외 기존 게임 파일의 경로·해시 변화 0개. 무변경 재등록은 추가 쓰기 0개. **두 게임의 실제 프리셋 각각**으로 내보내 대조용 런타임 파일이 들어가고 확장자 없는 표식, `.workbench/`의 준비본·보관본, 신규 제작 기록이 빠지는지 확인한다. 기존 게임에 남긴 기록은 별도 목록으로 검사한다. |

등록 테스트는 화면의 성공 응답만 보지 않는다. 게임이 읽는 경로의 실제 바이트, 사용자가 둔 파일, v2 세대, 할 일 상태를 함께 검사한다. [T2 재현 테스트](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/reviews/T2-repro.test.ts) · [누락·복구 재현 테스트](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/reviews/T2-repro-2.test.ts) · [D1 구버전 혼용 재현](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/reviews/D1-repro.test.ts)

## 8. 사용자 결정이 필요한 세 가지

| 결정할 일 | 답을 정하기 전의 기본 동작 |
|---|---|
| **게임 스크립트가 직접 읽을 수 있는 옛 부위를 언제 회수할까?** Workbench는 리그와 `keyPoses`를 확인할 수 있지만, 게임 코드가 조합하는 모든 경로를 알 수는 없다. | 기존 파일을 남기고 새 동작 입력에서 제외한다. 사용처를 확인한 사람이 경로를 선택했을 때만 보관소로 회수한다. |
| **기존 동작이 있는 캐릭터의 기준 그림 교체를 어디까지 허용할까?** 기존 동작을 재생 검토한 뒤 같은 경로의 기준 그림만 교체하는 선택을 줄지, 변경판은 새 이름으로 등록하게 할지 결정한다. | 일반 재등록은 기존 기준 그림과 동작을 보존한다. 바뀐 기준 그림 때문에 멈추면 영향받는 동작을 보여 준다. |
| **이미 게임에 들어간 제작 기록을 사용자가 선택해 정리하는 기능을 제공할까?** 기존 16개에는 검사 기록과 작업본이 남고, 두 게임은 기존 내보내기 제외 규칙도 계속 사용한다. | 재등록은 기존 기록을 지우지 않는다. 정리를 제공하기로 하면 대상 경로를 미리 보여 주고 사용자가 고른 파일만 보관한다. |

표준 루트 자동 인수, 교체한 원본의 정리 방법, 실행 중인 게임에 대한 원자성 범위는 각각 3.2절과 4절의 기본 동작으로 정한다.

## 리뷰 반영

| 발견 | 근거를 확인한 뒤의 판단 | 바뀐 절 |
|---|---|---|
| P2-1. `.workbench-registration.json`이 PCK에 포함됨 | 반영. 두 실제 필터와 남은 재현 PCK에서 `.json` 이름의 문제를 확인했다. 에셋 폴더에 확장자 없는 표식을 두고 두 프리셋 모두를 통과 조건으로 삼았다. | 3.1, 7 |
| P2-2. 구버전이 같은 파일명의 v2를 덮거나 손수정으로 오판 | 반영. `ore_cart`의 성공 분기와 나머지 두 에셋의 거부 분기가 현재 코드·파일 상태와 일치한다. `registered-v2.json`을 분리한다. **기존 조회 코드를 손대지 않아도 된다는 제안은 v1이 남은 이전본에만 맞는다.** 신규 v2 전용 에셋 때문에 동작 제작과 효과 재료 보호도 함께 고친다. | 3.1, 4, 7 |
| P2-3. 종류별 설치 경로가 없음 | 반영. 7종의 제작 경로·게임 경로·역할·제외 예를 계약 1판으로 정했다. 정적 에셋 10개의 루트 인수를 정상 경로로 명시했다. | 2.1, 3.2, 6, 7 |
| P2-4. 재등록 공백과 지나치게 큰 복구 단계 | 반영. 최초 등록만 v2로 먼저 여는 단계를 없앴다. 재질에서 실제 재등록까지 먼저 제공하고, 원본 보관과 수동 복원, 자동 복구, 파일시스템별 대응을 나누었다. | 6, 7 |
| P2-5. 기존 `asset.json`의 자동 칸 판정 누락 | 반영. 정적 동작 12개 전부를 게임 PNG와 대조했다. 표준 그림의 정확한 세 필드만 자동으로 인수하며 전체 파일 해시는 작업 중 동시 저장 감지에만 쓴다. | 3.3, 4, 7 |
| P3-1. 기본값으로 정할 질문과 빠진 제품 결정 | 반영. 루트 28개와 기준 그림 6개의 역할·바이트 일치를 확인했다. 해당 루트는 자동 인수하고 보관본은 정리 탭에서 관리한다. 사용자에게는 스크립트 사용처, 동작이 있는 기준 그림, 기존 제작 기록 정리만 남겼다. | 3.2, 4, 6, 8 |
| P3-2. 미관리 파일의 내용 일치와 참조 중인 옛 팔의 기록 | 반영. 미관리 동명 파일은 바이트가 같아도 충돌이다. 기존 동작이 쓰는 옛 팔은 마지막 해시를 가진 기존 참조용 항목으로 남기고 동명 재추가 조건을 정했다. | 2.2, 4, 5 |
| P3-3. v1에 마지막 단계 이름이 없음 | 반영. 실제 16개 기록에 단계 필드가 없다. `status.json`에서 얻은 단계 후보를 게임 단계 폴더의 키·해시로 확인하고, 하나로 정할 수 없으면 자동 이전을 멈춘다. | 3.2, 6 |
| P3-4. 준비·보관 위치와 PNG 옆 `.import` 처리 누락 | 반영. 게임 루트 `.workbench/registration/` 아래에 작업별 폴더를 두고 대상과 같은 파일시스템인지 확인한다. PNG를 회수해도 Godot의 `.import`는 제자리에 둔다. | 2.2, 4, 7 |
| P3-5. 부위 전체 복사·읽기의 인용 줄 | 취지를 반영하고 줄 번호는 실제 코드로 바로잡았다. `animation.ts`의 주석은 166행, 경로 계산은 167행, 재귀 복사는 **172행**이다. `rig2d.py`의 51행은 딕셔너리 초기화이고 전체 JSON 순회는 **52행**, 읽기는 53행이다. [재귀 복사](/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/assets/animation.ts:172) · [전체 JSON 순회](/Users/iyeonghyeon/agent-lab/game-workbench/tools/make/rig2d.py:52) | 2.1, 2.2, 5 |
## 사용자 승인 (2026-11-27)

사용자가 "권하는대로"로 승인했습니다. 8절의 질문은 모두 문서에 적힌 권하는 답으로 정합니다.
