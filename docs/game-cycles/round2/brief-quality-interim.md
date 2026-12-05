# 장르 게임 2차 · 중간 품질 비교 (claude-a)

계획: `docs/game-cycles/round2/plan.md`의 「품질 비교 기준」 절만 읽으면 됩니다. 여러분은 세 게임을 만들지 않은 평가자입니다.

## 할 일

세 게임의 지금 전투 화면을 장르 참고 스크린샷과 나란히 보고, 차이와 그 원인을 적습니다.

| 게임 | 참고 장르 | 우리 화면 | 참고 모음 |
|---|---|---|---|
| G1 가라앉은 사원 (쿼터뷰 방 액션) | 하데스 | `~/agent-lab/games/sunken-shrine/captures/combat.png`, `attack-01~04.png` | `~/Sync/game-workbench-genre/ref/sheet-hades.jpg` |
| G2 다락방 태엽 (위에서 보는 방 슈터) | 아이작 | `~/agent-lab/games/attic-windup/captures/combat.png`, `attack-1~4.png` | `~/Sync/game-workbench-genre/ref/sheet-isaac.jpg` |
| G3 허수아비 기사 (옆모습 액션) | 스컬 | `~/agent-lab/games/scarecrow-knight/captures/combat.png`, `attack-01~04.png` | `~/Sync/game-workbench-genre/ref/sheet-skul.jpg` |

- 항목: 시점과 공간감, 캐릭터가 읽히는가(크기, 실루엣), 바닥과 벽과 배경의 밀도, 빛과 색이 한 장면으로 묶이는가, 이펙트, HUD.
- 차이마다 원인을 하나 고릅니다: 앱 기능, 그림 AI, 게임 코드, 이번 범위 밖. 원인을 고를 때 각 게임 폴더의 `APP-NOTES.md`를 참고합니다.
- 지금 상태: 세 게임 모두 주인공은 아직 임시 도형이고, 바닥 타일과 방은 앱에서 아직 못 만들어 게임 코드가 임시로 그렸습니다. 등록된 적 그림만 앱에서 왔습니다(G1 산호 게·물귀신, G2 먼지 뭉치·좀나방, G3 까마귀). 임시인 것은 「아직 없음」으로 적고 품질 판단에서 빼되, 이미 앱에서 온 적 그림은 참고 화면의 적과 비교합니다.
- 게임마다 「사람이 보기에 가장 큰 차이 셋」을 먼저 적고, 그 아래 항목별 표를 둡니다.

## 결과

- `docs/game-cycles/round2/quality-interim.md` 한 파일만 씁니다. 한국어, 쉬운 말. 커밋은 리드가 합니다.
- 게임 폴더, 앱 코드, 다른 문서는 고치지 않습니다. 앱을 띄우지 않습니다. 게임을 실행하지 않습니다(캡처 PNG만 봅니다).
- 하데스, 아이작, 스컬을 베끼라는 제안은 하지 않습니다. 「장르 화면이 주는 느낌을 무엇으로 내는가」로 적습니다.
- 주간 한도가 4%만 남았습니다. 그림은 한 번씩만 보고 짧게 씁니다. 끝나거나 한도로 막히면 `agent-team send claude-b`로 경로와 한 줄 요약을 보냅니다.
