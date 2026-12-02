P1 2건, P2 3건, P3 2건

`app/w14-1a`의 `038299e0..f250afbf`를 검토했습니다. 작업 공간이 읽기 전용이어서 리뷰 문서는 이 답변으로 전달합니다.

### P1

1. **소품 조명의 범위만 바꿔도 저장된 색이 바뀝니다.** 요청에 조명 설정이 없고 완성된 `prop.json`에 흰색(`#FFFFFF`)과 반경 `75`가 있는 경우를 재현했습니다. 반경 `75`는 프리셋에 없어서 Python은 범위만 `medium`으로 대체하고 흰색은 유지합니다. 마무리 화면은 색과 반경이 모두 프리셋이어야 둘을 복원합니다. 이 화면에서 범위만 `small`로 바꾸면 저장 요청에 `color: 'warm'`까지 들어갑니다. 화면에서도 색과 범위를 각각 복원하고, 범위만 바꾼 뒤 저장된 색을 검사하는 시험이 필요합니다. 현재 단위 시험은 복원 함수를 직접 호출해서 화면의 다른 동작을 놓칩니다. [PropOutput.tsx:54](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/renderer/assets/maker/PropOutput.tsx:54) · [prop.ts:97](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/shared/maker/prop.ts:97)

2. **200자 재질 설명 중간에 입력하면 기존 끝 글자가 지워집니다.** `가` 199개와 `끝`으로 채운 설명 맨 앞에 `새`를 입력하면 마지막 `끝`이 사라집니다. 새 에셋 요청과 타일셋 초안 편집 화면 모두 변경된 문자열 전체에서 앞 200자만 취하고, 초안 편집 화면은 그 결과를 자동 저장합니다. 선택 영역 밖의 기존 글자를 보존하고 새로 입력하거나 붙여넣은 부분에만 남은 글자 수를 적용해야 합니다. 현재 E2E는 입력칸 전체를 교체하므로 중간 삽입으로 생기는 손실을 잡지 못합니다. [tileset.ts:20](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/shared/maker/tileset.ts:20) · [KindSettings.tsx:173](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/renderer/assets/home/KindSettings.tsx:173) · [TilesetSetup.tsx:60](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/renderer/assets/maker/TilesetSetup.tsx:60)

### P2

3. **설정 저장에 실패해도 앱은 새 게임 폴더를 사용합니다.** 정상 게임과 손상된 항목이 섞인 설정에서 원본을 백업 경로로 옮기는 작업에 실패하도록 한 뒤, 게임 폴더를 `/new`로 바꿨습니다. 변경 요청은 오류를 반환했고 디스크 설정과 폴더 감시는 이전 경로를 유지했지만, 이후 `getGame()`은 `/new`를 반환했습니다. 사용자가 실패 안내를 본 뒤에도 다음 에셋 작업은 새 폴더를 대상으로 할 수 있습니다. 경로와 이름은 설정 복사본에서 바꾸고 저장에 성공한 뒤 메모리에 반영해야 합니다. 같은 방식으로 저장 전에 값을 바꾸는 `setLast`와 에이전트 설정도 함께 점검해야 합니다. [config.ts:137](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/config.ts:137) · [config.ts:367](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/config.ts:367)

4. **서로 다른 게임의 ID가 같으면 하나를 목록에서 뺄 때 둘 다 빠집니다.** `/a`, `/b`를 같은 ID로 등록한 설정을 읽히자 복구 경고가 없었습니다. 게임 조회는 `/a`를 반환했고, 목록에서 빼는 요청 한 번에 두 등록 항목이 모두 사라진 설정이 저장됐습니다. 게임 폴더 자체는 보존됩니다. 이번 복구에서 중복 ID도 감지하고, 원본을 백업한 뒤 두 경로를 각각 선택할 수 있도록 ID를 분리해야 합니다. [config.ts:64](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/config.ts:64) · [config.ts:338](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/config.ts:338)

5. **정상 설정에 있던 추가 필드가 탭만 바꿔도 백업 없이 사라집니다.** 유효한 설정에 `"extraSetting":"keep"`을 넣고 탭을 바꾸는 동작을 비교했습니다. `main`은 값을 보존했지만 이 브랜치는 아는 필드만으로 설정을 재구성해 다음 저장에서 추가 필드를 지웠습니다. 손상 판정도 없어 원본 백업이 남지 않습니다. 읽을 때 알 수 없는 필드를 유지하고, 앱이 검증하거나 변경한 필드만 갱신해야 합니다. [config.ts:53](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/config.ts:53) · [config.ts:105](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/config.ts:105)

### P3

6. **방 파일이 없거나 JSON 문법이 깨져도 미리보기는 크기를 고치라고 안내합니다.** `_read()`는 두 경우 모두 빈 사전을 반환하고, `open()`은 곧바로 `size`가 양의 정수 두 개여야 한다는 오류를 냅니다. 파일 읽기·파싱 실패를 먼저 구분하면 사용자가 실제 원인을 찾을 수 있습니다. 새 Godot 시험에는 잘못된 크기 사례만 있어 파일 누락과 문법 오류도 추가할 필요가 있습니다. [map.gd:153](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/godot/addons/workbench_play/map.gd:153) · [map.gd:1764](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/godot/addons/workbench_play/map.gd:1764)

7. **새 방 크기 시험은 `GODOT_BIN`을 지정해도 건너뜁니다.** 기본 macOS 경로가 없는 환경에서는 다른 경로에 Godot이 설치되어 있어도 `skipIf`가 참입니다. 같은 시험 모음의 `combat.test.ts`처럼 `GODOT_BIN`을 먼저 읽으면 해당 환경에서도 회귀를 검출할 수 있습니다. [room-size.test.ts:7](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/tests/godot/room-size.test.ts:7) · [combat.test.ts:10](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/tests/godot/combat.test.ts:10)

### 확인한 동작

| 직접 실행한 검사 | 통과 | 실패 | 건너뜀 |
| --- | ---: | ---: | ---: |
| 관련 Vitest 단위 시험 6개 파일 | 69 | 58 | 0 |
| Python 소품 시험 중 선택한 7건 | 7 | 0 | 0 |
| `writeJsonAtomic` 메모리 파일시스템 재현 | 8 | 0 | 0 |
| `npm run typecheck`, `git diff --check main..HEAD` | 2 | 0 | 0 |

- Vitest 실패 58건은 읽기 전용 환경에서 임시 폴더 생성이 `EPERM`으로 막혔습니다. 해당 시험의 제품 동작은 판정할 수 없습니다. Electron E2E와 Godot 실행도 이번 리뷰에서는 검증하지 못했습니다.
- `writeJsonAtomic` 호출부를 추적했습니다. 이펙트 저장은 사라진 상위 폴더를 다시 만들지 않도록 `false`를 넘기고, 나머지 호출은 기존처럼 상위 폴더를 생성합니다. 실제 저장 함수에 파일 오류를 주입해 같은 폴더에서 파일을 닫은 뒤 `rename`하는 순서, 부분 쓰기 재시도, 쓰기·닫기·교체 실패 시 원본 보존과 임시 파일 정리를 확인했습니다. 임시 이름이 충돌해도 먼저 있던 파일은 보존됐습니다. [jsonStore.ts:8](/Users/iyeonghyeon/agent-lab/game-workbench-w14-a/app/src/main/infra/jsonStore.ts:8)
- 설정 복구에서는 정상 게임 항목과 백업 원문이 보존되는 경우를 확인했습니다. 200자 **계산 자체**도 앱과 Python이 일치했습니다. `😀` 199개와 200개는 허용하고 201개는 거절했습니다.
- 삭제한 `effectSheetPath`와 `CopyCommandButton`은 `main`에서 선언만 있었고 `f250afbf`에는 참조가 없습니다. 애드온 이력 시험의 비교 본문도 별도로 실행해 통과했습니다.