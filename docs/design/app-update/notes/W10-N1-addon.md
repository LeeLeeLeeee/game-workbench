# W10-N1 · 애드온 쪽: 표시 규칙 도우미와 표 시험 스크립트

2026-12-01 · 설계 팀원 claude-b-2 · 브랜치 `app/w10-g` 커밋 `1f292209`

## 바꾼 것

- `godot/addons/workbench_play/baked_effects.gd`
  - 새 정적 함수 셋(W10-N0 2절의 규칙). `display_of(entry)`는 `display`, `resolution`을 읽어 `{smooth, resolution}`을 돌려줍니다. 필드가 없으면 픽셀·1이고, 앱이 거절할 값이면 `{}`입니다. `place_display(sprite, display, anchor, scale, flip)`은 오프셋, 배율(`scale ÷ resolution`, 뒤집으면 x 음수), 필터를 놓습니다. `display_texture(texture, smooth)`는 매끄러운 그림에 밉맵을 만들어 줍니다.
  - 구운 층을 만드는 자리(`step`)가 이 도우미를 씁니다. 픽셀 층은 이전과 같은 값(최근접, `offset = -anchor`, `scale = 스킬 scale`)이 나옵니다. `display_of`가 거절한 층은 읽지 않습니다(`_read_bake`). 지금 굽기 기록에는 이 필드가 없어 모두 픽셀입니다. 판 2와 매끄러운 층 재생은 N2입니다.
- `godot/addons/workbench_play/README.md`: 구운 이펙트 문단 뒤에 표시 방식 한 문단.
- `app/tests/fixtures/display-table.gd`(새 파일): 표 시험의 Godot 쪽. 입력 JSON의 경우마다 `Sprite2D`를 `place_display`로 놓고 전역 사각형과 필터를 한 줄 JSON으로 냅니다. 입출력은 파일 머리 주석에 있습니다.
- `map.gd`는 바꾸지 않았습니다. 방 그림 도우미는 N3에서 넣어 해시를 한 번만 바꿉니다(N0 5절에서 옮김).

구현 팀원(codex-b-2)에게 fixture 규격, 허용 오차 1e-4(Godot `Vector2`가 32비트), 바뀐 두 파일의 sha256을 보냈습니다.

| 파일 | sha256 |
|---|---|
| `baked_effects.gd` | `aa537944cf66d6f7c1e774cc133b04327c08fec70d4bcf08340d83a605a6254b` |
| `README.md` | `176d78a1ee6b0aaa3d26be92d3c6db1bd9607251566413e066223ff77b6592af` |

## 시험

| 무엇 | 명령 | 결과 |
|---|---|---|
| 표 스크립트(헤드리스) | 임시 게임에 애드온과 fixture를 복사하고 `Godot --headless --path <game> --script res://display-table.gd -- input.json` | 6경우 모두 손 계산과 같음. 예: smooth 2.5, 256×128, 앵커 (40,100), 자리 (100.25,50.75), 배율 1.5, 뒤집기 → (−29.35, −9.25, 153.6, 76.8). pixel에 resolution 2는 `null` |
| 밉맵 확인(창 모드) | 480×270 `viewport` 늘이기·`gl_compatibility` 시험 프로젝트에 1px 흑백 줄무늬 256px을 0.3배로 그림 | 밉맵 없음 `[128, 212, 43, …]`(깨짐), 밉맵 있음 `[128, 128, …]`(고른 평균) |
| 기존 화면 그대로(창 모드) | 아래 캡처 명령. 기준(main 애드온) 두 번, 새 애드온 한 번 | 기준 두 번이 서로 같음(캡처가 매번 같게 나옴). 새 애드온도 기준과 같음: 먹물 서고 23장, 불씨 광부 21장, 바이트까지 같음. 두 `smoke`의 `ok` true, 스크립트 오류 없음 |
| 먹물 서고 헤드리스 | `--headless --script tests/mechanics.gd`, `--headless --fixed-fps 60 -- --check=loop --seed=1234` | `"failed": []`, `loop` ok true |
| 불씨 광부 헤드리스 | `--headless --fixed-fps 60 -- --check=loop --seed=1234` | ok true |

통과 7, 실패 0, 건너뜀 0. 창 모드 캡처도 이 창에서 직접 돌렸습니다. 리드가 다시 돌릴 때는 아래 명령을 씁니다(각 게임 복사본 폴더에서, `G=/Applications/Godot_mono.app/Contents/MacOS/Godot`).

```sh
cd ~/agent-lab/games/.wb-overnight/w10/ink-archive && $G --fixed-fps 60 --path . -- --check=smoke --seed=1234 --out=<out>/ink.json --shots=<out>/ink
cd ~/agent-lab/games/.wb-overnight/w10/ember-miner && $G --audio-driver CoreAudio --fixed-fps 60 --path . -- --check=smoke --seed=1234 --out=<out>/ember.json --shots=<out>/ember
```

기준 캡처는 게임 복사본의 기준 커밋(먹물 서고 `0562ba2`, 불씨 광부 `9aa2270`)에서 뜹니다. 새 애드온을 넣은 복사본 커밋은 먹물 서고 `16694bc`, 불씨 광부 `e34dce3`입니다. 비교는 파일 이름별 바이트 비교입니다.

## 남은 것

- 표 시험의 Playwright spec과 앱 `displayRect`는 구현 팀원이 맡습니다. spec이 들어오면 앱 쪽 식만 바꿨을 때 실패하는지 같이 봅니다.
- `display_texture`는 N2에서 구운 시트 전체(아틀라스)에 씁니다. 밉맵의 작은 단계에서 이웃 칸 색이 섞일 수 있어, N2 굽기에서 칸 사이에 투명 여백을 둘지 봅니다.

## 손댄 파일

- `godot/addons/workbench_play/baked_effects.gd`, `godot/addons/workbench_play/README.md`
- `app/tests/fixtures/display-table.gd`
- `docs/design/app-update/notes/W10-N0.md`(리드 결정 기록), `W10-N1-addon.md`(이 노트)
- 게임 복사본 두 곳의 `addons/workbench_play/baked_effects.gd`, `README.md`
