풀림 5/6

흐름 확인 셋째 판(`W5-flow3.md`)의 새 6건을 고친 화면입니다. 브랜치 `app/w5-a`의 `062f97a`를 worktree 밖 복사본(`~/agent-lab/games/.wb-overnight/w5f4/wb`)에 풀어 빌드했습니다. 먹물 서고 복사본에 셋째 판과 같은 회색 벽 세트(`gray_wall`)를 넣고, 같은 자리를 다시 찍었습니다(실제 확인 claude-a-4). 앱을 닫고 잠금을 풀고 복사본을 설정에서 뺐습니다(폴더는 남김).

| # | 전 그림 | 후 그림 | 결과 |
|---|---|---|---|
| 1 | [넣기 직전](../../../game-cycles/caps/flow3-18-new-room-ready.png) · [넣은 뒤](../../../game-cycles/caps/flow3-19-put-in.png) | [확인 창](../../../game-cycles/caps/flow3-after-publish-confirm.png) · [넣은 뒤](../../../game-cycles/caps/flow3-after-published.png) | 풀림. "방을 게임에 넣을까요? 게임에 넣은 방은 고쳐도 다시 넣을 수 없습니다" 확인 창에 출구 수(없으면 주황색 "출구 없음"), 캐릭터 꼬리표, 벽 칸 수가 나옵니다. 넣은 직후 머리 줄에 "이 방으로 새 방" 버튼이 없는 것은 그대로입니다 |
| 2 | [대신 그린 벽](../../../game-cycles/caps/flow3-08-wall-drag.png) | [안내 버튼](../../../game-cycles/caps/flow3-after-fallback.png) · [누른 뒤](../../../game-cycles/caps/flow3-after-fallback-shown.png) | 풀림. 벽 도구에 "블록 조각으로 대신 그린 벽 9칸" 버튼이 생겼고, 누르면 그 칸이 무대에 주황 칸으로 표시되며 "벽 세트에 연결 모양이 없는 칸을 표시했습니다. 그대로 두어도 됩니다"가 나옵니다 |
| 3 | [문틀 목록](../../../game-cycles/caps/flow3-09-exit-tool.png) | [문틀 목록](../../../game-cycles/caps/flow3-after-exit-frames.png) | 풀림. 책 더미가 빠지고 "문틀 없음"만 남았으며, "등록한 문틀 프롭이 없습니다. 문틀 없이 벽을 끊습니다"가 나옵니다 |
| 4 | [새 방](../../../game-cycles/caps/flow3-17-new-room.png) | [확인 창의 "벽 0칸"](../../../game-cycles/caps/flow3-after-publish-confirm.png) | 덜 풀림. 새 방 입력 줄은 여전히 "캐릭터, 프롭, 벽, 출구는 비워 둡니다"이고 새 방의 벽은 0칸입니다. 설계 10단계 일이라 이번 수정 범위 밖으로 봤습니다 |
| 5 | [잘린 목록 줄](../../../game-cycles/caps/flow3-06-wall-tool.png) | [두 줄 목록](../../../game-cycles/caps/flow3-after-tag-row.png) | 풀림. 목록 줄이 "archive_hero / player · 칸 8, 6" 두 줄로 바뀌어 잘리지 않고 가로 스크롤 막대도 없습니다 |
| 6 | [넘친 맨 아래 줄](../../../game-cycles/caps/flow3-10-exit-placed.png) | [짧아진 맨 아래 줄](../../../game-cycles/caps/flow3-after-bottom-line.png) | 풀림. 맨 아래 줄은 "칸 15, 2 · 어두운 먹물 바닥 · 걸음", "작업 파일 저장됨"만 남았습니다. 지형은 설명 없이 이름만 나오고, 단축키 안내는 무대 아래 "단축키" 링크로 옮겨졌습니다 |
