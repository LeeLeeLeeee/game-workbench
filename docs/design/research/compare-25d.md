# 먹물 서고와 다른 2.5D 게임 비교

2026-12-02 · 설계 팀원 claude-b-2 · 페이지 `~/Sync/game-workbench-compare/index.html`(그림 `img/`)

우리 쿼터뷰 게임 먹물 서고(Godot 4.7)의 화면을 잘 만든 2.5D, 쿼터뷰, 아이소메트릭 게임과 비교합니다. Wave 10에서 넣은 방의 고해상도 배경과 앞쪽 장식이 왜 깨져 보이는지도 밝힙니다. 우리 화면은 Wave 10 끝 확인에서 앱으로 방 그림을 넣은 게임 복사본(`~/agent-lab/games/.wb-overnight/w10fin`)을 `compare/`로 다시 복사해, 게임이 그린 480×270 화면을 그대로 저장했습니다. 시험 그림(서가, 덩굴)은 스크립트로 만든 것이라 그림 품질은 판정 대상이 아닙니다. 그래서 좋은 그림을 넣어도 남는 문제(시점, 해상도, 배치)를 따로 가렸습니다.

다른 게임의 스크린샷은 내려받지 못했습니다(이 환경의 권한 검사가 이미지 내려받기를 거절). 그래서 스토어 스크린샷 링크와 설명만 둡니다. 다른 게임에 대한 설명은 공개 자료와 일반적으로 알려진 화면을 바탕으로 했고, 직접 재거나 출처로 확인하지 못한 것은 "확인 안 함"이라고 적었습니다.

## 우리 화면이 다르게 느껴지는 이유

큰 것부터 다섯입니다.

1. **방이 허공에 뜬 판 하나입니다.**
   - 원래 게임의 첫 방도 벽 없이 어둠 속에 뜬 마름모입니다(`img/ours-original-room.png`). 앱에서 칠한 끝 확인 방에는 벽이 0개입니다.
   - 애드온의 방 로더는 쿼터뷰 방 둘레를 같은 바닥을 어둡게 한 "밖 바닥"으로 이어 채웁니다(`img/ours-room-nopic.png`). 그런데 방 편집에서 "뒤" 층으로 놓은 그림(뒤 그림)을 넣으면 서가가 그 밖 바닥을 덮어, 방이 세로 책장 앞에 뜬 판이 됩니다(`img/ours-room.png` ②).
   - 이것은 Wave 10 N3에서 이 문서를 쓴 설계 팀원(claude-b-2)이 뒤 그림을 밖 바닥보다 앞에 그리도록 정했기 때문입니다(그리는 순서 z −4, 밖 바닥 −5). 옆모습 게임 불씨 광부에서는 게임이 직접 그린 동굴 벽에 뒤 그림이 가려져, 벽 앞으로 올린 결정이었습니다. 쿼터뷰에서는 그 결정이 방을 띄웠습니다.
   - 비교 게임은 방 밖도 같은 세계로 채웁니다. Hyper Light Drifter, CrossCode, Children of Morta는 화면 끝까지 지형이 이어집니다. Bastion은 일부러 하늘에 뜬 땅이지만, 땅 가장자리가 같은 시점의 흙 단면으로 그려져 "떠 있음" 자체가 연출입니다. Hades의 방은 벽과 낭떠러지로 둘러싸입니다.
   - 나란히 볼 곳: 우리 그림의 ②와 원래 방, 그리고 아래 링크의 Bastion, Hyper Light Drifter, Hades 스크린샷.
2. **배경의 시점이 바닥과 다릅니다.**
   - 바닥은 2:1 마름모(위에서 비스듬히 내려다봄)인데, 서가는 정면에서 본 그림입니다(①). 바닥 위에 벽지를 붙인 것처럼 공간이 맞지 않습니다.
   - 비교 게임은 배경도 바닥과 같은 시점입니다. 쿼터뷰와 아이소메트릭에서 "멀리 있는 것"은 대개 화면 위쪽의 벽이 아니라 아래로 떨어지는 공간(심연, 물, 아래층)이라, 배경은 그 공간을 같은 각도로 내려다본 그림입니다(Bastion의 하늘 아래, Hades의 낭떠러지). 세부는 확인 안 함.
   - 나란히 볼 곳: 우리 그림의 ①, 그리고 Bastion, Into the Breach 스크린샷.
3. **해상도가 두 가지로 섞입니다.** 게임은 화면 전체를 480×270으로 그린 뒤 3배로 키웁니다. 픽셀 캐릭터는 게임 1px이 화면 3×3 블록이 되어도 원래 블록 그림이라 또렷합니다. 매끄러운 그림도 같은 길을 거쳐 흐린 사각형이 됩니다(④, `img/zoom-blocks.png`). 자세한 것은 아래 "깨져 보이는 원인" 1번입니다.
   - Hyper Light Drifter도 480×270에서 그리지만, 배경까지 같은 격자의 픽셀 아트로 그립니다([GamingBolt](https://gamingbolt.com/our-game-is-480p-yeah-its-low-resolution-and-very-intentionally-so), [Nintendo Life](https://www.nintendolife.com/news/2014/11/resolution_doesnt_matter_with_2d_games_says_hyper_light_drifter_developer)).
   - Hades와 Bastion은 화면 전체가 손그림입니다(해상도 확인 안 함).
   - Octopath Traveler의 HD-2D는 픽셀 스프라이트를 3D 배경 안에 넣고 빛과 카메라로 묶습니다. 제작진도 종이처럼 얇은 스프라이트와 3D 배경을 어울리게 하는 일이 어려웠다고 말합니다([Unreal Engine 인터뷰](https://www.unrealengine.com/developer-interviews/octopath-traveler-ii-builds-a-bigger-bolder-world-in-its-stunning-hd-2d-style)).
   - 나란히 볼 곳: 우리 확대 그림(`img/zoom-blocks.png`), 그리고 Hyper Light Drifter, Octopath Traveler 스크린샷.
4. **크기와 밀도가 맞지 않습니다.**
   - 주인공은 보이는 키가 48px로 화면 높이(270)의 18%입니다. 방은 16×12칸(칸 너비 32)이라 바닥 그림(448×224)이 화면 너비의 93%를 차지합니다. 이렇게 넓은 바닥에 프롭은 책 더미 6개뿐이고, 바닥은 같은 무늬가 반복됩니다(⑤). 그래서 넓고 비어 보입니다.
   - 서가의 책등은 게임 좌표로 30–60px라 주인공과 키가 비슷합니다. 책장이 방 바로 뒤에 거인처럼 서 있는 크기입니다.
   - 비교 게임은 벽, 기둥, 장식, 빛 웅덩이로 바닥을 나누고 시선을 끕니다. 캐릭터 키 비율은 확인 안 함.
   - 나란히 볼 곳: 우리 그림의 ⑤, 그리고 CrossCode, Children of Morta 스크린샷.
5. **빛과 앞쪽 장식이 화면을 묶지 못합니다.**
   - 이 방에는 방 밝기와 광원이 없습니다. 빛은 화면 전체에 같은 색조와 명암을 입혀 서로 다른 그림을 한 장면으로 묶는데, 이 방에서는 그 역할을 하는 것이 없어 원색 책등, 갈색 바닥, 초록 덩굴이 따로 놉니다.
   - 덩굴 앞 장식은 방 한가운데에 서서 주인공과 적 위로 그려지고, 뒤에 누가 있어도 투명해지지 않습니다(③).
   - 앞쪽 장식은 보통 화면 가장자리나 아래쪽에 두고, 캐릭터를 가리면 장식을 흐리게 하거나 캐릭터 윤곽을 보여 줍니다([Automaton 정리](https://automaton-media.com/en/news/do-you-make-the-tree-fade-or-show-the-characters-silhouette-game-developers-discuss-best-way-to-depict-foreground-objects/)). Hades가 어느 방식을 쓰는지는 확인 안 함.
   - 나란히 볼 곳: 우리 그림의 ③, 그리고 Children of Morta, Octopath Traveler 스크린샷.

`img/ours-room.png`의 번호: ① 정면 서가 배경, ② 서가가 밖 바닥을 덮어 뜬 방의 가장자리, ③ 방 가운데의 덩굴 앞 장식, ④ 흐린 블록이 된 배경, ⑤ 같은 무늬가 반복되는 빈 바닥.

## 방 그림이 깨져 보이는 원인

1. **480×270에서 줄였다가 3배로 키웁니다.**
   - 게임은 Godot이 480×270으로 그린 뒤 창(기기 픽셀 1440×810)으로 정확히 3배 키웁니다(`stretch/mode="viewport"`, 실행 중 확인한 최종 변환 3.0).
   - 서가 그림은 1600×900이고, 앱의 "게임 1px당 그림 px" 값(`resolution`)이 2라 게임에서 800×450 크기입니다. 그래서 게임 1px 안에 그림 2×2px이 평균되어 들어가고(Godot이 미리 만든 작은 그림, 밉맵을 씀), 그 1px이 창에서 3×3 블록이 됩니다.
   - 그래서 그라데이션은 계단이 되고, 가는 선은 끊긴 점선이 되며, 일정한 간격의 무늬는 고르지 않게 됩니다. `img/two-paths-crisp.png`가 또렷한 시험 그림의 예입니다. 9px 간격 책등이 4.5 게임 px가 되어 4px과 5px으로 번갈아 그려집니다.
   - 픽셀 아트는 원래 블록이라 같은 처리를 받아도 의도한 모양이지만, 매끄러운 그림은 블록이 "깨짐"으로 보입니다.
   - 같은 그림을 창 해상도에서 바로 그리면 매끄럽게 나옵니다(각 그림의 오른쪽). 이것은 Wave 10 설계(N0)에서 리드가 "게임 화면 해상도는 480×270 그대로"를 고를 때 알고 받아들인 한계입니다. 창 해상도로 그리는 다른 선택지는 기존 픽셀 화면이 바뀔 위험이 있어 미뤘습니다.
2. **시험 그림 자체가 흐립니다.** 서가와 덩굴은 스크립트로 만들며 가우시안 흐림(2.5px, 1.5px)을 넣었습니다(`w10fin/materials/make.py`). 좋은 그림이면 이 흐림은 사라지지만 1번은 남습니다(`img/two-paths-material.png`).
3. **배경이 바닥과 다른 시점입니다.** 정면 서가가 2:1 마름모 바닥 뒤에 있어 공간이 접히지 않습니다. 그림을 잘 그려도 남습니다.
4. **뒤 그림이 방을 띄웁니다.** 쿼터뷰에서 뒤 그림이 밖 바닥을 덮어, 방 둘레의 바닥이 사라지고 판만 남습니다(위 1번 이유).
5. **이 방에서는 패럴랙스가 보이지 않습니다.** 방(448×224)이 화면(480×270)보다 작아서 카메라가 움직이지 않습니다. 주인공을 세 자리로 옮겨 찍었더니 카메라 왼쪽 위가 세 번 모두 (−16, −11)으로, 카메라가 한 번도 움직이지 않았습니다. 패럴랙스(뒤 그림이 카메라 이동의 0.5배만 움직이는 설정)는 카메라가 움직여야 보이므로, 서가는 "멀리 있는 배경"이 아니라 고정된 벽지로 보입니다.
6. **앞 장식의 크기와 자리.** 덩굴은 240×480 그림을 `resolution` 3으로 놓아 게임에서 80×160px, 화면 높이의 59%입니다. 방 안쪽에 세로로 서서 캐릭터 위에 그려지고, 투명한 가장자리의 초록 번짐이 픽셀 바닥 위에 흐린 띠로 남습니다.
7. **창 크기를 바꾸면 배율이 정수가 아닐 수 있습니다.** 배율 방식이 `fractional`이라 창을 키우면 3배가 아닌 배율이 되어 픽셀 크기가 들쭉날쭉할 수 있습니다. 기본 창은 정확히 3배이고, 다른 창 크기는 확인 안 함.

## 고칠 방향

크기: 작음은 지금 기능의 일부를 고치는 일, 중간은 앱과 Godot 애드온을 함께 고치는 일, 큼은 게임 화면 구조나 새 편집 도구가 필요한 일입니다.

### 앱 기능

| 할 일 | 크기 |
|---|---|
| 쿼터뷰 방의 뒤 그림을 밖 바닥 뒤로 돌리거나, 쿼터뷰에서는 "방 아래 공간" 그림(바닥 밑으로 내려다보이는 심연)으로만 쓰게 함 | 작음 |
| 그림을 놓을 때 "게임에서는 480×270으로 줄어 세부가 사라집니다"를 알리고, 방 편집 미리 보기에 실제 게임 해상도 보기를 둠 | 작음 |
| 방이 화면보다 작아 카메라가 서 있으면 "이 방에서는 패럴랙스가 보이지 않습니다"를 알림 | 작음 |
| 앞 그림이 캐릭터를 가리면 반투명해지게 함(애드온과 앱 미리 보기 함께) | 중간 |
| 방 둘레를 어둡게 하는 비네팅을 방 편집에 둠 | 중간 |
| 방 둘레에 벽이나 낭떠러지 가장자리를 그려 넣는 도구 | 큼 |

### 그림과 배치 지침

| 할 일 | 크기 |
|---|---|
| 배경은 바닥과 같은 시점(2:1)으로 그리고, 쿼터뷰에서는 정면 벽지를 쓰지 않음 | 작음 |
| 480×270 게임에 넣을 매끄러운 그림은 처음부터 게임 해상도(`resolution` 1)로 그리고 경계를 또렷하게 함. 큰 그림을 줄여 넣지 않음 | 작음 |
| 앞 그림은 화면 가장자리나 아래쪽에만 두고, 크기는 캐릭터 키의 1–2배 이하로 함(이 문서의 제안 값, 시험해 보지 않음) | 작음 |
| 방에 벽, 기둥, 빛 웅덩이를 넣어 바닥을 나누고, 방 크기를 화면에 맞추거나 카메라가 움직일 만큼 키움 | 중간 |

### 게임 설정

| 할 일 | 크기 |
|---|---|
| 방 밝기와 광원(높이가 있는 3판 방 형식과 2판 방에 이미 있는 기능)을 이 방에도 써서 색을 묶음 | 작음 |
| 창 배율을 정수로 고정(`scale_mode` integer). 창 크기를 바꿔도 픽셀이 고름. 남는 곳은 검은 띠 | 작음 |
| `canvas_items` 늘이기와 정수 배율, 픽셀 스냅으로 매끄러운 층을 창 해상도로 그림. 기존 픽셀 화면이 바뀔 수 있어 Wave 10에서 미룬 일(`docs/design/app-update/followups.md`) | 큼 |

## 비교 표

| 항목 | 먹물 서고 | 비교 게임 |
|---|---|---|
| 시점과 투영 | 바닥 2:1 마름모, 캐릭터는 정면에 가까운 3/4, 배경은 정면 | Bastion·Hades·Into the Breach는 아이소메트릭 계열, CrossCode·Hyper Light Drifter·Children of Morta는 3/4 탑다운. 배경과 바닥이 같은 시점 |
| 방의 틀과 화면 채우기 | 벽 없는 마름모가 어둠이나 서가 위에 뜸 | 지형이 화면 끝까지 이어지거나(Hyper Light Drifter, CrossCode), 뜬 땅이면 가장자리를 같은 시점으로 그림(Bastion). Into the Breach는 8×8 판이 지형 위에 놓이고 UI가 둘레를 채움(판 둘레 그림 확인 안 함) |
| 크기 비율 | 주인공 48px(화면의 18%), 방이 화면 너비의 93%, 프롭 6개 | 재지 못함(스크린샷을 내려받지 못함). 스크린샷 링크로 눈으로 비교 |
| 배경과 깊이 | 정면 서가, 패럴랙스 0.5(이 방에서는 카메라가 서 있어 안 보임), 앞 덩굴은 방 가운데 | 깊이는 아래로 떨어지는 공간. 앞 장식은 가장자리, 가리면 흐리게(일반 기법) |
| 해상도와 혼합 | 480×270, 매끄러운 그림도 같은 격자로 줄였다 키움 | Hyper Light Drifter 480×270, 배경도 픽셀. Hades·Bastion 전부 손그림. Octopath HD-2D는 픽셀 스프라이트와 3D 배경을 빛으로 묶음 |
| 빛과 색 | 이 방은 밝기와 광원 없음. 원색 책등과 갈색 바닥 | Children of Morta와 Octopath는 동적 조명으로 장면을 묶음(세부 확인 안 함) |
| UI와 화면 배치 | 위 양쪽 작은 상자(체력, 방·낱장), 아래 조작 안내 | 재지 못함. 스크린샷 링크로 눈으로 비교 |

## 비교 게임 링크

스토어 스크린샷은 이 문서를 쓰며 열어 보지 못했습니다. 그래서 위 "나란히 볼 곳"의 장면이 각 링크의 첫 스크린샷에 꼭 있다고는 확인 안 함입니다. 게임마다 스토어의 다른 스크린샷도 함께 보세요.

- Hades: [스토어](https://store.steampowered.com/app/1145360/), [스크린샷 1](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1145360/ss_c0fed447426b69981cf1721756acf75369801b31.1920x1080.jpg), [2](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1145360/ss_8a9f0953e8a014bd3df2789c2835cb787cd3764d.1920x1080.jpg)
- Bastion: [스토어](https://store.steampowered.com/app/107100/), [스크린샷 1](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/107100/ss_d66cf246c7aea165da113f92fc184142185d5d1b.1920x1080.jpg), [2](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/107100/ss_12e48f86f7429da252c6895ad337b0ac38560244.1920x1080.jpg)
- CrossCode: [스토어](https://store.steampowered.com/app/368340/), [스크린샷 1](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/368340/ss_32cba6041d0988d0d40e184f1eb103ac0884ce47.1920x1080.jpg), [2](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/368340/ss_5bf282c8d5bef2f479b7e55aed91118245ad213b.1920x1080.jpg)
- Into the Breach: [스토어](https://store.steampowered.com/app/590380/), [스크린샷 1](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/590380/ss_6113590509c195f98fa64cd738df534762e0c358.1920x1080.jpg), [2](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/590380/ss_edc919f964fd053441967b89592bc930a65f4171.1920x1080.jpg), [8×8 판 리뷰](https://gameinformer.com/games/into_the_breach/b/pc/archive/2018/02/26/game-informer-review-into-the-breach.aspx)
- Children of Morta: [스토어](https://store.steampowered.com/app/330020/), [스크린샷 1](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/330020/ss_83a775e3ef93bde16a08d009a0ad1fb1b2a43b76.1920x1080.jpg), [2](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/330020/ss_e7bbfd5607b247a6931f521c397bcd50328d45fc.1920x1080.jpg)
- Octopath Traveler: [스토어](https://store.steampowered.com/app/921570/), [스크린샷 1](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/921570/ss_d9c13a8f046e48ae57a2f2d6d134850410fe4932.1920x1080.jpg), [2](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/921570/ss_ce917ab0bc7a665ee24cc05fa42d7c3901196265.1920x1080.jpg)
- Hyper Light Drifter: [스토어](https://store.steampowered.com/app/257850/), [스크린샷 1](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/257850/ss_e786b1d9c66eb9c61e4da2945fe1d9faeb2af736.1920x1080.jpg), [2](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/257850/ss_19c973259b736f14c4541ba044f3761b39a18737.1920x1080.jpg)
- Eastward: [공식 미디어](https://eastwardgame.com/media/)(스토어 번호 확인 안 함)

## 우리 쪽 그림을 만든 방법

- `img/ours-room.png`, `img/ours-room-nopic.png`: `compare/ink-archive`(끝 확인 복사본 `w10fin`을 복사)에서 시드 1234로 첫 방을 열고, 주인공을 (60,120)에 둔 뒤 게임의 480×270 화면을 저장해 2배로 키움. 그림 없는 쪽은 `map.json`에서 `pictures`만 뺌.
- `img/ours-original-room.png`: 원래 게임(Wave 10 복사본, 기준 커밋)의 `smoke` 검사 캡처 "room_entered".
- `img/zoom-blocks.png`: 같은 캡처의 서가(왼쪽)와 주인공(오른쪽) 60×40 게임 px를 6배로 키움.
- `img/two-paths-*.png`: 그림 일부를 게임 경로(2×2 평균 → 3배 최근접, 왼쪽)와 창 해상도 경로(1.5배 바이큐빅, 오른쪽)로 만듦. 위는 시험 서가 그림, 아래는 흐림 없는 시험 그림.
- 실제 창 화면은 찍지 못했습니다. 화면 캡처가 검게 나왔습니다(화면이 꺼졌거나 잠긴 것으로 봄). 3배 확대가 블록으로 보인다는 것은 앞선 끝 확인 캡처와 Godot의 최종 변환(3.0, 기본 필터 최근접)으로 판단했고, 창이 쓰는 확대 필터는 확인 안 함.
