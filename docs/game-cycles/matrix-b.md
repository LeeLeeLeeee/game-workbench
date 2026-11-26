# 불씨 광부 앱 검증표

11월 27일 B6 앱 원본은 `d7340ff`, 불똥과 폭발의 게임 수치 보정은 `658f6db`다. 앱에서 등록한 스킬 여섯 개, 이펙트 네 개와 소리 네 개를 게임 저장소에 남겼다. 광부 attack은 여섯 장이며 셋째 그림에서 곡괭이가 닿는다.

게임 연결 커밋 `7bb2d3c`에서 시드 1234로 boot·move·smoke·rooms·loop가 각각 1·440·1,554·29·31프레임에 통과했다. 셋째 그림(230ms)에서 피해 2가 한 번 들어갔고, 푸른 불똥·관통탄·광부 중심 폭발 검사도 통과했다. 이때 move가 출력한 물리 공간 오류 880건과 rooms·loop의 종료 오류를 `5efb44c`에서 수정했다. 같은 시드·고정 60fps로 다섯 검사를 다시 돌려 같은 프레임에 통과했고 오류와 경고는 0건이었다. [수정 전 결과](caps/b6-checks/) · [수정 후 결과와 로그](caps/b6-checks/5efb44c/)

게임 파일과 커밋은 `ember-miner` 기준이다. 캡처는 [caps](caps/), 앱 사용 순서는 [app-turn.md](app-turn.md)에 있다. K1과 N2는 게임 B에 이관된 적 두 종의 결과다. K2의 제작·등록은 그림 담당, 첫 방 배치 검증은 게임 B 담당이다. E1은 B의 게임 노드 연결 작업이다.

| 줄 | 상태 | 꼭 기록할 것에 대한 답 | 근거 |
|---|---|---|---|
| T3 할 일에서 스킬 제안 확정 | 앱으로 됨 | 곡괭이 화면 흔들림을 160→170ms로 늘리는 제안을 할 일에서 비교한 뒤 확정했다. 게임 선택을 바꾸자 A에는 서고 타일, B에는 갱도 타일이 보였다. B 제안은 B에서 확정됐다. | gym/experiments/exp-1, assets/skills/skill-1/skill.json, caps/b-T3-preview.png·b-T3-confirm.png·b-T3-{a,b}-queue.png (d7340ff) |
| K1 적 두 종 | 불편하지만 됨 | 옆모습 적 2종을 등록했다. B는 횡스크롤이라 쿼터뷰 맵에서 3/4 캐릭터가 어색한지는 관찰할 수 없다. 게는 앱의 거미 뼈대에서 8접점 경고가 났고 첫 세 안에 걷는 다리가 4개만 보여 다시 요청했다. 최종은 다리 6개·집게 2개다. | 48aaa59, 2afd284, CONFIRMATIONS.md 23:52–23:59, caps/art-K1-b-coal-design.png·art-K1-b-crab-design2.png |
| K2 광부 부위 제작·등록 | 앱으로 됨 | 그림 담당이 관절 작업을 00:19:33~00:25:29(5분 56초), 부위 작업을 00:26:17~00:49:52(23분 36초)에 마쳤고 00:51에 등록했다. 12개 부위를 합친 그림은 72×64 기준그림과 일치했다. 게임 B 담당이 첫 방에서 두 신발이 1px 뜬 것을 보고 그림을 1px 내려 충돌 상자(22×42)의 바닥과 y=224에 맞췄다. 곡괭이가 광차와 겹쳐 광차를 오른쪽 한 칸 옮겼다. 수정 뒤 boot·move·smoke·rooms·loop가 각각 1·440·1,554·29·31프레임에 통과했다. | art/make/wick_hero/status.json, STATUS.md G2·B7 광부 기준점, fe5abbb·21e06e3, caps/b7-wick-first-room.png |
| K3 재질 | 불편하지만 됨 | 23:22 요청→23:46 등록(24분). 첫 두 안의 격자 일치율 70%·72%로 다시 요청했다. 최종 반복 방향 가장자리는 검사 통과. 도구가 ‘가장자리 줄이 겹쳐 보일 수 있음’을 경고해 3×3으로 붙여 확인했고 이음새는 보이지 않았다. 실제 첫 방 바닥에 표시됐다. | 741bb7b, art/make/mine_rock/05-material/checks.json, CONFIRMATIONS.md 23:35·23:46, caps/art-K3-b-design-failed.png·b-s-game.png |
| K5 프롭 | 불편하지만 됨 | 23:24→23:44(20분). 손질 중 Workbench 연결이 끊겨 앱을 켠 상태에서 다시 요청했다. 레일 아래 기준점 (32,64)을 실제 첫 방 배치에 쓴다. 상자 (8,32), 48×25는 미리보기에서 몸통을 감쌌다. 첫 방 광차는 장식이며 이 상자로 게임 물리 충돌까지 검증한 기록은 없다. | 741bb7b, art/make/ore_cart/05-prop/checks.json, assets/characters/ore_cart/prop.json, scripts/mine_room.gd, caps/art-K5-b-finish.png·b-s-game.png |
| K7 아이템 | 불편하지만 됨 | 23:25→23:44(19분). 손질 저장이 끊겨 다시 요청했다. grip 검사 결과 ‘손에 들지 않음’. 16×16 안에서 심과 꼬리가 읽히고 HUD에 표시되어 손잡이 없는 보상 아이콘으로 쓸 수 있었다. | 741bb7b, art/make/ember_icon/05-item/checks.json, CONFIRMATIONS.md 23:40·23:44, caps/art-K7-b-pixel-failed.png·b-s-game.png |
| N2 적 동작 | 불편하지만 됨 | 옆모습 돌게 attack 6장, 숯쟁이 idle 4장, 돌게 idle 4장이 앱에서 승인·등록됐다. 숯쟁이는 재생 시트 네 장 모두 눈 2px·옷·장화를 유지했다. 별도 frame PNG와 최종 시트를 혼동해 다시 요청했다가 정정했다. 돌게 idle 생성 시트는 발·광맥이 달라 기준 그림 hold로 바꿨다. 3/4 시점 얼굴·옷 일관성은 A에서 볼 항목이다. | 1d326f3, eb7e61a, 148d9f8, CONFIRMATIONS.md 00:02–00:12, caps/art-T2-b-coal-idle.png·art-T2-b-crab-attack.png |
| P1 직접 때림 | 앱으로 됨 | 횡스크롤 광부가 좌우로 공격한다. 곡괭이가 내려온 셋째·넷째 그림은 픽셀까지 같다. 넷째 그림(310ms)에서 셋째 그림(230ms)으로 타격을 옮겨 보이는 접촉에 피해 2를 맞췄다. 앱 표기는 3~4번, 저장값은 2~3이다. 상하 공격은 A의 쿼터뷰 항목이다. | assets/skills/skill-1/skill.json, caps/b-P6-own.png (d7340ff) |
| P2 돌진해서 때림 | 앱으로 됨 | 광부의 붉은 기술은 96px·180ms 돌진, 피해 3이다. 적인 돌게도 공격자로 골라 내려치기를 만들었다. 게임에서 기본 상자는 밀려난 광부를 헛쳤다. 앱에서 x=-4, y=-40, 폭 72, 높이 40으로 늘리자 사망·재시작 회귀가 통과했다. | assets/skills/skill-{2,4}/skill.json, caps/b-P2-crab-range.png (d7340ff) |
| P3 날려서 맞힘 | 안 돼서 우회 | 일반·큰 불똥을 투사체로 만들었다. 맵 전투에서 속도 240px/s, 반경 5·9px, 유지 1,400ms와 큰 불똥의 관통을 입력할 수 있지만 이 화면은 실험값만 바꾼다. 숯쟁이의 포물선 높이·중력 입력은 없어 숯덩이 궤적(0.8초·최대 72px)은 게임 코드에서 실행한다. | assets/skills/skill-{3,5}/skill.json, scripts/enemy_hazard.gd, caps/b-map-skill-{3,5}.png (d7340ff·658f6db) |
| P4 바닥에 깔림 | 안 돼서 우회 | 새 스킬의 공격자 목록에는 숯쟁이·돌게·심지만 있다. 임시 그림만 있는 보스 큰 풀무의 공격은 게임 코드에서 실행한다. 심지 idle도 목록에 없어 불씨 교체는 기준그림으로 등록했다. 맵 전투에서 반경 40px·90ms·밀림 28px를 입력했다. | assets/skills/skill-6/skill.json, scripts/enemy.gd·enemy_hazard.gd, caps/b-P4-actors.png·b-map-skill-6.png (d7340ff·658f6db) |
| P5 맞는 범위 고치기 | 앱으로 됨 | 피격자를 심지로 바꾸고 기본 맞는 범위를 화살표로 1px 올려 캐릭터에 저장했다. 기준그림에 x=-12, y=-31, 폭 24, 높이 30이 남았다. | assets/characters/wick_hero/asset.json, caps/b-P5-p5.png (d7340ff) |
| P6 Godot로 검사·직접 싸워 보기 | 앱으로 됨 | 연결 후 Workbench 기본 장면과 내 게임 main.tscn에서 각각 네 상황이 통과했다. 내 게임에서는 공통 규칙 6건도 통과했고 셋째 그림에서 HP 60→58이었다. 직접 싸워 보기로 연 Godot 창에 D·Space를 보냈다. 연결 전 스킬 화면은 B0b 때 시험하지 않았다. | gym/workbench_arena, .workbench/combat-runs, caps/b-P6-godot.png·b-P6-own.png·b-P6-live.png (d7340ff) |
| P7 새 이펙트·값 조정 | 앱으로 됨 | 곡괭이 호·불똥·교체 폭발을 만들고 색과 시간을 바꿨다. 불똥은 구체와 꼬리 두 층으로 만들었다. 이 세 모양은 내장 모양으로 표현됐다. 시트의 고정된 불티 실루엣은 P9에서 가져왔다. | assets/effects/{slash-1,orb-1,ring-1}/effect.json, caps/b-P7-{slash,orb,ring}.png (d7340ff) |
| P8 Godot용 시트 굽기 | 앱으로 됨 | 곡괭이 호 12장, 불똥 두 층 각각 100장, 폭발 15장을 구웠다. 출력 PNG에 보이는 픽셀이 있고 manifest의 원본 해시가 맞는다. 실제 Godot 게임에서 slash-1 12장, ring-1 15장과 두 불똥의 orb-1 재생을 확인했다. 108·634·25ms에서 각각 호·불똥·폭발의 게임 Sprite2D와 구운 시트의 같은 칸을 대조했다. 네 레이어 모두 보이는 RGBA 픽셀 차이는 0개였다. 앱 캡처는 배경·십자선·재생 시점이 달라 전체 합성 화면의 일치는 확인할 수 없었다. | assets/effects/{slash-1,orb-1,ring-1}/baked, caps/b-P8-{slash,orb,ring}.png, caps/b6-checks/p8/pixels.json (d7340ff) |
| P9 PNG 시트 가져오기 | 앱으로 됨 | 기존 A의 불티 PNG(495×9)를 시험 입력으로 썼다. 33×9씩 15장, 각 20ms와 기준점 (15,6)을 저장해 구웠고 곡괭이 접촉 위치에 연결했다. | assets/effects/sheet-1/{effect.json,sheet.png,baked}, assets/skills/skill-1/skill.json, caps/b-P9-sheet.png·b-P9-link.png (d7340ff) |
| P10 소리 가져오기·스킬에 붙이기 | 앱으로 됨 | WAV 네 개를 등록했다. 곡괭이는 휘두르기(start/always)와 맞힘(hit/hit), 불씨 교체는 swap(start/always)을 저장했다. 실제 게임에서 등록 WAV 세 개가 재생됐고 CoreAudio 마스터 버스에서 휘두름 최대 진폭 0.011238, 명중 0.322282를 측정했다. 같은 명중에서 HP가 4→2였다. 도움말과 달리 게임이 두 소리를 출력했다. 청음 대신 출력 신호로 확인했다. | assets/sounds/sound-{1,2,3,4}, assets/skills/skill-{1,6}/skill.json, caps/b-P10-area.png (d7340ff) |
| L1 게임과 연결 | 불편하지만 됨 | 앱에서 gym과 workbench_play를 설치했다. 3단계에서는 게임의 공격·피격·HP 코드와 실행 애드온의 연결을 확인한 뒤 사람이 확인을 눌렀다. main.tscn 검사 때 처음에는 Godot이 GymJudge·GymItem을 찾지 못했다. 편집기에서 한 번 가져온 뒤 같은 장면으로 4/4를 달성했다. | 게임 CONFIRMATIONS.md 23:38, .workbench/play-connection.json, scripts/attacks.gd, STATUS.md B0b·B2–B5. 115ea36, a18200e. b0b-connection.png |
| L2 새 검사 장면·자동 확인 | 불편하지만 됨 | 앱에 coyote_jump를 만들었다. judge(g)를 쓰려면 점프 키를 누른 물리 프레임과 실제로 위로 움직인 프레임을 구별해야 했다. 실제 광부의 이동 처리 전후를 기록하는 스크립트를 장면에 붙이고, 발판을 떠난 후 6틱 이내에 누르면 2틱 안에 점프가 시작되는지 판정했다. 같은 녹화가 수정 전 338프레임에서 실패했고 수정 후 336프레임의 수직 속도는 −468, 337프레임에 통과했다. 허용 시간 밖인 7번째 틱은 별도 입력으로 검사했고 수직 속도 +192로 계속 떨어졌다. | 게임 gym/coyote_jump.gd, gym/fixtures/miner_probe.gd, gym/coyote_jump.tscn, STATUS.md B7. 39fd5e0, 9ecd61c. b7-replay-pass.png |
| L3 직접 해 보기·녹화 | 불편하지만 됨 | 에이전트가 macOS의 Godot 창에 키 입력을 보낼 수 있었다. 앱의 직접 해 보기로 띄운 Godot 프로세스를 확인하고 CGEventPostToPid로 이동·점프·종료 키를 보냈다. 세 번째 시도를 앱에서 저장했다. 저장 대본에 오른쪽 이동과 336프레임의 점프 입력이 남았다. | 게임 gym/inputs/coyote_jump-1.json, .workbench/attempts/coyote_jump/20261126-234116/attempt-{1,2,3}.json, STATUS.md B7. 로컬 입력 도구 /tmp/ember-b7-delay.c. 9ecd61c. b7-failed-request.png |
| L4 에이전트에게 고쳐 달라고 하기 | 앱으로 됨 | 실패 녹화에서 앱의 고침 요청을 실행했다. claude-b가 광부의 점프 판정 뒤에 타이머가 줄도록 고쳤다. 같은 녹화를 재생해 통과를 확인하고 23:47에 앱의 할 일에서 수정안을 확정했다. | 게임 gym/experiments/coyote-jump-1/attempts/a1/{request.md,agent.json,result.json}, scripts/miner.gd, CONFIRMATIONS.md, STATUS.md B7. 9ecd61c. b7-failed-request.png, b7-replay-pass.png, b7-confirm.png |
| E1 에셋 효과 노드 연결 | 아직 안 함 | 583a14d 빌드에 에셋 효과가 있다. 광부 기준그림은 이미 게임에서 보인다. 대상 동작 idle과 그림 담당의 빛 번짐 머티리얼은 아직 등록되지 않아 B의 게임 노드 연결은 시도 전이다. | docs/game-cycles/log.md 1단계 결정 8, assets/characters/wick_hero/, STATUS.md G2·B7, fe5abbb·21e06e3, scripts/actor_sprite.gd |

## B7에서 도착하지 않은 그림

- **K4 갱도 타일**. 47장 작업의 손질 실패 후 16장으로 줄였다. `art/make/mine_tiles16/status.json`의 04 손질 2차가 **사용자 확정 대기**다. 바위 안에 요청과 다른 갈색이 남았다. 손질 그림을 확인할 때 볼 위치와 이유는 `04-touch/defects.md`에 있다. 05 타일 분리는 대기 중이다.
- **K6 첫 방 맵**. 타일셋 등록을 기다리고 있다. `mine_room` 제작 요청과 사용자 검토본은 아직 없다. 게임은 30×8 임시 맵과 등록 광차·바위로 첫 방을 표시한다. 등록 맵의 미리보기·프롭과 충돌 지형은 도착 후 확인할 항목이다. 게임 `scripts/mine_room.gd`, `placeholder/maps/mine_room/map.json`, `data/rooms/room_1.json`.
- **N1·N3 심지 idle·run**. 공격 6장은 등록됐다. 그림 담당은 01:34부터 앱에서 대기(4장×160ms)와 달리기(6장×90ms)를 제작 중이라고 01:38에 보고했다. 게임은 기준그림을 표시한다. 재생 검토 뒤 사용자 확정과 등록은 아침에 진행한다. E1에 필요한 idle과 빛 번짐 머티리얼도 남았다. 게임 `assets/characters/wick_hero/`, `art/make/.animations/b5cff5cdfac4e567/`.

B7 최종 검사에서 앱에 저장한 코요테 점프를 실제 광부로 재생하자 336프레임 입력 뒤 337프레임에 통과했다. 시드 1234에서 일반 입력만으로 두 번 플레이했다. 두 번 모두 네 방과 보스를 지나 7,077프레임에 체력 1로 완주했고 숯돌 9개를 받았다. 게임 커밋 `38650e4`, 검사 결과 `/tmp/ember-final-b7-coyote.json`·`/tmp/ember-b7-playthrough.log`.

## B8 내보내기

게임 소스 `e99338e`에서 만든 PCK는 1,865,324바이트이며 게임 STATUS와 함께 `e0c7041`에 커밋했다. 프로젝트 밖에서 Godot으로 실행해 boot·move·smoke·rooms·loop가 각각 1·440·1,554·29·31프레임에 통과했다. 실제 창의 loop는 32프레임과 캡처 23장, 일반 입력은 7,077프레임·체력 1·숯돌 9로 끝났다. 모두 종료 코드 0이고 경고·오류가 없었다. macOS 독립 앱은 공식 내보내기 템플릿이 없어 종료 코드 1이었다. [B8 실행 로그와 결과](caps/b8-checks/)
