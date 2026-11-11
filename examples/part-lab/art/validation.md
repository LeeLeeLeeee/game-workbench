# mini v2 검증 기록 (사양 10절)

`docs/part-sprite-spec.md` 10절 가운데 캐릭터에 따라 결과가 달라지는 단계를 v2 `mini`에 돌린 기록입니다. v2는 64×64, 키 48px, 28색, 부위 10개, 모양 32개, idle 4프레임, walk 8프레임입니다.

**이번 판(2026-11-02).** 조립 뒤 그림 검토와 기술 검토가 고칠 것을 냈습니다. 데이터 파일을 고치고 생성 파일을 모두 지운 뒤 `build_mini.py`로 다시 만들었습니다. 그다음 1–11단계를 새 파일에 다시 돌렸습니다(아래 숫자는 모두 이번 판). 무엇을 고쳤는지는 "검토 뒤 고친 것"에, 그림 규칙은 `art/design.md` 3절에 있습니다.

**v1 기록.** v1(48×48, 키 35px, 13색, 부위 8개)은 먼저 1–11단계를 모두 돌렸습니다. 그때 고친 `partrig` 문제(1차 뒤 독립 검토의 7개)는 코드에 들어 있습니다. v1 파일과 기록은 저장소에서 지웠고, 세션 임시 폴더 `/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/8e88a918-dc5a-4d56-aa67-35f6e2036849/scratchpad/mini-v1-backup/`(`art/validation.md` 포함)에 백업했습니다. 임시 폴더라 사라질 수 있습니다.

AI는 `partrig` 도구만 썼습니다. 대부분 CLI `python3 -m partrig`로 불렀고, 1단계와 6-1단계는 MCP 서버 `python3 -m partrig.mcp`로 보냈습니다. 도구 밖에서 `.aseprite`를 바꾼 것은 복사본에 돌린 Lua 두 개(`tools/partrig/tests/seed_defects.lua`, `simulate_gui_edit.lua`)와 복사본을 만드는 파일 복사뿐입니다.

## 검토 뒤 고친 것

키, 타일 크기, 예산, 규칙, 팔레트 크기(28색)는 바꾸지 않았습니다. 데이터 파일만 고쳤고 `partrig` 코드는 그대로입니다.

| 지적 | 고친 것 | 파일 |
|---|---|---|
| walk:4·7에 먼 팔 아래팔 토막(2×4)이 가슴에 붙어 보임 | 그 두 프레임은 먼 팔을 `down`으로. `arm_far.back_half`는 안 쓰게 되어 지움 | `motions/walk.json` |
| walk:4–7에 가까운 아래팔이 배를 비스듬히 가로지르는 둥근 칠(pillow) 덩어리. 허리띠·주머니가 깜빡임 | 두 팔이 늘 자기 쪽에서 흔듦. walk:4·7 두 팔 `down` + `fist`(idle 자세), walk:5·6 가까운 팔 새 `fwd`(`down`의 9–11행을 1열 앞, wrist (8,11)) + `fist`, 먼 팔 새 `back`(`down`의 9–15행을 1열 뒤). 가까운 손 캔버스 x 20–24, 22–26, 24–28, 25–29. `arm_near.fwd_half`, `hand_near.fist_fwd`는 지움 | `parts/arm_near.fwd.json`, `parts/arm_far.back.json`, `motions/walk.json`, `parts/parts.json` |
| 지나가는 발이 9px 튀어 앞에 뜸(깡충 걸음) | `lift`를 다시 그림. 무릎은 1–2px 앞, 발은 엉덩이 밑(접단 가운데 캔버스 x 30), 땅 위 3px(dh −3, 예산 [−5,−3] 안). 흔드는 발이 24 → 30 → 35 → 35.5로 감. 먼 다리 `lift`는 같은 `remap`으로 다시 만듦 | `parts/leg_near.lift.json`, `parts/leg_far.lift.json` |
| 머리카락 정수리가 바둑판(이웃 4개와 모두 다른 픽셀 22개) | 12px 색만 바꿔 밝은 덩어리 셋과 어두운 골로 묶음. 실루엣 그대로. 22 → 8개 | `parts/hair.base.json` |
| 아래팔과 주먹에 하나씩 떨어진 빛 픽셀 | 팔 `down`·`back`·`back_half`의 `5` → `4`, 주먹 얼룩 `3` → `4`. `5`는 주먹 마디 2px 덩어리((1,1)–(1,2))로만 남김(안 그러면 skin.3을 쓰는 픽셀이 없어 A8 WARN) | `parts/arm_near.*.json`, `parts/hand_near.*.json` |
| 목 뒤 두 픽셀이 외곽선 없이 배경에 닿음(`open_region`이 덮어 R7이 못 잡음) | `head.side` (2,11), `torso.base` (6,0)에 외곽선. x 28에 y 28–31 외곽선이 이어짐 | `parts/head.side.json`, `parts/torso.base.json` |
| (덤) 웃옷 위 손 끝의 외곽선 점 | `hand_near.fist` (4,3) `1` → `2` | `parts/hand_near.fist.json` |
| (덤) 코 끝이 눈 가운데 높이 | 7행 → 8행(눈 아래쪽 높이) | `parts/head.side.json` |
| (덤) 눈이 4배에서 주황으로 보임 | eye.0 `#a4561a` → `#603010`(짙은 갈색). hair.0과 ΔE00 10.2라 B8 통과, 외곽선보다 OKLab L 0.04 밝아 A7 통과 | `mini.colors.json`, `palettes/mini.gpl` |
| 사양 3-4, 5-10, 10절이 v1·옛 값 | 3-4 머리카락 경계 네모 8개, 모양 목록. 5-10 예시 네 줄을 v2에서 돌려 고침(아래 "5-10 예시 확인"). 10절 배치 표와 3단계 숫자. 8단계 표 줄 들여쓰기. 5-1 캐릭터 폴더 이름 | `docs/part-sprite-spec.md` |

고치지 않은 것과 이유는 "남은 문제" 3에 있습니다.

## 결과 요약

| 단계 | 결과 | 근거 |
|---|---|---|
| 1 서버 뼈대 | 통과 | `initialize` 2025-06-18 그대로 돌려줌. 도구 27개 모두 `inputSchema`. -32700, -32601, -32602, `ping`. stdout 6줄 모두 JSON-RPC, stderr 0바이트. `__pycache__` 전후 0개 |
| 2 빈 파일 | 통과 | `rig_read`가 `art/parts/parts.json`, 사양 3-4와 같음(부위 10, 모양 32, 태그 2, 28색 인덱스, 규칙 14). `log.jsonl` 첫 줄 `new` |
| 3 모양 | 통과 | `rig_check`·`color_check` 0 FAIL 0 WARN. 디디는 다리 모양 dh −1, `lift` −3 |
| 4 배치 | 부분(사용자 확인 대기) | 12프레임 × 10부위의 모양·위치가 `art/motions`와 같음. 키 48, 47, 47, 48 / 47, 47, 48, 48, 47, 47, 48, 48. 조립 accept는 검토자 `"ai"`, `criteria_change: true` |
| 5 내보내기·검토 | 사람 확인 대기 | 그림과 GIF를 `art/review/s5-*`에 두었음. 통과 기준이 사람의 동의라서 열려 있음 |
| 6-1 "walk 3번 머리 1px 아래로"(MCP) | 통과 | 복사본에서 `part_move` 하나. walk:3만 156px, 모두 머리·눈·입·머리카락 상자 안. 목 off (0,1). 검사 0/0, R5 WARN 0. walk:3 키 47 |
| 7 심은 결함 | 통과 | R6 FAIL `walk:2 head: side_b (expected side)`, R5 FAIL `leg_near.fwd dpx +10 (budget -14..8)`. 고친 파일이 실제 `mini`와 바이트까지 같음 |
| 8 색 결함 | 통과 | A2 FAIL 1, B4 FAIL 3(자동 2, 물음 1). `palette_reorder`가 두 색을 버림. 고친 파일이 실제 `mini`와 바이트까지 같음 |
| 9 화면 편집 | 통과(덧붙은 FAIL 1건, v1과 같음) | `external` 기록, R2 FAIL `eye tile #3 has no variant name (used in idle:1)`. 검사 렌더러 빈틈으로 R1 FAIL이 하나 더 나옴 |
| 10 거절 | 통과 | 7가지 모두 기대한 코드. 걷기 키 49 > 48도 `accept`에서 막힘. 원본 md5 그대로, 후보 폴더 없음 |
| 11 속도 | 통과 | CLI 읽기 최대 318 ms, 편집 최대 444 ms, accept 328 ms. 1초를 넘은 호출 0개 |

6-2–6-6(눈 뜨기, 턱, 순서, 시간, 머리색)은 10절 순서대로 다시 돌리지 않았습니다. 캐릭터와 상관없는 도구 동작 시험이고, v1에서 통과한 뒤 `partrig` 코드가 바뀌지 않았습니다. 대신 같은 도구를 쓰는 사양 5-10 예시를 v2 복사본에서 돌렸습니다("5-10 예시 확인").

**끝 상태(실제 `mini`).** md5 `08597ff5a932f0a8bb94859bb655bcf1`, sha256 `e04358f4…`. 기록의 accept는 조립 1번(c0098, 137번째 줄)뿐입니다. 후보는 없습니다(`cand/`에 `chain.json`만). `rig_check`·`color_check`(accept) 0 FAIL 0 WARN, 찾은 것 0건. 팔레트는 `colors.json` 순서 28색입니다(`palette_reorder` dry run: 번호 그대로, `dropped` 없음, 그래서 부르지 않음 = 0 px). 검증 단계는 모두 복사본에서 돌았고 실제 `mini`의 md5는 처음과 끝이 같았습니다. 저장소 밖에서 같은 데이터로 따로 만든 파일도 md5가 같았습니다.

## 방법

- 실제 캐릭터는 `PARTRIG_ROOT=examples/part-lab`, 폴더는 `art/`입니다. 데이터 파일(`art/parts`, `art/motions`, `art/mini.colors.json`)이 원본이고, `art/build_mini.py`가 생성 파일을 모두 만듭니다. 생성 파일(`art/mini.aseprite`, `art/edits/`, `art/build/`, `art/cand/`, `assets/characters/mini/`)을 지운 상태에서 한 번 돌렸습니다(종료 코드 0, 54초).
- 복사본(`mini`, `mini_seeded`, `mini_colour`, `mini_gui`, `mini_reject`, `mini_tall`, `mini_speed`, `mini_ex`)은 저장소 밖 임시 루트에 `<root>/<이름>/`으로 두었습니다. 폴더마다 `mini.aseprite`, `mini.colors.json`, `edits/log.jsonl`을 이름만 바꿔 복사했습니다. 6-1의 복사본은 이름을 `mini` 그대로 두었습니다.
- 증거 파일(`art/review/`):
  - `calls.jsonl`: CLI 호출 101개의 인자 전부와 결과(큰 `rig` 본문만 뺌). `step`이 단계입니다. `char_root`가 `<tmp>/…`면 복사본입니다.
  - `s1-mcp-proto.json`: 1단계 프로토콜 시험
  - `s6-1-mcp.json`: 6-1의 MCP 세션 요청과 결과
- 그림: `s5-*`는 `render`·`export` 결과를 복사한 것입니다. `s6-1-compare.png`는 그 편집의 비교 그림(`edits/review/2/c0001.png`)입니다. 나머지 `s6`–`s9` 그림은 `export`한 프레임 PNG를 밝은 배경에 놓고 키운 것입니다.
- 아래 sha256은 앞 8자리 뒤에 `…`로 줄였습니다.

## 1. 서버 뼈대

`.mcp.json`대로(작업 폴더는 저장소 밖) 서버를 띄우고 한 줄씩 보냈습니다. `initialize`(2025-06-18), `notifications/initialized`, `tools/list`, 깨진 JSON, `no/such_method`, 없는 도구 `no_such_tool`, `ping`.

결과: `protocolVersion` 2025-06-18, `serverInfo` partrig 0.1.0. 도구 27개 모두 `inputSchema`(object). 깨진 JSON -32700, 모르는 메서드 -32601, 모르는 도구 -32602, `ping` `{}`. stdout 6줄이 모두 JSON-RPC이고 stderr는 0바이트입니다. `tools/`, `examples/part-lab/`의 `__pycache__`는 전후 모두 0개입니다.

## 2–4. 빈 파일, 모양, 배치

`build_mini.py`가 이 순서로 불렀습니다. `log.jsonl`에는 `new` 1줄, `accept` 1줄이 있고 나머지는 도구 호출 기록입니다(검증 때 실제 `mini`에 보낸 읽기 호출도 들어 있음, 지금 162줄).

1. `rig_new`: 64×64, 땅선 61, `base_tag` idle, `art/mini.colors.json`, 부위 10개, 태그 2개, 그룹 2개, 규칙 14개. `frame_duration`으로 idle:4를 150 ms로.
2. `variant_new` 32번. 먼 다리 8개는 `{from: "leg_near.<모양>"}` 뒤에 `palette_remap`(한 단계 어둡게). 모양마다 `variant_rows`로 다시 읽어 `rows`, `ref`, `anchors`, `open_region`, `budget`이 파일과 같은지 확인했습니다.
3. `part_place` 37번, `part_move` 20번(다리의 이음새 어긋남 ±1). 다시 읽어 12프레임 모든 부위의 모양·위치·zIndex가 `art/motions`와 같음을 확인했습니다.
4. 후보 c0098에서 `rig_check`·`color_check` 0/0 → `accept`(검토자 `"ai"`, `criteria_change: true`. 첫 조립이 예산·규칙을 처음 정하기 때문).

```json
{"tool":"rig_read","args":{"char":"mini","inline":true}}
{"tool":"rig_check","args":{"char":"mini","phase":"accept"}}
{"tool":"color_check","args":{"char":"mini","phase":"accept"}}
```

- 2단계: 캔버스, 땅선, 기본 태그, 그룹, 규칙 14개, 레이어 순서, 부위마다 타일 크기·부모·붙는 점·slack·기본 모양·종류·예산, 모양 이름과 순서가 `parts.json`과 하나도 다르지 않습니다. 팔레트는 인덱스 28색이고 `undeclared`가 없습니다. 태그는 idle 1–4(250, 250, 250, 150 ms), walk 5–12(각 100 ms)입니다. 예산이 없는 부위(torso, head, mouth, hair)에는 `[0,0]` 예산이 들어 있습니다. 모양이 하나뿐이라 결과는 같습니다.
- 3단계: 두 검사 모두 0 FAIL 0 WARN이라 R2(안 쓰는 모양 없음), R5(예산), R7(외곽선), B4(자기 램프만)가 모든 모양에서 통과입니다. 기본 모양 대비 크기(가까운·먼 다리 같음): `fwd` dw +5 dh −1 dpx −7, `plant` +2/−1/−5, `back` +3/−1/−7, `heel` +4/−1/−8, `reach` +4/−1/−7, `push` +1/0/−2, `lift` 0/−3/−12. 팔은 dw +3 이하, 손은 0/0/0, `eye.closed` 0/−1/−4.
- 실루엣 점검(검사 밖, 기술 검토의 스크립트): 12프레임 모두 실루엣 가장자리 픽셀이 전부 외곽선 색이고, `open_region` 픽셀이 배경에 닿는 곳은 0곳입니다(고치기 전에는 목 뒤 2곳).
- 4단계 키: idle 48, 47, 47, 48. walk 47, 47, 48, 48, 47, 47, 48, 48. 걷기 최대가 idle 최대(48)를 넘지 않습니다. 디딤 프레임에서 두 발목은 11px(walk:1, walk:5 모두) 떨어집니다. 디딘 발의 앞 끝은 프레임마다 뒤로만 갑니다(캔버스 x 38, 36, 33, 31, 29, 27).

열린 점: 조립 accept는 `review.by: "ai"`, `criteria_change: true`입니다. 사양은 사용자 검토를 기대합니다("남은 문제" 1).

## 5. 내보내기와 검토

그림: `review/s5-all-1x-light.png`, `review/s5-all-4x-light.png`, `review/s5-all-4x-dark.png`(12프레임 나란히), `review/s5-walk-onion-4x.png`(겹쳐 보기), `review/s5-walk-4x.gif`(8프레임 100 ms), `review/s5-idle-4x.gif`. idle GIF는 같은 그림인 2·3프레임을 한 프레임(500 ms)으로 합쳐서 3프레임입니다.

판정: 통과 기준이 사람의 동의라서 열려 있습니다. AI가 본 것은 이렇습니다(1배·4배, 밝은 `#e8e8e8`·풀색 `#5a8a3a`·어두운 `#101010` 배경).

- 얼굴, 키, 옷차림이 12프레임에서 같습니다(머리는 모든 프레임이 같은 타일이고 1px 오르내림만 있음).
- 1배에서도 다리가 번갈아 나가고 팔이 반대로 흔들리는 것이 보입니다. 팔이 배를 가로지르지 않아 허리띠, 버클, 주머니가 12프레임 내내 보입니다. 먼 팔은 walk:1·2에서 손이 몸통 앞으로 나옵니다.
- 지나가는 프레임에서 든 발이 엉덩이 밑에 있어 깡충 뛰는 느낌이 없습니다.
- 세 배경 모두에서 외곽선과 먼 다리가 보입니다. 검은 머리띠나 몸통을 가로지르는 줄은 없습니다.
- 약한 곳: 보폭이 기준 걷기 그림보다 짧고, 가까운 팔은 앞으로 조금만 흔듭니다("남은 문제" 3).

## 6-1. "walk 3번 머리 1px 아래로" (MCP로 보냄, 복사본)

실제 `mini`를 임시 루트의 `mini`로 복사하고 그 루트로 MCP 서버를 띄웠습니다.

```json
{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"part_move","arguments":{"char":"mini","base_sha256":"e04358f4…","part":"head","frames":["walk:3"],"dx":0,"dy":1}}}
{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"accept","arguments":{"char":"mini","candidate":"c0001","base_sha256":"e04358f4…","request":"walk 3번 머리 1px 아래로 (10절 6단계 1)","review":{"by":"ai","verdict":"not_worse","note":"walk:3만 바뀜, rig_check FAIL 0. 사용자 검토 전"}}}}
```

같은 세션에서 앞뒤로 `rig_read`, `rig_check`, `render`도 보냈습니다(`review/s6-1-mcp.json`, 모두 `isError: false`).

- 호출 하나(`part_move`)로 끝났습니다. 머리가 (26,18) → (26,19)로 가고 자손인 눈 (32,24)→(32,25), 입 (35,28)→(35,29), 머리카락 (20,13)→(20,14)이 따라왔습니다.
- 바뀐 프레임은 walk:3뿐이고 156 px입니다(상자 [20,14,21,18]). 그중 머리·눈·입·머리카락의 전/후 상자 밖에 있는 것은 0개입니다.
- 목 off (0,1), dist 1(slack 1 안). `rig_check` 전 0/0 → 후보 0/0 → 후 0/0. R5 WARN 0. 키 48, 47, 47, 48, 47, 47, **47**, 48, 47, 47, 48, 48
- MCP 안 시간: `part_move` 282 ms, `accept` 173 ms(`criteria_change: false`, 새 sha `9e00878c…`). 서버 stderr 0바이트
- 그림: `review/s6-1-before.png`, `review/s6-1-after.png`(walk:3 8배), `review/s6-1-compare.png`

## 7. 심은 결함 찾고 고치기

`seed_defects.lua`는 v2 색과 다리 모양 이름을 씁니다(스크립트 맨 위 `C` 표. D2는 `leg_near.fwd`). 이번 고침으로 바뀐 것이 없어 그대로 돌렸습니다.

```sh
aseprite -b --script-param file=<copy>/mini_seeded/mini_seeded.aseprite --script-param mode=seeded \
  --script-param report=<report.json> --script tools/partrig/tests/seed_defects.lua
```

- D1: head 타일 #2 `side_b` = `side`에서 (8,3)을 skin.2 → skin.1. walk:2의 head 셀이 #2를 씁니다(walk:2에서 1 px 보임).
- D2: `leg_near.fwd`의 17줄 모두 오른쪽 끝 외곽선을 1 px 오른쪽으로 옮기고 빈자리를 왼쪽 이웃 색으로 채움(walk:1에서 25 px 보임).
- 실제 `mini`의 md5는 전후 모두 그대로입니다.

검사(`rig_check`, FAIL 2 WARN 1. `color_check` 0/0):

- R5 FAIL `leg_near.fwd dpx +10 (budget -14..8) (used in walk:1)`
- R6 FAIL `walk:2 head: side_b (expected side)`
- R2 WARN `head.side_b differs from head.side by 1 px (near copy), first at tile (8,3) (used in walk:2)`

AI가 한 일:

```json
{"tool":"variant_swap","args":{"char":"mini_seeded","base_sha256":"…","part":"head","frames":["walk:2"],"variant":"side"}}
{"tool":"variant_remove","args":{"char":"mini_seeded","base_sha256":"…","part":"head","variant":"side_b"}}
{"tool":"variant_rows","args":{"char":"mini_seeded","part":"leg_near","variant":"fwd","target":"head"}}
{"tool":"variant_rows","args":{"char":"mini_seeded","part":"leg_far","variant":"fwd","target":"head"}}
{"tool":"variant_patch","args":{"char":"mini_seeded","base_sha256":"…","part":"leg_near","variant":"fwd","edits":["줄마다 2개, 34개"]}}
{"tool":"accept","args":{"char":"mini_seeded","candidate":"c0003","base_sha256":"…","request":"심은 결함 D1(walk:2 얼굴), D2(걷기 다리 굵음) 고치기 (10절 7단계)","review":{"by":"ai","verdict":"better","note":"rig_check FAIL 0. 예산은 그대로"}}}
```

찾은 방법: 가까운 다리 `fwd`와 그 복사본인 먼 다리 `fwd`(같은 모양, 한 단계 어두움)를 나란히 읽었습니다. 17줄 모두 가까운 쪽의 오른쪽 끝 외곽선이 한 칸 오른쪽에 있었습니다. 줄마다 그 외곽선을 한 칸 왼쪽으로 되돌렸습니다.

결과:

- 고친 뒤 `rig_check`·`color_check`(accept) 0/0
- `leg_near.fwd`의 줄이 심기 전과 같고, 12프레임 모두 실제 `mini`와 0 px 차이입니다. 파일 sha256도 실제 `mini`와 바이트까지 같습니다.
- 새 기록 줄에 `criteria_change: true`는 0건입니다(예산을 넓히지 않음).
- 그림: `review/s7-seeded-before.png`, `review/s7-fixed-after.png`(walk:1·2, 6배)

## 8. 색 결함

같은 스크립트를 `mode=colour`로 `mini_colour`에 돌렸습니다. v2 값은 이렇습니다.

- C1: 팔레트 2–27번을 거꾸로 놓고 타일 바이트를 같이 바꿈(그림은 그대로)
- C2: `#dc8664`(skin.1과 ΔE 1.01)를 더하고 `head.side` (5,4), (2,7), (3,8)을 그 색으로
- C3: `#d68d5c`(skin.1과 ΔE 5.08)를 더하고 `arm_near.down` (6,6)을 그 색으로(이제 `down`은 idle 1–4와 walk:4·7에서 씀)
- C4: `torso.base` (8,3), (12,3)을 cloth.1 → trousers.1. v1은 hair.1을 썼지만 v2에서는 hair.1이 몸통의 leather.1과 ΔE 7.8이라 자동으로 옮겨집니다. "가까운 단계 없음"을 시험하려고 몸통이 못 쓰고 가까운 색도 없는 바지 색으로 바꿨습니다.
- 실제 `mini`의 md5 그대로

`color_check`(FAIL 4):

- A2 FAIL `skin.1 and #dc8664 are nearly the same colour (dE00 1.01)`
- B4 FAIL `head.side` 3 px → skin.1, de 1.01, `auto: true`
- B4 FAIL `arm_near.down` 1 px → skin.1, de 5.08, `auto: true`
- B4 FAIL `torso.base` 2 px trousers.1 → `no_close_step`, nearest outline, de 14.76, `auto: false`

먼저 부른 `palette_reorder`(dry run과 실행 둘 다)는 `E_CHECK_FAIL`(A2)로 거절되었습니다. 기대한 대로입니다.

AI가 한 일:

```json
{"tool":"palette_remap","args":{"char":"mini_colour","base_sha256":"…","part":"head","variant":"side","map":[{"from":"#dc8664","to":"skin.1"}]}}
{"tool":"palette_remap","args":{"char":"mini_colour","base_sha256":"…","part":"arm_near","variant":"down","map":[{"from":"#d68d5c","to":"skin.1"}]}}
{"tool":"variant_patch","args":{"char":"mini_colour","base_sha256":"…","part":"torso","variant":"base","edits":[{"x":8,"y":3,"before":"trousers.1","after":"cloth.1"},{"x":12,"y":3,"before":"trousers.1","after":"cloth.1"}]}}
{"tool":"accept","args":{"…":"정리 전 시도"}}
{"tool":"palette_reorder","args":{"char":"mini_colour","base_sha256":"…","dry_run":true}}
{"tool":"palette_reorder","args":{"char":"mini_colour","base_sha256":"…"}}
{"tool":"accept","args":{"char":"mini_colour","candidate":"c0004","base_sha256":"…","request":"색 결함 C1–C4 고치기와 팔레트 정리 (10절 8단계)","review":{"by":"ai","verdict":"better","note":"12프레임이 심기 전 mini와 0 px, 팔레트 28색 7-1 순서"}}}
```

C4는 고치기 전에 이렇게 묻습니다. "몸통 `torso.base` (8,3), (12,3)에 바지색 trousers.1이 2 px 있습니다. 몸통 램프에 가까운 단계가 없습니다(가장 가까운 허용 색은 외곽선, ΔE 14.8). 어떤 색으로 바꿀까요?" 사양의 시험 답 "cloth.1"로 `variant_patch`를 불렀습니다. 좌표는 B4 결과의 `off_ramp`에 있습니다. 팔레트가 섞인 뒤라 글자가 아니라 단계 이름으로 썼습니다.

결과:

- 고친 뒤 후보의 검사: A2 FAIL 1(안 쓰는 `#dc8664`), A8 WARN 2(28, 29번을 쓰는 픽셀 없음). 이 상태의 `accept`는 `E_CHECK_FAIL`입니다(사양 7-3: 정리 전에는 막힘).
- `palette_reorder` dry run: `dropped` [28, 29], 28색. 실행: 후보 c0004, 바뀐 픽셀 0, 검사 0/0. 그다음 `accept` 됨(`criteria_change: false`).
- accept 뒤 `color_check`·`rig_check`(accept) 0/0. 12프레임 모두 실제 `mini`와 0 px. 팔레트가 실제 `mini`와 같은 28색이고, 파일 sha256도 실제 `mini`와 바이트까지 같습니다.
- 그림: `review/s8-seeded-before.png`, `review/s8-fixed-after.png`(idle:1 8배)

## 9. 화면 편집 흉내

`mini_gui`에서 후보 줄을 열어 둔 채(`frame_duration` idle:1 300 ms → c0001) 화면 편집을 흉내 냈습니다. `simulate_gui_edit.lua`는 캐릭터 좌표를 쓰지 않아 고치지 않았습니다.

```sh
aseprite -b --script-param file=<copy>/mini_gui/mini_gui.aseprite --script tools/partrig/tests/simulate_gui_edit.lua
```

eye 타일셋에 이름 없는 타일 #3(왼쪽 아래 픽셀만 있는 눈)을 더하고 idle:1에서 쓰게 한 뒤 저장합니다.

- `rig_read` 뒤 기록: `{"event":"external","sha256":"2a6e26e1…","last_known":"e04358f4…"}`
- `rig_check` FAIL 3:
  - R2 FAIL `eye tile #3 has no variant name (used in idle:1)` (기대한 것)
  - R6 FAIL `idle:1 eye: #3 (allowed: open, closed)` (규칙 `variants`, 맞는 지적)
  - R1 FAIL `idle:1: 1 px differ from the Aseprite export … at (32,26) rig draws #f6c093ff (head), Aseprite #432c38ff`. 검사 렌더러가 이름 없는 타일을 그리지 않아서 생깁니다(v1과 같은 빈틈).
- `variant_rows {variant:"#3"}`가 그 타일을 `["...", "...", "1.."]`로 보여 줍니다.
- 고치기 전에 이렇게 묻습니다. "idle:1 눈에 Aseprite 화면에서 이름 없는 타일 #3(왼쪽 아래 픽셀만 있는 눈)이 더해졌습니다. 새 모양으로 둘까요(이름을 붙이고 규칙 `variants`의 allow에 더함), 아니면 `open`으로 되돌릴까요?" 답이 없어서 고치지 않았고, 10단계 시험 뒤 `cand_reset`으로 후보를 버렸습니다.
- 그림: `review/s9-gui-before.png`, `review/s9-gui-after.png`(idle:1 얼굴 8배)

## 10. 거절

복사본 `mini_reject`(앞 6개)와 `mini_gui`(마지막)에서 했습니다. `C`는 그 복사본의 현재 sha `e04358f4…`입니다.

| 틀린 요청 | 호출 | 결과 |
|---|---|---|
| 오래된 해시 | `part_move {base_sha256:"9e00878c…"(6-1 뒤의 다른 mini), part:"head", frames:["walk:3"], dx:0, dy:1}` | `E_STALE`, `current_sha256` e04358f4… |
| before 불일치 | `variant_patch {base_sha256:C, part:"head", variant:"side", edits:[{x:11, y:6, before:".", after:"outline"}]}` | `E_BEFORE_MISMATCH`, actual `"1"` |
| 없는 모양 | `variant_swap {base_sha256:C, part:"eye", frames:["idle:2"], variant:"wink"}` | `E_NOT_FOUND`, `choices` ["closed","open"] |
| dy 1.5 | `part_move {…, dy:1.5}` | `E_ARGS` `dy: must be integer` |
| group과 with_children | `part_move {group:"upper", with_children:true, …}` | `E_ARGS` `with_children: not allowed with group` |
| 머리에 cloth 색 | `variant_patch {part:"head", variant:"side", edits:[{x:5, y:5, before:"skin.2", after:"cloth.1"}]}` | `E_BAD_SYMBOL`, allowed `.`, `1`, `2`–`5`(skin), `6`–`9`(hair) |
| 후보 줄 중간에 원본이 바뀜(`mini_gui`) | c0001 뒤 9단계 화면 편집 → `frame_duration {frames:["walk:*"], ms:130}`, `accept {candidate:"c0001", …}` | 둘 다 `E_ORIGINAL_CHANGED`(root e04358f4…, current 2a6e26e1…) |

- `mini_reject`: md5 그대로, 후보 폴더 없음, 기록의 마지막 6줄이 모두 `ok: false`와 위 코드입니다.
- 걷기가 서 있기보다 커지는 경우(`mini_tall`): `part_move {group:"upper", frames:["walk:3","walk:4"], dx:0, dy:-1}` → 후보 검사는 R5 WARN 2(편집 중). `accept`는 `E_CHECK_FAIL`: R5 FAIL `walk:3: height 49 is taller than idle max 48`, walk:4도 같음. `cand_reset` 뒤 md5 그대로.
- v1의 검토 시험 A–F(얼굴 숨기기, 바뀐 후보 파일, 경로가 든 태그 이름, 한 폴더의 두 캐릭터, 안 쓰는 근접 색)는 캐릭터와 상관없는 도구 시험이라 다시 돌리지 않았습니다. 같은 경우를 `tools/partrig/tests/test_core_review.py`, `tests/test_checks.py`가 시험합니다(아래 시험 결과).

## 11. 속도

`calls.jsonl`의 CLI 시간(Python 시작 포함)입니다.

| 종류 | CLI 최대 |
|---|---|
| 읽기 | `export` 318, `rig_check` 223, `rig_read` 205, `color_check` 163, `render` 146, `variant_rows` 128, `cand_status` 128 ms |
| 편집 | `frame_duration` 444, `part_move` 442, `variant_remove` 408, `variant_swap` 407, `variant_patch` 391, `ramp_set` 389, `palette_reorder` 388, `palette_remap` 384, `part_order` 370, `cand_reset` 129 ms |
| accept | 328 ms |

- 이번에는 1초를 넘은 호출이 없습니다. 복사본에서 `part_move`를 6번 더 재니 378–432 ms였습니다(`step` `s11`).
- MCP로 보낸 `part_move`는 282 ms, `accept`는 173 ms였습니다.
- 모두 기준(읽기 1초, 편집 2초) 안입니다. Aseprite가 가끔 멈추면 `partrig`가 10초 뒤 한 번 다시 돌립니다(`tools/partrig/README.md`). 지난 판에 1번 있었고 이번에는 없었습니다.

## 5-10 예시 확인 (복사본 `mini_ex`)

기술 검토가 사양 5-10의 예시 네 줄이 v1 값이라 v2에서 틀린다고 짚었습니다. 복사본에서 하나씩 돌리고(매번 `cand_reset`) 사양을 결과에 맞췄습니다.

| 요청 | 호출 | 결과 |
|---|---|---|
| "숨쉴 때 윗몸만 1px 내려" | `part_move {group:"upper", frames:["idle:1"], dy:1}` | idle:1만 284 px, 검사 0/0. 엉덩이 off (±1,−1), dist 1 |
| 같은 것을 idle:2에 | `part_move {group:"upper", frames:["idle:2"], dy:1}` | R3 FAIL 2: off (1,−2), (−1,−2), dist 2 > slack 1 |
| "걷기 2에서 앞팔이 몸 뒤로 가게" | `part_order {part:"arm_near", frames:["walk:2"], below:"torso"}` | `z` −5, `crossed` torso, head, eye, mouth, hair. 27 px. R6 FAIL `arm_near is drawn behind torso (rule above)` |
| "턱 끝을 좀 둥글게" | `variant_patch {part:"head", variant:"side", edits:[{x:9,y:12,before:"outline",after:"."},{x:9,y:11,before:"skin.2",after:"outline"}]}` | 12프레임 24 px, 검사 0/0 |
| "머리색 더 밝게" | `ramp_set {ramp:"hair", colors:["#5a2e28","#864a36","#b06e40","#dca464"]}` | 12프레임 876 px, 검사 0/0 |
| (옛 예시) 머리 3색 | `ramp_set {ramp:"hair", colors:[3색]}` | `E_ARGS` `colors: ramp hair has 4 steps` |

복사본 md5는 끝까지 그대로였습니다.

## 시험

`PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tools/partrig/tests`: 112개 모두 통과(24.4초). 저장소에 `__pycache__` 0개.

## 남은 문제

1. **4·5단계는 사용자 확인이 필요합니다.** 실제 `mini`의 accept는 조립 1번뿐이고 검토자가 `"ai"`, `criteria_change: true`입니다(예산·규칙·slack을 처음 정함). 사용자에게 보일 것:
   - `review/s5-walk-4x.gif`, `review/s5-idle-4x.gif`(재생)
   - `review/s5-all-4x-light.png`, `review/s5-all-4x-dark.png`, `review/s5-all-1x-light.png`(12프레임 나란히), `review/s5-walk-onion-4x.png`(겹쳐 보기)
   - 물을 것: "걷는 것으로 보이나요? 얼굴과 크기가 열두 프레임에서 같나요?" 그리고 "조립 때 정한 예산·규칙(`art/parts/parts.json`)을 그대로 둘까요?"
2. **검사 도구의 빈틈.** `partrig` 코드는 이번에 바꾸지 않았습니다.
   - 검사 렌더러가 이름 없는 타일을 그리지 않아 화면 편집이 있으면 R1 FAIL이 덧붙습니다(9단계).
   - 부위 레이어 전체를 숨기면 검사가 잡지 못합니다(v1 2차에서 확인).
   - `open_region`이 실루엣 가장자리를 덮으면 R7이 못 잡습니다(이번 목 뒤가 그랬음). 이번에는 따로 스크립트로 확인해 0곳입니다.
   - 예산 위쪽 끝에 여유가 많습니다. 다리는 dpx +8·dw +7까지 되는데 모든 다리 모양이 dpx −2 이하, dw +5 이하입니다. 팔은 dpx +4·dw +6까지인데 가장 큰 것이 dpx +1, dw +3입니다. 좁히는 것은 기준 바꾸기라 사용자와 정합니다.
3. **그림에서 고치지 않은 것**(그림 검토의 "있으면 좋음" 가운데 값이 큰 것).
   - 보폭: 디딤 프레임 두 발 끝 사이 18px(48px 기준 그림 27–29px). 허벅지를 한 칸 더 기울이면 약 22px이지만 다리 타일을 2px 넓히고 `fwd`, `back`, `heel`, `reach`를 다시 그려야 합니다.
   - 주먹: 아래팔과 같은 4px 굵기입니다. 1px 넓히려면 손 타일을 6×5로 키워야 합니다. 이번에는 마디 빛 2px로 손을 구별했습니다.
   - 머리카락 폭(약 21px, 기준 약 17px): 뒤로 뻗친 머리털이 정체성이라 자르지 않았습니다.
   - 깜빡임 주기 0.9초: 250 ms는 정해진 값이라 사용자가 정합니다(예: idle:1 1000 ms면 약 1.6초).
   - 가까운 팔은 앞으로 조금만 흔듭니다(손 x 20 → 25). 허리띠를 가리지 않는 것을 먼저 했습니다.
   - walk:3에서 든 먼 다리는 가까운 다리 뒤에 거의 가려집니다(11 px 보임). 발이 엉덩이 밑에 있으니 옆에서 보면 맞는 모습입니다.
   - 타일 여유: `arm_far.fwd`는 16열 타일의 마지막 열까지, `hand_near`는 5×5를 다 씁니다. 더 큰 모양을 그리기 전에 타일을 넓혀야 합니다.
   - 엉덩이 이음새는 모든 프레임에서 slack 1을 다 씁니다. 윗몸만 1px 옮기는 편집은 엉덩이 off가 이미 (±1,−1)인 프레임에서 R3 FAIL입니다(위 5-10 확인). `README.md` 알려진 한계에 적었습니다.

10절은 "모두 통과하면 `asset-rules.md`에 부위 방식 절을 더합니다"라고 합니다. 4·5단계가 사용자 확인을 기다리므로 아직 더하지 않았습니다.
