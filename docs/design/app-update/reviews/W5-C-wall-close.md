P1 0건, P2 0건, P3 0건

리뷰어 claude-a-2(Opus, 리뷰 1 역할) · 벽 세트 등록 닫는 확인 · 브랜치 `app/w5-c-wall`, 416912b(ea48baa 다음 커밋 하나). 리드가 정한 네 가지와, 이 커밋이 새로 깬 것이 있는지만 봤습니다. 기록 없는 방 문제는 A가 3b7c21d로 고쳤으므로 보지 않았습니다.

네 가지 모두 풀렸고, 새로 깬 것은 없습니다. (4)의 이유 문구는 기록 이전 미리보기에만 들어갔고, 그 뒤 다시 넣을 때 고르는 화면에는 없습니다. 원래 세지 않은 참고였으므로 이번에도 세지 않았습니다.

## 네 가지

| 확인할 것 | 결과 | 확인한 방법 |
|---|---|---|
| (1) [Astra 둘째 판](W5-C-wall-review2-astra.md)의 "한 번 유지한 게임 PNG가 다시 손상되면 복구 불가"가 원래 재현 순서에서 풀리는지 | 풀림. "유지"를 고를 때 게임 PNG의 해시(`retainedGameHashes`)도 함께 기록합니다. 그 뒤 게임 PNG가 그때와 달라지면 유지 결정을 쓰지 않고 다시 고르게 합니다([staticRegistration.ts:469](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/staticRegistration.ts)) | 원래 순서 그대로 단위 시험을 만들어 돌렸습니다. 순서: ① 등록 ② 게임의 `walls-low.png` 한 칸 수정 ③ "게임 파일 유지하고 다시 넣기" ④ 제작 PNG는 그대로 두고 게임 PNG만 "partially saved PNG" 바이트로 바꿈. 결과: 등록 미리보기 상태가 `update`(다시 넣을 것 있음)이고, `walls-low.png`에 "게임 파일 보관 후 교체"가 나오며 승인 버튼이 있습니다. 유지 버튼은 "PNG를 읽을 수 없습니다"로 막힙니다. 할 일에는 "게임 파일 처리를 고르세요"가 뜹니다. 교체하면 깨진 바이트가 보관되고 게임 PNG가 제작본과 같아지며, 할 일이 사라집니다. A의 단위 시험 `asks again after a kept wall PNG changes without changing the maker PNG`와, 이제 제작 PNG를 바꾸지 않는 E2E `maker-wall`도 통과 |
| (2) `alternate.png`를 고르면 Aseprite가 그 파일을 여는지 | 풀림. 등록된 벽 세트는 고른 그림 이름의 PNG를 엽니다. 이름이 없으면 `walls.png`를 엽니다. 이름에 `/`나 `\`가 있으면 거절합니다([aseprite.ts:42](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/aseprite.ts)) | 단위 시험 `opens the selected game picture in a wall set with an old editor file` 통과: `alternate` → `alternate.png`, `walls` → `walls.png`, `walls-low` → `walls-low.png`. v1에서 옮긴 벽 폴더에는 옛 `walls.aseprite`가 남는데, 이 파일이 있어도 고른 PNG를 엽니다. 화면의 "Aseprite로 열기"는 고른 그림 이름을 그대로 넘깁니다(AssetsTab.tsx:494) |
| (3) `map-registration-notice.spec.ts`의 할 일 탭 검사 | 풀림. 다시 넣은 뒤 주 메뉴의 "할 일"을 눌러 할 일 목록이 보이는지 먼저 확인하고, 그 목록 안에서 방의 행이 0개인지 봅니다(spec 113–115줄). 이제 목록이 닫혀서 통과하는 일은 없습니다 | E2E 통과. 코드로도 확인 |
| (4) 제 둘째 판 참고 첫 줄의 이유 문구 | 일부 반영. v1 기록을 옮길 때 미리보기에 "사용자 파일 보존 · 등록 당시 출력임을 확인할 수 없음 · 옛 등록 방식은 이 파일을 확인할 기록을 남기지 않았습니다"가 나옵니다. v1 기록에 그 파일 해시가 없을 때만입니다([registrationState.ts:462](/Users/iyeonghyeon/agent-lab/game-workbench-w5-c/app/src/main/assets/registrationState.ts)). 제 참고가 가리킨 곳은 그 뒤 다시 넣을 때 "게임 파일 처리를 고르세요"를 만나는 화면입니다. 그 화면은 이유 줄이 "아래 경로의 게임 파일을 그대로 두거나, 보관한 뒤 새 제작본으로 교체할 수 있습니다."이고 파일 줄이 "게임 파일 보관 후 교체"라, 왜 묻는지는 여전히 나오지 않습니다 | A의 v1 이전 단위 시험에 출력을 더해 두 화면의 문구를 읽었습니다 |

고친다면 다시 넣을 때 `preservedLegacyPaths`에 든 파일의 줄을 "게임 파일 보관 후 교체 · 옛 등록 방식이 확인 기록을 남기지 않음"처럼 바꾸면 됩니다.

## 새로 깬 것

없습니다.

- 단위 시험 전체(`gym-*` 제외): 416912b는 2,068개 중 9개, ea48baa는 2,066개 중 9개가 실패했습니다. 개수 차이 2개는 416912b가 더한 단위 시험이고, 둘 다 통과합니다. 실패한 9개는 고치기 전 커밋에서도 똑같이 실패하므로 이번 변경과 관계없습니다. 실패한 시험은 다음과 같습니다(`agent-launch`, `assets-overview-list` 시간 시험, `codex-agent-output` 부하 시험, `codex-assets-overview` 조합 시험, `codex-final-drafts`, `codex-final-progress`, `codex-todo-compat` 2개, `todo-review` 문구 시험).
- `npm run typecheck` 오류 0. 새로 쓴 `any` 0개.
- `npx electron-vite build` 뒤 E2E `maker-wall`, `map-registration-notice`, `asset-registration` 14개 통과.

## 참고(세지 않음)

- ea48baa로 "유지"를 고른 기록에는 게임 PNG 해시가 없습니다. 그래서 416912b로 올리면, 게임 파일이 그대로여도 "게임 파일 처리를 고르세요"를 한 번 더 묻습니다. ea48baa 코드로 유지한 게임 폴더를 416912b 코드로 읽어 확인했습니다. 다만 벽 세트 v2 등록은 아직 main에 없어서, 이런 기록은 흐름 확인과 시험용 게임에만 있습니다. 실제 사용자는 이 질문을 만나지 않습니다.

## 확인한 동작

416912b와 ea48baa를 `git archive`로 임시 폴더에 풀었습니다(`node_modules`만 worktree에 연결). `game-workbench-w5-c` worktree는 고치지 않았습니다. 원래 재현 순서와 (4)의 문구, 옛 유지 기록은 임시 폴더의 복사본에 시험 파일을 더해 확인했습니다.
