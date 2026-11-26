# 구현 1b 지시: T3, T2

당신은 구현 1b입니다. worktree `/Users/iyeonghyeon/agent-lab/game-workbench-w1-files`, 브랜치 `app/w1-files`. 먼저 `/Users/iyeonghyeon/agent-lab/game-workbench/docs/design/app-update/brief-common.md`를 읽고 따릅니다. 한국어로 기록합니다.

순서: T3 → T2. 둘 다 "게임 폴더에 들어가면 안 되는 파일을 막는" 일입니다. 사용자의 게임 저장소에 남는 파일이 바뀌는 일이라, 기존 등록 파일을 지우거나 옮기는 코드는 넣지 않습니다. 앞으로 새로 쓰는 것만 바꿉니다.

## T3. `.aseprite-bridge` 작업 폴더가 게임 저장소에 커밋되는 문제 (G-093)

- 앱은 게임 폴더 안 `art/make/.aseprite-bridge/`에 Aseprite 작업을 두고, 끝난 작업을 정해진 시간 뒤 지웁니다(`app/src/main/maker/asepriteBridge.ts` 189–215행 근처). 이 폴더가 게임 저장소에 커밋되면, 앱이 지울 때 커밋된 파일이 지워진 것으로 나옵니다.
- 앱이 이 폴더를 만들거나 쓸 때 폴더 안에 `.gitignore`(모든 파일 무시, `.gitignore` 자신은 남김)를 두게 합니다. 폴더 위치는 바꾸지 않습니다. Aseprite 확장이 이 경로를 읽기 때문입니다.
- 확인: 새 브리지 폴더에 `.gitignore`가 생기는지, 기존 폴더에도 없으면 생기는지 단위 테스트.

## T2. 등록과 게임 연결 파일 정리 (G-110, G-113, 그리고 `.import`와 Godot 가져오기 줄)

gaps.md에서 G-110, G-113, 그리고 `.import`를 그림 변경으로 잘못 보는 줄, 애드온과 소리를 넣은 뒤 Godot 가져오기가 필요한 줄을 찾아 원문을 먼저 읽습니다. 등록 에셋의 파일 약속은 `/Users/iyeonghyeon/agent-lab/game-workbench/docs/asset-layout.md`입니다.

1. **등록할 때 제작 기록을 넣지 않기**: 타일셋과 맵을 등록하면 `05-tileset/`, `05-map/` 같은 단계 폴더가 통째로 게임 에셋에 복사되고, 그 안의 `checks.json`, `patches.json`, 검토 그림, 옛 작업 폴더(`_stale-*`, `_attempt-*`)까지 들어갑니다. asset-layout.md가 등록 에셋에 두라고 한 파일만 복사하게 합니다. 게임이나 앱의 다른 기능(부위 리그 `06-parts` 등)이 등록 폴더 안에서 읽는 파일이 있는지 코드에서 먼저 확인하고, 읽는 파일은 남깁니다. 무엇을 빼고 무엇을 남겼는지 노트에 표로 적습니다.
2. **`.import` 파일 오인**: Godot이 그림 옆에 만드는 `.import` 파일 때문에 앱이 그림이 바뀐 것으로 보지 않게 합니다(`app/src/main/assets/scan.ts`, `app/src/main/watch.ts` 근처).
3. **Godot 가져오기 알림**: 앱이 게임 폴더에 애드온이나 소리를 넣은 뒤, Godot 가져오기(`--headless --import`)가 필요하다는 상태를 만들어 화면에 넘길 수 있게 합니다. 직접 실행 버튼이 필요하면 main 쪽 IPC까지만 만들고, 화면 파일은 보고에 적습니다.

확인: 각 항목의 단위 테스트. 1은 임시 게임 폴더에 타일셋 하나를 등록하는 테스트로, 빠질 파일이 빠지고 남을 파일이 남는지 봅니다.
