P1 0건, P2 2건, P3 1건

## P2 · 고해상도 시트가 에셋 목록에서 지나치게 작게 보인다

256×256 프레임에 `smooth`, `resolution: 8`, 배율 1을 지정하면 게임 표시 폭은 32px이다. 목록의 50px 영역에 그대로 들어가지만, 썸네일은 원본 폭을 기준으로 `50/256`배 축소한 뒤 그리기 함수에서 해상도 8로 한 번 더 나눈다. 그 결과 같은 표시 크기의 32×32 픽셀 시트는 32px, 매끄러운 시트는 6.25px로 그려진다. 썸네일의 맞춤 배율을 계산할 때 프레임의 가로·세로를 먼저 `resolution`으로 나누면 된다. [EffectThumb.tsx:39](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/assets/play/EffectThumb.tsx:39) · [playDraw.ts:101](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/src/renderer/gym/playDraw.ts:101)

## P2 · Godot의 픽셀 필터만 선형으로 바꿔도 표 시험이 통과한다

Godot의 픽셀 분기에서 `TEXTURE_FILTER_NEAREST`를 `TEXTURE_FILTER_LINEAR`로 바꾸면 기존 픽셀 그림이 흐려질 수 있다. 표 시험은 `LINEAR_WITH_MIPMAPS` 이외의 모든 값을 `"nearest"`로 기록하므로 이 변경을 잡지 못한다. 또 시험용 텍스처는 밉맵 없이 만들고 `display_texture()`를 거치지 않아, 밉맵 생성을 빼도 결과가 같다. 표에서는 두 필터의 실제 열거값을 각각 비교하고, 밉맵 없는 원본을 `display_texture()`에 넣어 매끄러운 층에 밉맵이 생기는지도 검사해야 한다. [display-table.gd:25](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/fixtures/display-table.gd:25) · [display-table.gd:31](/Users/iyeonghyeon/agent-lab/game-workbench-rev/app/tests/fixtures/display-table.gd:31) · [baked_effects.gd:169](/Users/iyeonghyeon/agent-lab/game-workbench-rev/godot/addons/workbench_play/baked_effects.gd:169)

## P3 · README가 매끄러운 층을 현재 게임에서 재생할 수 있다고 안내한다

README대로 시트에 `smooth`를 지정하고 다시 구워도 N1의 굽기 기록에는 층의 표시 방식과 해상도가 없다. 애드온은 그 기록을 읽으므로 게임에서는 픽셀·해상도 1로 재생한다. 사용자가 같은 설정으로 앱과 게임에서 다른 결과를 보는 이유를 알 수 있도록, N1에서는 앱 미리보기에 적용되고 Godot용 굽기와 재생은 N2에서 지원한다고 적는 편이 정확하다. [README.md:36](/Users/iyeonghyeon/agent-lab/game-workbench-rev/godot/addons/workbench_play/README.md:36) · [baked_effects.gd:45](/Users/iyeonghyeon/agent-lab/game-workbench-rev/godot/addons/workbench_play/baked_effects.gd:45)

## 확인한 동작

- **직접 통과 20건.** TypeScript 검사 2건, `display`·`resolution` 유효성 검사 14건, 기존 파일 재저장 2건, 굽기 비교 2건이다. 먹물 서고 `sparks-1`과 불씨 광부 `sheet-1`은 픽셀·해상도 1로 다시 저장해도 쓰기가 발생하지 않아 원본 바이트가 유지됐다. 두 이펙트 모두 기준 커밋과 N1의 `sourceHash`와 구운 PNG의 SHA-256이 각각 일치했다.
- **직접 실패 1건.** 256×256 시트에 해상도 8을 적용해 썸네일 폭을 계산하면 기대한 32px 대신 6.25px가 나온다.
- **직접 실행을 건너뛴 검증 3건.** 읽기 전용 조건에 따라 임시 파일을 만드는 Godot 표 시험 1건과 게임 캡처 2묶음은 재실행하지 않았다. 구현 기록에서 표 432행 통과를 확인했고, 앱의 폭 계산에만 0.25를 더한 실행은 오차 0.25로 실패한 로그를 확인했다. 창 모드 캡처는 먹물 서고 23장과 불씨 광부 21장이 각각 기준과 바이트 단위로 일치했다고 기록돼 있다. [앱 검증 기록](/Users/iyeonghyeon/agent-lab/game-workbench-rev/docs/design/app-update/notes/W10-N1-app.md) · [애드온 검증 기록](/Users/iyeonghyeon/agent-lab/game-workbench-rev/docs/design/app-update/notes/W10-N1-addon.md)