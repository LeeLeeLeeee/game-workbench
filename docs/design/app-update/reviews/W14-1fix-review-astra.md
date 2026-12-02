P1 1건, P2 0건, P3 2건

`app/w14-1fix`의 `46b47a67..fe328403`을 리뷰했습니다. 기존 `decisions.json`과 `prop.json`은 앱과 Python에서 읽혔고, 프리셋에 없는 반경 `75.5`도 보존됐습니다. 수정이 가장 시급한 곳은 한글 조합 중에 기존 글자까지 바꾸는 타일셋 재질 입력란입니다.

### P1. 200자 경계에서 한글을 조합하면 기존 글자가 바뀌고 초과 안내도 틀립니다

타일셋 재질의 ‘글로 적기’에 `가` 199개와 `끝`을 넣고, 네 번째 `가` 뒤에서 `ㅎ → 하 → 한`을 조합했습니다. 입력기가 조합 중인 음절의 **앞**에 커서를 두는 경우, 원문의 첫 여섯 글자 `가가가가가가`가 `가한하ㅎ가가`로 바뀌었습니다. 화면에는 `0자 남음 · 넘친 1자는 입력되지 않았습니다.`가 표시됐습니다. 같은 입력을 맨 앞에서 하면 201자가 남고 `-1자 남음`이 표시됐습니다. [TilesetSetup.tsx 18행](/Users/iyeonghyeon/agent-lab/game-workbench-w13-c/app/src/renderer/assets/maker/TilesetSetup.tsx:18)

커서가 조합한 글자의 **뒤**에 있어도 안내가 틀릴 수 있습니다. 199자인 원문의 마지막 `끝` 앞에서 `한글`을 조합하면 `한`은 들어가고 `글`만 빠지는데, 안내는 2자가 빠졌다고 합니다. 조합 중에는 입력값과 커서를 강제로 바꾸지 않고, 조합이 끝날 때 원래 선택 범위를 기준으로 들어갈 글자와 넘친 글자 수를 한 번 계산해야 합니다. [tileset.ts 21행](/Users/iyeonghyeon/agent-lab/game-workbench-w13-c/app/src/shared/maker/tileset.ts:21)

### P3. Python 마무리가 앱 등록에서 거부할 반경을 `prop.json`에 씁니다

`05-prop/placement.json`에 `{"source":{"glow":"app"},"glow":{"color":"white","range":0}}`을 넣고 소품 마무리를 실행하면 Python은 `light.radius`가 `0`인 `prop.json`을 씁니다. `-1`, `false`, `null`도 그대로 전달됐습니다. 앱은 같은 `placement.json`을 등록할 때 거부합니다. 정상적인 앱 입력으로는 만들 수 없는 값이므로 손상되거나 외부에서 수정된 작업 파일에 한정됩니다. Python도 `prop.json`을 쓰기 전에 `valid_light_settings(..., allow_custom_range=True)`로 확인해야 합니다. [prop_geometry.py 51행](/Users/iyeonghyeon/agent-lab/game-workbench-w13-c/tools/make/prop_geometry.py:51) · [prop.py 62행](/Users/iyeonghyeon/agent-lab/game-workbench-w13-c/tools/make/prop.py:62) · [staticRegistration.ts 424행](/Users/iyeonghyeon/agent-lab/game-workbench-w13-c/app/src/main/assets/staticRegistration.ts:424)

### P3. 큰 정수 반경은 앱과 Python이 서로 다른 값으로 읽습니다

JSON에 반경을 `9007199254740993`으로 쓰면 Python은 원래 정수를 보존하지만 앱은 `9007199254740992`로 읽습니다. 이 상태에서 색만 바꿔도 반경이 달라집니다. `1` 뒤에 `0`을 309개 붙인 정수는 Python이 허용하고 앱은 무한대로 읽어 거부합니다. 두 구현에 공통 상한을 두고, 정수 반경은 JavaScript가 정확히 표현할 수 있는 범위에서만 허용하면 됩니다. [prop.ts 49행](/Users/iyeonghyeon/agent-lab/game-workbench-w13-c/app/src/shared/maker/prop.ts:49) · [prop_geometry.py 34행](/Users/iyeonghyeon/agent-lab/game-workbench-w13-c/tools/make/prop_geometry.py:34)

### 확인한 동작

| 직접 실행한 검사 | 통과 | 실패 | 건너뜀 |
|---|---:|---:|---:|
| 실제 재질 입력 컴포넌트에 Chromium 한글 조합 이벤트 입력 | 4 | 3 | 0 |
| 같은 JSON 반경 14개를 앱과 Python에서 판독·검증 | 12 | 2 | 0 |
| Python 마무리의 `prop.json` 기록값 검사. 파일·그림 처리는 대체해 실행 | 2 | 4 | 0 |
| 기준 커밋의 `draft_cave_rock` 구버전 파일을 앱과 Python에서 각각 읽기 | 2 | 0 | 0 |
| 한글·이모지가 포함된 긴 백업 경로를 줄바꿈한 뒤 파일명까지 원문과 대조 | 2 | 0 | 0 |
| 기존 Python 소품 테스트 중 관련 사례 | 19 | 0 | 51개 선택 제외 |
| `npm run typecheck` | 1 | 0 | 0 |

한글 조합은 Chromium 입력 이벤트로 재현했습니다. macOS 한글 입력기를 통한 직접 타이핑, macOS 복구 경고창의 실제 표시, 전체 Vitest·Electron 테스트는 이번 리뷰에서 재실행하지 않았습니다. 작업공간이 읽기 전용이어서 리뷰는 이 답변에만 남겼고 코드는 수정하지 않았습니다.