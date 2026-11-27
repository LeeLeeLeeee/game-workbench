P1 1건, P2 4건, P3 1건

### P1. 재등록이 예전 등록 파일과 게임에서 손수정한 내용을 지웁니다

**재현** `f98c355`에서 `06-parts/checks.json`을 포함해 등록한 뒤, 게임 쪽 `checks.json`에만 메모를 추가하고 제작 쪽 `layers/head.png`를 바꿉니다. 다시 등록하면 기준 커밋은 손수정 충돌을 알리고 메모를 보존합니다. `3b2d0fc`는 충돌을 검사할 때 `registered.json`의 `checks.json` 해시를 건너뜁니다. 이어서 그 파일이 빠진 새 폴더로 기존 폴더 전체를 교체하고 성공을 반환합니다. 현재 단위 테스트도 교체 후 기존 파일이 사라져야 통과합니다. [transfer.ts:133](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:133) · [transfer.ts:146](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:146) · [asset-transfer.test.ts:134](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/tests/unit/asset-transfer.test.ts:134)

예제 게임의 기존 등록본 16개를 메모리에 복제해 제작본 수정 없이 재등록했을 때도 차이가 났습니다. 최종 커밋은 기준 커밋이 보존한 파일을 `ink-archive`에서 12개, `ember-miner`에서 13개 더 지웠습니다. 여기에는 `archive_tiles/05-tileset/_stale-0054/tiles.png`도 있었습니다.

**고칠 방향** 새로 복사할 제작 기록은 거르되, 단계 폴더를 교체할 때는 게임에 이미 있던 제외 파일을 현재 내용 그대로 보존하세요. 위 테스트도 게임 쪽 손수정이 재등록 후 남는지 검사해야 합니다. [범위 축소의 보존 조건](/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/brief-1b.md:5)

### P2. `patches`라는 부위를 만든 캐릭터는 리그 동작을 만들 수 없습니다

**재현** `patches`는 허용된 뼈 이름입니다. 이 부위를 만들면 제작기가 `06-parts/parts/patches.json`을 쓰고 `rig.json`이 이를 참조합니다. 최종 커밋에서는 캐릭터 등록과 새 동작 요청이 모두 성공하지만 부위 파일은 빠집니다. `rigbuild`가 요청의 리그를 읽을 때 `patches` 부위를 찾지 못해 중단됩니다. 제작 쪽에서 이 부위만 고쳐도 재반영 알림이 뜨지 않습니다. 기준 커밋에서는 리그를 읽었고 알림도 떴습니다. [segment.py:285](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/tools/make/split_pkg/segment.py:285) · [transfer.ts:48](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:48) · [animation.ts:168](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/animation.ts:168) · [rig2d.py:65](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/tools/make/rig2d.py:65)

**고칠 방향** `checks.json`, `patches.json`, `harmonize.json`은 제작기가 기록을 쓰는 위치에서만 거르세요. `rig.json`이 참조하는 `parts/*.json`은 등록 복사와 해시 비교에 모두 포함해야 합니다.

### P2. 등록에 성공해도 `asset.json`이 가리키는 핵심 자세 PNG가 빠집니다

**재현** `walk.png`와 `references/_stale-walk.png`를 완료 출력에 넣고 `motions.walk.keyPoses.file`이 두 번째 파일을 가리키게 합니다. 등록 에셋 규약이 허용하는 PNG 상대 경로입니다. 기준 커밋에서는 등록 화면이 핵심 자세를 읽습니다. 최종 커밋에서는 `_stale-walk.png` 파일만 걸러지고 `asset.json`의 참조는 남아, 화면에서 해당 자세를 볼 수 없습니다. [asset-layout.md:37](/Users/iyeonghyeon/agent-lab/game-workbench/docs/asset-layout.md:37) · [transfer.ts:210](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:210) · [scan.ts:186](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/scan.ts:186)

**고칠 방향** `_stale-*`는 지난 작업을 담는 디렉터리에 적용하고, 등록 성공을 반환하기 전에 `keyPoses.file`이 가리키는 PNG가 등록본에 있는지 확인하세요.

### P2. 등록 폴더를 옮기면 자기 에셋을 동명 충돌로 거부합니다

**재현** 정상 완성 PNG와 `06-parts/_stale-copy/recompose.png`를 완료 출력에 함께 넣어 등록합니다. 등록 폴더를 옮기고 앱 설정도 새 위치로 바꾸면 `registered.json`에는 옛 경로가 남습니다. 이때 앱은 제작본의 완료 PNG **전부**를 새 게임 폴더에서 찾아 같은 에셋인지 판정합니다. 최종 커밋은 최초 등록 때 제외한 PNG까지 요구하므로 할 일에 “같은 이름의 에셋이 이미 게임에 들어 있습니다”가 뜨고 재등록도 거부됩니다. 기준 커밋에서는 같은 순서로 재등록에 성공했습니다. [transfer.ts:175](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:175) · [transfer.ts:210](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:210) · [agentTarget.ts:74](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/maker/agentTarget.ts:74)

**고칠 방향** 최초 등록과 기존 에셋 판정이 같은 복사 대상 목록을 쓰게 하세요. 비교 대상 PNG가 하나 이상 있고 그 파일이 모두 일치할 때만 같은 에셋으로 판정하면 됩니다.

### P2. 첫 감시 목록을 읽는 도중 교체된 PNG는 변경 알림을 놓칩니다

**재현** 감시기가 캐릭터 폴더의 파일명을 읽은 직후, `walk.png`의 파일 정보를 읽기 전에 같은 이름의 새 PNG로 교체합니다. 이 시점에는 Chokidar가 아직 시작되지 않았습니다. 기준 커밋은 부모 폴더의 수정 시각이 바뀐 것을 감지해 `assets` 알림을 한 번 보냈습니다. 최종 커밋은 새 PNG를 최초 상태로 기록해 `ready` 때와 1초 뒤 검사에서 모두 알림을 보내지 않았습니다. `.import`가 동시에 생겨도 결과는 같았습니다. 첫 목록을 읽은 뒤 빈 `references/`를 같은 이름의 새 폴더로 교체한 경우에도 최종 커밋은 감시를 다시 걸지 않았습니다. [watch.ts:99](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/watch.ts:99) · [watch.ts:118](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/watch.ts:118) · [watch.ts:153](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/watch.ts:153)

**고칠 방향** 감시 준비와 최초 목록 읽기 사이에 변경이 빠질 틈을 없애세요. 감시 이벤트를 먼저 모으고 준비 완료 시점의 파일 목록을 화면과 맞추는 방법이 있습니다. 같은 경로의 폴더 교체는 장치 번호와 inode로 구별할 수 있습니다.

### P3. `.import`로 끝나는 등록 폴더 전체가 감시에서 빠집니다

**재현** 등록 폴더를 `assets/portraits.import`로 설정하고 그 아래 캐릭터의 `walk.png`를 교체합니다. 유효한 폴더 설정이지만 최종 커밋은 경로의 접미사만 보고 폴더 전체를 건너뜁니다. 기준 커밋은 PNG 변경을 알렸습니다. [workbench.ts:44](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/workbench.ts:44) · [watch.ts:109](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/watch.ts:109) · [watch.ts:149](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/watch.ts:149)

**고칠 방향** `.import` 제외는 일반 파일에만 적용하고 같은 접미사의 디렉터리는 계속 탐색하세요.

### 기존 문제

- `.import`는 두 커밋 모두 등록 해시 비교에 포함합니다. 예제의 `archive_floor`, `archive_hero`, `mine_rock`은 저장된 등록 해시와 현재 게임 파일을 비교했을 때 각각 `.import` 하나만 달랐고, 두 버전 모두 손수정 충돌로 재등록을 거부했습니다. 제작 쪽에만 `.import`가 추가되면 두 버전 모두 재반영 알림을 띄웁니다. [transfer.ts:70](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:70) · [transfer.ts:141](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:141)
- 단계 폴더 교체 때 등록 기록에 없던 게임 전용 파일이나 교체 직전 열어 둔 Aseprite의 늦은 저장이 사라지는 문제, 정적 에셋의 루트 완성본이 재등록으로 갱신되지 않는 문제도 기준 커밋에 있습니다. [T2.md 후속](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/docs/design/app-update/notes/T2.md:92)

### 확인한 동작

- 일반적인 제작 기록은 신규 등록에서 빠집니다. 예전 등록본에서 제작 쪽 `checks.json`만 바꾸면 최종 커밋은 재반영 알림을 띄우지 않았고, 다른 차이가 없어 단계 폴더를 교체할 필요가 없을 때는 게임 쪽 파일도 보존했습니다. [transfer.ts:108](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:108) · [transfer.ts:135](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/transfer.ts:135)
- 두 예제 게임과 Godot 애드온에서 열거한 제작 기록을 직접 읽는 경로는 찾지 못했습니다. 앱의 효과 편집기는 등록본의 `asset-effects.json`을 읽고, 정리 화면은 제작 폴더 `art/make`의 `_attempt-N`을 읽습니다. [assetEffects.ts:44](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/assetEffects.ts:44) · [cleanup.ts:82](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/cleanup.ts:82) · [Godot 효과 로더](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/godot/addons/workbench_play/baked_effects.gd:26)
- 첫 파일 목록을 **다 읽은 뒤** `ready` 전에 PNG를 바꾸면 `.import`가 함께 생겨도 `assets` 알림이 왔습니다. `.import`만 생기거나 생겼다 사라지면 알림이 없었습니다. WAV·OGG 복사 성공 응답에는 `godotImportRequired: true`가 있었고, 현재 화면은 성공 시 소리 상세를 엽니다. [watch-initial-scan.test.ts:35](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/tests/unit/watch-initial-scan.test.ts:35) · [sounds.ts:91](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/main/assets/sounds.ts:91) · [AssetsHome.tsx:100](/Users/iyeonghyeon/agent-lab/game-workbench-w1-files/app/src/renderer/assets/home/AssetsHome.tsx:100)
- 리뷰 중 작업 트리가 `016bd94`로 이동해, 비교는 지정한 `f98c355`와 `3b2d0fc`의 Git 객체로 고정했습니다. 줄 번호는 `3b2d0fc` 기준입니다. 파일은 읽기만 했습니다. 등록과 리그 로딩은 메모리 복제본으로 실행했고, 감시는 실제 OS 이벤트 대신 파일 교체·Chokidar `ready`·타이머 순서를 제어해 재현했습니다. Godot 사용 경로는 소스에서 확인했습니다.