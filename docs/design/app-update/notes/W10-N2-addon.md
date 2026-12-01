# W10-N2 · 애드온 쪽: 매끄러운 구운 층 재생과 실제 게임 확인

2026-12-01 · 설계 팀원 claude-b-2 · 브랜치 `app/w10-g` 커밋 `99e1b740`(재생), `e2cd2b0e`(N1 astra 리뷰 P2-2·P3)

## 바꾼 것

- `baked_effects.gd`
  - 굽기 기록의 `rendererVersion`을 1과 2 모두 받습니다. 매끄러운 층은 판 2에서만 받고, 판 1 기록에 매끄러운 층이 있으면 그 층을 거절합니다.
  - 매끄러운 층은 칸마다 따로 떼어 밉맵을 만듭니다(`_smooth_frames`). 아틀라스 하나에 밉맵을 만들면 작은 단계에서 이웃 칸 색이 섞이므로 굽기에 칸 여백이 필요 없게 했습니다.
  - 그리기는 N1의 `place_display`가 맡습니다. 배율은 `스킬 scale ÷ resolution`, 필터는 선형+밉맵입니다.
- `README.md`: 표시 방식을 바꾼 뒤 다시 구워야 게임에 반영된다는 것과 판 2 이야기(astra P3).
- `app/tests/fixtures/display-table.gd`(astra P2-2)
  - 필터를 실제 열거값으로 남깁니다(`nearest`, `linear`, 그 밖은 `other-<값>`).
  - 밉맵 없는 원본을 `display_texture()`에 통과시켜 `mipmaps`를 남깁니다.
  - 애드온의 픽셀 필터를 `LINEAR`로 바꾸면 `other-2`, 밉맵 생성을 빼면 smooth 줄 `mipmaps: false`가 나오는 것을 확인했습니다. 구현 팀원에게 출력 변경을 알렸습니다.
- 구운 기록 형식은 구현 팀원(codex-b-2)과 맞췄습니다. 판 2는 매끄러운 층이 있을 때만 쓰고, `display`와 `resolution`은 매끄러운 층 항목에만 씁니다. 크기와 앵커는 구운 px이고, 칸 여백은 없습니다.

바뀐 파일의 sha256: `baked_effects.gd` `d932c5e09d707fa5a71fc2ae618881092cf26971da6ce2fde9409879ce234724`, `README.md` `8ce9564768daeaa7ec51b5042e7951e4d9807d998de1a39bec90fffa92345ebc`.

## 게임 복사본(먹물 서고 `~/agent-lab/games/.wb-overnight/w10/ink-archive`)

- 새 검사 `tests/effect_frames_check.gd`(창 모드)
  - 시드 1234로 첫 방에서 주인공이 도장을 한 번 찍고, 뒤 30프레임을 `effect-NN.png`로 저장합니다.
  - 화면의 구운 이펙트 노드마다 사각형, 필터, 밉맵을 `effect-rects.json`에 적습니다.
  - `smoke`는 명중 순간을 찍는데, 그때는 구운 이펙트가 아직 그려지기 전이라 이 검사가 따로 필요합니다.
- `tests/fixtures/w10-smooth-slash.png`: 시험용 반투명 초승달 시트(128×176 4칸, `resolution` 4로 씀).
- `tests/w10_hand_bake.py`: 같은 형식의 구운 기록을 손으로 만드는 도구입니다. 임시 사본에서만 씁니다.
- `tests/render_smooth_frames.gd`(창 모드): layer-2만 투명 64×64에 그립니다. 앱 무대와 비교할 때 씁니다.
- 애드온 갱신과 위 파일 커밋: `9e2abf4`, `8ed64f4`, `afa9c27`(불씨 광부 애드온 `2a07253`). 손으로 구운 기록과 앱이 구운 기록은 임시 사본에만 넣었고, 복사본의 `slash-1`은 그대로입니다.

## 시험

| 무엇 | 결과 |
|---|---|
| 픽셀 이펙트 프레임 그대로 | `effect_frames_check`를 기준 애드온으로 3번, N2 애드온으로 3번 돌림. 31개 파일(30프레임 + json)이 모두 바이트까지 같음 |
| 기존 `smoke` 캡처 그대로 | 먹물 서고 23장은 3번 모두 같음. 불씨 광부는 아래 "남은 것" 참고 |
| 손으로 구운 매끄러운 층이 게임에 나옴 | 부착점 (144,95)에서 사각형 (144,73,32,44), `linear`, 밉맵 있음, 0–7프레임. 바뀐 픽셀은 모두 배경과 섞인 색(프레임 6: 388px, 이펙트 색 그대로인 픽셀 0) |
| **앱이 구운 기록**이 게임에 나옴(구현 팀원 `/tmp/wb-w10-n2-captures.BNEHs3`, sourceHash `65d0ea8d…`) | 임시 사본에 넣고 같은 검사. 사각형과 화면 30프레임이 손으로 구운 것과 바이트까지 같음 |
| **앱 무대와 같은 자리·크기**(끝 기준 2) | 앱 `drawEffect`의 투명 64×64(부착점 16,32, 나이 0/40/80/120ms)와 Godot `render_smooth_frames`를 비교. 네 장 모두 알파 영역 사각형 차이 ≤ 1px, 무게중심 차이 ≤ 0.05px, 알파 차이 평균 0.02–0.09, 최대 2/255. 반투명 픽셀은 앱 81–375, Godot 87–391(밉맵과 캔버스 축소 방식이 달라 Godot에 알파 1–2짜리가 조금 더 있음) |
| 표 fixture가 틀린 애드온을 잡음 | 픽셀 필터 LINEAR → `other-2`, 밉맵 생성 제거 → `mipmaps: false` |
| 두 게임 헤드리스 | 먹물 서고 `mechanics`, `loop` ok, 불씨 광부 `loop` ok(N1 때와 같은 애드온 경로) |

통과 7, 실패 0, 건너뜀 0. 창 모드 검사도 이 창에서 직접 돌렸습니다. 다시 돌리는 명령(각 복사본 폴더에서, `G=/Applications/Godot_mono.app/Contents/MacOS/Godot`):

```sh
$G --fixed-fps 60 --path . --script res://tests/effect_frames_check.gd -- --shots=<out>
$G --path . --script res://tests/render_smooth_frames.gd -- <out>   # slash-1에 매끄러운 층이 있는 사본에서
```

## 남은 것

- **불씨 광부 `smoke` 캡처가 가끔 달라집니다.** N2 애드온으로 6번 중 2번, 장수가 21에서 38로 늘고 중간(321프레임, 1553프레임)부터 달랐습니다. 기준 애드온으로는 8번 모두 같았습니다. 바로 이어서 두 애드온을 번갈아 3번씩 돌렸을 때는 6번 모두 기준과 같았습니다. 바꾼 코드는 픽셀 층에서 이전과 같은 값을 쓰고 시간이나 난수를 쓰지 않습니다. 그래서 다른 팀원의 무거운 시험과 겹친 실행에서 생긴 차이로 봅니다. 다만 원인은 찾지 못했습니다. 끝 확인 때 두 애드온으로 몇 번씩 다시 돌려 보기를 권합니다.
- 실제 앱 화면에서 사용자가 시트를 가져와 굽는 흐름은 끝 확인에서 봅니다. 위 비교는 앱의 굽기 코드와 무대 그리기 코드를 직접 돌린 결과입니다.

## 손댄 파일

- `godot/addons/workbench_play/baked_effects.gd`, `README.md`, `app/tests/fixtures/display-table.gd`
- `docs/design/app-update/notes/W10-N2-addon.md`(이 노트)
- 게임 복사본: 먹물 서고 `addons/workbench_play/*`, `tests/effect_frames_check.gd`, `tests/fixtures/w10-smooth-slash.png`, `tests/w10_hand_bake.py`, `tests/render_smooth_frames.gd` / 불씨 광부 `addons/workbench_play/*`
