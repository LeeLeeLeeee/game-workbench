# Wave 7 흐름 확인 1 반영

- 방 편집에서 다시 넣을 때 게임의 `map.json`이 앱 밖에서 바뀌면 등록 미리보기에 ‘게임 파일 유지’와 ‘게임 파일을 보관하고 다시 넣기’가 나옵니다. 유지를 고르면 미리보기를 닫고 등록 단추로 초점을 돌립니다. 게임 파일과 작업 배치는 그대로 둡니다. 다시 넣기를 고르면 기존 파일을 등록 백업에 보관한 뒤 교체합니다. `app/src/main/assets/staticRegistration.ts:825`, `app/src/renderer/assets/maker/RoomEditor.tsx:1167`, `app/src/shared/contracts/maker.ts`
- 방 형식과 3판 제한 안내를 한곳에 모았습니다. 머리 줄은 72px로 고정하고, 긴 안내는 그 안에서 스크롤할 수 있습니다. 높이를 칠한 직후 같은 좌표로 다음 칸을 칠할 수 있고, 등록 단추에서 통행 확인과 3판 제한을 모두 읽을 수 있습니다. `app/src/renderer/assets/maker/RoomEditor.tsx:1095`, `app/src/renderer/assets/maker/room.css:88`
- 동작 작업이 Aseprite 입출력 실패로 멈추면 할 일에 ‘Aseprite 저장 또는 내보내기에 실패했습니다 · Aseprite를 확인한 뒤 다시 요청하세요’가 나옵니다. ‘현재 작업으로 재시도’는 고칠 점 없이 기존 요청 내용을 이어받습니다. 기준 그림이 같으면 기존 작업 파일도 이어받습니다. `app/src/main/assets/animation.ts:499`, `app/src/main/assets/animationTarget.ts:53`, `app/src/renderer/assets/AnimationPanel.tsx:349`, `app/src/shared/animation.ts`
- 서고 바닥 변형 시험의 타일셋은 시험용 복사본에서 1판 등록 상태를 만듭니다. 전에 옮긴 원본 에셋을 복사해도 1판 등록 이전을 검증합니다. `app/tests/e2e/room-editor.spec.ts`, `app/tests/fixtures/registration-game.ts`

## 시험

- 앱에서 `WB_REGISTRATION_GAMES=1 npx vitest run tests/unit/{animation,room-editor,map-registration,codex-todo-list}.test.ts` 실행. 통과/실패/건너뜀 197/0/0.
- `npx playwright test tests/e2e/animation.spec.ts --grep-invert 'gym:'` 실행. 4/0/0. 할 일에서 고칠 점 없이 다시 요청해 기존 Aseprite 파일을 이어받았습니다.
- `npm run typecheck`, `npm run build`, `git diff --check` 통과.
- `WB_REGISTRATION_GAMES=1 npx playwright test tests/e2e/room-editor.spec.ts tests/e2e/map-registration-notice.spec.ts --grep-invert 'gym:'` 실행. 51/1/0. 게임 파일 유지와 보관 후 교체, 높이를 연달아 칠할 때 무대 좌표 유지를 확인했습니다.
- 실패한 1개는 등록 미리보기만 있는 1판 방에서 지형·통행 도구의 벽 색을 비교하는 시험입니다. 최초 실패 커밋과 시험 수정은 아래에 기록했습니다.

## 1판 방 벽 표시 시험 수정

- 각 커밋을 임시 폴더에 풀어 앱을 빌드하고 같은 시험을 돌렸습니다. `main`의 `f4be1266`, C 줄의 분기점 `c3571e9b`, C1 `dec2d63d`, C2 `3e1fdafd`에서 통과했고 C3 `654eed84`에서 처음 실패했습니다.
- C3 (9)부터 1판 방을 옮길 때 쿼터뷰 프롭은 기본으로 통행을 막습니다. 통행 도구에서 바위 칸 [1, 1]에 표시한 ×가 벽 색을 읽던 픽셀에 겹쳤습니다. `654eed84`에서 통행 표시를 끄면 같은 지점의 벽 색이 돌아오는 것을 확인했습니다.
- 시험은 바위 칸이 막히는지 확인하고 벽 색을 5px 옆에서 읽습니다. 통행 표시를 켠 상태에서도 지형 도구와 같은 벽 색이 나오는지 확인합니다. `app/tests/e2e/room-editor.spec.ts`
- `WB_REGISTRATION_GAMES=1 npx playwright test tests/e2e/room-editor.spec.ts --grep 'shows saved walls in terrain' --repeat-each=3` 실행. 3/0/0.
