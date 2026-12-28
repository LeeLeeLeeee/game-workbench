# aixel 내보내기 묶음 (v1, v2, v3, v4)

> 에셋과 동작은 aixel에서 만들고 보내며, game-workbench가 아래 묶음을 읽어 게임에 설치합니다. 방 제작과 방 등록은 game-workbench에서 계속 진행합니다.

aixel은 확정한 에셋 전체를 라이브러리의 `exports/<assetId>/`에 한 묶음으로 공개합니다. 「문틀 벌」과 받는 게임을 지정한 캐릭터·소품은 아래 별도 경로를 따릅니다. 임시 폴더에 파일을 전부 쓰고 해시를 확인한 뒤 공개합니다. v1과 v2 모두 기준 그림과 동작 시트를 담고, v2는 동작마다 컷 ID를 더하며 방향 그림도 담을 수 있습니다. v3는 아직 그림이 없는 동작을 모형으로 담은 캐릭터 묶음입니다(아래 「v3: 모형」). v4는 픽셀 캐릭터에 뱀의 부위 그림과 연결점을 추가합니다.

교체 중 앱이 종료되어 게임별 공개 폴더가 비어 있으면, 같은 게임 폴더의 `.old-<8자리 16진수>` 중 라이브러리·자산·받는 게임이 일치하는 가장 높은 판을 직전 공개본으로 봅니다. aixel은 다음 발행 때 해당 대기 기록을 정리하기 전에 이 판을 원래 경로로 복구합니다.

## 묶음 폴더

```text
exports/<assetId>/
  export.json
  asset.json
  기준그림.png
```

`export.json`과 `asset.json`은 UTF-8 JSON입니다. PNG 이름은 NFC로 기록합니다.

| `export.json` 필드 | 값 |
|---|---|
| `version` | 묶음 형식 판. `1`, `2`, `3`, `4`. v2는 동작마다 `cutIds`를 더하고(아래 「v2: 컷 ID」) 방향 그림도 담을 수 있습니다. `3`은 모형 동작이 하나라도 든 캐릭터 묶음에만 씁니다. |
| `libraryId` | 라이브러리의 고정 ID. 비어 있지 않은 문자열. |
| `assetId` | 에셋의 고정 UUID. 소문자로 기록합니다. |
| `exportVersion` | 에셋별 내보내기 판. 1부터 시작하고 새 판마다 증가하는 안전한 정수. |
| `exportedAt` | 묶음을 내보낸 UTC 시각. ISO 8601 문자열. 이 필드가 없던 옛 묶음은 `export.json`의 파일 수정 시각을 표시합니다. |
| `kind` | 에셋 종류. `"character"`, `"item"`, `"prop"`, `"effect"`, `"background"`, `"ui"`를 읽습니다. 캐릭터 이외의 종류는 v2로 보냅니다. |
| `name` | 제작 이름. Workbench에서 최초 등록할 때 표시 이름으로 사용합니다. |
| `motions` | 캐릭터는 동작 파일의 이름을 키로 씁니다. 각 값은 `{ "motionId": "<UUID>" }`이고, 동작 이름을 바꿔도 ID는 유지합니다. v2는 시트의 프레임 순서대로 고정 컷 ID를 담은 `cutIds` 배열을 더합니다. 기준 그림은 컷이 하나입니다. 아이템, 소품, 이펙트는 빈 객체입니다. |
| `files` | 묶음 내부 상대 경로를 키로 쓰는 객체. 각 값은 해당 파일의 SHA-256 소문자 16진수 문자열. `export.json`을 제외한 모든 파일을 기록합니다. |
| `profile` | 제작에 쓴 게임 프로필의 `{ "gameId": "...", "version": 1 }`. 프로필 없이 제작했으면 `null`. |
| `creationHeight` | 게임을 지정한 캐릭터의 제작 당시 사람 기준 키(px). 기록이 없으면 생략합니다. 캐릭터 그림의 실제 키와 다를 수 있습니다. |
| `rigConfiguration` | 여러 몸 설정을 쓰는 캐릭터의 설정 번호(1 이상 정수). 생략하면 처음 설정입니다. 같은 단계 판 번호를 다른 설정에서 다시 쓸 수 있습니다. |
| `targetProfile` | 받는 게임을 고른 캐릭터와, 제작 게임이 아닌 게임에 보낸 소품에만 씁니다. `{ "gameId": "...", "version": 1 }`은 대상 프로필의 ID와 보낼 당시 판입니다. 제작 출처인 `profile`은 그대로 둡니다. |
| `targetCamera` | 받는 게임을 지정한 캐릭터의 발송 당시 시점입니다. `side`, `top-down`, `quarter` 중 하나입니다. 이 필드가 없는 기존 묶음도 읽습니다. |
| `sourceCamera` | 받는 게임을 지정한 캐릭터 자체의 시점입니다. 값은 `targetCamera`와 같은 세 가지이며 둘이 달라도 발송할 수 있습니다. `targetCamera`만 있는 기존 묶음은 캐릭터도 발송 당시 게임과 같은 시점으로 읽습니다. |
| `rig` | 캐릭터의 리그 요약. `body`는 `"biped"`, `"quadruped"`, `"custom"`, `null` 중 하나. `weaponPart`와 `hasPartRig`는 불리언. 리그가 없으면 `null`, `false`, `false`를 각각 기록합니다. |
| `goal` | 캐릭터 선택 값. `"stand"`는 서 있기만, `"move"`는 움직임까지입니다. Workbench는 첫 설치 역할을 제안할 때만 읽고 묶음 해시에는 넣지 않습니다. |
| `shadow` | 옛 캐릭터 묶음에서만 읽습니다. `"baked"`는 모든 동작 시트와 기준그림·방향 기준그림에 발밑 그림자가 들어 있다는 뜻입니다. Workbench는 이 값을 묶음 해시에서 빼고 `asset.json`에 `bakedShadow: true`를 기록합니다. 새 묶음은 그림자를 굽지 않고 이 필드를 생략합니다. |
| `bodySize` | 선택. 몸 틀의 게임 크기로 맞춘 캐릭터(물개, 고래처럼 누운 몸)만 씁니다. `{ "measure": "length", "times": 1, "cells": 48, "personHeight": 48 }`: 옆에서 본 몸길이(`measure`가 `"height"`면 키)가 사람 키의 `times`배입니다. 처음 가져올 때 Workbench는 그림의 그 치수(몸길이는 불투명한 몸의 긴 쪽)가 기준 키의 `times`배가 되는 `gameScale`을 제안합니다. 없으면 전처럼 세로를 기준 키에 맞춥니다. |
| `madeFor` | 자세가 있는 아이템만 기록합니다. 아이템을 쥘 캐릭터의 aixel 에셋 ID와 제작 이름인 `{ assetId, name }`입니다. |

`asset.json`에는 제작 필드를 기록합니다. M0 기준 그림의 픽셀 너비와 높이는 PNG와 같아야 합니다.

```json
{
  "version": 1,
  "kind": "character",
  "motions": {
    "기준그림": { "frameWidth": 64, "frameHeight": 64, "frameCount": 1 }
  }
}
```

제작 팔레트는 선택 항목입니다. 쓰는 경우 `"palette": { "file": null, "colors": ["#101018", "#ece8d0"] }`처럼 기록합니다. `file`은 출처 표기이며 `colors`에는 2–256개의 색을 넣습니다. 그림이 참고한 게임 프로필의 팔레트와 에셋의 픽셀 크기는 각각 프로필과 `asset.json`에서 확인합니다.

Workbench는 기준 그림과 묶음에 든 동작 시트를 함께 설치합니다. `durations`, `loop`, `hand`, `frameIntents`는 기존 동작 형식으로 읽습니다. (`app/src/main/assets/layout.ts:114`)

## 캐릭터 그림 표시

매끄러운 캐릭터는 `asset.json` 최상위에 `"display": "smooth"`를 적습니다. 기준 그림, 동작과 표정에 함께 적용합니다. `"pixel"`이거나 생략하면 도트로 표시합니다. 그 밖의 값은 받지 않습니다. 다시 보낼 때는 `export.json.files`의 `asset.json` 해시도 갱신합니다. 표시 방식만 바꾸어도 새 묶음의 설정을 따릅니다.

## v2: 컷 ID

v2 묶음은 동작마다 `cutIds`에 컷의 고정 ID를 PNG의 왼쪽부터 순서대로 적습니다. 기준 그림도 한 컷짜리 동작이라 ID 하나를 씁니다.

```json
"motions": {
  "기준그림": { "motionId": "45fdf3de-…", "cutIds": ["c-base"] },
  "walk": { "motionId": "9d884470-…", "cutIds": ["c-1", "c-2", "c-4"] }
}
```

- `cutIds`의 길이는 그 동작의 `frameCount`와 같고, 한 동작 안에서 ID가 겹치지 않습니다. 비어 있지 않은 문자열이면 형식은 aixel이 정합니다.
- 컷을 고치거나 자리를 옮겨도 ID는 그대로입니다. 새로 넣은 컷은 새 ID를 받고, 지운 컷의 ID는 다음 판에 나오지 않습니다.
- `version`이 `2`인데 동작 하나라도 `cutIds`가 없거나 맞지 않으면 Workbench는 그 묶음을 가져오지 않습니다.

동작의 쓰임(대기, 걷기, 공격)은 묶음에 따로 싣지 않고 동작 이름으로 정합니다. aixel은 사람이 지은 이름을 그대로 보내므로, Workbench와 실행 애드온은 `idle`·`대기`·`서 있기`·`서있기`·`stand`를 대기로, `walk`·`걷기`를 걷기로, `attack`·`공격`을 공격으로 봅니다. 이름은 NFC로 정규화하고 양쪽 공백을 뺀 뒤 대소문자를 구분하지 않고 비교합니다. 전투 화면은 캐릭터에 저장한 피격·쓰러짐 연결이 없을 때 `hurt`·`맞기`·`맞음`을 가벼운 피격으로, `die`·`쓰러지기`·`쓰러짐`·`death`를 쓰러짐으로 고르며, 여럿이면 앞에 적은 이름을 먼저 씁니다. 이 목록들은 `app/src/shared/motionNames.json`에 있고 aixel의 `src/shared/gameMotionNames.ts`가 같은 목록을 둡니다. 대기 동작은 PNG 파일이 있는 등록 동작 중에서 등록 순서대로 찾습니다. 이름이 맞는 동작이 없으면 방향 동작의 `of`를 확인합니다. 그래도 없으면 `기준그림`을 쓰고, 기준 그림도 없으면 첫 동작을 씁니다. 갱신할 때는 기존 순서를 유지하고 새 동작을 뒤에 붙입니다.

Workbench는 설치할 때 `.workbench/aixel-imports/<assetId>/registered-v2.json`에 두 가지를 동작 이름별로 남깁니다.

- `aixelBundleCutIds`: 이번 묶음의 `cutIds`.
- `aixelCutIds`: 게임에 실제로 깔린 시트의 컷 ID. 새 그림을 받은 동작은 묶음의 `cutIds`이고, 게임 그림을 지킨 동작은 지난번 컷 ID를 이어 씁니다. 컷 ID를 모르는 시트는 적지 않습니다.

다음 판을 가져올 때 `aixelCutIds`로 게임의 각 프레임이 새 시트의 몇 번째 컷이 되는지(가져오기 계획의 `frameMap`) 정합니다.

- 게임 시트의 컷 ID 기록이 있고 새 묶음이 v2이며 게임 동작의 프레임 수가 기록의 컷 수와 같으면 컷 ID로 맞춥니다. 게임 값(`asset.json`의 피격 영역과 손 위치, 스킬의 발동 범위, 맞는 컷, 타격 영역, 소리, 효과, 동작 이벤트, 기준점)은 같은 ID의 컷 자리로 따라갑니다. 지운 컷에 붙은 값은 가져오기 화면에서 옮길 컷을 고르거나 지웁니다. 손 위치는 게임에서 고친 적이 있을 때만 묻습니다.
- 둘 중 하나라도 v1이면 지금처럼 순번으로 맞춥니다. 새 시트의 컷 수보다 뒤에 있는 프레임이 빠지는 컷이 됩니다.
- 범위 값(피격 영역, 타격 영역, 스킬의 발동 시작과 끝)은 범위 안의 컷을 모두 대조합니다. 양 끝 컷이 남아 있고 남은 컷이 새 시트에서도 이어져 있으면 그 자리로 옮깁니다. 가운데 컷만 지워졌으면 범위가 줄어듭니다. 끝 컷이 지워졌거나 컷이 흩어지면, 지운 컷이 없어도 설치 전에 묻습니다.
- 게임 그림을 지키기로 고르면 값을 옮기지 않습니다.

기준 그림은 이전과 새 묶음이 모두 한 컷이면 컷 ID가 바뀌어도 게임의 컷 0을 이어 씁니다. v1 묶음은 계속 읽습니다. v1 설치 뒤 처음 v2를 가져오는 판은 순번으로 맞추고, 그 판의 `cutIds`를 남겨 다음 판부터 ID로 맞춥니다.

## v3: 모형

확정한 그림이 없는 동작을 자세 모형 그대로 게임에서 해 볼 수 있게 보낸 캐릭터 묶음입니다. 파일과 필드는 v2와 같고 `asset.json.motions[동작 이름].pictureSource: "model"`만 더합니다.

```json
"공격": { "frameWidth": 64, "frameHeight": 64, "frameCount": 5, "durations": [100, 170, 70, 150, 110], "loop": false, "directionGroundY": 59, "pictureSource": "model" }
```

- 모형 동작이 하나도 없으면 v2로 보냅니다. Workbench는 표시가 없는 v3와, 표시가 든 v1·v2를 가져오지 않습니다. 값은 `"model"`만 씁니다.
- 모든 동작에 v2와 같은 규칙의 `cutIds`가 있어야 합니다. 나중에 그린 그림은 모형과 같은 `motionId`를 쓰고, 이어지는 컷은 같은 컷 ID를 씁니다.
- 방향마다 따로 표시합니다. 한 방향만 그림을 확정했으면 나머지 방향의 동작에만 표시가 남습니다.
- 기준 그림과 방향 기준 그림은 확정한 그림이어야 합니다. `기준그림`에 표시가 있거나 `directions.pictureSources`가 있으면 Workbench는 가져오지 않습니다.
- 모형 PNG에는 게임 팔레트 검사를 하지 않습니다.

Workbench는 설치한 그림이 모형이면 게임의 `asset.json`에도 같은 표시를 둡니다. 그림이 들어오면 표시를 지웁니다. 표시가 없는 게임과 묶음은 전과 같이 읽습니다.

## v4 이동 애니메이션

탑뷰·쿼터뷰·옆뷰에서 같은 부위 그림 세 장과 연결점을 씁니다. 게임이 방의 시점에 맞춰 부위를 배치합니다. 시점별로 새 파일을 추가하거나 기존 v4 묶음을 다시 보낼 필요는 없습니다.

v2 픽셀 캐릭터에 확정한 이동 애니메이션을 함께 보낼 때만 `export.json`의 `version`을 4로 씁니다. 확정한 06·08 부위에서 가져온 그림과 점도 같은 형식을 씁니다. 원래 부위의 이름과 작업 이력은 aixel에 남습니다.

모형 동작은 따로 보냅니다. 같은 받는 곳에 모형(v3)을 보내면 보내기 폴더의 묶음이 교체됩니다. Workbench에서 모형을 가져온 뒤 일반 보내기(v4)를 다시 하면 기존에 설치한 부위와 새 부위를 비교할 수 있습니다.

`asset.json`은 판 번호 1을 유지하고 `trail`을 추가합니다. 한 번에 한 방식만 씁니다.

### 지나온 길 따라가기

```json
{
  "trail": {
    "kind": "snake", "count": 9,
    "head": { "width": 32, "height": 32, "back": [2, 16] },
    "body": { "width": 20, "height": 16, "back": [2, 8], "front": [18, 8] },
    "tail": { "width": 20, "height": 16, "front": [18, 8] }
  }
}
```

- 묶음 루트의 `trail-head.png`, `trail-body.png`, `trail-tail.png`를 각각 `files`에 기록합니다. 각 그림은 오른쪽을 향하고 가로와 세로는 각각 1~512px입니다. 실제 크기가 기록과 다르거나 완전히 투명한 그림, 4 MiB를 넘는 파일은 받지 않습니다.
- 연결점은 그림 왼쪽 위를 원점으로 한 정수 좌표입니다. 가로와 세로 모두 0 이상이고 각 변의 길이보다 작아야 합니다. 머리의 뒷점은 중심보다 왼쪽, 꼬리 앞점은 왼쪽 끝보다 오른쪽에 둡니다. 몸통 앞점은 뒷점에서 수평으로 2~256px 오른쪽에 둡니다.
- `count`는 머리와 꼬리를 제외한 몸통 수로 3~15 사이의 정수입니다. 게임에서 조절한 몸통 수와 피격 범위는 이 묶음에 기록하지 않습니다.

### 다리로 걷기

세 그림의 파일명과 크기·용량 제한은 같습니다. `trail-body.png`는 오른쪽을 보는 몸통이고, `trail-head.png`와 `trail-tail.png`는 각각 모든 다리가 함께 쓰는 윗다리와 아랫다리입니다.

```json
{
  "trail": {
    "kind": "walk", "count": 2, "stride": 12,
    "body": { "width": 20, "height": 16 },
    "head": { "width": 12, "height": 5, "front": [1, 2], "back": [10, 2] },
    "tail": { "width": 10, "height": 4, "front": [1, 1], "back": [8, 1] },
    "legs": [
      { "hip": [10, 3], "foot": [10, -8], "bend": 1 },
      { "hip": [10, 12], "foot": [10, 23], "bend": -1 }
    ]
  }
}
```

- `count`는 다리 수입니다. 2, 4, 6, 8 중 하나이며 `legs`의 길이와 같습니다. 앞쪽 쌍부터 왼다리와 오른다리 순서로 기록합니다.
- 좌표는 정수이고 해당 픽셀의 중심을 가리킵니다. 각 다리 그림에서 `front`는 몸에 가까운 끝, `back`은 먼 끝입니다. 두 점은 그림 안의 서로 다른 위치여야 합니다.
- `hip`과 `foot`은 몸통 그림의 왼쪽 위가 원점입니다. `hip`은 그림 안에 두고 `foot`은 두 좌표 모두 −1024~1024 사이에 둡니다. `bend`가 1이면 엉덩이에서 발로 향하는 선을 시계 방향으로 90도 돌린 쪽으로 무릎을 굽힙니다. −1이면 반대쪽입니다.
- `stride`는 발 하나가 한 번에 내딛는 거리입니다. 원본 그림 기준 1~256px 사이의 정수입니다. 실제 보폭은 다리 길이와 지형에 따라 줄어들 수 있습니다.

## v2 방향 그림과 부위 리그

방향 그림을 확정했으면 `asset.json.directions`에 `set`, `base`, `drawn`, `flip`을 씁니다. `set`은 `top-down` 또는 `quarter`이며, `drawn`의 첫 항목은 `base`입니다. 기준 방향의 파일은 `기준그림.png`입니다. `drawn`의 나머지 방향에는 `기준그림-<방향>.png`를 한 장씩 넣습니다. 이 그림들의 너비와 높이는 기준 그림과 같습니다. `flip`은 뒤집을 방향을 원본 방향에 대응시키며 별도의 PNG가 필요하지 않습니다. 방향 PNG도 `export.json.files`에 해시를 기록합니다.

방향별 동작은 `motions` 항목의 `of`와 `dir`로 찾습니다. `directions.drawn`은 기준 그림 목록입니다. 기준 그림을 네 방향으로 보냈어도 각 동작의 방향은 따로 확인합니다. 게임은 해당 방향 동작, `flip`에 지정된 원본 동작, 탑뷰 동·서의 반대쪽 동작, 기준 방향 동작 순으로 고릅니다. 반대쪽 동작을 쓸 때는 그림과 그 그림의 손·무기 끝 좌표를 함께 뒤집습니다. 대기할 때는 그 방향의 대기 동작도, 뒤집어 쓸 대기 동작도 없으면 그 방향의 기준 그림을 씁니다. 기존 묶음의 필드를 그대로 사용합니다.

`directions.groundY`는 그린 방향마다 그림 위에서 0부터 세는 발 줄을 담는 선택 필드입니다. 예를 들어 `{ "s": 62, "e": 62, "n": 59 }`를 기록할 수 있습니다. 가로로 뒤집어 쓰는 방향은 원본 PNG와 같은 값을 씁니다. 값은 해당 PNG 높이보다 작은 정수여야 합니다.

Workbench는 방향 PNG를 설치할 때 `asset.json.motions["기준그림-<방향>"]`에 그림의 너비와 높이, `frameCount: 1`, `of: "기준그림"`, `dir`을 기록합니다. 발 높이가 있으면 각 PNG의 동작 항목에 `directionGroundY`를 기록하며, 기준 방향은 `motions["기준그림"]`에 저장합니다. 게임 PNG의 픽셀이 새 묶음과 같으면 기존 파일을 유지해도 새 방향 발 높이를 적용합니다. 게임에서 픽셀을 바꾼 그림을 유지하면 기존 방향 발 높이를 씁니다. 방향 발 높이가 없는 그림은 종전의 배치 기준을 씁니다.

묶음의 방향 PNG에는 별도 동작 ID나 컷 ID가 필요하지 않습니다. 다음 판에서 방향 그림이 빠지면 가져오기 화면에서 파일과 동작 항목을 함께 지울지 고릅니다. 남긴 그림은 뒤에도 게임 파일로 보존합니다. 방향 세트가 같으면 남긴 그림을 게임 방향 목록에서도 계속 씁니다. v1에는 `directions`를 쓸 수 없습니다.

AI 계획으로 만든 동작과 부위 리그 없이 모형으로 그린 동작은 `asset.json.motions[동작 이름].directionGroundY`에 발 줄을 씁니다. 발 줄은 동작이 실제로 사용한 기준 판에서 발이 딛는 행입니다. 컷 위에서 0부터 세며 `frameHeight`보다 작은 정수입니다. 칼끝이나 옛 묶음의 그림자가 발보다 아래에 있어도 발이 딛는 행을 쓰며, 발이 뜨는 컷에도 같은 줄을 적용합니다. AI 계획 동작에는 `hand`와 `partRig`를 싣지 않습니다. 다만 모형 자세를 정해 새로 그린 동작에는 그림에서 찾은 손의 칸을 `hand`로 싣습니다. 가려진 손은 확정한 자세에서 계산한 자리를 그림에 맞춰 옮겨 쓰고, 앞뒤(`layer`)는 확정한 자세를 따릅니다. 찾은 손을 남기기 전에 받은 컷은 확정한 자세에서 계산한 값을 그대로 씁니다. 그 방향의 부위를 확정했고 무기 부위에 끝점이 있으면 `partRig`에 무기 부위 하나를 함께 싣습니다. 부위 리그 동작과 옛 `rig + drawn` 동작은 기존대로 `partRig.groundY`와 해당하는 손 정보를 보냅니다.

걷기와 뛰기처럼 반복하며 나아가는 동작은 `asset.json.motions[동작 이름].strides`에 컷마다 몸이 나아가는 거리를 씁니다. 단위는 그림의 px이고 소수도 씁니다. 길이는 `frameCount`와 같고 값은 모두 1 이상이며, 합계가 한 바퀴 거리입니다. 앱이 그린 그림의 디딘 발에서 재거나 사람이 고친 값입니다. 발을 잴 수 없는 그림에는 모형의 거리를 고르게 나눠 씁니다. 정면과 뒷모습에는 같은 동작의 옆모습에서 잰 한 바퀴 거리를 고르게 나눠 씁니다. 단, 탑다운에서 위나 아래로 걸을 때는 깊이 방향으로 줄어 화면에 보이는 거리를 원본 그림의 px 단위로 씁니다. 게임은 화면에서 실제로 움직인 거리를 캐릭터 배율로 나누고, 해당 방향의 컷별 거리만큼 움직일 때마다 다음 컷을 보여 줍니다. 모형 없이 그린 동작, 떠다니는 몸, 바퀴에는 쓰지 않습니다.

「점프」 동작은 `asset.json.motions[동작 이름].grounded`에 컷마다 발이 바닥에 닿는지를 참, 거짓으로 씁니다. 길이는 `frameCount`와 같고, 뜬 컷이 하나도 없으면 쓰지 않습니다.

두 칸은 선택 항목이고 묶음 `version`은 2 그대로입니다. 값이 없거나 형식이 틀리면 그 칸만 쓰지 않고 컷을 시간으로 넘깁니다. 가져오기는 막지 않습니다. 그림이 같아도 두 값이 지난 묶음과 다르면 aixel은 다시 보낼 수 있게 합니다.

Workbench는 동작 시트와 함께 두 값을 설치합니다. 게임 쪽 그림을 지키면 그 그림의 값을 지키고, 새 그림을 받으면 옛 값을 지운 뒤 묶음의 값을 씁니다. 게임에서 컷을 고르는 규칙은 `godot/addons/workbench_play/stride.gd`와 `app/src/shared/stride.ts`에 있습니다.

창처럼 긴 무기가 캔버스 밖으로 나가는 캐릭터 동작은 그 동작의 `frameWidth`만 기준그림보다 넓을 수 있습니다. aixel은 왼쪽과 오른쪽에 같은 열 수를 더하므로 두 너비의 차이는 짝수입니다. `frameHeight`와 발 줄은 그대로이고, `hand`와 `partRig`의 좌표는 넓힌 컷의 왼쪽 위에서 셉니다. 넓힌 폭을 따로 적는 필드는 없습니다. Workbench와 Godot은 두 너비로 발 기준점을 계산해 몸을 제자리에 그립니다.

```text
동작의 anchor.x = 기준그림의 anchor.x + (동작의 frameWidth − 기준그림의 frameWidth) ÷ 2
예: 기준그림 너비 64, anchor.x 32, 공격 너비 96 → 32 + (96 − 64) ÷ 2 = 48
```

왼쪽을 볼 때는 이렇게 구한 기준점을 축으로 그림을 뒤집습니다. 동작 항목에 `anchor`가 따로 있으면 방에 처음 세우는 그림에 한해 그 값을 씁니다. 게임에서 손 위치를 고친 동작이 다음 판에서 넓어지면, 가져올 때 고친 손의 x에도 왼쪽에 더한 열 수를 더합니다.

옛 묶음(`export.json`의 `shadow`가 `"baked"`)에는 그림자를 놓은 행이 `directionGroundY`로 남아 있을 수 있습니다. 당시 aixel은 `partRig.groundY`와 `directionGroundY`가 모두 없는 그림에 모형 바닥점 바로 위의 픽셀 행(`ceil(ground.y) - 1`)을 기록했습니다. 리그 없는 기준그림, 기준 그림 문서의 옛 태그 동작, 리그 없는 손그림 동작이 여기에 해당합니다. 그 행이 그림 밖이면 기록하지 않았습니다.

리그 없는 기준그림의 `directions.groundY[base]`는 원본에서 불투명한 맨 아래 행입니다. 칼끝이 발보다 낮으면 이 행과 발 줄이 다를 수 있습니다. Workbench는 그림자가 구워진 옛 묶음에서만 기준그림의 `directionGroundY`를 우선 설치하고, 이 값이 없을 때 `directions.groundY[base]`를 씁니다. 나머지 묶음에서는 `directions.groundY[base]`를 먼저 씁니다.

첫 설치 배율을 몸 높이로 정할 때 Workbench는 그림자를 구운 옛 기준그림의 발 줄까지 포함해 높이를 잽니다. 발 줄은 `partRig.groundY`를 먼저 쓰고, 없으면 설치할 `directionGroundY`를 씁니다. 발 줄이 없거나 그림자를 굽지 않은 묶음이면 그림 전체에서 불투명한 영역의 높이를 잽니다.

Workbench는 동작 시트와 그 시트의 `directionGroundY`를 함께 설치합니다. 프레임 구성이 같고 픽셀이 같은 시트는 기존 파일을 써도 새 묶음의 발 줄을 적용합니다. 게임과 묶음의 그림자 유무가 같을 때는 손수정한 시트를 남길 수 있습니다. 이때 발 줄도 게임 쪽 값을 유지합니다. 새 시트에 발 줄이 없으면 해당 필드를 비웁니다. 방 미리보기는 방에서 정한 발 기준점을 먼저 적용합니다. 기본 배치에서는 `partRig.groundY`, `directionGroundY`, 종전 발 기준점 순서로 적용합니다.

부위 리그를 쓴 에셋도 v2로 내보냅니다. 묶음에는 합친 기준 그림과 가로 동작 시트, `export.json.rig` 요약을 넣습니다. 요약의 `body`는 몸 종류, `weaponPart`는 무기 부위 유무, `hasPartRig`는 부위 리그 유무입니다. aixel은 편집 원본, `rig.json`, 부위 JSON과 부위 레이어 PNG를 라이브러리에 보관합니다. Workbench는 이전한 캐릭터의 옛 `06-parts`를 보존합니다. aixel 관리 캐릭터의 리그 요약은 가져온 묶음에서 읽고, 새 동작은 aixel에서 만듭니다.

리그에서 손 정보를 내보낼 때 `asset.json.motions[동작].hand.hands`에 위치를 얻을 수 있는 손의 `left` 또는 `right` 배열을 넣습니다. 양쪽 모두 배열을 만들 수 없으면 빈 객체(`{}`)를 넣습니다. 배열의 길이와 컷 순서는 `hand.frames`와 같습니다. 각 칸은 `{ at: [x, y], pose, layer }` 또는 `null`입니다. 기본 손 부위가 빠진 컷에서 같은 팔의 IK 끝점을 얻을 수 있으면 그 위치를 `hand.frames`에 넣습니다.

`hand.sideUnknown`은 `hand.frames`와 같은 길이와 순서를 가진 선택 불리언 배열입니다. 이름이나 연결, 연결된 무기의 `heldArm` 설정으로 손의 좌우를 판별할 수 없고 기본 손 위치가 있는 컷은 `true`로 표시합니다. 해당 컷에서 아이템이 고른 손 좌표가 없으면 `hand.frames`의 좌표를 씁니다. `false`이거나 이 필드가 없으면, `hands`에서 고른 손의 배열이 빠져 있거나 해당 칸이 `null`인 컷에서 아이템을 숨깁니다. `hands` 필드가 없는 옛 묶음과 손을 고르지 않은 아이템은 `hand.frames`를 씁니다. aixel은 좌우 미상을 손에 쥔 참고 화면과 내보내기 검사에 알립니다.

## v2 아이템, 소품, 이펙트와 스킬 그림 묶음

`asset.json`에는 `version: 1`, `kind`, 제작 팔레트 `palette: { file: null, colors }`를 기록합니다. 소품, 손에 들지 않는 아이템(`grip: null`, 자세 없음), 한 장 이펙트와 값 이펙트는 제작 팔레트를 생략할 수 있습니다. Workbench의 가져오기 요약에는 「자유 색」이 표시됩니다. 아이템과 소품을 갱신할 때 묶음에 제작 팔레트가 없으면 게임에서 팔레트 파일을 지정한 경우에만 기존 값을 유지합니다. `export.json.rig`에는 `{ body: null, weaponPart: false, hasPartRig: false }`를 씁니다. `export.json.files`에는 아래 표의 파일과 `asset.json`의 해시를 기록합니다.

| 종류 | 파일 | 확정본 |
|---|---|---|
| 아이템 | `item.png`, `item.json`. 자세가 있으면 `item.poses.png`, 움직임이 있으면 `item.animation.png` 추가 | 아이콘과 잡는 점은 05 마무리, 자세는 06 자세, 움직임은 확정한 컷과 시간 |
| 소품 | `prop.png`, `prop.json`. 레이어 소품은 `layers/layers.json`, `layers/<id>.png` 추가. 상태가 있는 소품은 `states/<상태>.png` 추가. 성공 연출이 있으면 `prop.animation.png` 추가 | 05 마무리, 성공 연출은 확정한 컷과 시간 |
| 프레임 이펙트 | `sheet.png`, `effect.json` | 05 마무리 |
| 값 이펙트 | `effect.json` | 고른 확정판의 층 문서 |
| 레이어 이펙트 (M38) | `effect.json`, `layers/<id>.png`. 제작 팔레트 필수 | 레이어 편집 |

- `item.json`에 `"display": "smooth"`를 넣으면 아이콘과 바닥에 놓인 아이템의 움직임을 매끄럽게 표시합니다. 각 컷을 따로 잘라 축소할 때 이웃 컷의 색이 섞이지 않습니다. 생략하거나 `"pixel"`이면 기존 도트 표시를 유지합니다.
- `item.json`의 `size`는 정사각형 아이콘의 한 변입니다. `grip`은 잡는 칸의 `[x, y]` 또는 `null`입니다. 자세가 있으면 `poseSet`에 `version: 1`, `sheet: "item.poses.png"`, `poses`를 넣습니다. `poses`의 `held`, `raised`, `swing_a`, `swing_b`에 각각 `cell`(0부터 시작), `grip`, `tip`, `angle`을 적습니다. PNG는 이 순서대로 아이콘 크기의 네 자세를 한 줄에 넣습니다. 아이콘은 06이 가리키는 05 판에서 가져옵니다. 최신 05 판과 다르면 06을 다시 확정해야 보낼 수 있습니다. `combat`과 `poseSet.madeFor`는 게임이 관리합니다.
- 손에 드는 아이템의 선택 필드 `item.json.hold`에는 `hand`(`left` 또는 `right`)와 `layer`(`front` 또는 `back`) 중 하나 이상을 넣습니다. 생략한 값은 동작의 손 정보에서 읽습니다. aixel의 참고 그림 방향은 작업 화면에 저장합니다. 게임에서 자세 시트가 등록된 아이템을 장착하면 재생 중인 동작 방향의 손 정보를 씁니다.
- **방에 놓인 아이템의 움직임 (W213).** 움직이는 아이템은 `item.json`에 선택 필드 `animation`을 넣습니다. 예: `{ "sheet": "item.animation.png", "frameCount": 3, "durations": [100, 150, 100], "loop": true }`. 네 값은 모두 필요하고 다른 필드는 넣지 않습니다.
  - 시트는 한 변이 `size`인 칸을 가로 한 줄에 `frameCount`개 넣은 PNG입니다. 컷은 2개 이상이고 시트의 너비는 16384px 이하입니다. `durations`는 컷마다 1 이상의 정수 ms입니다. `loop`가 `false`이면 한 번 재생하고 마지막 컷에 멈춥니다.
  - `export.json.files`에 시트의 해시를 넣습니다. 정지 아이템에는 `animation`과 `item.animation.png`를 모두 넣지 않습니다. 둘 중 하나만 있으면 가져오기를 막습니다.
  - 움직임은 방에 놓인 동안에만 보입니다. 아이콘(`item.png`), 손에 쥔 자세, 잡는 점과 줍는 거리는 그대로입니다. 첫 컷이 아이콘과 같을 필요는 없습니다.
  - 이 필드를 모르는 이전 Workbench는 움직이는 아이템 묶음을 거절합니다. 정지 아이템 묶음은 그대로 읽습니다.
- 묶음에는 줍기 영역을 넣지 않습니다. GW의 「해 보기」에서 주인공 발밑 점이 아이템을 놓은 점에서 반 칸 이내(32px 타일에서 이웃 칸 중심까지 거리의 절반인 16px)에 오면 줍습니다.
- `prop.json`의 `footprint`는 `[가로 칸 수, 세로 칸 수]`로 각 값은 1~32 사이의 정수입니다. 출구 틀은 `[1, 1]`만 씁니다. `tileSize`는 한 칸의 픽셀 크기, `anchor`는 `[x, y]`입니다. `collision`은 그림의 픽셀 경계 좌표로 적은 사각형입니다. 설정했으면 `light`의 `color`, `radius`, `at`과 `exitFrame`도 포함합니다.
- 소품의 `prop.json`에 `"bakedShadow": true`를 적으면 게임이 발밑 그림자를 덧그리지 않습니다. `true`와 `false`만 받으며 생략할 수 있습니다.
- 매끄러운 소품은 `prop.json` 최상위에 `"display": "smooth"`를 적습니다. `"pixel"`이거나 생략하면 도트로 표시합니다. 그 밖의 값은 받지 않습니다. 원래 크기에서 그림 1px은 게임 1px입니다. `resolution`은 넣지 않습니다. 기존 판 2의 파일 구성을 유지하고 `export.json.files`에 변경된 `prop.json`의 해시를 적습니다.
- 발판으로 만든 소품은 `prop.json`에 `"platform": true`를 적습니다. 그 외에는 생략하며 `exitFrame`과 함께 쓸 수 없습니다.
- **문틀 소품 (W93).** `exitFrame: true`인 소품은 선택 필드 `exitSide`, `exitState`, `exitSet`을 함께 넣을 수 있습니다. 셋은 모두 넣거나 모두 뺍니다. 세 필드가 없는 옛 문틀은 지금처럼 사람이 출입구마다 고릅니다.
  - `exitSide`: 문틀이 서는 벽의 방향. `"up"`, `"down"`, `"side"`, `"side-right"`(W95) 중 하나입니다. 위에서 봄은 위쪽 벽(방이 남쪽)이 `up`, 아래쪽 벽이 `down`, 왼쪽 벽(방이 동쪽)이 `side`, 오른쪽 벽이 `side-right`입니다. 벌에 `side-right`의 닫힌 문틀이 없으면 오른쪽 벽은 W93처럼 `side` 그림을 출입구 `frameFlip`으로 뒤집어 씁니다. 빛이 한쪽에서 오는 상자 벽의 문틀은 뒤집으면 빛도 뒤집히므로 네 방향을 따로 그립니다. 쿼터뷰 상자 벽은 [네 방향과 높이](#쿼터뷰-상자-벽-세트-w96)를 따릅니다. 옛 쿼터뷰 판 1은 화면 오른쪽 위 변(N)이 `up`, 왼쪽 아래 변(S)이 `down`이고, 왼쪽 위 변(W)과 오른쪽 아래 변(E)은 각각 `up`, `down`을 뒤집어 씁니다.
  - `exitState`: `"closed"`, `"open"`, `"locked"` 중 하나입니다. Workbench는 출입구의 `frame`, `openFrame`, `lockedFrame`에 각각 넣습니다.
  - `exitSet`: 한 벌의 문틀을 묶는 이름입니다. 에셋 이름 규칙(`^[a-z][a-z0-9_]{1,31}$`, 하이픈 없음. 예: `top_door`)을 따릅니다. W96 문틀은 높이별로 구분합니다. 한 벌 안에서 같은 높이의 `exitSide`와 `exitState`의 짝은 하나씩만 있습니다. 모든 짝이 있을 필요는 없습니다.
  - **빠진 짝.** Workbench가 벌에서 한 방향의 문틀을 고를 때 다음을 따릅니다.
    - 그 방향의 `closed`가 없으면 그 방향은 벌에 없는 것으로 봅니다. 자동으로 고르지 않고 사람이 고릅니다(`open`이나 `locked`만 있어도 같음).
    - `locked`가 없으면 `lockedFrame`에 `closed`를 넣습니다.
    - `open`이 없으면 `openFrame`을 비웁니다. Godot은 문이 열려도 닫힌 그림을 그대로 둡니다. 앱은 출구 옆에 「열린 그림 없음」을 글자로 보입니다.
  - 위에서 본 문틀 그림은 벽 조각과 같은 크기(가로 `tileSize`, 세로 `tileSize × frontHeight`)이고 `anchor`는 그림의 아래 가운데 `[floor(tileSize / 2), 그림 세로]`입니다. 좌표는 정수입니다(`propPoint`). 뒤집어 그릴 때는 [맵 설계 2-4절](../map-wall/design.md#2-4-출구와-문틀)의 기준점 축 뒤집기를 따릅니다. 출입구는 `framePosition: "cell"`로 그 기준점을 칸의 아래 가운데에 둡니다. 옛 쿼터뷰 판 1 문틀은 지금 규칙(1×1칸, 위쪽 여유를 벽 높이와 같게)을 따릅니다.
  - 벽에 출입구를 놓으면 Workbench가 벽 방향(`topWalls.ts`의 `exitWallSides`)으로 `exitSide`와 뒤집기의 후보를 좋은 순서로 내고, 고른 벌에 닫힌 문틀이 있는 첫 후보를 넣습니다. 위에서 본 방의 오른쪽 벽은 `side-right`(뒤집지 않음), 그다음 `side`(뒤집음)입니다. 다른 벽은 후보가 하나입니다. 모서리처럼 방향이 하나로 정해지지 않으면 후보가 없고 사람이 고릅니다. `exitWallSide`는 마지막 후보(W93의 답)입니다.
  - **그리는 층 `exitLayer` (W95).** 문틀 소품의 선택 필드 `exitLayer: "floor"`는 그 문틀을 상자 벽과 같은 바닥 층에 평평하게 그리라는 뜻입니다. 인물과 소품은 늘 그 위에 그려집니다. 필드가 없으면 W93처럼 칸 가운데를 기준으로 인물과 앞뒤를 정렬합니다. `exitFrame: true`인 소품에만 쓰고 값은 `"floor"`뿐입니다(`readExitLayer`). `exitSide` 세 필드와는 따로 넣거나 뺄 수 있습니다. 상자 벽에 놓을 문틀은 한 칸(`tileSize × tileSize`) 그림이고 `anchor`는 `[floor(tileSize / 2), tileSize]`입니다.
- 레이어 소품의 `prop.json`에는 `layers: 1`을 씁니다. `exitFrame`은 생략합니다. `prop.png`에는 레이어를 겹친 첫 컷을 캔버스 크기로 잘라 넣습니다. 맵 편집기와 옛 Godot 애드온은 이 그림으로 소품을 표시합니다.
- **소품의 상태 그림 (W159, W160).** 열린 상자나 깨진 항아리처럼 게임에서 바뀐 모습을 함께 보냅니다. `prop.json`에 `"states": { "open": { "file": "states/open.png" } }`를 적습니다.
  - 이름은 `open`(열림), `broken`(부서짐), `flipped`(뒤집힘) 셋입니다. 원래 모습은 `prop.png`입니다. 상태가 없으면 `states`를 적지 않습니다.
  - 상태마다 그림은 한 장이고 크기, 기준점, 팔레트, 표시 방식이 `prop.png`와 같습니다. 바닥 칸과 빛도 같은 값을 씁니다.
  - `export.json.files`에 상태 그림의 SHA-256을 적습니다.
  - Workbench는 `states`가 `layers`나 `exitFrame`과 함께 있거나, 이름이 셋 밖이거나, 그림 크기가 `prop.png`와 다르면 묶음을 거절합니다.
  - 무엇을 하면 바뀌는지, 바뀐 뒤에 지나갈 수 있는지, 무엇이 나오는지는 방에서 정하므로 묶음에 넣지 않습니다.
- **소품의 성공 연출 (W214).** 방 목표를 이뤘을 때 한 번 재생할 동작이 있는 소품은 `prop.json`에 선택 필드 `animation`을 넣습니다. 예: `{ "sheet": "prop.animation.png", "frameCount": 3, "durations": [100, 150, 100], "loop": false }`. 네 값은 모두 필요하고 다른 필드는 넣지 않습니다. 평소 방에서는 `prop.png`만 보입니다.
  - 시트는 `prop.png`와 가로세로가 같은 칸을 가로 한 줄에 `frameCount`개 넣은 PNG입니다. 컷은 2개 이상이고 시트의 너비는 16384px 이하입니다. `durations`는 컷마다 1 이상의 정수 ms입니다. `loop`는 `false`만 받습니다.
  - 기준점과 충돌 영역은 정지 그림의 값을 모든 컷에 씁니다.
  - `states`와 함께 넣을 수 있습니다. 상태 그림에는 연출이 없습니다. `layers`나 `exitFrame`이 있는 소품에는 넣을 수 없습니다.
  - `export.json.files`에 시트의 해시를 넣습니다. `animation`과 `prop.animation.png` 중 하나만 있으면 가져오기를 막습니다. 이 필드를 모르는 옛 Workbench도 묶음을 거절하므로, 연출이 없는 소품에는 둘 다 넣지 않습니다.
- `layers/layers.json`에는 `version: 1`, `canvas: { width, height }`와 `layers` 목록을 씁니다. 캔버스 크기는 `prop.png`와 같습니다. 레이어는 1~12개이며 각각 `id`, `name`, `file`, `cellWidth`, `cellHeight`, `columns`, `frameCount`, `durations`, `x`, `y`, `blend`, `order`를 적습니다. `file`은 `layers/<id>.png`입니다. `x`, `y`는 캔버스 왼쪽 위를 기준으로 한 픽셀 좌표이며 음수도 허용합니다. Godot은 `order`가 낮은 것부터 그리고, `blend`의 `normal`과 `add`를 적용합니다.
- 레이어 시트는 한 줄에 `columns`칸씩 왼쪽부터 채웁니다. 시트 가로는 `cellWidth × columns`, 세로는 `cellHeight × ceil(frameCount ÷ columns)`이며 각 변은 1024px 이하입니다. 남은 칸은 투명하게 둡니다. 레이어마다 컷 수는 1~64장이고 `durations`에 컷마다 20~60000ms를 적습니다. Godot은 레이어마다 이 시간으로 반복합니다. `export.json.files`에는 목록과 시트의 SHA-256을 모두 적습니다.
- 프레임 이펙트의 `effect.json`에는 `sheet`를 둡니다. `sheet`에 `file: "sheet.png"`, `frameWidth`, `frameHeight`, `frameCount`, `durations`(프레임 순서의 밀리초 배열), `loop`, `anchor: { x, y }`를 기록합니다. PNG는 프레임을 왼쪽부터 순서대로 한 줄에 넣습니다. 선택 항목인 `display`는 `"pixel"` 또는 `"smooth"`입니다. 기본값은 `"pixel"`이며, 반투명이나 부드러운 경계가 있는 2D 이펙트는 `"smooth"`를 씁니다. 가져올 때 해당 층의 표시 방식은 묶음이 정합니다. 이펙트 이름, 설명, 다른 층과 스킬 연결은 게임이 관리합니다.
- 값 이펙트의 `effect.json`에는 `version: 2` 층 문서 전체를 넣습니다. Workbench가 층의 앞뒤, 따라감, 숨김, 그리기 경로, 색과 시드를 읽어 Godot용 시트를 굽습니다.

### 레이어 이펙트 (M38)

aixel 약속 `docs/contracts/m38-effect-layers.md`(5절, 2절)가 기준입니다. 여기에는 Workbench가 지킬 꼴만 적습니다.

- 레이어 이펙트의 `effect.json`은 값 이펙트와 같은 `version: 2` 층 문서입니다. aixel이 구운 레이어는 시트 층(`style: "sheet"`)이고 `sheet.file`이 `layers/<층 id>.png`입니다. 값으로 보낸 레이어는 Workbench가 굽습니다. `sheet.png`는 넣지 않으며, 한 이펙트에 `sheet.png` 층과 `layers/` 층을 섞으면 거절합니다.
- `layers/` 시트 층이 하나라도 있으면 Workbench는 이 묶음을 갈래 `layers`로 읽습니다. 없으면 지금처럼 값 이펙트(`values`)입니다.
- 시트 PNG는 칸을 가로 한 줄로 놓습니다(`frameWidth × frameCount`, `frameHeight`). 칸 한 변은 1024px 이하, 컷은 1~64장입니다. 층 id와 파일 이름이 같아야 합니다.
- `layers/` 시트의 `sheet.anchor`는 컷 왼쪽 위에서 레이어 부착점까지의 좌표이며 칸 밖도 허용합니다(−1024~2048). Workbench는 시트를 한 변 4096px 이내로 다시 배치합니다.
- 새 칸 `lasts`는 시트 층에만 씁니다: `"once"`, `"cast"`, `{ "ms": 100~60000 }`. 수명은 `한 바퀴 L = durations 합`일 때 `once` = `L`, `cast` = `max(1, 올림(시전 남은 시간 ÷ L)) × L`, `{ ms }` = `올림(ms ÷ L) × L`입니다. 예: 시전 800ms, 한 바퀴 480ms → 960ms. `sheet.loop`은 `once`면 false, 아니면 true입니다.
- 새 칸 `blend`는 시트 층과 값 층 모두에 쓸 수 있고 값은 `"add"`뿐입니다. 없으면 보통 섞기입니다.
- `order`가 0 미만이면 공격자 뒤, 0 이상이면 앞입니다. 픽셀 방식 시트의 `trigger`는 `"inherit"`입니다. 레이어 배율이 100%면 `scale: 1`과 오프셋 0을 씁니다. 배율을 바꾸면 기존 `scale`에 게임 배율을 기록하고, `sheet.anchor`를 레이어 원점으로 두어 `offsetX`, `offsetY`에 이펙트 부착점부터 레이어 원점까지의 거리를 기록합니다. 원본 PNG 크기와 컷 시간은 그대로 보냅니다. 손질한 값 층을 시트로 보낼 때는 원래 `order`, `trigger`, `offsetX`, `offsetY`를 쓰며 배율은 시트 픽셀에 반영해 `scale: 1`로 보냅니다. 게임은 오프셋을 진행 방향에 맞춰 적용합니다. 시트로 바뀐 `orb`와 `streak`가 투사체 몸통에 붙으면 각 주기를 비행이 끝날 때까지 반복합니다.
- 층 id는 지금 `idPattern`을 지킵니다. aixel은 시트 층에 레이어 id(`^[a-z][a-z0-9-]{0,31}$`)를, 값 층에 `<레이어 id>-<안 층 id>`를 다듬은 id를 씁니다.
- `export.json.files`에는 `asset.json`, `effect.json`과 모든 `layers/*.png`의 SHA-256을 적습니다.
- 새 칸은 모두 선택이므로 `sheet.png` 하나인 옛 이펙트와 값 이펙트는 읽기, 굽기 해시, 구운 칸 크기가 바뀌지 않습니다.
- 스킬 그림 묶음의 `effects/<UUID>/`에도 레이어 이펙트 묶음을 그대로 넣습니다.

스킬 그림 묶음의 `kind`는 `effect-set`입니다. `asset.json`에는 종류와 버전 1을, `set.json`에는 버전 1과 `phases`를 기록합니다. `phases`의 `cast`, `travel`, `hit`, `end`에 aixel 이펙트 UUID를 쓰고, 비운 칸에는 `null`을 씁니다. `effects/<UUID>/`에는 해당 이펙트의 전체 묶음을 넣습니다. 바깥 `export.json.files`에 안쪽 묶음의 `export.json`과 에셋 파일까지 모두 기록합니다. Workbench는 안쪽 이펙트를 설치하고 게임 ID를 `assets/effect-sets/<ID>/set.json`에 기록합니다.

## v2 배경 (W157, W159)

`kind`는 `background`입니다. 묶음에는 다음 두 파일이 필요합니다.

| 파일 | 내용 |
| --- | --- |
| `asset.json` | `{"version": 1, "kind": "background"}`. 게임 화면 크기에 도트로 그린 배경이면 `"pixel": true`를 더 적습니다. |
| `background.png` | 확정한 그림을 원래 크기로 합친 RGBA 한 장. 한 변은 1–4096px입니다. |

`export.json.motions`와 리그 요약은 비우고, `profile`은 다른 종류처럼 적거나 `null`로 둡니다. Workbench는 두 파일의 SHA-256, 종류와 버전, PNG 크기를 확인합니다.

겹을 나눈 배경은 `asset.json`에 `layers`를 뒤에서 앞으로 적습니다. 각 항목은 겹 식별자 `id`, 이름 `name`, 파일 `file`(`layer-<id>.png`), 파일의 `sha256`, 빠르기 `speed`를 갖습니다. 옆으로 이어지는 겹에는 `"repeat": "x"`를, 주인공 앞에 올 마지막 겹에는 `"front": true`를 더합니다. 모든 겹은 `background.png`와 크기가 같습니다. 옛 앱이 읽는 `background.png`에는 뒤 겹만 합칩니다. `export.json.files`에는 위 두 파일의 해시만 적습니다. 겹을 읽는 앱은 `asset.json`을 확인한 뒤 각 겹의 해시도 검사합니다.

옆뷰 배경의 바닥 겹에는 선택 값 `layers[].standingY`를 넣을 수 있습니다. Paint와 aixel 모두 해당 PNG 맨 위를 0으로 세어 발을 놓을 줄을 정수 픽셀로 적습니다. 방 그림의 「서는 선 맞추기」는 잘라낸 위치와 해상도를 반영해 이 줄을 제안합니다. 값이 없으면 실제 바닥에서 시작합니다. 사용자가 「맞추기」를 눌러야 그림이 움직입니다.

배경은 게임 에셋으로 설치하지 않습니다. 방에 놓을 때 확인한 PNG를 그 방의 `pictures/`에 그대로 복사하고, 옆으로 이을지, 어디를 잘라 쓸지는 방의 `map.json`에 적습니다. 그래서 「aixel에서 가져오기」 목록과 새 묶음 수에는 배경이 나오지 않습니다. aixel에서 배경을 다시 보내도 이미 방에 놓은 그림은 바뀌지 않습니다.

방보다 큰 배경은 방에 맞게 매끄럽게 줄여 놓습니다. `pixel`이 `true`인 배경은 방보다 커도 줄이지 않고 1배로 놓습니다. 이 값을 모르는 옛 Workbench는 값을 무시하고 다른 배경처럼 줄입니다.

## v2 UI 한 벌 (W209)

`kind`는 `ui`입니다. 게임 화면의 창, 대화 상자, 막대, 단추, 말풍선, 고른 단추 표시, 하트를 그린 그림 한 벌입니다. 묶음에는 `asset.json`과 거기에 적은 PNG를 폴더 바로 아래에 넣습니다.

```json
{
  "version": 1,
  "kind": "ui",
  "parts": {
    "window": { "file": "window.png", "slice": [7, 7, 7, 7] },
    "dialog": { "file": "dialog.png", "slice": [6, 6, 6, 6] },
    "bar": {
      "frame": { "file": "bar-frame.png", "slice": [3, 3, 3, 3] },
      "fill": { "file": "bar-fill.png", "slice": [3, 2, 1, 2] },
      "inset": [3, 2, 3, 2]
    },
    "button": {
      "normal": { "file": "button-normal.png" },
      "hover": { "file": "button-hover.png" },
      "pressed": { "file": "button-pressed.png" },
      "slice": [5, 5, 5, 6]
    },
    "bubble": {
      "file": "bubble.png",
      "slice": [4, 4, 4, 4],
      "tail": { "file": "bubble-tail.png" }
    },
    "pointer": { "file": "pointer.png" },
    "heart": { "full": { "file": "heart-full.png" }, "empty": { "file": "heart-empty.png" } }
  }
}
```

- `parts`에는 일곱 부분 가운데 하나 이상을 적습니다. 막대는 틀과 채움이, 단추는 세 그림이 모두 있어야 합니다. 다른 종류처럼 `palette`를 더 적을 수 있습니다.
- `asset.json` 맨 위에 `"display": "smooth"`를 넣으면 한 벌 전체를 4배 크기로 받습니다. 생략하거나 `"pixel"`을 쓰면 위 예시처럼 1배 도트입니다. 매끈한 한 벌은 원본에서 모서리를 자르고 가운데를 채운 뒤 화면 크기에 맞춥니다. 화면에서 차지할 자리는 원본의 가로와 세로를 4로 나눠 정합니다.
- 수치는 모두 PNG 원본의 픽셀 수입니다. `slice`와 `inset`의 각 값은 0 이상 정수로 도트는 최대 4096, 매끈한 그림은 최대 16384입니다.
- `slice`와 `inset`은 `[왼쪽, 위, 오른쪽, 아래]` px입니다. `slice`는 크기를 바꿔도 그대로 두는 가장자리이고, `inset`은 막대 틀에서 채움이 들어갈 자리까지의 거리입니다. 왼쪽과 오른쪽의 합은 그림 너비보다, 위와 아래의 합은 높이보다 작아야 합니다.
- `slice` 옆에 `"stretch": true`를 적으면 변과 가운데를 되풀이하지 않고 늘이거나 줄여 채웁니다. 창, 대화 상자, 말풍선, 단추, 막대의 `frame`과 `fill`에 따로 적습니다. 생략하거나 `false`면 되풀이합니다.
- 단추 세 그림은 크기가 같고 `slice`와 `stretch`를 함께 씁니다.
- 말풍선은 몸통과 아래를 향한 꼬리 두 그림으로 만듭니다. 몸통의 네 테두리는 각각 최대 16px(매끈한 그림은 64px)입니다. 꼬리는 최대 32×32px(매끈한 그림은 128×128px)이며 몸통을 먼저 그리고 꼬리 윗부분을 `tail.overlap`만큼 겹칩니다. `overlap`은 0 이상 정수로 최대 16px(매끈한 그림은 64px)이며, 생략하면 몸통의 아래 테두리 두께(`slice[3]`)를 씁니다. 꼬리 높이는 겹치는 길이보다 커야 합니다. 화면에서는 `overlap`을 화면 픽셀로 바꾸고 소수점 아래를 올림합니다. 인물 아래에 띄울 때는 글자는 그대로 두고 몸통과 꼬리를 함께 위아래로 뒤집어 이음새를 유지합니다.
- 고른 단추 표시(`pointer`)는 최대 12×12px(매끈한 그림은 48×48px)입니다. 꼬리와 고른 단추 표시는 모서리를 나누지 않습니다.
- 하트는 찬 그림(`full`)과 빈 그림(`empty`)의 크기가 같아야 합니다. 두 그림 모두 최대 14×14px(매끈한 그림은 56×56px)입니다. 이보다 작은 하트는 늘리지 않고 14×14 자리 가운데에 그립니다.
- `export.json.motions`와 리그 요약은 비우고, `profile`은 다른 종류처럼 적거나 `null`로 둡니다. `files`에는 `asset.json`과 쓴 PNG 전부의 SHA-256을 적습니다.

aixel 미리 보기와 게임은 같은 방법으로 그립니다. 네 모서리는 그대로 두고, 변과 가운데는 왼쪽 위부터 되풀이해 깔며 남는 끝은 자릅니다. `stretch`가 `true`인 조각은 같은 자리를 늘여 채웁니다. 이 두 값(`stretch`, `overlap`)을 모르는 옛 Workbench와 실행 애드온은 값을 무시하고 되풀이하며, 꼬리를 `slice[3]`만큼 겹칩니다. 막대는 틀을 먼저 그리고 그 위에 채움을 그립니다. 채움은 가득 찬 너비로 한 번 그린 뒤 남은 비율만큼만 왼쪽부터 보입니다. 체력이 남아 있으면 적어도 게임 화면의 한 칸을 채웁니다. 매끈한 막대에서 채움이 왼쪽 모서리에 가릴 만큼 짧으면 가운데 부분을 잘라 왼쪽에 그립니다. 막대의 기본 높이는 틀 그림의 높이를 배율로 나눈 값이고, 게임 화면에서 끌어 바꾸면 가운데 줄을 되풀이해 맞춥니다. 글자색은 묶음에 없습니다. 게임이 가운데 칸의 밝기를 보고 밝은 글자나 어두운 글자를 씁니다.

UI 한 벌은 「aixel에서 가져오기」 목록에 나오지 않습니다. 「방」의 「게임 화면」에서 골라 놓으면 그때 게임의 `assets/ui/`에 복사합니다. 자세한 규칙은 [가져오기 약속](import-contract.md)에 있습니다.

## v2 재질, 타일셋, 벽 세트

`asset.json`과 `export.json.rig`는 아이템, 소품, 이펙트와 같습니다(`asset.json`은 `version: 1`, `kind`, 제작 팔레트). 동작(`tiles`, `lower`, `walls`, `walls-low`의 프레임 크기)은 Workbench가 설치할 때 씁니다. 파일 이름은 Workbench가 이 세 종류를 설치하는 고정 이름 그대로라 가져올 때 바꾸지 않습니다. `.aseprite`, 검토 그림, 02 견본, 05 실행 기록은 넣지 않습니다.

| 종류 | 파일 | 확정본 |
|---|---|---|
| 재질 | `tiles.png`, `material.json` | 05 마무리 |
| 타일셋 | `tiles.png`, `lower.png`, `tileset.json`. 변형이 있으면 `variants.png` 추가. 움직이는 타일셋은 `motion/tiles.png`, `motion/lower.png`, 변형이 있으면 `motion/variants.png` 추가 | 05 마무리, 움직임을 켰으면 06 움직임 첫 확정부터 06 |
| 벽 세트 | 쿼터뷰 판 1은 `walls.png`, `walls-low.png`, `wall.json`. 위에서 봄 「앞면만」은 `walls.png`, `wall.json`. 위에서 봄 「상자 안」(W95)과 쿼터뷰 상자 벽(W96)은 `walls.png`, `wall.json`. 옛 상자 벽 묶음에는 `shade.png`가 있을 수 있음 | 05 마무리 |

- 재질 `tiles.png`는 변형을 순서대로 가로 한 줄에 놓습니다(한 칸×변형 수, 한 칸). `material.json`은 `version: 1`, `tileSize`, `repeat`(`horizontal`, `vertical`, `both`), `variants`(실제로 만든 변형 수), `seams`(변형마다 반복하는 가장자리별 `edge`, `difference`, `inside`, `threshold`, `score`, `ok`, `severity`, `detail`)를 담습니다. 견본에서 자른 변형이면 변형 쌍을 두 순서로 이어 붙인 `mixedSeams`(`axis`, `from`, `to`, `score`, `severity`)를 더합니다. `readMaterialOutput`으로 읽습니다.
- 타일셋 `tiles.png`는 마스크 오름차순 타일을 한 줄 8장씩 놓은 시트입니다. 마지막 줄의 남는 칸은 투명합니다. `lower.png`는 47장이면 아래 바탕 타일, 16장이면 0번 타일과 같은 그림입니다. `tileset.json`은 `tools/make/tileset.py`가 쓰는 모양입니다: `version: 1`, `layout`(16 또는 47), `tileSize`, `view`, `tileWidth`, `tileHeight`(쿼터뷰는 `tileSize / 2`), `columns: 8`, `tiles`(`index`, `bitmask`, `atlas`, `source`), `pairs`, `mismatches`, `lower`(47장은 `"lower.png"`, 16장은 `null`), `godot`, 선택 항목 `harmonized: { changedPixels }`. `materials`는 `tileset.json`에 넣지 않고 `export.json`에 둡니다. `readTilesetOutput`으로 읽습니다.
- 타일셋 `variants.png`는 위 재질 변형 다음에 아래 재질 변형을 타일 크기로 가로 한 줄에 놓습니다(재질마다 4장까지). `tileset.json.variants`에 `file: "variants.png"`, `upper`, `lower`(장수), `weights`(재질마다 기본 타일 비율이 맨 앞인 정수 배열)를 적습니다. `validateTilesetVariants`의 크기를 지킵니다. 변형이 없으면 파일과 필드를 모두 넣지 않습니다.
- 움직이는 타일셋(M41, aixel `docs/contracts/m41-tile-motion.md` 5절)은 위 넷을 첫 컷으로 두고 `tileset.json`에 `motion: { version: 1, side, cuts, durations, files }`를 더합니다. `side`는 `upper` 또는 `lower`, `cuts`는 4·8·16, `durations`는 컷마다 20~10000ms 정수입니다. `files`는 `{ tiles: "motion/tiles.png", lower: "motion/lower.png" }`이고, `variants`가 있을 때만 `variants: "motion/variants.png"`를 더합니다. `motion/` 세 파일은 같은 이름의 첫 컷 파일을 컷 수만큼 아래로 쌓은 그림입니다. 컷 k가 위에서 k번째 띠이고, 컷 0 띠는 첫 컷 파일과 픽셀까지 같습니다. 무늬와 마스크는 보내지 않습니다. `motion` 없이 `motion/` 파일이 오면 거절합니다. Workbench는 `motion/*`를 `asset.json.motions`에 적지 않습니다.
- 타일셋 `export.json.materials`는 위아래 재질을 적습니다: `{ upper, lower }`의 각 값은 `{ source: "asset", assetId, name }`(같은 aixel 라이브러리의 재질 에셋 ID와 제작 이름) 또는 `{ source: "words", description }`입니다. 아래 재질을 「빈 곳」으로 고르면 `lower`에 `{ source: "empty" }`를 적습니다. Workbench는 아래 그림의 알파가 모든 컷에서 0일 때 `lowerEmpty: true`를 등록합니다. `source: "empty"`로 표시한 묶음의 아래 그림에 알파가 0보다 큰 픽셀이 있으면 가져오기를 거부합니다. 16장 묶음에서 `source: "empty"`를 검증할 때는 시트의 0번 타일과 `lower.png`를 모두 확인합니다. 방 편집은 재질 에셋에서 온 지형을 `aixel:<libraryId>/<assetId>`로 알아보고, 같은 라이브러리의 같은 재질은 설치 폴더 이름과 상관없이 같은 지형으로 합칩니다. 등록 기록에도 이 값을 남깁니다.
- 쿼터뷰 판 1 벽 세트 `walls.png`는 높은 조각, `walls-low.png`는 낮은 조각을 조각 순서대로 가로 한 줄에 놓습니다. 너비는 `columns × tileSize`, 높이는 각각 `tileHeight + high.height`, `tileHeight + low.height`입니다. `wall.json`은 `kinds/wall.py`의 `manifest` 모양입니다: `version: 1`, `view: "quarter"`, `tileSize`, `tileWidth`, `tileHeight`(`tileSize / 2`), `columns`(6 또는 10), `high: { file: "walls.png", height: 벽 높이×tileSize }`, `low: { file: "walls-low.png", height: tileSize / 2 }`, `pieces`(`wallRules.json` 순서의 `index`, `role`, `mask`, `atlas: [index, 0]`), `fallback`. `wallOutputSizes`로 읽습니다.
- 검사 값(이음새 점수, 이웃 차이와 쌍 수)은 aixel이 확정 판의 그림으로 다시 계산한 값입니다. 같은 그림이면 같은 값입니다.

### 위에서 본 벽 세트 (W93)

위에서 본 게임의 벽 세트는 `wall.json`을 `version: 2`로 보냅니다. 기존 쿼터뷰 벽 세트는 위의 `version: 1`을 그대로 씁니다. W93 앞뒤로 같은 쿼터뷰 그림을 내보내면 `wall.json`, `walls.png`, `walls-low.png`가 바이트까지 같아야 합니다. 읽는 쪽은 `version`, `view`, `shape`를 함께 보고 세트를 가립니다([형식 판별](#위에서-본-상자-벽-세트-w95)). 이 절의 세트는 `version: 2`, `view: "top-down"`이고 `shape`가 없습니다. 앱에서는 「앞면만」이라고 부릅니다. 옆보기 벽 세트는 없습니다.

```json
{
  "version": 2, "view": "top-down", "tileSize": 32, "frontHeight": 1,
  "file": "walls.png", "columns": 7,
  "pieces": [
    { "index": 0, "role": "top", "atlas": [0, 0], "flipX": false },
    { "index": 1, "role": "bottom", "atlas": [1, 0], "flipX": false },
    { "index": 2, "role": "left", "atlas": [2, 0], "flipX": false },
    { "index": 3, "role": "right", "atlas": [2, 0], "flipX": true },
    { "index": 4, "role": "outer-top-left", "atlas": [3, 0], "flipX": false },
    { "index": 5, "role": "outer-top-right", "atlas": [3, 0], "flipX": true },
    { "index": 6, "role": "outer-bottom-left", "atlas": [4, 0], "flipX": false },
    { "index": 7, "role": "outer-bottom-right", "atlas": [4, 0], "flipX": true },
    { "index": 8, "role": "inner-top-left", "atlas": [5, 0], "flipX": false },
    { "index": 9, "role": "inner-top-right", "atlas": [5, 0], "flipX": true },
    { "index": 10, "role": "inner-bottom-left", "atlas": [6, 0], "flipX": false },
    { "index": 11, "role": "inner-bottom-right", "atlas": [6, 0], "flipX": true }
  ],
  "fallback": 0
}
```

필수 12개를 그림 7장으로 채운 완전한 예입니다. T자와 十자 조각(`index` 12–16)은 없습니다.

- `frontHeight`는 조각 그림의 세로를 칸 수로 적은 값이며 1 또는 2입니다. 윗면과 앞면을 모두 이 높이 안에 그립니다. 예를 들어 32px 칸에 `frontHeight` 1이면 조각은 32px이고, 시험 세트는 위 12px을 윗면, 아래 20px을 앞면으로 칠했습니다. aixel의 기본값은 1입니다.
- `walls.png` 한 장에 조각을 가로 한 줄로 놓습니다. 조각 하나는 가로 `tileSize`, 세로 `tileSize × frontHeight`이고 그림은 `columns × tileSize` × `tileSize × frontHeight`입니다. `walls-low.png`, `high`, `low`, `tileWidth`, `tileHeight`, `mask`는 쓰지 않습니다.
- **그림 자리.** 조각 그림의 아래 끝은 벽 칸의 아래 끝에, 왼쪽 끝은 칸의 왼쪽 끝에 맞춥니다. `frontHeight`가 2이면 조각이 칸 위로 한 칸 솟습니다. 솟은 부분에 그릴 수 있는 조각은 `topWallRules.json`의 `raised` 목록입니다. 남쪽에 바닥이 있을 수 있는 가로 벽(`top`, `outer-top-*`, `inner-top-*`)과 T자, 十자 조각입니다. 나머지 옆·아래 벽은 칸 안에 한 칸 두께의 윗면만 그리고 솟은 부분은 투명하게 둡니다. 방 안 바닥이 보여야 하는 자리도 투명하게 둡니다.
  - 솟은 앞면은 벽 북쪽 칸을 가립니다. 방 맨 위 벽이면 그 칸은 방 밖입니다. 방 가운데 가로 칸막이면 칸막이 북쪽의 바닥 한 줄과 그 위의 인물이 앞면 뒤로 가려집니다. 앞면이 뒤를 가리는 것은 위에서 본 게임에서 정상입니다.
  - 칸 안에 넣지 않고 칸 위로 솟게 정한 까닭은 셋입니다. 첫째, `frontHeight` 1이면 조각이 칸과 꼭 맞아 칸 밖으로 나가는 곳이 없습니다. 둘째, 2칸이어도 아래 끝은 그대로라 벽 남쪽의 바닥을 가리지 않습니다. 쿼터뷰 높은 벽과 같은 방식(조각 아래 끝을 칸에 맞추고 위로 올림)이라 앱과 Godot이 같은 계산을 씁니다. 셋째, 칸 안에 넣으면 앞면 2칸 벽은 벽 칸 두 줄을 칠해야 하고, 1칸 그림은 아래가 비어 벽 밑 지형이 비쳐 보입니다. 시안 B(앞면 2칸)가 「방 위쪽에 32px를 더 쓴다」고 한 것과도 같습니다.
  - 방 맨 위 벽이 솟은 부분은 맵 위쪽으로 나갑니다. 앱과 Godot은 쿼터뷰 높은 벽처럼 화면 위쪽에 그만큼 여백을 둡니다.
- **정렬 기준.** 벽 조각의 앞뒤 기준점은 쿼터뷰와 같은 칸 가운데입니다([맵 설계 2-6절](../map-wall/design.md#2-6-벽-세트와-맵의-벽)). 인물은 벽 칸에 들어가지 못하므로, 벽 남쪽 칸의 인물은 늘 벽 앞에, 북쪽 칸의 인물은 늘 벽 뒤에 그려집니다. 아래쪽 벽에 붙은 인물은 벽 윗면이 발끝을 조금 가립니다.
- `pieces[].index`는 그 `role`이 `topWallRules.json`의 `pieces`에서 몇 번째인지입니다. 앞의 12개(`top`, `bottom`, `left`, `right`, `outer-*` 4개, `inner-*` 4개)는 꼭 있어야 합니다. `tee-up`, `tee-down`, `tee-left`, `tee-right`, `cross`는 없어도 됩니다. 항목은 `index` 순서로 적고 같은 `index`를 두 번 쓰지 않습니다.
- `flipX: true`인 조각은 `atlas` 칸의 그림을 좌우로 뒤집어 그립니다. 뒤집어 쓸 수 있는 짝은 `topWallRules.json`의 `mirrors`(오른쪽 role → 왼쪽 role)입니다. 뒤집은 조각은 원본 조각과 같은 `atlas`를 가리킵니다. 이렇게 하면 그림 7장으로 필수 12개를 채웁니다. `flipX`는 모든 조각에 씁니다(`false` 포함).
- `fallback`은 이웃 벽이 없는 한 칸을 그릴 조각의 `index`입니다. T자와 十자 칸은 그 조각이 세트에 없으면 곧은 벽(가로로 지나는 T와 十는 `top` 또는 `bottom`, 세로로 지나는 T는 `left` 또는 `right`)으로 대신 그립니다. 앱은 이렇게 대신 그린 칸을 쿼터뷰처럼 「대신 그린 벽 조각」으로 셉니다.
- **조각 고르기.** Workbench가 `app/src/shared/maker/topWallRules.json`과 `topWalls.ts`(`topWallPieces`)로 칸마다 조각을 골라 `map.json`의 `wallPieces`에 씁니다. 같은 세트의 벽 칸과 문틀이 선 출입구 칸을 이웃 벽으로 셉니다.
  - 「방 안 바닥」은 지형이 아니라 벽과 출구로 정합니다(`topWallRoom`). 모든 세트의 벽과 모든 출구를 막힌 칸으로 보고, 맵 가장자리에서 막힌 칸을 지나지 않고 닿는 칸은 방 밖, 나머지 빈 칸은 방 안입니다. 지형을 그리지 않는 칸(`draw: false`), 방 밖에 깔린 지형, 다른 세트의 벽은 고르기를 바꾸지 않습니다. 문틀 없는 출구는 옆 벽에게 바닥입니다.
  - 방 안과 닿지 않은 벽 무리(칠하는 중이라 아직 닫히지 않은 벽, 빈터에 선 벽)는 빈 칸을 모두 바닥으로 보고 칸막이처럼 그립니다. 방이 닫히면 둘레 조각으로 바뀝니다.
  - 여덟 이웃 어디에도 바닥이 없는 벽 칸(두 칸 두께 벽의 바깥 줄)은 숨은 칸입니다. `wallPieces`에 −1을 써서 그리지 않고, 통행은 그대로 막습니다. 숨은 칸은 옆 칸의 이웃 벽으로도 세지 않으므로, 두 칸 두께 벽의 안쪽 줄은 한 칸 벽과 같은 곧은 벽과 바깥 모서리가 됩니다.
  - 가로 벽은 남쪽이 방 안 바닥이면 `top`(앞면이 보임), 북쪽이 바닥이면 `bottom`입니다. 방 가운데 칸막이처럼 양쪽이 바닥이면 `top`입니다.
  - 세로 벽은 동쪽이 바닥이면 `left`, 서쪽이 바닥이면 `right`입니다.
  - 모서리는 두 벽 사이의 대각선 칸이 바닥이면 바깥 모서리(`outer-*`), 아니면 안쪽 모서리(`inner-*`)입니다.
  - aixel `resources/rules/topWallRules.json`은 같은 내용의 사본입니다. 한쪽을 바꾸면 다른 쪽도 바꿉니다.
- Godot은 규칙을 읽지 않습니다. `wallPieces`의 `index`로 조각을 찾아 `atlas`와 `flipX`대로 그립니다. 이 동작은 애드온의 `TOP_WALL_API`가 알립니다([맵 설계 2-6절](../map-wall/design.md#위에서-본-방의-벽-w93)).

### 위에서 본 상자 벽 세트 (W95)

상자 안을 내려다본 모양의 벽 세트입니다. 네 벽 모두 방 안쪽 면이 보이고, 조각은 방 격자 한 칸에 꼭 맞으며 위로 솟지 않습니다. 앱에서는 「상자 안」이라고 부릅니다. W93 「앞면만」(`version: 2`)과 쿼터뷰(`version: 1`) 세트, 그것으로 만든 방은 그대로 읽고 그립니다. 자동으로 바꾸지 않습니다.

#### 형식 판별

`wall.json`은 `version`, `view`, `shape` 세 값을 함께 보고 가립니다(`app/src/shared/maker/wall.ts`의 `wallFormat`).

| `version` | `view` | `shape` | 세트 | 읽는 함수 |
|---|---|---|---|---|
| 1 | `quarter` | 없음 | 쿼터뷰 | `wallOutputSizes` |
| 2 | `top-down` | 없음 | 위에서 봄 「앞면만」 (W93) | `readTopWallOutput` |
| 3 | `top-down` | `box` | 위에서 봄 「상자 안」 (W95) | `readBoxWallOutput` |
| 3 | `quarter` | `box` | 쿼터뷰 상자 벽 (W96) | `readQuarterBoxWallOutput` |

- `version` 3부터는 `shape`를 꼭 적습니다. 표에 없는 조합은 읽지 못하는 형식입니다. 가져오기는 「가져오기 불가」와 까닭(이 앱이 읽지 못하는 벽 세트 형식과 세 값)을 보이고, 방 편집은 그 세트를 쓰지 않습니다.
- `version: 2`에 `shape`만 더하지 않고 판을 올린 까닭은 옛 앱과 옛 애드온입니다. W93 앱은 위에서 본 세트를 `version === 2`로, 쿼터뷰를 `version === 1`로만 받고, 방 자원도 두 판만 읽습니다. `version: 3`은 어디서도 받지 않아 가져오기에서 거절됩니다. W93 애드온(`TOP_WALL_API` 1)은 `version`이 2가 아닌 위에서 본 세트를 그리지 않습니다. 어느 쪽도 상자 벽을 「앞면만」 벽으로 그리지 않습니다. 거꾸로 `version` 1이나 2에 `shape`가 적힌 `wall.json`도 읽지 않습니다. `wallFormat`뿐 아니라 옛 읽기 함수(`readTopWallOutput`, `wallOutputSizes`)도 `shape`가 있으면 거절하므로, `version: 2`에 `shape: "box"`를 적은 묶음이 「앞면만」 세트로 들어오지 않습니다. 옛 애드온에서는 벽이 보이지 않고 통행만 막히므로, 앱은 방을 게임에 넣기 전에 애드온을 검사합니다([맵 설계 2-6절](../map-wall/design.md#위에서-본-상자-벽-w95)).
- [쿼터뷰 상자 벽](#쿼터뷰-상자-벽-세트-w96)은 `version: 3`, `view: "quarter"`, `shape: "box"`입니다. 쿼터뷰 `version: 1`은 바이트까지 그대로 둡니다.

#### `wall.json`

```json
{
  "version": 3, "view": "top-down", "shape": "box", "tileSize": 32,
  "file": "walls.png", "columns": 12,
  "variants": { "count": 4, "pick": "cell-sum" },
  "pieces": [
    { "index": 0, "role": "top", "atlas": [0, 0] },
    { "index": 1, "role": "bottom", "atlas": [1, 0] },
    { "index": 2, "role": "left", "atlas": [2, 0] },
    { "index": 3, "role": "right", "atlas": [3, 0] },
    { "index": 4, "role": "outer-top-left", "atlas": [4, 0] },
    { "index": 5, "role": "outer-top-right", "atlas": [5, 0] },
    { "index": 6, "role": "outer-bottom-left", "atlas": [6, 0] },
    { "index": 7, "role": "outer-bottom-right", "atlas": [7, 0] },
    { "index": 8, "role": "inner-top-left", "atlas": [8, 0] },
    { "index": 9, "role": "inner-top-right", "atlas": [9, 0] },
    { "index": 10, "role": "inner-bottom-left", "atlas": [10, 0] },
    { "index": 11, "role": "inner-bottom-right", "atlas": [11, 0] }
  ]
}
```

- **조각 12개.** `pieces`는 `boxWallRules.json`의 `roles` 순서 그대로 12개를 모두 적습니다. `columns`는 12이고 다른 값은 거절합니다. 조각 `index`의 `atlas`는 `[index, 0]`입니다. 그림의 열, `map.json`의 조각 번호, `atlas`가 늘 같은 열을 가리키게 하려는 것입니다. 이름과 `index`는 `topWallRules.json`의 앞 12개와 같습니다. T자, 十자 조각과 `fallback`은 없습니다. 조각 하나는 `tileSize × tileSize`입니다. `frontHeight`, `raised`, 위쪽 여백도 없습니다.
- **뒤집기 없음.** 12개는 저마다 다른 그림입니다. 빛이 왼쪽 위에서 오므로 왼쪽 조각을 뒤집어 오른쪽에 쓰면 빛도 뒤집힙니다. `flipX`는 적지 않고, 적혀 있으면 값과 관계없이 거절합니다.
- **변형과 아틀라스.** `walls.png`는 조각이 열, 변형이 줄입니다. 크기는 `columns × tileSize` × `variants.count × tileSize`이고, 조각의 변형 `v`는 칸 `[atlas[0], v]`에 있습니다(`atlas[1]`은 늘 0). `variants.count`는 1부터 `boxWallRules.json`의 `variants.max`(4)까지입니다. aixel은 4장을 만듭니다.
- **변형 고르기.** `variants.pick`은 `"cell-sum"`뿐입니다: 맵 칸 `(x, y)`의 변형은 `(x + y) mod count`입니다(`boxWalls.ts`의 `boxWallVariant`). 앱과 Godot이 같은 식을 쓰고 `map.json`에는 적지 않습니다. 옆으로 맞닿은 두 칸은 늘 이어지는 변형(`v`, `v + 1`)을 그리므로, 재질 띠를 `count` 토막 낸 무늬가 벽을 따라 이어집니다. 모르는 `pick` 값은 거절합니다.
- **조각 안의 면.** 벽 면은 윗단(벽 꼭대기의 밝은 띠)에서 벽 밑 줄(바닥에 닿는 어두운 줄)까지 한 칸입니다. `top`은 윗단이 칸의 북쪽 가장자리, 벽 밑 줄이 남쪽입니다. `bottom`은 반대, `left`는 윗단이 서쪽, `right`는 동쪽입니다. 모서리 조각은 두 벽의 면을 대각선으로 잇습니다. `outer-top-left`와 `inner-top-left`는 둘 다 `top` 면과 `left` 면을 쓰고, 바깥 모서리는 두 윗단이 칸의 바깥 두 가장자리에서, 안쪽 모서리는 두 벽 밑 줄이 바닥 쪽 두 가장자리에서 만납니다. 픽셀마다 어느 면인지는 aixel `python/box_wall.py`의 `face_map`과 시험 세트의 `boxWallFace`가 같은 식으로 정합니다.
- **빛과 두께.** 빛은 왼쪽 위로 고정이고 벽 두께는 한 칸입니다. 그래서 필드가 없습니다. 다른 빛이나 두 칸을 덮는 조각은 새 `shape`나 새 판으로 정합니다. 두 방 사이에 벽을 두 줄로 칠하는 것은 지금 형식 그대로 됩니다(각 줄이 자기 방 쪽 면을 그림).
- **옛 그늘 `shade`.** 새 묶음에는 `shade`와 `shade.png`가 없습니다. 옛 묶음에 `shade`가 있으면 `shade.png`에 그늘 조각 넷을 `boxWallRules.json` `shade.roles` 순서로 가로 한 줄에 놓습니다(`4 × tileSize` × `tileSize`). 그늘 조각도 `index`의 `atlas`가 `[index, 0]`이어야 합니다(`top` 0열, `left` 1열, `both` 2열, `point` 3열). `wallShades`의 `piece`는 이 `index`이자 열 번호입니다. 반투명 RGBA 그림이고 팔레트 검사를 받지 않습니다. `top`은 위쪽 벽 아래 바닥 칸에 까는 띠, `left`는 왼쪽 벽 오른쪽 바닥 칸의 띠, `both`는 두 벽이 만나는 구석 칸, `point`는 벽 모서리가 방 안으로 튀어나온 자리의 대각선 칸에 까는 작은 조각입니다. 그늘은 칸 하나를 넘지 않습니다.

#### 조각 고르기

Workbench가 `topWallPieces`(`topWalls.ts`)로 칸마다 조각을 골라 `map.json`의 `wallPieces`에 씁니다. 세트를 `{ shape: 'box' }`로 넘기면 그 세트의 칸은 아래 규칙을 따릅니다. 상자 벽은 이웃 벽이 아니라 **바닥이 어느 쪽에 있는지**로 면을 고릅니다. 표는 `boxWallRules.json`(aixel `resources/rules/boxWallRules.json`과 같은 바이트)이고 식은 `boxWalls.ts`의 `boxWallChoice`입니다.

- **방 닫기.** 방 안과 밖은 W93의 `topWallRoom` 그대로입니다. 모든 세트의 벽과 모든 출구가 막힌 칸이고, 맵 가장자리에서 막힌 칸을 지나지 않고 닿는 빈 칸이 방 밖입니다. 문틀이 없는 출구도 방을 닫습니다.
- **면 고르기에서 출구.** 출구는 문틀이 있든 없든 바닥이 아닙니다(`TopWallRoom.boxCell`). 출구는 벽 줄 안에 선 칸이므로, 출구 옆의 벽은 곧은 면 그대로입니다. 문틀을 붙이거나 떼도 옆 벽의 조각이 바뀌지 않습니다. 문틀 없는 출구의 끝 마감 조각은 W93처럼 아직 없습니다.
- **바닥 마스크.** 여덟 이웃 가운데 바닥인 칸을 N=1, NE=2, E=4, SE=8, S=16, SW=32, W=64, NW=128로 더합니다. 256가지 모두에 답이 있습니다.

| 둘레의 바닥 | 조각 | 맞는 조각인가 |
|---|---|---|
| 네 쪽 가운데 한 쪽 | 그 벽의 면. 남쪽이 바닥이면 `top`, 북쪽 `bottom`, 동쪽 `left`, 서쪽 `right` | 예 |
| 이웃한 두 쪽 | 안쪽 모서리. 남·동 `inner-top-left`, 남·서 `inner-top-right`, 북·동 `inner-bottom-left`, 북·서 `inner-bottom-right` | 예 |
| 네 쪽에 없고 대각선 한 칸 | 바깥 모서리. 남동 `outer-top-left`, 남서 `outer-top-right`, 북동 `outer-bottom-left`, 북서 `outer-bottom-right` | 예 |
| 네 쪽에 없고 한 쪽의 두 대각선(남동·남서 등) | 그 쪽의 면. 곧은 벽에 다른 벽이 와서 붙은 자리입니다 | 예 |
| 한 쪽이나 이웃한 두 쪽, 그리고 그 쪽들과 붙지 않은 대각선(남쪽과 북서 등) | 쪽으로 고른 조각 그대로. 대각선의 바닥은 다른 방의 것이라 그 방의 모서리까지는 그리지 못합니다 | 아니오 |
| 여덟 칸 어디에도 없음 | 숨은 칸. `wallPieces` −1, 그리지 않고 통행만 막음. 사방이 벽, 출구, 맵 밖뿐인 칸입니다 | — |
| 마주 보는 두 쪽(한 칸 칸막이) | 남·북이면 `top`, 동·서면 `left` | 아니오 |
| 세 쪽 | 마주 보는 두 쪽을 지우고 남은 한 쪽의 면 | 아니오 |
| 네 쪽(기둥) | `top` | 아니오 |
| 네 쪽에 없고 마주 보는 대각선 둘 | `diagonalOrder`(남동, 남서, 북동, 북서)에서 먼저 나오는 쪽의 바깥 모서리 | 아니오 |
| 네 쪽에 없고 대각선 셋 | 두 대각선이 모두 바닥인 두 쪽의 안쪽 모서리 | 아니오 |
| 네 쪽에 없고 대각선 넷(十자 접점) | `top` | 아니오 |

- **대각선이 붙었는지.** 대각선은 두 쪽 사이에 있습니다(북동은 북과 동 사이, 표는 `adjoins`). 바닥인 대각선의 두 쪽 가운데 하나라도 바닥이면 그 대각선은 같은 바닥이 이어진 것입니다. 둘 다 바닥이 아니면 벽 건너 다른 방의 바닥입니다. 두 방이 모서리끼리 맞닿아 벽 한 칸을 함께 쓰는 자리가 그렇습니다. 이때 한 방의 면은 그려지고 다른 방의 모서리는 빠지므로 맞는 조각이 아닙니다.
- **그릴 수 없는 벽 칸.** 「맞는 조각인가」가 아니오인 칸은 어느 조각으로도 제 모습이 나오지 않습니다. 그래도 표의 조각으로 그리고, `topWallPieces`가 `unfit`에 칸을 냅니다. 앱은 「그릴 수 없는 벽 칸 N칸 · 소품으로」를 보입니다(한 칸 칸막이와 기둥은 소품으로 놓습니다). W93의 「대신 그린 벽 조각」(`substituted`)은 「앞면만」 세트에만 있습니다.
- **닫히지 않은 벽.** 여덟 이웃 어디에도 방 안 바닥이 없는 벽 칸은 빈 칸을 모두 바닥으로 보고 위 표로 그립니다. 칠하는 중인 둘레, 빈터에 선 벽, 닫힌 방에서 밖으로 이어 그린 벽, 두 칸 두께 벽의 바깥 줄이 그렇습니다. 판정은 이어진 벽 무리가 아니라 칸마다 합니다. 그래서 닫힌 방에 붙여 그린 벽도 그려지고, 통행을 막는 벽이 화면에서 빠지지 않습니다. 이런 칸은 `unfit`이 아니라 `unclosed`에 냅니다. 앱은 「닫히지 않은 벽 N칸」을 보입니다. 방이 닫히면 둘레 조각으로 바뀝니다. 「앞면만」 세트는 W93 그대로 무리 단위로 봅니다.
- **섞인 방.** 칸마다 자기 세트의 규칙을 따릅니다. 한 방에 「앞면만」 세트와 「상자 안」 세트가 섞이면 「앞면만」 칸은 W93 규칙(`topWallRole`), 상자 칸은 위 규칙입니다. 상자 칸은 이웃 벽이 어느 세트인지 보지 않습니다.
- 문도 칸막이도 없는 닫힌 방(사각, ㄱ자, 十자)에서는 위 규칙과 W93 규칙이 같은 조각 이름을 냅니다. 256가지 답은 두 저장소의 단위 시험이 같은 글자열로 확인합니다(`box-walls.test.ts`, aixel `test_w95_box_wall.py`).

#### 옛 그늘 데이터

옛 맵의 `wallShades`와 벽 묶음의 `shade.png`는 호환용입니다. Workbench는 기존 데이터를 보존하고 방 편집기, 맵 미리보기, Godot에서 투영 그림자를 그리지 않습니다. 아래는 옛 데이터의 생성 규칙입니다.

- **받는 칸.** 벽과 출구로 닫힌 방 안의 바닥 칸만 받습니다. 방 밖과 닫히지 않은 쪽의 빈 칸, 벽 칸, 출구 칸에는 그늘을 깔지 않습니다.
- **드리우는 칸.** 그 바닥 칸의 북, 서, 북서에 있는 상자 벽 칸 가운데 그려지는 칸(`wallPieces` 0 이상)이고 세트에 `shade`가 있는 칸입니다. 출구, 「앞면만」 벽, 그늘 없는 세트, 숨은 칸은 드리우지 않습니다. 빛이 왼쪽 위에서 오므로 남쪽과 동쪽의 벽은 드리우지 않습니다.
- **조각.** 북만 `top`, 서만 `left`, 북과 서 `both`, 북서만 `point`입니다(`boxShadeChoice`, 표는 `shade.cast`). 북이나 서가 드리우면 북서는 보지 않습니다. 구석 칸은 `both` 한 장이라 두 띠가 겹쳐 두 번 어두워지지 않습니다.
- **어느 세트의 그늘인가.** 드리우는 칸의 세트입니다. 여럿이면 북, 서, 북서 순서(`shade.from`)로 먼저 나오는 칸의 세트입니다.
- **문 앞.** 출구는 드리우지 않으므로 위쪽 벽의 문 바로 아래 칸에는 띠가 없습니다. 문 왼쪽 벽 끝이 드리우는 `point`만 남습니다.
- **맵 가장자리.** 맵 밖은 벽이 아니므로 드리우지 않습니다. 그늘 조각은 한 칸이라 맵 밖으로 나가지 않습니다.
- **다시 계산.** 벽 칸이나 출구가 하나라도 바뀌면 `wallPieces`와 `wallShades`를 같은 호출로 다시 계산합니다. 사람이 그늘을 따로 고치는 길은 없습니다.

Godot은 `wallPieces`의 `index`와 칸 좌표의 변형으로 벽을 그립니다. 벽 조각 지원은 `BOX_WALL_API`가 알립니다([맵 설계 2-6절](../map-wall/design.md#위에서-본-상자-벽-w95)). aixel이 조각과 그늘을 만드는 규칙은 aixel `docs/contracts/w95-box-wall.md`에 있습니다.

### 쿼터뷰 상자 벽 세트 (W96)

처음에는 네 벽을 같은 높이로 잇습니다. 방마다 「앞벽 낮게」를 켜면 화면 앞의 두 벽만 낮아집니다. aixel 견본 방과 Workbench 방 편집기는 마우스로 90°씩 돌려 볼 수 있습니다. 게임에서는 처음 방향을 유지합니다.

#### 묶음과 크기

새 벽 세트 한 벌에는 `wall.json`과 `walls.png`가 들어갑니다. 옛 묶음에 `shade`와 `shade.png`가 있으면 Workbench는 가져올 때 함께 보존합니다. 일반 묶음의 `asset.json`과 파일 목록 규칙은 그대로입니다. `wall.json`은 다음 필드를 씁니다. 완전한 예시는 [시험 세트의 wall](../../../app/tests/fixtures/quarter-box-wall.json)에 있습니다.

| 필드 | 값 |
|---|---|
| `version`, `view`, `shape` | `3`, `"quarter"`, `"box"` |
| `tileSize`, `tileWidth`, `tileHeight` | T, T, T/2. T는 8~64 사이의 짝수 |
| `highHeight`, `lowHeight` | H = 3T/2, F = round(T/8). 단위는 px |
| `anchor` | 그림 왼쪽 위에서 바닥 마름모 중심까지 `[T/2, H + round(T/4)]` |
| `file`, `columns` | `"walls.png"`, 12 |
| `variants` | `{ "count": n, "pick": "cell-sum" }`. n은 정수 1~4 |
| `pieces` | 역할 순서대로 12개. i번째는 `{ "index": i, "role": 역할명, "atlas": [i, 0] }` |
| `shade` | 옛 묶음의 선택 필드. `{ "file": "shade.png", "pieces": [...] }`에 옛 그늘 4개 |

좌표와 번호는 0부터 셉니다. 반올림은 0.5에서 올립니다. `flipX`, `fallback`, `frontHeight`, 예전 `high`와 `low` 항목은 쓰지 않습니다. 원점과 높이는 모든 열과 행에서 같습니다. 높이 차는 그림 위쪽 투명 여백으로 맞춥니다.

화면의 세로 칸 수가 m이면 칸 (u,v)의 바닥 왼쪽 위는 `[(u−v+m−1)×T/2, round((u+v)×T/4)]`입니다. 여기서 한 번만 반올림합니다. 벽과 문틀은 이 자리에서 H만큼 위에 놓습니다. 바닥 중심은 이 위치에 기준점을 더해 구합니다. 중심을 따로 반올림하면 T가 10이나 14일 때 한 픽셀 어긋날 수 있습니다. 예를 들어 T=10, m=3, (1,0)이면 바닥 왼쪽 위는 [15, 3], 벽과 문틀은 [15, −12]에 놓습니다.

- `walls.png`의 한 칸은 T × (H + T/2), 전체는 12T × 4Tn입니다. 앞 n행은 모두 높은 벌, 뒤 n행은 앞벽을 낮춘 벌입니다. 화면 칸 (u,v)의 열은 역할 번호, 행은 `(u+v) % n`에 낮춘 벌이면 n을 더한 값입니다. **방 전체가 같은 벌을 씁니다.** 낮춘 벌에도 뒤벽과 이음 조각이 있습니다.
- `shade.png`에는 T × T/2 마름모 네 장을 `top, left, both, point` 순서로 한 줄에 둡니다. 전체는 4T × T/2입니다. 옛 렌더러에서는 두 벌이 같은 그늘 시트를 썼습니다. 현재 Workbench는 이 시트를 그리지 않습니다.
- T=32, n=4이면 높이는 48px와 4px, 기준점은 [16, 56]입니다. 벽 한 장은 32×64px, 벽 시트는 384×512px, 그늘 시트는 128×16px입니다. 출입구 소품도 벽 한 장과 같은 크기와 기준점을 씁니다.

#### 조각과 연결

두 저장소의 `boxWallRules.json`이 같은 규칙을 담습니다. 열은 `roles`, 그늘은 `shade`, 높이와 이음은 `quarter`를 따릅니다. 벽은 언제나 한 칸을 막습니다. 낮추거나 돌려도 통행은 바뀌지 않습니다.

| 열 | 역할 순서 | 앞벽을 낮춘 벌 |
|---|---|---|
| 0~3 | top, bottom, left, right | H, F, H, F |
| 4~7 | outer-top-left, outer-top-right, outer-bottom-left, outer-bottom-right | H, 직각, 직각, F |
| 8~11 | inner-top-left, inner-top-right, inner-bottom-left, inner-bottom-right | H, 직각, 직각, F |

마름모를 한 변 T/2인 정사각형의 투영으로 봅니다. 각 벽은 방 안쪽 절반을 차지합니다. top은 남쪽 절반, bottom은 북쪽 절반, left는 동쪽 절반, right는 서쪽 절반입니다. outer는 두 띠가 겹치는 부분, inner는 두 띠를 합친 부분을 채웁니다. 높은 벌은 모서리까지 전부 H입니다.

낮춘 벌의 `transition` 네 열은 한 칸 안에서 높은 이웃과 닿는 변을 H, 낮은 이웃과 닿는 변을 F로 맞춥니다. 바깥 모서리(5·6열)는 높은 벽을 끝까지 수직으로 세우고 앞벽과 닿는 마지막 줄만 낮춥니다. 안쪽 모서리(9·10열)는 두 띠가 겹치는 곳까지 높은 벽을 세우고, 앞벽만 남는 곳에서 바로 낮춥니다. 별도 끝 열은 없습니다. 빛은 항상 화면 왼쪽 위에서 옵니다.

#### 돌려 보기와 방 데이터

가로 w, 세로 h인 방에서 r은 시계 방향으로 90° 돌린 횟수입니다. 먼저 격자를 돌리고 그다음 마름모로 투영합니다. N, E, S, W는 원래 격자의 위, 오른쪽, 아래, 왼쪽 벽입니다.

| r | 화면 격자 (u,v) | 화면 크기 | 화면 bottom, right에 오는 원래 벽 |
|---|---|---|---|
| 0 | x, y | w × h | S, E |
| 1 | h−1−y, x | h × w | E, N |
| 2 | w−1−x, h−1−y | w × h | N, W |
| 3 | y, w−1−x | h × w | W, S |

화면에서 칠하거나 출입구와 소품을 놓을 때는 화면 크기를 기준으로 (4−r) % 4번 돌려 원래 칸을 찾습니다. 화면을 돌릴 때마다 다음 순서로 다시 고릅니다.

1. 모든 벽과 출입구를 막고 맵 가장자리에서 상하좌우로 닿는 빈 칸을 방 밖으로 봅니다. 남은 빈 칸이 실내입니다. 문틀 유무와 문 상태는 이 판정에 영향을 주지 않습니다.
2. 돌린 격자에서 W95의 방 안 바닥 마스크를 구합니다. N부터 시계 방향으로 1, 2, 4, 8, 16, 32, 64, 128입니다. 출입구는 바닥에서 뺍니다. 실내에 닿지 않는 벽은 W95처럼 빈 칸을 바닥으로 보고 닫히지 않은 벽으로 표시합니다. `boxWallChoice`가 역할과 맞음 여부를 정합니다. 그릴 면이 없으면 −1입니다.
3. 벽 시트에서 화면 방향과 높이에 맞는 조각을 고릅니다. 그림을 돌리거나 뒤집지 않습니다.

실내에 닿지 않아 주변 빈 칸으로 조각을 고른 벽은 `unclosed`에 기록합니다. 실내에 닿지만 12개 역할로 그릴 수 없는 T자 분기, 대각선 공유 칸, 한 칸 통로 끝 등은 `unfit`에 기록하고 「그릴 수 없는 벽 칸 N칸 · 소품으로」를 표시합니다. `unfit`의 대체 조각도 방 전체와 같은 벌에서 고릅니다. 앞벽을 낮추면 `n + (u+v) % n`행을 씁니다.

`map.json`은 기존 판 2 또는 3을 유지합니다. `lowFrontWalls`는 쿼터뷰 방의 선택 불리언입니다. 생략하거나 false이면 모두 높게, true이면 앞벽을 낮춥니다. 이 값은 새 상자 벽에만 적용합니다. 돌림은 편집 화면에만 둡니다. 저장과 Godot 실행은 항상 r=0입니다.

- 새 세트의 `wallSets[]`에는 `{ name, shape: "box", height: H, lowHeight: F }`를 씁니다. `walls`에는 세트 이름만, `wallPieces`에는 역할 번호 0~11 또는 −1만 씁니다. `:low`와 수동 조각 지정은 새 세트에서 쓰지 않습니다. 옛 맵의 `wallShades`는 `{ at: [x,y], set, piece }` 목록입니다. piece는 0~3이며, 현재 Workbench는 이 값을 보존하고 그늘은 그리지 않습니다.
- 새 벽 칸을 쓰는 방은 `map.gd`에 `BOX_WALL_API` 2 이상이 필요합니다. 세트가 목록에만 있거나 설정만 켰으면 요구하지 않습니다. 위에서 본 상자 벽은 계속 1입니다. 게임은 저장된 번호와 좌표로 행을 구합니다.
- 옛 쿼터뷰 판 1과 섞이면 각자 자기 방식으로 그립니다. 옛 벽도 실내를 닫습니다. 재질과 높이가 다른 경계의 픽셀 연결은 보장하지 않으므로 기존 상태 줄에서 알립니다. 옛 세트의 `:low`, 6·10조각, 수동 번호, 문틀 뒤집기는 유지합니다. 자동 변환은 없습니다. 단과 계단 옆면에 벽 그림을 쓸 때는 종전 높이 조건에 맞는 판 1만 지원합니다. 새 세트를 `heightFaces`에 쓰지 않습니다.

#### 문틀

쿼터뷰 상자 벽의 문틀은 aixel의 W96 「문틀 벌」(`door`)에서 규칙으로 합성합니다. aixel `docs/contracts/w96-box-door.md` 5절이 위에서 본 문틀 벌을 쿼터뷰로 확장하고, 칸 묶음 형식은 아래 「문틀 벌 (W96)」의 「쿼터뷰 문틀 벌」입니다. 소품 캔버스는 옛 문틀을 만들 때 씁니다.

새 문틀은 `prop.json`에 `exitFrame: true`, `exitSet`, `exitSide`, `exitState`와 `exitWallHeight`를 함께 기록합니다. 한 벌에서 방향·상태·높이 조합은 하나씩입니다. 높이 필드가 없는 옛 문틀의 선택과 뒤집기는 그대로 둡니다.

| 화면 벽 | top (N) | right (E) | bottom (S) | left (W) |
|---|---|---|---|---|
| `exitSide` | up | side-right | down | side |
| 기본 `exitWallHeight` | high | high | high | high |
| 앞벽 낮게 | high | low | low | high |

- 방향마다 독립된 그림을 쓰고 `frameFlip`과 `exitLayer`는 생략합니다. 벽과 같은 바닥 중심에 놓고 칸 중심 Y로 정렬합니다. 짧은 문틀은 양옆 벽과 닿는 부분을 F까지 낮춥니다. 닫힘과 잠김 표시는 낮은 문턱에서 구분할 수 있게 합니다. 문턱 높이와 통행 여부는 별개입니다.
- 높이가 다른 벽이 만나는 모서리의 문은 높은 문틀을 쓰고 상태 줄에 「높이 이음 없는 문」을 표시합니다. 방향이 모호하면 사람이 방향을 고릅니다.
- 새 출입구는 같은 `exitSet`에서 화면 방향과 높이가 모두 맞는 `closed`를 먼저 찾습니다. 없을 때만 같은 벌에서 높이 필드가 없는 옛 그림을 찾습니다. 옛 그림은 북·서에 `up`, 남·동에 `down`을 쓰고 서·동은 좌우로 뒤집습니다. 옛 그림에도 닫힘이 없으면 자동 선택하지 않습니다.
- `open`과 `locked`는 선택한 `closed`와 벌·방향·높이가 모두 같은 그림만 씁니다. 열린 그림이 없으면 `openFrame`을 비웁니다. 잠긴 그림이 없으면 닫힌 그림을 쓰고 상태 줄에 「잠김 그림 없음」을 표시합니다.
- 방의 높이를 바꾸면 같은 벌의 r=0 그림으로 `frame`, `openFrame`, `lockedFrame`을 맞춥니다. 돌려 볼 때만 고른 그림은 저장하지 않습니다. 옛 그림까지 찾아도 닫힌 그림이 없으면 기존 선택을 보존하고 상태 줄에서 알립니다. 새 그림 가져오기만으로 방의 문틀을 교체하지 않습니다.

#### 대조 시험

두 저장소의 `tests/fixtures/quarter-box-wall.json`에는 사각·ㄱ자·십자 방과 T자 분기, 대각선 공유, 한 칸 통로, 두꺼운 벽, 열린 벽이 있습니다. 여덟 배치를 네 방향과 두 높이로 조합한 64개 표에 `unfit`과 `unclosed`의 화면 좌표를 함께 기록합니다. `positions`에는 T=10·14의 벽·문틀·그늘 위치가 있습니다.

원래 방의 `#`은 벽, `.`과 공백은 빈 칸, `D`는 문입니다. 결과 표는 한 칸에 두 글자입니다. 첫 글자는 열 번호 0~b(16진수), 둘째 글자는 실제 행 번호 0~7입니다. `DD`는 출입구, `s0`~`s3`은 그늘, `--`는 그리지 않는 칸입니다.

`app/src/shared/maker/quarterBoxWalls.ts`의 `quarterViewCell`과 `quarterMapCell`이 화면 좌표와 방 좌표를 서로 바꿉니다. `quarterBoxWallPieces`가 화면의 역할과 그늘을 고르고 `quarterBoxAtlas`가 시트 위치를 계산합니다. `map.ts`의 `quarterBoxPositions`에 돌린 방 크기와 화면 좌표를 넣어 벽·문틀·그늘 위치를 구합니다. `quarterBoxFrame`에는 원래 벽 방향을 넣고 높이가 바뀌는 모서리에서 `mixedHeight`를 켭니다. 이 결과로 `roomWalls.ts`의 `quarterBoxExitFrames`가 문틀을 찾습니다. [시험용 그림](../../../app/tests/fixtures/quarter-box-wall.ts)은 열과 행을 구분할 수 있게 한 칸에 한 점씩 찍습니다.

### 문틀 벌 (W96)

aixel의 「문틀 벌」은 상자 벽 세트 하나에 맞춰 규칙으로 그린 문틀(위, 아래, 왼쪽, 오른쪽 × 닫힘, 열림, 잠김)입니다. 이 에셋만 「에셋 하나 = 묶음 하나」의 예외입니다. 문틀 벌 자신의 `exports/<assetId>/`는 없고, 칸마다 소품 묶음을 하나씩 공개합니다.

- 칸 묶음의 `assetId`는 UUID v5입니다. 이름공간은 고정 값 `652e61a6-c5f4-4e86-a1fb-d171a5bf4350`, 이름은 `<문틀 벌 assetId 소문자>:<방향>:<상태>`입니다. 같은 칸은 늘 같은 ID라 다시 보낸 칸은 같은 소품의 새 판입니다.
- 칸 묶음의 파일과 필드는 W95 문틀 소품과 같습니다: `kind: "prop"`, `prop.png`(1×1칸), `prop.json`의 `exitFrame: true`, `exitSide`, `exitState`, `exitSet`(벌 이름), `exitLayer: "floor"`. `export.json`의 `name`은 「<문틀 벌 이름> · <방향> <상태>」이고, `doorSet: { assetId, side, state, cells }`를 더합니다. Workbench는 `doorSet.assetId`로 가져오기 목록에서 같은 벌의 칸을 「<문틀 벌 이름> · 문틀 벌 · 1/18 설치」 줄 아래에 모으고, 빠진 칸을 한 번에 가져오게 합니다(W99 B08). 벌 이름은 `name`의 「 · 」 앞입니다.
- `doorSet.cells`는 이번에 보낸 칸 묶음의 UUID 배열입니다. 모든 칸에 같은 목록을 넣으며, 자기 칸의 ID를 포함하고 중복은 없습니다. 위에서 본 벌은 잠김을 포함하면 12칸, 빼면 8칸입니다. 쿼터뷰 벌은 각각 18칸과 12칸입니다. 옛 묶음에서는 이 배열을 생략할 수 있습니다. 옆에서 본 문틀은 개별 소품으로 보내므로 이 필드를 쓰지 않습니다.
- 한 번 보낸 칸들은 같은 `exportVersion`을 받습니다. aixel은 모든 칸을 공개하고 보냄을 기록한 뒤 `exports/.door-sets/<문틀 벌 assetId 소문자>.json`을 파일 하나로 교체합니다. 내용은 `{ version: 1, libraryId, assetId, exportVersion, cells }`입니다. `assetId`는 벌의 ID입니다. 쓰기가 실패하면 이전 칸 묶음과 보냄 기록을 복원합니다.
- 문틀 벌의 `exitSet`은 그 벌만 씁니다. aixel은 다른 문틀 벌이나 문틀 소품과 이름이 겹치면 만들기와 보내기를 막습니다. Workbench가 방향과 상태마다 이름순으로 첫 소품을 고르기 때문입니다.
- 칸이 줄면(잠김을 빼고 다시 보냄) aixel이 그 칸의 묶음 폴더를 지웁니다. Workbench는 칸 묶음과 확정 파일의 라이브러리·벌·번호·전체 셀 목록이 모두 맞으면 잠김 상태를 등록합니다. 일부만 복사하는 경우에도 확정 파일을 함께 가져오면 그 상태가 반영됩니다. 목록이 없거나 아직 확정되지 않은 묶음도 칸을 설치할 수 있으며, 기존 확정 기록은 확정 목록이 있는 더 새 묶음만 갱신할 수 있습니다. 이미 들인 소품과 직접 지정한 문틀은 게임에 남습니다. 벌을 지우거나 보내기를 거두는 기능을 더할 때는 칸 묶음과 확정 파일을 함께 지웁니다.
- **쿼터뷰 문틀 벌.** 쿼터뷰 상자 벽 세트에 맞춘 벌은 높은 위·아래·왼쪽·오른쪽 네 틀과 낮은 아래·오른쪽 두 틀에 상태마다 한 칸씩, 최대 18칸입니다. 위에서 본 벌과 다른 점만 적습니다.
  - 칸 ID 이름: 높은 칸은 위와 같은 `<문틀 벌 assetId 소문자>:<방향>:<상태>`이고, 낮은 칸은 끝에 `:low`를 붙입니다. 한 벌은 한 시점만 쓰므로 높은 칸 이름이 위에서 본 벌과 겹치지 않습니다.
  - `prop.png`는 벽 조각과 같은 T × 2T(2T = H + T/2, H = 3T/2)이고 문틀 밖은 투명합니다.
  - `prop.json`의 `anchor`는 벽 조각과 같은 `[T/2, H + round(T/4)]`(T=32이면 `[16, 56]`), `collision`은 바닥 마름모 상자 `{x: 0, y: H, width: T, height: T/2}`입니다. `exitWallHeight`(`"high"` 또는 `"low"`)를 넣고 `exitLayer`와 `frameFlip`은 넣지 않습니다. Workbench는 `exitWallHeight`와 `exitLayer`가 함께 있는 문틀을 받지 않습니다(`readExitFrameFields`).
  - `export.json`의 `name`은 「<문틀 벌 이름> · <방향>[ 낮게] <상태>」이고 `doorSet`에 `height`를 더합니다.
  - Workbench는 이 칸들을 위 「문틀」 절의 규칙으로 고르고, `quarterBoxPositions`의 벽 왼쪽 위에 그립니다. 기준점은 정렬에만 쓰므로 반올림이 달라도 벽과 어긋나지 않습니다.
- aixel 쪽 그리기 규칙과 검사는 aixel `docs/contracts/w96-box-door.md`(쿼터뷰는 5절)에 있습니다.

### 매끈한 쿼터뷰 바닥

움직임이 없는 쿼터뷰 47장 타일셋은 `tileset.json`에 `display: "smooth"`와 `light`를 함께 넣을 수 있습니다. `light`는 왼쪽 위부터 가로로 읽은 64×32 명암 그림입니다. 길이 2,048인 배열에 −16~16의 정수를 넣습니다. 0은 원래 밝기입니다. 타일 크기와 마름모 영역은 도트와 같습니다.

방에 이 한 벌만 칠하고 높은 단이 없으면 바닥을 합성한 뒤 장식과 옆면을 얹기 전에 명암을 더합니다. 타일 너비가 T, 방의 행 수가 R이면 바닥 그림의 픽셀 (x, y)에서 명암 그림의 (x/T − R/2 + 32, y/T)를 읽습니다. 부분 갱신도 방 전체의 좌표를 씁니다. 양 끝을 잇고 네 점을 양선형으로 보간한 뒤 반올림합니다(정확히 절반이면 큰 정수). 이 값을 불투명도 0보다 큰 픽셀의 RGB에 더해 0~255로 제한하고 알파는 유지합니다. 칸 좌표가 같으면 방이 커져도 밝기가 같습니다.

이때만 `map.json`의 `ground.display`에 `"smooth"`를 적습니다. 게임은 이미 명암을 더한 `map-ground.png`에만 선형 필터를 씁니다. 다른 벌이나 색 블록을 섞거나 높은 단을 두면 방 편집기가 이유를 알리고 기존 방식으로 합성합니다. 연결만 하고 칠하지 않은 지형은 제외합니다.

### 쿼터뷰 바닥 옆면

쿼터뷰 타일셋은 `tileset.json`에 다음 선택 항목을 넣을 수 있습니다.

```json
{ "quarterSides": { "left": 70, "right": 45, "drop": 1 } }
```

- `left`와 `right`는 화면 왼쪽 앞면과 오른쪽 앞면의 밝기(0~100% 정수), `drop`은 윗면 무늬를 그대로 내리는 덮개 길이(0~64px 정수)입니다. 세 값은 함께 씁니다. 선택 항목 `color`를 생략하면 윗면의 무늬를 따릅니다. 예를 들어 `"color": "#886643"`을 더하면 덮개 아래 두 면의 바탕색을 같은 색으로 지정합니다. 색은 `#`과 소문자 16진수 여섯 자리입니다.
- 두께 `T`는 게임 프로필의 `floorThickness`입니다. AI는 윗면만 그립니다. 폭 `t = tileSize`, 높이 `t/2`, 기준점, 마스크, 변형과 움직임 시트의 칸 크기를 모두 유지합니다. 별도 옆면 PNG는 없습니다.
- 움직이는 타일셋에 옆면 설정이 있으면 노출될 수 있는 앞 가장자리의 위치와 RGBA를 모든 컷에서 같게 그립니다. 어떤 컷에서든 옆면의 색을 제공하거나 윤곽을 결정하는 픽셀은 투명도까지 첫 컷과 같아야 합니다. 위·아래 재질, 변형, 16장이나 47장 마스크에도 같은 조건을 적용합니다. 움직임은 이 가장자리 안쪽에 그립니다.
- 지형마다 방의 타일셋 연결 목록을 앞에서부터 보며 위·아래 재질 중 해당 지형이 처음 나오는 타일셋의 `quarterSides`를 씁니다. 첫 연결에 이 항목이 없거나 지형에 재질을 직접 붙였으면 그 지형은 기존 방식으로 그립니다. 쿼터뷰 이외의 시점, `T`가 0이거나 없는 게임, 옆면을 적용할 지형이 실제 칸에 하나도 없는 방은 그림 크기와 바이트를 그대로 유지합니다.

#### 평지의 픽셀 계산

1. `C`열 `R`행의 방에서 16장 모서리 합성, 47장 덧그리기, 변형 선택과 숨긴 지형 지우기까지 마친 **첫 컷 윗면**을 씁니다. 그림자·조명·벽·캐릭터를 그리기 전입니다. 움직이는 윗면도 옆면은 첫 컷으로 고정합니다. 원본 폭은 `ceil((C+R)×t/2)`, 높이는 `ceil((C+R)×t/4)`입니다. 아래쪽에만 `T`행을 더하고 새 픽셀은 RGBA `(0,0,0,0)`으로 채웁니다.
2. 좌상단을 `(0,0)`으로 하고 오른쪽으로 x, 아래로 y가 늘어납니다. 원본의 맨 아래 행부터 위로, 각 행에서는 왼쪽부터 오른쪽으로 훑습니다. 원본 픽셀 `(x,y)`의 알파가 0보다 크고 `(x,y+1)`의 알파가 0인 곳만 후보입니다. 새로 칠한 픽셀을 다시 원본으로 쓰지 않습니다.
3. 화면의 한 점 `(p,q)`가 속하는 칸은 `u = floor(p/t − R/2 + q/(t/2))`, `v = floor(q/(t/2) − p/t + R/2)`입니다. `0 ≤ u < C`, `0 ≤ v < R`을 벗어나면 방 밖입니다. 원본 칸은 `(x+0.5,y+0.5)`로 구합니다. 방 밖이면 반 픽셀 반올림을 고려해 `(x+0.5,y)`로 한 번 더 구합니다. 여전히 방 밖이거나 `terrain[v][u]`에 옆면 설정이 없거나 높은 칸·계단이면 건너뜁니다.
4. 바로 아래 점 `(x+0.5,y+1.5)`의 칸도 같은 식으로 구합니다. 이 점이 방 안이고 원본 칸과 아래 칸이 모두 보이는 지형이면 건너뜁니다. 이렇게 하면 이어진 땅의 투명 무늬를 보존합니다. `draw: false`가 숨긴 지형입니다. 모서리 그림이 숨긴 칸까지 걸친 경우에는 그 칸에 남은 윗면 픽셀도 경계로 씁니다.
5. `x < (u−v+R)×t/2`이면 왼쪽 앞면, 나머지는 오른쪽 앞면입니다. 한 열에서 깊이 `d`를 1부터 `T`까지 늘려 `(x,y+d)`에 칠합니다. 알파가 0보다 큰 픽셀을 만나면 그 열의 이 경계는 거기서 끝냅니다. 그 픽셀과 그 아래를 덮지 않습니다.
6. 모든 깊이에서 알파는 원본 `(x,y)`와 같습니다. `d ≤ drop`이면 원본 RGB를 그대로 복사합니다. 그 아래에서는 `color`가 있으면 그 RGB, 없으면 같은 열의 원본 RGB를 씁니다. 각 8비트 채널 `c`에 면의 밝기 `b`를 적용한 결과는 `floor((c×b+50)/100)`입니다. 0.5는 올립니다. 알파를 곱하거나 색 공간을 바꾸거나 앞 행의 결과에 다시 밝기를 곱하지 않습니다.

#### 높이 차와 벽

- 높이 `H = 단수 × heightStep`인 칸은 윗면을 `H`픽셀 올리고 원래 자리를 지웁니다. 왼쪽 앞면은 `(u,v+1)`, 오른쪽 앞면은 `(u+1,v)`을 봅니다. 이웃이 방 밖이거나 숨긴 지형이면 `T`만큼, 보이는 이웃의 높이가 `L`이면 `min(T,max(0,H−L))`만큼 내립니다. 이웃이 이쪽으로 오르는 계단이면 `L`에 한 단을 더합니다. 윗면 테두리는 기존 방식으로 그립니다.
- 높이 0에서 격자 꼭짓점 `(a,b)`의 화면 좌표는 `((a−b+R)×t/2,(a+b)×t/4)`입니다. 왼쪽은 `(u,v+1)`에서 `(u+1,v+1)`까지, 오른쪽은 `(u+1,v)`에서 `(u+1,v+1)`까지의 선분입니다. 픽셀 중심 `x+0.5`에서 이 선분의 y값을 선형 보간해 `e = ceil(y값−0.5)−1`로 둡니다. 원본 윗면의 `(x,e)`를 사용해 `(x,e−H+d)`에 평지 6번과 같은 색을 칠합니다. 덮개 길이는 맨 위에서부터 한 번만 셉니다.
- 계단 칸이 보이는 지형이고 옆면 설정이 있으면 디딤판마다 앞면과 드러난 옆면의 색을 땁니다. 각 면의 윗변에 위 식을 적용하고, `H`에는 해당 디딤판의 높이를 씁니다. 북향 계단은 앞면에 `left`, 옆면에 `right`를 쓰고 서향 계단은 반대로 씁니다. `drop`은 디딤판마다 그 윗변에서부터 셉니다. 숨긴 지형 위의 계단이나 옆면 설정이 없는 계단은 기존 낮은 벽 조각을 씁니다. 면의 범위와 그리는 순서는 그대로입니다.
- 옆면을 `heightStep`의 배수에서 나눕니다. 각 조각의 아래 높이가 `B`이면 `k = max(0,floor(B/heightStep))`로 두고 윗면은 `k = ceil(H/heightStep)−1`을 씁니다. 정렬 y값은 `(u+v+1)×t/4 + k×heightStep/2`입니다. 캐릭터와 벽의 기준점은 옮기지 않습니다.
- 벽은 해당 앞쪽 이웃이 방 밖이거나 숨긴 지형일 때만 그쪽 절반의 밑단을 늘립니다. 원래 벽 조각 높이를 `h`, 조각 안의 열을 `x`라고 하면 `x < t/2`가 왼쪽입니다. 각 열의 마지막 불투명 또는 반투명 픽셀을 그 다음 행부터 `ceil(h−abs(x+0.5−t/2)/2−0.5)+T` **미만**까지 그대로 복사합니다. 열 전체가 투명하면 비워 둡니다.

#### 공통 시험 그림

[고정 입력과 기대 그림](../../../app/tests/fixtures/quarter-sides/)은 3×3칸 중 가운데만 비운 시험용 격자입니다. `input.json`과 `tile.png`(8×4)를 씁니다. 47장 방식의 위 재질은 모든 마스크에 이 그림을 쓰고 아래 재질은 전부 투명합니다. 합성 결과가 `top.png`(24×12), 두께 3px를 적용한 결과가 `expected.png`(24×15)입니다. PNG를 풀어 좌상단부터 모든 RGBA8 바이트를 비교합니다.

`(11,11)`과 덮개 `(11,12)`는 모두 `(115,175,50,255)`입니다. `(11,13)`은 70%를 적용한 `(81,123,35,255)`, `(12,13)`은 45%를 적용한 `(61,79,20,255)`입니다. 가운데 `(11,7)`은 투명합니다.

같은 폴더의 `composition.json`은 두께 2px와 6px의 합성 기대 그림을 RGBA8 팔레트와 행으로 기록합니다. 24×30 화면의 맵 좌표는 `(0,−12)`에서 시작합니다. 편집기와 Godot의 합성 결과를 이 그림과 비교해 높은 윗면의 그림자, 옆면 아래의 빈 공간, 발 깊이가 y=10으로 같은 벽과 캐릭터의 투명 픽셀을 확인합니다.

## 캐릭터와 이후 종류의 파일

재질, 타일셋, 벽 세트의 묶음은 위 절을 따릅니다. 아래 행은 같은 파일을 설치하는 현재 게임 쪽 계약입니다.

| 종류 | 묶음에 넣을 파일 | Workbench 계약 |
|---|---|---|
| 캐릭터 기준 그림 (M0) | `기준그림.png`, `asset.json`의 한 프레임 동작 | 기존 등록도 `기준그림.png`를 설치합니다. 목록은 이 이름을 기준 그림으로 표시하고 크기와 개수를 동작 메타데이터에서 읽습니다. `app/src/main/assets/registrationOutput.ts:281`, `app/src/main/assets/scan.ts:424`, `app/src/main/assets/layout.ts:114` |
| 캐릭터 방향과 동작 | `기준그림-<방향>.png`, `<동작>.png`, `keyPoses.file`의 참조 PNG. `asset.json`의 `directions`와 동작별 `durations`, `loop`, `keyPoses`, `of`, `dir`, `hand`, `directionGroundY`, `strides`, `grounded`는 해당하는 경우 기록 | 동작 PNG는 한 줄의 가로 시트입니다. 프레임 시간은 정수 밀리초이며 `keyPoses`는 1부터 셉니다. `app/src/main/assets/registrationOutput.ts:269`, `app/src/main/assets/layout.ts:114`, `docs/asset-layout.md:27` |
| 재질과 타일셋 | `tiles.png`와 `material.json` 또는 `tileset.json`. 타일셋에 `lower.png`와 선택 파일 `variants.png`, 움직이는 타일셋의 `motion/*` | `app/src/main/assets/registrationOutput.ts:305` |
| 벽 세트 | 쿼터뷰 판 1은 `walls.png`, `walls-low.png`, `wall.json`. 위에서 봄 「앞면만」(W93), 「상자 안」(W95), 쿼터뷰 상자 벽(W96)은 `walls.png`, `wall.json`. 옛 상자 벽 묶음의 `shade.png`는 가져올 때 보존 | `app/src/main/assets/registrationOutput.ts:18`, `app/src/main/assets/registrationOutput.ts:313`. 위에서 봄은 [위에서 본 벽 세트](#위에서-본-벽-세트-w93) |

캐릭터 동작에 무기 부위가 있으면 `asset.json`의 동작별 `partRig.weapon`이 부위 ID와 끝 ID를 가리킵니다. 끝 좌표는 각 컷의 `parts[].tips`에 넣습니다.

```json
{
  "version": 1,
  "weapon": { "partId": "sword", "tipId": "weapon" },
  "frames": [
    { "parts": [{ "id": "sword", "name": "검", "box": { "x": 2, "y": 4, "width": 8, "height": 16 }, "tips": { "weapon": [4, 5] } }] }
  ]
}
```

좌표는 각 동작 컷의 왼쪽 위를 원점으로 하는 정수 픽셀이며, 무기 끝이 컷 밖이면 그 컷의 끝만 생략합니다. `partId`는 `frames[].parts[]`의 ID여야 합니다. Workbench는 동작 시트와 `partRig`를 함께 설치하고 시트 해시를 기록합니다. 가져올 때 해시가 맞지 않는 리그는 저장하지 않고, 캐릭터를 읽을 때는 화면에 표시하지 않습니다. Godot은 저장된 리그를 신뢰하고 스프라이트의 컷 수와 크기를 확인합니다. 가져오기 밖에서 PNG를 같은 크기로 직접 바꾸면 Godot이 예전 리그를 사용할 수 있습니다.

Workbench는 `displayName`, `role`, `gameScale`, 타격 영역, 반응, 스킬·소리 연결을 관리합니다. aixel에서 가져온 에셋은 목록에 `export.json.rig`의 리그 정보를 표시합니다. 기존 등록은 `06-parts/rig.json`에서 같은 값을 읽습니다. (`app/src/main/assets/scan.ts:375`)

## Workbench에서 가져오기

저장소 루트에서 앱을 빌드한 뒤 묶음 폴더와 Godot 게임 폴더를 지정합니다.

```sh
npm --prefix app run build
node app/out/main/aixel-import.js "<묶음 폴더>" "<게임 폴더>"
```

캐릭터, 아이템, 소품은 게임의 등록 폴더에 `aixel_<ID>`를 만듭니다. 기본 등록 폴더는 `assets/characters/`입니다. 아이템과 소품의 PNG 이름을 등록 폴더 이름에 맞추고, 아이템의 자세 시트, 아이템의 움직임 시트와 소품의 성공 연출 시트(`<등록 폴더 이름>.animation.png`)의 이름, `poseSet.sheet`와 `animation.sheet`도 함께 바꿉니다. 이펙트는 `assets/effects/aixel-<ID>/`에 설치하고, 프레임 묶음은 처음 설치할 때 시트를 `version: 2` 이펙트의 `aixel` 층에 넣습니다. 값 묶음은 값 문서를 설치합니다. 두 종류 모두 가져올 때 Godot용 시트를 굽습니다. `<ID>`는 UUID를 32진수(`0–9`, `a–v`)로 바꾼 26자리 값입니다. 원래 UUID는 등록 기록에 둡니다.

등록 폴더의 `.workbench-registration`은 `source: { type: "asset-tool", libraryId, assetId, exportVersion }`, 설치 파일의 해시, `motions`, `rig`, `profile`을 기록합니다. 게임 안의 `.workbench/aixel-imports/<assetId>/registered-v2.json`은 설치 경로와 출처를 보관합니다.

명령 결과는 `status`와 게임 기준 상대 경로 `dir`을 담은 JSON입니다. 첫 설치는 `installed`를 반환합니다. 출처와 판, 묶음 내용이 같으면 등록 파일을 그대로 두고 `already-installed`를 반환합니다. 더 높은 판은 지난 설치와 현재 게임, 새 묶음을 견줘 합칩니다. 설치에 성공하면 `updated`와 `from`, `to` 판 번호를 반환합니다. 사용자가 고를 항목이 있으면 목록을 표준 오류로 출력하고 쓰기 전에 멈춥니다. 가져오기 화면에서 그 항목을 고를 수 있습니다. 더 낮은 판이나 같은 판의 다른 내용을 넣으면 오류를 반환합니다.

`art/make/<이름>/aixel-managed.json`으로 이전 이력이 확인되면 그 파일에 기록된 기존 등록 폴더를 이어받습니다. 첫 가져오기는 잠금 파일의 이전 판 번호와 파일 해시를 기준으로 삼습니다.

## 게임 프로필

Workbench의 게임 프로필 파일은 라이브러리의 `profiles/<gameId>.json`에 둡니다. 프로필을 쓰는 기능은 M3 범위입니다. `version`은 같은 게임 프로필의 내용이 바뀔 때 증가하고, `schemaVersion`은 파일 형식을 가리킵니다. 참고 PNG의 경로는 프로필 파일이 있는 폴더를 기준으로 합니다.

```json
{
  "schemaVersion": 1,
  "gameId": "sprite-lab",
  "name": "스프라이트 연구소",
  "folderName": "sprite-lab",
  "version": 1,
  "view": "side",
  "camera": "side",
  "tileSize": { "width": 16, "height": 16 },
  "palette": ["#101018", "#ece8d0"],
  "paletteRef": { "paletteId": "pixel-knights", "version": 3 },
  "style": "윤곽선이 있는 픽셀 그림",
  "referenceHeight": 48,
  "characters": [{ "name": "기사", "file": "sprite-lab/knight.png" }],
  "items": [{ "name": "검", "file": "sprite-lab/sword.png", "grip": { "x": 4, "y": 12 } }]
}
```

`floorThickness`는 쿼터뷰 바닥의 공통 두께입니다. 단위는 화면 확대 전 픽셀이고 0~64의 정수입니다. Workbench는 `camera`가 `"quarter"`이고 두께가 1 이상일 때만 이 값을 씁니다. 필드가 없으면 0으로 읽습니다. 타일셋과 벽의 시험 맵도 [옆면 규칙](#쿼터뷰-바닥-옆면)에 같은 값을 씁니다.

`name`은 Workbench에 보이는 게임 이름이고 `folderName`은 게임 폴더 이름입니다. 둘 다 선택 항목이며 aixel은 `name`, `folderName`, 「이름 없는 게임 · ID 앞 6자」 순으로 표시합니다. 이름만 바뀌면 같은 `version`으로 파일을 다시 씁니다. `view`는 `"side"` 또는 `"top"`입니다. `camera`에는 세부 시점인 `"side"`, `"top-down"`, `"quarter"` 중 하나를 씁니다. 옛 프로필에는 `camera`가 없을 수 있습니다. `tileSize`는 게임 타일 격자의 가로·세로 픽셀 수입니다. `tileSize`, `palette`, `style`은 게임에서 정한 값이 없으면 `null`로 기록합니다.

팔레트의 주인은 aixel입니다. 게임 설정에서 aixel 라이브러리 팔레트를 고르면 Workbench가 그 판을 게임 폴더의 `palettes/aixel/<paletteId>.gpl`에 복사하고, `palette`에 그 색을, `paletteRef`에 팔레트 ID와 판을 씁니다. aixel은 `paletteRef`가 있으면 새 에셋 창에서 그 팔레트를 기본으로 고릅니다. 게임 팔레트가 aixel 팔레트의 사본이 아니면 `paletteRef`를 쓰지 않습니다. 선택 항목이라 `schemaVersion`은 1 그대로입니다. aixel에서 그 팔레트의 판이 오르면 Workbench는 알리기만 하고, 사람이 「게임 팔레트 갱신」을 눌러야 사본과 `paletteRef`가 바뀝니다.

`referenceHeight`는 game-workbench 게임 설정이 「사람 기준 키」로 보여 주는 값과 같습니다. 게임에서 키 비율을 정하면 타일 크기와 키 비율을 곱해 짝수로 반올림하고, 정하지 않았으면 64픽셀입니다. 방 편집기의 기준 키 안내도 같은 값을 씁니다.

`screenHeight`는 `project.godot`의 `window/size/viewport_height`이고, 단위는 화면 확대 전 픽셀입니다. 게임이 값을 정하지 않았으면 쓰지 않습니다. aixel은 새 캐릭터에서 역할에 맞는 키를 제안하고 게임 화면 틀을 그릴 때만 이 값을 씁니다. 에셋에 복사하는 프로필에는 넣지 않습니다. 이 값만 바뀌면 같은 `version`으로 파일을 다시 씁니다.

aixel의 자동 캐릭터 캔버스는 기준 키에 2픽셀을 더한 값을 8의 배수로 올린 정사각형입니다. 최소 64×64이며, 그림이 넓으면 02에서 가로를 늘릴 수 있습니다. 기준 키가 없으면 aixel의 기본 키를 씁니다.

참고 그림이 없으면 빈 배열을 씁니다. `grip`은 PNG 왼쪽 위를 원점으로 하는 픽셀 좌표입니다. aixel은 제작에 쓴 프로필과 참고 PNG를 에셋 작업 폴더에 복사해 둡니다. 저장한 프로필과 현재 프로필의 `view`, `tileSize`, `palette`, `style`, `referenceHeight` 중 하나라도 다르면 경고합니다. 두 프로필에 `camera`가 있을 때는 세부 시점도 비교합니다. 참고 그림 목록만 바뀌면 경고 없이 현재 작업을 이어갑니다. 제작 때 저장한 프로필을 읽을 수 없는 에셋은 판 번호를 비교합니다.

## 캐릭터와 소품을 여러 게임에 보내기

받는 게임을 지정한 캐릭터는 같은 라이브러리의 `exports-by-game/<gameId>/<assetId>/`에 공개합니다. 폴더 이름은 각각 `targetProfile.gameId`, `assetId`와 일치해야 합니다. 게임마다 최신 묶음을 하나씩 두며 기존 `exports/<assetId>/`를 옮기지 않습니다. 받는 곳을 고르지 않으면 기존 경로를 쓰되 제작 게임에 이미 별도 묶음이 있으면 그 경로를 이어 씁니다.

소품은 제작에 쓴 게임으로 보낼 때 언제나 기존 `exports/<assetId>/`를 쓰고, 다른 게임으로 보낼 때만 `exports-by-game/<gameId>/<assetId>/`에 `targetProfile`을 적어 따로 공개합니다. 소품 묶음에는 `targetCamera`, `sourceCamera`, `creationHeight`를 쓰지 않습니다. 게임 없이 만든 소품은 모든 게임이 받으므로 기존 경로만 씁니다. 「문틀 벌」은 게임별로 나누지 않습니다.

게임별 소품 묶음을 모르는 옛 Workbench는 그 폴더를 목록에서 건너뜁니다. 폴더를 직접 지정하면 받는 게임을 확인하라는 말과 함께 설치를 막습니다. 이미 설치한 소품은 바뀌지 않습니다.

`exportVersion`은 모든 대상과 기존 경로를 통틀어 한 에셋에서 계속 증가합니다. A에 7번, B에 8번을 보냈다면 다음 A는 9번입니다. 중복과 변경은 각 대상의 마지막 묶음과 비교합니다. aixel은 대상별로 보낸 번호와 확정한 단계 판을 기록하고, 공개 뒤 중단되면 해당 경로의 번호를 대조해 복구합니다.

제작 기준 키가 있으면 받는 게임의 사람 기준 키를 제작 기준 키로 나눈 표시 배율을 제안합니다. 이때 타일 크기가 달라도 캐릭터를 보낼 수 있습니다. 정수배가 아니면 픽셀이 고르지 않을 수 있다고 알립니다. 캐릭터와 받는 게임의 시점이 다르면 차이를 알리고 보낼 수 있습니다. 옛 탑뷰 기록만 남아 쿼터뷰와 구분할 수 없으면 보내기를 멈춥니다. 도트 캐릭터는 마무리를 적용한 기준 그림·방향·동작에서 사용한 색이 받는 게임의 지정 팔레트 밖이면 차이와 필요한 작업을 안내하고 보내기를 멈춥니다. 매끄러운 캐릭터(`asset.json`에 `"display": "smooth"`)는 게임 제작 설정을 확인하고 게임 팔레트와의 색 비교만 건너뜁니다. 픽셀과 부위 좌표는 변환하지 않습니다. 타일과 벽의 격자 규칙은 그대로입니다.

## 대화 초상화

캐릭터의 `asset.json`에 `portrait`를 넣을 수 있습니다. `face`는 모든 컷에서 얼굴을 담는 [왼쪽, 위, 너비, 높이]입니다. `bottom`은 불투명한 마지막 행 번호이고 `facing`은 left, right, front 중 하나입니다. 좌표와 각 동작의 멈춤 컷 번호 `hold`는 0부터 셉니다.
