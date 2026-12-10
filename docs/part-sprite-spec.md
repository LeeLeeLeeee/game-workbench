> 옛 제작기 문서. 지금은 aixel

# 부위 기반 픽셀 캐릭터 사양 (초안 2)

> 기존 부위 제작 자료를 읽고 이전할 때 이 형식을 참고합니다. 새 부위 리그와 동작은 aixel에서 만듭니다.

2026-11-01 · 상태: 초안 2, 구현 전 · 대상: Aseprite 1.3.18.6(이 기계, 소스 빌드), Python 3.13(numpy, Pillow), Claude Code

NOTICE: `partrig`의 Aseprite 실행 부분은 MalloyTheDev/aseprite-mcp(MIT License, Copyright (c) 2026 Brendan Malloy)의 방식을 가져옵니다(9절). 구현할 때 `tools/partrig/NOTICE`에 이 줄과 MIT 전문을 둡니다.

## 요약

**무엇이 바뀌나요.** 앞으로 만드는 캐릭터는 머리, 몸통, 팔, 다리 같은 부위 그림을 한 번씩만 그립니다. 모든 프레임이 그 그림을 다시 씁니다. 그래서 프레임마다 얼굴이 달라지거나 걷기만 커지는 일이 구조상 생기지 않습니다. 고칠 때 AI는 프레임을 다시 그리지 않습니다. "어느 부위를, 어디에, 어떤 모양으로"라는 숫자를 고칩니다.

**이렇게 됩니다.**

- **"걷기 3번째 프레임에서 머리를 1px 내려 줘"** → AI가 그 프레임의 머리 위치 숫자 하나를 바꿉니다. 눈과 머리카락은 머리를 따라갑니다. 다른 프레임은 한 픽셀도 안 바뀝니다. 검사를 통과하면 전/후 그림을 보여 주고 확정합니다.
- **"턱 끝을 좀 둥글게"** → AI가 머리 그림의 픽셀 두 개를 고칩니다. 머리는 모든 프레임이 같이 쓰므로 모든 프레임에서 똑같이 바뀝니다.
- **"색 정리해 줘"** → 색 검사를 돌립니다. 정해 둔 색 줄(램프) 밖의 픽셀은 가장 가까운 램프 색으로 옮깁니다. 가까운 색이 없으면 물어봅니다. 마지막으로 팔레트를 램프 순서로 정리합니다. 이 정리로는 그림이 한 픽셀도 안 바뀝니다.

**이미 정한 것**

- 이 방식은 새로 만드는 캐릭터에 씁니다. Sprite Lab 기사는 그대로 둡니다.
- 첫 예제는 작은 새 캐릭터 `mini`입니다. 위치는 `examples/part-lab/art/`입니다.
- 앱 화면은 만들지 않습니다. 메타데이터는 AI가 읽습니다.
- 모든 수정은 우리가 직접 만드는 MCP 서버 `partrig`를 거쳐 Aseprite로 합니다. 외부 패키지나 남이 만든 서버는 설치하지 않습니다.
- 사람이 Aseprite 화면에서 직접 고쳐도 됩니다. 고친 뒤에는 AI가 다시 읽고 검사를 돌립니다(5-7).
- 색 마무리는 세 가지입니다. 검사, 램프 밖 픽셀을 정해 둔 램프 단계로 옮기기, 그림은 그대로 두고 팔레트 순서만 정리하기.

**남은 결정**은 하나입니다(11절).

**낱말**

- **상자(bbox)**: 불투명 픽셀을 모두 감싸는 가장 작은 네모입니다. `[x, y, 너비, 높이]`로 적습니다.
- **zIndex**: 한 프레임 안에서만 앞뒤 순서를 바꾸는 숫자입니다. 작을수록 뒤에 그려집니다.
- **램프**: 같은 재질(피부, 머리카락, 옷)의 어두운 색부터 밝은 색까지의 줄입니다. 단계 0이 가장 어둡습니다.
- **CIEDE2000(ΔE)**: 두 색이 사람 눈에 얼마나 달라 보이는지 재는 공식입니다. 1 안팎이면 거의 구분이 안 되고, 2–10이면 나란히 놓았을 때 보이고, 10을 넘으면 다른 색으로 보입니다.
- **OKLab L**: 사람이 느끼는 밝기를 0(검정)–1(흰색)로 나타낸 값입니다.
- **sha256**: 파일 내용으로 만든 지문입니다. 한 바이트만 달라도 바뀝니다. AI가 읽은 뒤에 파일이 바뀌었는지를 이것으로 압니다.
- **타일맵 레이어**: 그림 조각(타일)을 번호로 놓는 Aseprite 레이어입니다. 이 사양에서는 레이어 하나가 부위 하나입니다.
- **후보 파일**: 편집을 먼저 적용해 보는 복사본입니다. 원본은 `accept`로만 바뀝니다.

**기존 문서와의 관계.** `docs/asset-rules.md`는 이미지 모델로 프레임 전체를 그리는 방식의 규칙입니다. 부위 방식 캐릭터에서는 이 문서가 우선합니다. 다른 점은 셋입니다. (1) RGB가 아니라 인덱스 모드를 씁니다. 0번을 투명으로 먼저 비워 두면 외곽선이 사라지지 않습니다(검증함, 7절). (2) 레이어 하나가 부위 하나이고, 이름의 `.` 뒤는 모양입니다. 그래서 효과 레이어 이름은 `fx.<이름>`이 아니라 `fx_<이름>`입니다. (3) 조립은 Aseprite가 하고, 메타데이터만으로 다시 조립한 그림(`rig_render.py`)과 맞는지 검사합니다. `asset-rules.md`는 10절 예제가 통과한 뒤에 고칩니다.

---

## 1. 목표와 원칙

**왜 바꾸나요.** Sprite Lab 기사는 동작마다 이미지 모델이 프레임 전체를 새로 그렸습니다. 얼굴 덮어쓰기, 다리 줄 자르기, 팔레트 맞추기를 해도 프레임마다 얼굴이 조금씩 다르고, 걷기가 서 있기보다 조금 커 보였습니다. 프롬프트 규칙으로는 이것이 지켜지지 않았습니다(`examples/sprite-lab/art/prompt-lab/report.md` 5–6차, `examples/sprite-lab/art/review-2026-11-01.md`). 위치·무기·크기를 맞춰도 얼굴과 옷은 계속 달라졌습니다(`game-technique-atlas/docs/research/pixel-motion-asset-review.md`).

**원칙**

1. **같은 그림을 다시 씁니다.** 머리는 한 번 그리고, 모든 프레임이 그 그림을 씁니다. 얼굴과 크기는 "맞추는" 것이 아니라 구조상 같습니다.
2. **AI는 그림이 아니라 데이터를 고칩니다.** "머리 1px 아래"는 숫자 하나를 바꾸는 일입니다.
3. **원본은 `.aseprite` 파일 하나입니다.** AI가 읽는 `rig.json`은 그 파일에서 뽑은 것입니다. 손으로 고치지 않습니다.
4. **모든 수정은 Aseprite를 거칩니다.** AI는 `partrig` 도구로만 고칩니다. 사람은 Aseprite 화면에서 고쳐도 됩니다. PNG를 직접 고치지 않습니다.
5. **팔다리는 돌리지 않고 모양을 바꿉니다.** 굽은 다리는 따로 그린 모양입니다(2절).
6. **모양이 바뀌는 곳만 크기를 잽니다.** 같은 타일을 쓰는 프레임은 크기가 같을 수밖에 없습니다. 크기가 달라질 수 있는 곳은 모양(variant)뿐이므로, 모양마다 기본 모양 대비 크기 예산을 둡니다(2-7). 자세 때문에 키가 1–2px 작아지는 것은 허용합니다. 서 있을 때보다 커지는 것은 `accept`에서 막습니다(R5).
7. **검사 기준은 AI가 혼자 바꾸지 않습니다.** 예산, 규칙, slack 같은 기준을 바꾸는 편집은 기록에 따로 표시하고, AI는 먼저 사용자에게 묻습니다(5-6).
8. **기계 검사와 눈 검토를 나눕니다.** 검사를 통과해도 그림이 좋다는 뜻은 아닙니다. 검토는 `asset-rules.md` 4절대로 합니다.
9. **색은 마지막에 구조로 봅니다.** 램프를 검사하고, 램프 밖 픽셀을 옮기고, 팔레트를 픽셀 변화 없이 정리합니다(7절).

---

## 2. 부위와 모양

### 2-1. 말

- **부위**(part): 따로 움직이거나 모양이 바뀌는 조각입니다. 예: `head`, `leg_near`.
- **모양**(variant): 한 부위의 그림 하나입니다. 예: 눈을 뜬 그림, 감은 그림.
- **기본 모양**(base variant): 부위마다 하나입니다. 크기 예산의 기준입니다. 예: 다리는 `straight`.
- 이름은 `<part>.<variant>`입니다. 소문자, 숫자, `_`만 씁니다. 예: `eye.open`, `leg_near.lifted`.
- 부위 이름은 레이어 이름과 같습니다. 모양 이름은 타일의 `variant` 속성에 둡니다(3절).

### 2-2. 기본 부위 목록 (옆모습 사람형, 뒤에서 앞 순서)

| 순서 | 부위 | 모양 예 | 언제 쓰나 |
|---|---|---|---|
| 1 | `cape_back` | `rest`, `flutter` | 망토가 있을 때. 몸 뒤로 늘어진 자락 |
| 2 | `hair_back` | `base` | 긴 머리일 때. 머리 뒤로 내려온 부분 |
| 3 | `arm_far` | `down`, `forward`, `back`, `raised` | 항상. 먼 쪽 팔 |
| 4 | `leg_far` | `straight`, `forward`, `back`, `lifted` | 항상. 먼 쪽 다리 |
| 5 | `leg_near` | 위와 같음 | 항상. 가까운 쪽 다리 |
| 6 | `torso` | `base` | 항상. 옷과 허리띠 포함 |
| 7 | `cape` | `rest`, `flutter` | 망토가 있을 때. 목과 어깨에 걸친 앞쪽 |
| 8 | `head` | `side` | 항상. 얼굴 피부와 귀 |
| 9 | `eye` | `open`, `closed`, `half` | 항상 |
| 10 | `mouth` | `closed`, `open` | 키 48px 이상일 때 |
| 11 | `hair` | `base` | 항상. 앞머리와 정수리 |
| 12 | `helmet` | `side` | 장비 |
| 13 | `arm_near` | `down`, `forward`, `back`, `raised` | 항상. 가까운 쪽 팔 |
| 14 | `hand_near` | `open`, `grip` | 키 48px 이상일 때. 그보다 작으면 팔에 그림 |
| 15 | `weapon` | `held`, `raised`, `swing_a`, `swing_b` | 장비. 각도마다 모양 하나 |
| 16 | `shield` | `side`, `front` | 장비 |
| 17 | `fx_<이름>` | 프레임마다 다른 모양 허용 | 휘두르기 궤적 같은 효과 |

이 순서가 기본 그리는 순서(레이어 순서)입니다. 프레임마다 바꿀 때는 `part_order`를 씁니다(5-4).

### 2-3. 나누는 기준

1. **따로 움직이거나 모양이 바뀌는 것만 나눕니다.** 허리띠처럼 몸통과 늘 같이 움직이는 것은 몸통에 그립니다.
2. **먼 쪽과 가까운 쪽 팔다리는 다른 부위입니다.** 그리는 순서가 다르고, 먼 쪽은 보통 한 단계 어둡게 칠합니다.
3. **몸을 감싸는 것은 뒤와 앞으로 나눕니다.** 망토(`cape_back` + `cape`), 긴 머리(`hair_back` + `hair`)가 그렇습니다. 프레임에 따라 앞뒤가 바뀌는 것(무기, 방패)은 나누지 않고 프레임별 순서로 바꿉니다.
4. **장비 종류는 모양이 아닙니다.** 철 투구와 금 투구가 색만 다르면 램프 교체(7-5)로 만듭니다. 모양까지 다르면 다른 부위 레이어(`helmet_gold`)로 둡니다.
5. **부위마다 상자 크기(타일 크기)를 먼저 정합니다.** 예: 머리 13×13, 눈 3×3. 한 부위의 모양은 모두 같은 타일 크기를 씁니다. 큰 모양이 생길 것 같으면 1–2px 여유를 둡니다. 타일 크기를 바꾸는 도구는 v1에 없습니다.

### 2-4. 어떤 부위에 모양이 여러 개 필요한가

- **눈**: 깜빡임. `open`, `closed`(필요하면 `half`).
- **다리**: 걷기와 달리기. 무릎 굽힘은 돌려서 만들 수 없습니다. `straight`(곧게 섬), `forward`(앞으로 디딤), `back`(뒤로 뻗음), `lifted`(무릎 굽혀 듦).
- **팔**: 흔들기와 휘두르기. `down`, `forward`, `back`, `raised`.
- **손**: 잡기. `open`, `grip`.
- **무기**: 각도마다 하나. 칼을 돌리지 않습니다.
- **입**: 말하기, 기합. `closed`, `open`.
- **머리, 몸통, 머리카락**: 보통 하나입니다. 정면이나 뒷모습이 생기면 그때 추가합니다.

### 2-5. 굽힘과 움직임 규칙

- **허용**: 정수 px 이동, 모양 바꾸기, 프레임별 순서 바꾸기.
- **금지**: 회전, 크기 조절, 중간 위치 보간, 메쉬 변형. 픽셀 그림을 돌리면 선 두께가 변합니다(atlas 칼 회전 관찰, 픽셀 게임 사례 "rotation is the evil in pixelart").
- **좌우 뒤집기**: 캐릭터 전체 방향에만 씁니다. v1 예제는 오른쪽을 보는 그림만 만들고, 왼쪽은 게임에서 뒤집습니다. 타일 좌우 뒤집기는 Aseprite에서 검증됐지만 v1에서는 쓰지 않습니다.

### 2-6. 가려지는 곳도 그립니다

- 겹치는 곳을 끝까지 그립니다. 다리 위쪽(몸통 밑), 목(머리 밑), 어깨(팔 밑)가 그렇습니다.
- 이음새 끝은 둥글게, 1–2px 겹치게 그립니다.
- 부위마다 외곽선을 닫습니다. **늘 가려지는 곳만** `open_region`으로 뺍니다. `open_region`은 타일 좌표의 네모 목록입니다. 예: 다리 `[[8, 0, 5, 1]]`(맨 윗줄, 늘 몸통 밑). 변 전체를 빼지 않습니다.
- 이유: 부위를 1px 옮겨도 구멍이나 끊긴 외곽선이 보이면 안 됩니다. `asset-rules.md` 5절 "가려진 곳도 그립니다"와 같은 규칙입니다.

### 2-7. 모양 크기 예산

"걷기가 더 커 보임"은 걷기에서만 쓰는 모양(디딘 다리, 흔드는 팔)이 기본 모양보다 굵거나 크게 그려질 때 생깁니다. 그래서 모양마다 기본 모양과의 차이 범위를 숫자로 둡니다.

- `dw`: 상자 너비 차이, `dh`: 상자 높이 차이, `dpx`: 불투명 픽셀 수 차이. 모두 `[최소, 최대]` 정수입니다.
- 부위에 기본 예산을 두고(레이어 속성 `budget`), 모양마다 덮어쓸 수 있습니다(타일 속성 `budget`).
- 예산을 적지 않은 부위는 `{dw:[0,0], dh:[0,0], dpx:[0,0]}`입니다. 기본 모양과 크기가 같아야 합니다.
- 검사 R5가 봅니다(6-2). 자세 때문에 생기는 키 차이(숨쉬기, 걸을 때 오르내림)는 위치 차이라서 예산과 상관없습니다. 다만 서 있을 때보다 키가 커지면 R5가 `accept`에서 막습니다.

---

## 3. Aseprite 파일 구조

### 3-1. 대응표

| Aseprite | 이 사양에서의 뜻 |
|---|---|
| 파일 하나 (`mini.aseprite`) | 캐릭터 하나. 원본은 이것뿐 |
| 색 모드: 인덱스 | 0번 투명, 1번 외곽선, 그다음 램프 순서(7절). 최대 36색 |
| 타일맵 레이어 하나 | 부위 하나. 레이어 순서 = 기본 그리는 순서. 레이어 그룹은 쓰지 않음 |
| 그 레이어 타일셋의 타일 하나 | 모양 하나. 한 부위의 모양은 모두 같은 크기 |
| 프레임마다 1×1 타일맵 셀 | 배치. 셀 값 = 어느 모양, 셀 위치 = 어디(아무 픽셀, 음수도 됨) |
| 셀 `zIndex` | 그 프레임에서만 순서 바꾸기 |
| 태그 | 동작(idle, walk …). 모든 프레임은 태그 하나에만 속함 |
| 프레임 duration | 프레임 시간 |
| properties (namespace `partspec`) | 부모 부위, 붙는 점, 예산, 규칙 같은 메타데이터 |
| 이름이 `_`로 시작하는 숨긴 레이어 | 참고용. 검사와 조립에서 빠짐(순번에는 들어감, 3-3) |

**이름 규칙.** 태그와 레이어 이름은 `^[a-z][a-z0-9_]{0,31}$`입니다. 참고 레이어만 앞에 `_`를 하나 더 붙입니다. 어기면 R0 FAIL입니다. Aseprite는 `--save-as`의 `{tag}`를 스스로 풉니다. 그래서 태그 이름이 `../../../../x`이면 내보낸 프레임이 `PARTRIG_ROOT` 밖에 써집니다(검증함). 사람은 Aseprite 태그 창에서 이런 이름을 칠 수 있습니다. 이름이 어긋난 파일은 Aseprite를 돌리기 전에 내보내기와 편집을 모두 `E_NOT_PART_RIG`로 거절합니다. `rig_check`·`color_check`는 프레임을 내보내지 않고 돌아서(R1은 WARN) R0으로 그 이름을 알립니다.

**왜 타일맵인가요.** 타일 하나를 고치면 그 타일을 쓰는 모든 프레임이 각자의 위치에서 바뀝니다(검증함). 셀 위치는 프레임마다 따로라서 "걷기 3프레임만 1px 아래"가 셀 위치 하나로 됩니다. 이 두 가지를 동시에 주는 Aseprite 기능은 타일맵뿐입니다. Aseprite 공식 실험 플러그인 Attachment System도 같은 구조를 씁니다(플러그인은 쓰지 않고 구조만 가져옵니다).

**쓰지 않는 것**

- **연결 셀(linked cel)**: 연결된 셀은 위치와 속성까지 같이 씁니다. 한 프레임을 옮기면 다른 프레임도 옮겨집니다. `LinkCels`는 연결하면서 `zIndex`를 0으로 되돌리고 속성을 복사합니다(모두 검증함). 1px 오르내림만 있어도 복사해야 하고, 복사본에서 얼굴이 달라집니다.
- **슬라이스**: Lua에서는 0번 프레임 값만 읽고 씁니다. 3프레임에서 pivot을 바꿔도 0번 키가 바뀝니다(검증함). 프레임별 붙는 점을 둘 수 없습니다.
- **CLI JSON 내보내기를 AI 입력으로**: 셀 위치, 타일 번호, 팔레트, 점·배열 속성이 빠집니다(검증함). 게임용 시트에만 씁니다.

### 3-2. 메타데이터가 들어가는 곳

| 위치 | 키 | 예 |
|---|---|---|
| `sprite.properties("partspec")` | `schema`, `ground_y`, `base_tag`, `airborne_tags`, `groups`, `rules` | `ground_y = 61`, `base_tag = "idle"`, `groups = {upper = {"arm_far","torso","head","eye","mouth","hair","arm_near","hand_near"}}` |
| `layer.properties("partspec")` | `parent`, `attach`, `slack`, `kind`, `base_variant`, `budget` | head: `parent="torso"`, `attach="neck"`, `slack=1`, `kind="body"`, `base_variant="side"` |
| `tile.properties` | `variant` | `"open"` |
| `tile.properties("partspec")` | `ref`, `anchors`, `open_region`, `budget` | `ref={x=4,y=12}`, `anchors={eye={x=6,y=6}}`, `open_region={{x=8,y=0,w=5,h=1}}` |
| 셀 (Aseprite 기본 값) | 위치, `zIndex`, 타일 번호 | `(26,18)`, `0`, `1` |
| 프레임 | `duration` | 0.1초 |
| 태그 | 이름, 시작, 끝, 방향 | `walk` 5–12, forward |

- **`ref`**: 이 모양이 부모에 붙는 점입니다. 타일 왼쪽 위가 (0,0)입니다. 뿌리 부위(`torso`)의 `ref`는 쓰지 않습니다.
- **`anchors`**: 자식이 붙는 점들입니다. 예: 몸통의 `neck`, `hip_near`.
- **`slack`**: 이음새가 어긋나도 되는 최대 px입니다. 기본 0입니다. 숨쉬기와 오르내림이 있는 이음새(목, 엉덩이)는 1입니다.
- **`base_variant`**: 기본 모양 이름(2-7). **`budget`**: `{dw={lo,hi}, dh={lo,hi}, dpx={lo,hi}}`.
- **`airborne_tags`**: 땅선 검사(R4)를 빼는 태그입니다. v1은 비어 있습니다.
- **배치 공식**: `자식 위치 = 부모 위치 + 부모.anchors[attach] − 자식.ref`. Attachment System과 MapleStory 캐릭터 형식이 같은 공식을 씁니다.
- 프레임별로 따로 적는 메타데이터는 없습니다. 셀 위치, 타일 번호, `zIndex`만으로 프레임을 다시 그릴 수 있습니다.

**저장할 때 주의 (모두 검증함)**

- 점과 네모는 `Point`, `Rectangle`이 아니라 `{x=4, y=7}`, `{x=0,y=0,w=6,h=1}` 표로 저장합니다. `Point`는 JSON으로 바꿀 수 없습니다.
- `json.decode`가 준 배열을 그대로 속성에 넣으면 조용히 `nil`이 됩니다. Lua 표로 바꿔서 넣습니다.
- `json.decode`가 준 숫자는 실수(2.0)입니다. `math.tointeger`로 바꿔야 타일 번호와 위치가 맞게 들어갑니다. 바꾸지 않으면 타일 2가 0으로 써졌습니다.
- `json.encode`는 빈 표를 `[]`로 씁니다. 빈 속성 묶음도 `[]`로 나옵니다. 받는 쪽(Python)이 map 자리의 `[]`를 `{}`로 바꿉니다(4-1).
- `--script-param`은 `--script`보다 앞에 둡니다. 뒤에 두면 값이 `nil`입니다. `--layer`, `--tag`는 파일 이름 앞에 둡니다.

### 3-3. 그리는 순서

Aseprite는 셀마다 키 `(레이어 순번 + zIndex, zIndex)`로 정렬해 작은 것부터 그립니다. 레이어 순번은 아래부터 1이고 **숨긴 레이어도 셉니다**. 첫 값이 같으면 `zIndex`가 작은 쪽이 먼저(뒤에) 그려집니다(`src/doc/render_plan.cpp` 63–65행).

이것을 독립 재조립기로 확인했습니다. 4프레임 시험 파일(레이어: torso, 숨긴 `_ref`, arm. arm의 `zIndex` 0, −1, −2, 그리고 음수 위치)을 Aseprite로 내보낸 PNG와, Aseprite 없이 위 키로 다시 그린 PNG가 4프레임 모두 0px 차이였습니다. `zIndex = −1`인 arm은 숨긴 레이어와 같은 칸이 되어 torso 앞에 남고, `−2`일 때 torso와 같은 칸이 되어 뒤로 갑니다. 숨긴 레이어를 세지 않으면 두 번째 프레임이 틀립니다.

AI는 이 계산을 직접 하지 않습니다. `rig.json`에 프레임마다 `order`와 `draw_order`가 들어 있고, `part_order` 도구가 필요한 `zIndex`를 계산합니다.

### 3-4. 예: `mini.aseprite`

64×64, 인덱스 모드, 28색(투명, 외곽선, 램프 8개), 땅선 y=61, 오른쪽을 봅니다. 서 있을 때 키는 48px입니다. `base_tag = "idle"`. 몸이 보는 사람 쪽으로 조금 돈 3/4 옆모습이라 가까운 팔다리는 몸 뒤쪽(왼쪽), 먼 팔다리는 몸 앞쪽(오른쪽)에 붙습니다. 모습, 팔레트, 그리기 규칙은 `examples/part-lab/art/design.md`에 있습니다. (이 절은 v2입니다. 48×48, 13색, 부위 8개였던 v1은 먼저 검증했고 v2로 바꿨습니다.)

| 레이어(뒤→앞) | 타일 | 모양(기본 먼저) | 부모 · 붙는 점 | slack | 예산(부위 기본) | 기본 모양의 `open_region` |
|---|---|---|---|---|---|---|
| 1 `arm_far` | 16×17 | `down`, `fwd_half`, `fwd`, `back` | torso · `shoulder_far` | 0 | dw[−2,6] dh[−4,0] dpx[−10,4] | 없음(몸통 뒤라 외곽선으로 모두 닫음) |
| 2 `leg_far` | 22×19 | `straight`, `fwd`, `plant`, `lift`, `push`, `back`, `heel`, `reach` | torso · `hip_far` | 1 | dw[−1,7] dh[−5,0] dpx[−14,8] | `[[8,0,5,1]]`(웃옷 밑) |
| 3 `leg_near` | 22×19 | 위와 같음 | torso · `hip_near` | 1 | 위와 같음 | `[[8,0,5,1]]` |
| 4 `torso` | 16×18 | `base` | 없음(뿌리) | – | 없음 | `[[7,0,3,1],[10,1,1,1]]`(목 밑) |
| 5 `head` | 13×13 | `side` | torso · `neck` | 1 | 없음 | `[[3,11,2,1]]`(턱 밑) |
| 6 `eye` | 3×3 | `open`, `closed` | head · `eye` | 0 | dw[−1,0] dh[−2,0] dpx[−5,0] | 타일 전체(늘 얼굴 위) |
| 7 `mouth` | 3×2 | `closed` | head · `mouth` | 0 | 없음 | 타일 전체 |
| 8 `hair` | 22×17 | `base` | head · `crown` | 0 | 없음 | 이마·귀 위 경계 네모 8개 |
| 9 `arm_near` | 16×13 | `down`, `fwd`, `back_half`, `back` | torso · `shoulder_near` | 0 | dw[−2,6] dh[−4,0] dpx[−10,4] | 소매·아래팔의 몸통 쪽 줄, 손에 덮이는 맨 아랫줄 |
| 10 `hand_near` | 5×5 | `fist`, `fist_back` | arm_near · `wrist` | 0 | dw[−1,1] dh[−1,1] dpx[−3,3] | 맨 윗줄과 웃옷 쪽 세로 줄 |

- 다리 모양 예산(모양마다 덮어씀): 땅을 딛는 `fwd`, `plant`, `back`, `heel`은 `dh [−1,−1]`입니다. 정확히 1줄 짧게 그려야 디딤 프레임에서 엉덩이가 1px 내려가도 발이 땅에 닿습니다. `push`는 `dh [0,0]`, `reach`는 `[−2,−1]`, `lift`는 `[−5,−3]`입니다. 팔, 손, 눈은 부위 기본을 씁니다.
- 같은 부위 모양은 `ref`가 같습니다. 팔 (7,1) 어깨, 다리 (10,0) 엉덩이, 손 (2,0) 손목, 머리 (4,12) 턱 밑, 머리카락 (10,5). 그래서 모양을 바꿔도 셀 위치는 그대로입니다. 손이 붙는 `wrist`는 팔 모양마다 다릅니다(`down` (7,11), `back` (3,10), `back_half` (5,11), `fwd` (8,11)).
- 먼 다리는 가까운 다리를 `variant_new {from}`으로 복사하고 `palette_remap`으로 한 단계 어둡게 합니다. 먼 팔은 몸통 뒤에 놓이므로 따로 그렸습니다(손 포함, 한 단계 어둡게).
- 다리 타일은 가장 넓은 모양보다 양쪽 1px 넓습니다(사양 2-3의 여유).
- 태그: `idle` 프레임 1–4(250, 250, 250, 150ms), `walk` 프레임 5–12(각 100ms).
- 그룹: `upper = [arm_far, torso, head, eye, mouth, hair, arm_near, hand_near]`, `legs = [leg_far, leg_near]`.
- 규칙(6-3) 14개: `one_variant` torso·head·mouth·hair, `variants` eye는 `open`·`closed`만, `inside` eye·mouth는 head 안, `not_cover` hair가 eye·mouth를 가리지 않음, `above` eye·mouth·hair는 head 위, hand_near는 arm_near 위, arm_near는 torso 위, torso는 arm_far·leg_near 위, leg_near는 leg_far 위.
- 얼굴 부위(눈, 입, 머리카락)에는 늘 `above … head`를 둡니다. `inside`와 `not_cover`는 그 부위의 자기 픽셀만 봅니다. 그래서 눈을 머리 뒤로 보내 안 보이게 해도 두 규칙은 통과합니다. 눈을 프레임에서 빼는 것은 R3이 막습니다(6-2).

몸통 모양의 붙는 점(타일 안 좌표)은 이렇게 저장합니다.

```lua
local t = torsoLayer.tileset:tile(1)
t.properties.variant = "base"
t.properties("partspec").ref = { x = 8, y = 14 }
t.properties("partspec").anchors = {
  neck = { x = 8, y = 0 },
  shoulder_near = { x = 4, y = 2 }, shoulder_far = { x = 12, y = 2 },
  hip_near = { x = 7, y = 14 }, hip_far = { x = 9, y = 14 },
}
t.properties("partspec").open_region = { { x = 7, y = 0, w = 3, h = 1 }, { x = 10, y = 1, w = 1, h = 1 } }
```

`idle:1`의 셀들입니다. 위치는 모두 배치 공식으로 나옵니다. 다리의 `(±1,0)`은 이음새 어긋남(slack 1 안)입니다.

| 부위 | 모양 | 셀 위치 | 계산 | zIndex |
|---|---|---|---|---|
| `torso` | `base` | (22,30) | 뿌리 | 0 |
| `head` | `side` | (26,18) | (22,30) + neck(8,0) − ref(4,12) | 0 |
| `eye` | `open` | (32,24) | (26,18) + eye(6,6) − ref(0,0) | 0 |
| `mouth` | `closed` | (35,28) | (26,18) + mouth(9,10) − ref(0,0) | 0 |
| `hair` | `base` | (20,13) | (26,18) + crown(4,0) − ref(10,5) | 0 |
| `leg_near` | `straight` | (18,44) | (22,30) + hip_near(7,14) − ref(10,0) + (−1,0) | 0 |
| `leg_far` | `straight` | (22,44) | (22,30) + hip_far(9,14) − ref(10,0) + (1,0) | 0 |
| `arm_near` | `down` | (19,31) | (22,30) + shoulder_near(4,2) − ref(7,1) | 0 |
| `arm_far` | `down` | (27,31) | (22,30) + shoulder_far(12,2) − ref(7,1) | 0 |
| `hand_near` | `fist` | (24,42) | (19,31) + wrist(7,11) − ref(2,0) | 0 |

다리 타일의 마지막 불투명 줄은 17행이라 44+17 = 61, 땅선에 닿습니다. 머리카락 타일의 첫 불투명 줄은 1행이라 맨 위가 13+1 = 14이고, 키는 61−14+1 = 48px입니다. 서 있을 때 두 다리는 4px 떨어져 외곽선 한 줄을 같이 씁니다. 전체 프레임의 배치는 10절 표에 있습니다.

### 3-5. 검증 상태

이 사양은 아래 "검증됨" 기능만 씁니다. 모두 이 기계의 Aseprite 1.3.18.6에서 배치 모드(`aseprite -b`)로 돌려 확인했습니다. 시험 파일은 세션 임시 폴더 `/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/8e88a918-dc5a-4d56-aa67-35f6e2036849/scratchpad/part-spec/`(하위 `aseprite`, `spec-probe`, `critique`, `color-structure`)에 있습니다. 사라질 수 있으므로 구현할 때 시험 스크립트를 `tools/partrig/tests/fixtures/`로 옮깁니다.

**검증됨**

- `aseprite -b --script-param k=v --script x.lua` 실행. 한 번에 약 0.1초. `error()`면 종료 코드 255이고, `saveAs`를 부르지 않으면 파일은 그대로입니다(md5 같음).
- 타일맵 레이어 만들기(`NewLayer{tilemap=true, gridBounds=...}`), `newTile`, `tile.image`, 1×1 타일맵 셀을 아무 픽셀 위치(음수 포함)에 놓기, 타일 하나를 고치면 모든 프레임이 바뀜, 저장·다시 열기 후 유지.
- `newTile` + `image:clone()`으로 모양 복사, 셀의 타일 번호만 바꾸기(위치 그대로), 새 타일만 고쳐도 원래 타일은 그대로.
- 인덱스 모드 + 타일맵 + 0번 투명 조합, 타일맵 셀의 `zIndex`, 타일맵 셀과 타일의 namespace 속성 유지, `math.tointeger` 처리, 타일 그림 재색인 후 팔레트 교체 시 픽셀 0개 차이.
- **그리는 순서**: 숨긴 레이어를 포함한 순번 + `zIndex`, 동률이면 작은 `zIndex` 먼저. 독립 재조립과 0px 차이(3-3).
- 셀·레이어·타일·태그·스프라이트 properties: 중첩 표, 표의 배열, 정수/실수 구분, namespace 유지.
- 태그(이름, 범위, 방향, 속성), 프레임 duration(Lua는 초, JSON은 ms).
- **프레임 끼워 넣기**: `newEmptyFrame(n)`으로 어떤 태그의 끝 바로 뒤에 넣으면 그 **앞 태그가 늘어납니다**(idle 1–2, walk 3–4에서 3번에 넣으면 idle 1–3, walk 4–5). 그래서 `frame_add`는 태그 범위를 직접 다시 씁니다.
- 연결 셀 동작(위치·속성 공유, `LinkCels`가 `zIndex`를 0으로 되돌림). 그래서 쓰지 않습니다.
- `ChangePixelFormat{format='indexed', dithering='none', rgbmap='octree'}`. 0번을 투명으로 비워 두면 원본과 같음.
- 이미지 바이트 재색인(`img.bytes`)으로 팔레트 순서 바꾸기. 기사 파일에서 프레임 18장, 레이어 90장 모두 0px 차이.
- `aseprite --palette alt.gpl`로 램프 하나만 바꿔 내보내기. RGB 기사 파일과 **인덱스 타일맵 파일 모두**에서 그 램프 픽셀만 바뀜(타일맵 시험 파일 4프레임: 바뀐 픽셀 24/24/0/6개 = 그 램프 픽셀 수, 다른 픽셀 0개).
- 내보내기: `--save-as name-{frame}.png`(번호는 0부터), `--split-layers`, `--split-tags`(`{tag}-{tagframe}`, 0부터).
- 타일 좌우 뒤집기 플래그(렌더와 CLI 내보내기 모두). v1은 쓰지 않습니다.

**미검증 (이 사양은 기대지 않음)**

- **사람이 Aseprite 화면에서 타일맵을 고칠 때**: 자동(Auto) 타일 모드면 모양을 고치는 대신 새 타일이 생길 수 있습니다. 소스와 동작 방식으로 추정했고 돌려 보지는 않았습니다. 그래서 화면에서 고칠 때는 Manual 모드를 쓰고, 이름 없는 타일이 생기면 R2가 FAIL로 알립니다(5-7).
- **프레임별 슬라이스 키**: Lua로는 다룰 수 없습니다(이건 검증된 한계). 슬라이스는 쓰지 않습니다.
- **타일 위아래 뒤집기, 인덱스 모드에서의 뒤집기**: 시험하지 않았습니다. v1은 뒤집기를 쓰지 않습니다.
- **Claude Code가 보내는 MCP `protocolVersion` 값, PreToolUse 훅**: 이 기계에서 돌려 보지 않았습니다. 서버는 여러 버전을 받습니다(5-2). 훅은 선택입니다(5-8).
- **남이 만든 Aseprite MCP 서버들**: 하나도 실행하지 않았습니다(외부 코드 설치가 막힘). 코드만 읽었습니다(9절).

---

## 4. `rig.json` (AI가 읽는 메타데이터)

### 4-1. 만드는 방법

- `rig_read` 도구가 만듭니다. 두 단계입니다.
  1. `tools/partrig/lua/dump_rig.lua`가 파일을 그대로 덤프합니다(팔레트, 모든 레이어, 타일 픽셀 인덱스, 셀, 속성, 태그, 프레임 시간).
  2. `tools/partrig/rig_build.py`가 덤프에서 파생 값(상자, 가장자리, 색 개수, 이음새, 그리는 순서, 태그 요약)을 계산하고, map 자리의 `[]`를 `{}`로 바꿔 `rig.json`을 씁니다.
- 상자, 가장자리, 색 개수는 **픽셀에서 계산**합니다. 사람이 적지 않습니다. 셀 크기는 부위 상자가 아니므로 쓰지 않습니다(검증함).
- 램프 이름은 `<char>.colors.json`(7-1)에서 가져옵니다.
- `source.sha256`이 지금 파일과 다르면 오래된 것입니다. 모든 도구는 쓰기 전에 이것을 확인하고, 다르면 다시 만듭니다.
- 덤프 속도: 기사 파일 18프레임 기준 약 0.1초, 픽셀 줄 없이 약 27KB였습니다. `mini`는 픽셀 줄을 넣어도 훨씬 작습니다.

### 4-2. 스키마

표기는 TypeScript 꼴입니다. `int`는 정수, `Pt`는 `[x, y]`, `Rect`는 `[x, y, w, h]`, `Label`은 `"walk:3"` 같은 프레임 이름입니다. 프레임 번호와 태그 안 번호는 Aseprite Lua처럼 **1부터** 셉니다. 경로는 모두 `PARTRIG_ROOT` 기준입니다.

```ts
type Rig = {
  schema: "part-rig/1";
  source: {
    file: string;             // "mini/mini.aseprite"
    sha256: string;           // .aseprite 파일 바이트의 sha256, 소문자 hex 64자
    colors_file: string;      // "mini/mini.colors.json"
    colors_sha256: string;
    aseprite: string;         // app.version, 예 "1.3.18.6-dev"
    dumped_at: string;        // ISO 8601, 시간대 포함
  };
  canvas: [int, int];
  ground_y: int;
  base_tag: string;           // R5 키 비교 기준 태그
  airborne_tags: string[];    // R4 예외
  palette: {
    mode: "indexed"; transparent: 0; outline: 1;
    colors: string[];         // 인덱스 순서, "#rrggbbaa"
    symbols: string[];        // colors와 같은 길이. 0 → ".", 1–9 → "1"–"9", 10–35 → "a"–"z"
    steps: Record<string, int>;    // "outline" → 1, "skin.0" → 2 … (colors.json에 있는 색만)
    ramps: Record<string, int[]>;  // 램프 → 인덱스, 어두운 것부터
    undeclared: int[];        // 팔레트에 있지만 colors.json에 없는 인덱스(0 제외)
  };
  groups: Record<string, string[]>;
  rules: Rule[];              // 6-3
  layers: Layer[];            // 아래(뒤)부터, 숨긴 레이어 포함
  parts: Record<string, Part>;
  tags: Tag[];                // 시작 프레임 순서
  frames: Frame[];            // 전체 프레임 순서
  warnings: Finding[];        // 읽으면서 본 구조 이상(R0과 같은 형식, 5-3)
};

type Layer = {
  index: int;                 // 1부터. 그리는 순서 계산의 "레이어 순번"
  name: string;
  kind: "part" | "ref";       // ref = "_"로 시작하는 참고 레이어
  visible: boolean;
  tilemap: boolean;
};

type Part = {
  layer: int;                 // Layer.index
  kind: "body" | "equip" | "fx";
  parent: string | null;      // 뿌리면 null
  attach: string | null;      // 부모의 anchors 이름
  slack: int;
  tile_size: [int, int];
  base_variant: string;
  budget: Budget;             // 부위 기본 예산(적지 않았으면 모두 [0,0])
  variants: Record<string, Variant>;
  unnamed_tiles: int[];       // variant 이름이 없는 타일 번호(R2)
};

type Budget = { dw: [int, int]; dh: [int, int]; dpx: [int, int] };

type Variant = {
  tile: int;                  // 타일셋 번호, 1부터(0은 Aseprite의 빈 타일)
  sha256: string;             // 타일 인덱스 바이트(행 우선, 픽셀당 1바이트)의 sha256
  ref: Pt;
  anchors: Record<string, Pt>;
  open_region: Rect[];        // 타일 좌표
  budget: Budget | null;      // 모양별 덮어쓰기. null이면 부위 예산
  rows: string[];             // 항상 있음. palette.symbols 글자
  bbox: Rect | null;          // 타일 좌표. 빈 그림이면 null
  pixels: int;                // 불투명 픽셀 수
  edge: Pt[];                 // 불투명이면서 4방향 이웃 중 하나가 투명이거나 타일 밖인 픽셀
  colors: Record<string, int>;          // "outline" | "skin.1" | 선언 안 된 색은 "#rrggbb" → 픽셀 수
  off_ramp: [int, int, string][];       // 이 부위가 못 쓰는 색의 픽셀 [x, y, 단계 이름 또는 "#rrggbb"]
  used_in: Label[];           // 이 모양을 쓰는 프레임
};

type Tag = {
  name: string;
  from: int; to: int;         // 전체 프레임 번호, 양끝 포함
  direction: "forward" | "reverse" | "pingpong" | "pingpong_reverse";
  repeat: int;                // 0 = 무한
  summary: {                  // 태그 안 프레임들의 [최소, 최대]
    height: [int, int];
    top_y: [int, int];
    bbox_w: [int, int];
    variants: Record<string, string[]>;   // 부위 → 이 태그에서 쓴 모양
  };
};

type Frame = {
  frame: int;                 // 전체 번호
  label: Label;               // "walk:3"
  tag: string;
  i: int;                     // 태그 안 번호
  ms: int;
  parts: Placement[];         // 레이어 순서(아래부터). 그 프레임에 셀이 있는 부위만
  draw_order: string[];       // 실제 그리는 순서, 뒤→앞
  bbox: Rect | null;          // 캐릭터 전체(보이는 부위)
  top_y: int | null;
  height: int | null;         // ground_y − top_y + 1
  ground_contact: { part: string; x: [int, int] }[];   // y = ground_y에 픽셀이 있는 부위와 x 범위
};

type Placement = {
  part: string;
  variant: string | null;     // null = 이름 없는 타일
  tile: int;
  pos: Pt;                    // 셀 위치(캔버스 좌표)
  z: int;                     // zIndex
  order: [int, int];          // [layer + z, z]. 작은 것부터 그림
  bbox: Rect | null;          // 캔버스 좌표
  ref_w: Pt;                  // pos + ref
  anchors_w: Record<string, Pt>;
  joint: { to: string;        // "torso.neck"
           off: Pt;           // ref_w − 부모 anchors_w[attach]
           dist: int;         // max(|dx|, |dy|)
           ok: boolean;       // dist ≤ slack 그리고 픽셀이 맞닿음(R3)
         } | null;            // 뿌리거나 부모가 그 프레임에 없으면 null
  linked: boolean;            // 다른 프레임과 같은 셀 이미지를 씀(R0 FAIL)
};

type Rule =                   // 6-3. 모든 규칙은 tags?: string[]를 받음(없으면 모든 태그)
  | { type: "inside"; part: string; of: string }
  | { type: "not_cover"; part: string; target: string }
  | { type: "above"; part: string; target: string }
  | { type: "one_variant"; parts: string[] }
  | { type: "variants"; part: string; allow: string[] }
  | { type: "hang"; part: string; of: string; target: string; max_dx?: number };
                              // hang: part 픽셀의 2/3 이상이 target 위에 있으면 part 가로 중심이 of 관절(pos+ref)에서
                              // max_dx(기본 3) px 안이어야 함. 손이 몸통 위를 대각선으로 가로지르는 팔을 잡음
```

`Finding`은 5-3에 있습니다.

### 4-3. 짧은 예 (일부만)

아래 값은 v1 `mini`(48×48, 13색)의 덤프입니다. 형식만 봅니다. v2 덤프는 `build_mini.py`가 `examples/part-lab/art/build/mini.rig.json`에 씁니다.

```jsonc
{
  "schema": "part-rig/1",
  "source": { "file": "mini/mini.aseprite", "sha256": "9f2c…", "colors_file": "mini/mini.colors.json",
              "colors_sha256": "41ab…", "aseprite": "1.3.18.6-dev", "dumped_at": "2026-11-01T15:20:00+09:00" },
  "canvas": [48, 48], "ground_y": 45, "base_tag": "idle", "airborne_tags": [],
  "palette": { "mode": "indexed", "transparent": 0, "outline": 1,
               "symbols": [".", "1", "2", "3", "4", "5", "6", "7", "8", "9", "a", "b", "c"],
               "ramps": { "skin": [2, 3, 4], "hair": [5, 6, 7], "cloth": [8, 9, 10], "boot": [11, 12] },
               "undeclared": [] },
  "layers": [ { "index": 1, "name": "arm_far", "kind": "part", "visible": true, "tilemap": true } /* … 8개 */ ],
  "parts": {
    "eye": {
      "layer": 6, "kind": "body", "parent": "head", "attach": "eye", "slack": 0, "tile_size": [1, 2],
      "base_variant": "open", "budget": { "dw": [0, 0], "dh": [-1, 0], "dpx": [-1, 0] }, "unnamed_tiles": [],
      "variants": {
        "open":   { "tile": 1, "ref": [0, 0], "anchors": {}, "open_region": [], "budget": null,
                    "rows": ["1", "1"], "bbox": [0, 0, 1, 2], "pixels": 2, "edge": [[0, 0], [0, 1]],
                    "colors": { "outline": 2 }, "off_ramp": [], "used_in": ["idle:1", "walk:1", "walk:2", "walk:3", "walk:4"] },
        "closed": { "tile": 2, "ref": [0, 0], "anchors": {}, "open_region": [], "budget": null,
                    "rows": [".", "1"], "bbox": [0, 1, 1, 1], "pixels": 1, "edge": [[0, 1]],
                    "colors": { "outline": 1 }, "off_ramp": [], "used_in": ["idle:2"] }
      }
    }
    // torso, head, legs, arms, hair …
  },
  "tags": [ { "name": "idle", "from": 1, "to": 2, "direction": "forward", "repeat": 0,
              "summary": { "height": [34, 35], "top_y": [11, 12], "bbox_w": [12, 12],
                           "variants": { "eye": ["open", "closed"], "leg_near": ["straight"] /* … */ } } } /* , walk */ ],
  "frames": [
    { "frame": 1, "label": "idle:1", "tag": "idle", "i": 1, "ms": 400,
      "parts": [
        { "part": "head", "variant": "side", "tile": 1, "pos": [19, 14], "z": 0, "order": [5, 0],
          "bbox": [19, 14, 11, 10], "ref_w": [24, 23], "anchors_w": { "eye": [27, 18], "crown": [24, 15] },
          "joint": { "to": "torso.neck", "off": [0, 0], "dist": 0, "ok": true }, "linked": false }
        // … 나머지 7개 부위
      ],
      "draw_order": ["arm_far", "leg_far", "leg_near", "torso", "head", "eye", "hair", "arm_near"],
      "bbox": [18, 11, 12, 35], "top_y": 11, "height": 35,
      "ground_contact": [ { "part": "leg_far", "x": [22, 25] }, { "part": "leg_near", "x": [24, 27] } ] }
  ],
  "warnings": []
}
```

AI는 이 파일로 "걷기 3프레임의 머리는 어디 있고, 무엇 위에 그려지고, 목에서 몇 px 어긋났는지"를 그림을 보지 않고 압니다.

---

## 5. `partrig` 서버와 도구

### 5-1. 파일 배치

`PARTRIG_ROOT`는 `examples/part-lab`입니다. 서버가 시작할 때 작업 폴더 기준으로 풀고, 없으면 시작하지 않습니다. 도구는 경로를 받지 않고 캐릭터 이름(`char`)만 받습니다. 그래서 `..`나 절대 경로로 폴더 밖에 쓸 수 없습니다. 결과에 나오는 경로는 모두 `PARTRIG_ROOT` 기준입니다.

```text
examples/part-lab/                    PARTRIG_ROOT
  .gitignore                          */build/, */cand/ 를 무시
  art/                                캐릭터 폴더(`rig_new`의 `dir`. 없으면 `<char>/`). 예제 mini는 `art/`
    mini.aseprite                     원본(유일)
    mini.colors.json                  색 규칙(7-1). 원본과 같이 바뀜
    edits/log.jsonl                   편집 기록(5-6). 커밋함
    edits/review/<n>/                 n번째 accept의 전/후 그림. 커밋함
    edits/region.json                 선택. 사용자만 씀(5-8)
    build/                            언제든 다시 만듦
      mini.rig.json
      frames/<tag>-<i>.png            i는 1부터(Aseprite 번호 + 1로 이름 바꿈)
      sheets/<tag>.png, <tag>.json    게임용 시트(json-array)
      review/<tag>-<scale>x-<bg>.png, <tag>-4x.gif
    cand/
      chain.json                      후보 줄 상태
      c0001/                          후보 하나
        mini.aseprite
        mini.colors.json
        rig.json
        frames/<tag>-<i>.png
        compare.png                   바뀐 프레임 전|후, 4배, 밝은 배경
        meta.json                     {id, parent, tool, args, sha256, colors_sha256, created_at, changed, checks}
    .partrig.lock                     편집 중 잠금(fcntl.flock). 서버와 CLI가 같이 씀
```

한 폴더에는 캐릭터 하나만 둡니다. `cand/`, `edits/`, `build/`의 경로에 캐릭터 이름이 없기 때문입니다. 두 캐릭터가 한 폴더에 있으면 후보 줄, 기록, 프레임 PNG를 같이 쓰게 됩니다(검증함: 한쪽의 `cand_reset`이 다른 쪽 후보를 지웠습니다). 그래서 폴더에 다른 캐릭터의 `.aseprite`가 있으면 모든 도구가 `E_ARGS`로 거절합니다. `rig_new`도 그런 폴더에는 만들지 않습니다.

```text
tools/partrig/                        [A] = 서버 담당, [B] = 검사 담당
  NOTICE                 MalloyTheDev/aseprite-mcp MIT 출처와 전문              [A]
  server.py              MCP stdio 서버. 표준 라이브러리만                     [A]
  partrig.py             도구 함수와 CLI, 후보 줄, 기록, 범위 확인               [A]
  aseprite.py            Aseprite 실행(30초 제한, stderr 꼬리, in/out JSON)     [A]
  rig_build.py           덤프 → rig.json                                         [A]
  lua/dump_rig.lua       읽기                                                    [A]
  lua/rig_new.lua        빈 캐릭터 만들기                                        [A]
  lua/place.lua          part_move, part_place, variant_swap, part_order          [A]
  lua/tiles.lua          variant_*, anchor_set, meta_set, palette_remap           [A]
  lua/frames.lua         frame_add, frame_remove, frame_duration                  [A]
  lua/palette.lua        ramp_set, palette_reorder                                [A]
  hooks/region_guard.py  선택(5-8)                                               [A]
  rig_render.py          rig.json만으로 프레임 다시 조립(R1, pick, 부위 지도)    [B]
  check_rig.py           6절 R0–R9                                               [B]
  check_colors.py        7절 A1–A8, B1–B8, 고침 제안                             [B]
  colormath.py           OKLab, CIEDE2000, HSV, HLS(조사 때 만든 것을 옮김)      [B]
  tests/                 단위 시험, 10절 시험, seed_defects.lua, fixtures/       [A, B]
```

**두 사람이 나눠 만들 때의 경계**

- [A]는 `rig.json`(4-2)과 프레임 PNG(`frames/<tag>-<i>.png`, RGBA로 바꿔 비교)를 만듭니다.
- [B]는 이 두 가지만 읽습니다. Aseprite를 부르지 않습니다.
- [A]는 [B]의 함수를 import해 부릅니다.
  - `rig_render.render(rig: dict, label: str) -> numpy.ndarray`(H×W×4, uint8)
  - `rig_render.owner_map(rig: dict, label: str) -> list[list[str | None]]`(픽셀마다 그 픽셀을 그린 부위)
  - `check_rig.run(rig: dict, frames_dir: Path, phase: str) -> list[Finding]`
  - `check_colors.run(rig: dict, colors: dict, frames_dir: Path, phase: str) -> list[Finding]`
- [B]의 CLI도 같은 일을 합니다. `python3 tools/partrig/check_rig.py --rig R --frames D --phase edit|accept`는 `{"fail":n,"warn":n,"findings":[…]}`를 stdout에 쓰고 종료 코드 0입니다(인자 오류만 2).
- [B]는 [A]를 기다리지 않고 3-3의 4프레임 시험 파일(`critique/make.lua`로 다시 만듦)과 손으로 쓴 그 `rig.json`으로 시험합니다.

### 5-2. MCP 연결

- **전송**: stdio, UTF-8. 메시지 하나가 한 줄인 JSON-RPC 2.0입니다(줄바꿈으로 구분, 메시지 안에 줄바꿈 없음). stdout에는 메시지 말고 아무것도 쓰지 않습니다. 기록은 stderr로 씁니다.
- **`initialize`**: 응답 `{protocolVersion, capabilities: {tools: {listChanged: false}}, serverInfo: {name: "partrig", version: "0.1.0"}, instructions}`. 받는 버전은 `2025-11-25`, `2025-06-18`, `2025-03-26`, `2024-11-05`입니다. 클라이언트가 보낸 값이 이 중에 있으면 그대로 돌려주고, 없으면 `2025-11-25`를 돌려줍니다.
- **`notifications/initialized`**와 다른 알림: 답하지 않습니다. 모르는 알림은 무시합니다.
- **`ping`**: `{}`.
- **`tools/list`**: `{tools: [{name, description, inputSchema}]}`. 페이지 나누기는 없습니다. `inputSchema`는 JSON Schema 객체이고 `additionalProperties: false`입니다. 설명은 한 줄로 짧게 씁니다.
- **`tools/call`** `{name, arguments}`: 결과 `{content, structuredContent, isError}`.
  - `content[0]`은 `{type: "text", text: <결과 JSON 문자열>}`입니다.
  - 그림이 있으면 `{type: "image", data: <base64>, mimeType: "image/png"}`를 덧붙입니다(`render`, 편집 도구의 `compare.png`).
  - `structuredContent`는 결과 객체 그대로입니다. 버전이 `2025-06-18` 이상일 때만 넣습니다.
  - 도구 오류(`E_*`, 5-3)는 JSON-RPC 오류가 아니라 `isError: true`인 결과로 돌려줍니다. AI가 읽고 고칠 수 있게 하려는 것입니다.
- **JSON-RPC 오류**: 깨진 JSON `-32700`, 요청 꼴이 아님(배열 묶음 포함) `-32600`, 모르는 메서드 `-32601`, 모르는 도구 `-32602`, 서버 내부 예외 `-32603`.
- **처리**: 요청을 한 번에 하나씩 처리합니다. Aseprite도 한 번에 하나만 돌립니다.
- **instructions**(서버가 AI에게 주는 짧은 안내): "먼저 `rig_read`. 요청 하나에 편집 하나. 결과의 `checks`와 `compare.png`를 보고 `accept`. 검사 기준(`criteria_change`)을 바꾸기 전에는 사용자에게 묻기."
- **Lua 실행**: `aseprite -b --script-param in=<절대경로>/in.json --script-param out=<절대경로>/out.json --script tools/partrig/lua/<이름>.lua`. `in.json`은 `{file, args}`, `out.json`은 `{ok, ...}`입니다. 값을 Lua 코드 문자열에 끼워 넣지 않습니다. 30초가 넘거나 종료 코드가 0이 아니면 `E_ASEPRITE`입니다. 오류 문구에서 임시 경로는 지웁니다.

Claude Code 설정은 저장소 맨 위 `.mcp.json`입니다. Claude Code 안에서 도구 이름은 `mcp__partrig__<도구>`가 됩니다.

```json
{ "mcpServers": { "partrig": {
    "command": "python3", "args": ["tools/partrig/server.py"],
    "env": { "PARTRIG_ROOT": "examples/part-lab", "PYTHONDONTWRITEBYTECODE": "1" } } } }
```

`server.py`와 `partrig.py`는 맨 앞에서 `sys.dont_write_bytecode = True`도 둡니다. CLI는 `python3 tools/partrig/partrig.py <도구> --json '<인자 JSON>'`이고, 결과 JSON을 stdout에 씁니다. 종료 코드는 성공 0, 도구 오류 1, 사용법 오류 2입니다.

### 5-3. 공통 규칙

**인자 타입**

```text
Char      문자열 ^[a-z][a-z0-9_]{0,31}$. 부위·모양·태그·그룹·램프 이름도 같은 규칙
Sha       소문자 hex 64자
Target    "original"(기본) | "head"(후보 줄의 마지막) | 후보 id("c0001" 꼴)
Frame     "walk:3"(태그 안 번호, 1부터) | "#5"(전체 번호, 1부터)
Frames    Frame | "walk:*"(그 태그 전체) | "*"(모든 프레임) 의 배열. 1개 이상. 겹치면 한 번으로 셈
Pt        [int, int]
Rect      [x, y, w, h], w와 h는 1 이상
Sym       "." | 팔레트 글자("1", "a" …) | "outline" | "<ramp>.<step>"(예 "skin.1")
ColorRef  int(팔레트 인덱스) | "outline" | "<ramp>.<step>" | "#rrggbb"(팔레트에 정확히 있는 색)
Budget    {dw: [int, int], dh: [int, int], dpx: [int, int]}, 각 [최소, 최대], 최소 ≤ 최대
Edit      {x: int, y: int, before: Sym, after: Sym}   (타일 좌표)
Review    {by: "ai" | "user", verdict: "better" | "not_worse", note: string}
```

- 정수 자리에 `1.0`이 오면 1로 받습니다. `1.5`는 `E_ARGS`입니다.
- 모르는 인자, 빠진 필수 인자, 같이 쓸 수 없는 인자도 `E_ARGS`입니다.
- 이름이 없으면 `E_NOT_FOUND`이고, `details.choices`에 쓸 수 있는 이름을 모두 줍니다.

**결과 봉투**

```jsonc
// 성공
{ "ok": true, "tool": "part_move", "char": "mini", /* 도구별 값 */ }
// 실패 (MCP isError: true)
{ "ok": false, "tool": "part_move", "char": "mini",
  "error": { "code": "E_STALE", "message": "base_sha256 does not match head c0001", "details": { "current_sha256": "…" } } }
```

**편집 도구의 성공 결과** (후보를 만든 경우)

```jsonc
{
  "ok": true, "tool": "part_move", "char": "mini",
  "candidate": "c0002", "parent": "c0001",          // 줄이 비어 있었으면 parent는 "original"
  "sha256": "…",                                    // 새 후보 파일의 sha256. 다음 편집의 base_sha256
  "verified": [ { "what": "walk:3 head pos", "want": [19, 16], "got": [19, 16] } ],
  "changed": { "frames": ["walk:3"], "unchanged_frames": [], "px": 41,
               "by_frame": { "walk:3": { "px": 41, "bbox": [18, 12, 12, 14] } } },
  "checks": { "fail": 0, "warn": 1, "findings": [ /* Finding */ ] },
  "criteria_change": false,
  "preview": "mini/cand/c0002/compare.png",
  "warnings": []                                    // 예 "W_NO_VISIBLE_CHANGE"
}
```

**Finding** (검사 결과 한 건)

```ts
type Finding = {
  check: string;              // "R3", "B4", "A2", "SCOPE" …
  level: "FAIL" | "WARN";
  frame: Label | null;
  part: string | null;
  variant: string | null;
  at: Pt | null;              // frame이 있으면 캔버스 좌표, 없으면 타일 좌표
  msg: string;                // 한 줄. 예 "walk:2 head uses side_b; one_variant expects side"
  data: object;               // 검사별 값(6-2, 7-2)
};
```

목록은 FAIL 먼저, 그다음 검사 번호, 프레임 순서로 정렬합니다.

**오류 코드**

| 코드 | 언제 | `details` |
|---|---|---|
| `E_ARGS` | 스키마에 안 맞는 인자 | `{field, reason}` |
| `E_NOT_FOUND` | 없는 캐릭터·부위·모양·프레임·태그·그룹·붙는 점·후보, 그 프레임에 놓이지 않은 부위 | `{kind, name, choices}` |
| `E_STALE` | `base_sha256`이 대상 파일과 다름. 후보 파일이나 그 `colors.json`이 도구 밖에서 바뀜(`meta.json`의 sha256과 다름) | `{current_sha256}`, 후보면 `{candidate, file, recorded_sha256}`도 |
| `E_ORIGINAL_CHANGED` | 후보 줄이 있는데 그 사이 원본이 바뀜(사람이 화면에서 저장) | `{root_sha256, current_sha256}` |
| `E_NOT_HEAD` | `accept`의 후보가 줄의 마지막이 아님 | `{head}` |
| `E_BEFORE_MISMATCH` | `before`가 지금 픽셀과 다름 | `{mismatches: [{x, y, before, actual}]}` |
| `E_OUT_OF_TILE` | 타일 밖 좌표 | `{x, y, tile_size}` |
| `E_BAD_SYMBOL` | 없는 글자, 이 부위가 못 쓰는 색 | `{symbol, allowed}` |
| `E_EXISTS` | 이미 있는 캐릭터·모양 이름 | `{name}` |
| `E_IN_USE` | 쓰이는 모양·기본 모양 삭제, 태그를 비우는 프레임 삭제 | `{frames}` |
| `E_NO_EFFECT` | 픽셀을 바꾸는 도구가 아무것도 안 바꿈 | `{}` |
| `E_SCOPE` | 허용 밖 프레임의 픽셀이 바뀜 | `{frames, px}` |
| `E_NOT_ZERO` | 픽셀이 바뀌면 안 되는 도구가 픽셀을 바꿈 | `{frames, px}` |
| `E_VERIFY` | 다시 읽었더니 요청한 값이 안 들어감 | `{what, want, got}` |
| `E_OFF_RAMP` | `palette_reorder`: `colors.json`에 없는 색을 쓰는 픽셀이 있음 | `{colors: [{hex, px, where: [{part, variant}]}]}` |
| `E_PALETTE` | 36색 초과, 0번이 투명이 아님 | `{size}` |
| `E_CHECK_FAIL` | `accept`·`palette_reorder`를 막는 FAIL이 있음 | `{findings}` |
| `E_NOT_PART_RIG` | 이 사양 구조가 아닌 파일(인덱스 모드가 아님, 부위 레이어가 없음, 태그·레이어 이름이 규칙 밖, 3-1) | `{reasons}` |
| `E_ASEPRITE` | Aseprite가 0이 아닌 코드로 끝남, 30초 초과 | `{exit, stderr_tail}` |

### 5-4. 도구 목록

모든 도구는 `char`를 받습니다. 편집 도구는 `base_sha256`도 받습니다(아래에서는 생략). 결과의 `+{…}`는 위 봉투에 더해지는 값입니다.

**읽기와 검사** (후보를 만들지 않음)

```text
rig_read        {char, target?, inline?: false}
                → {path, sha256, summary: {parts, variants, frames, tags: [string]}, warnings: int, rig?: Rig}
                원본이면 build/<char>.rig.json, 후보면 cand/<id>/rig.json에 씀. inline이면 rig도 돌려줌
variant_rows    {char, part, variant, target?}
                → {part, variant, tile, size: Pt, rows: [string],
                   legend: {Sym: "transparent" | "outline" | "<ramp>.<step>" | "#rrggbb"}, hex: {Sym: "#rrggbb"},
                   ref, anchors, open_region, budget, bbox, pixels, used_in: [Label]}
pick            {char, frame: Frame, x: int, y: int, target?}
                → {frame, x, y, top: Hit | null, stack: [Hit]}       stack은 앞→뒤
                Hit = {part, variant, tile, tx, ty, sym, color}       tx, ty는 타일 좌표
render          {char, frames: Frames, scale?: 4, bg?: "light", onion?: false, target?}
                → {path} + 그림        scale ∈ {1,2,4,8}; bg "light" = #e8e8e8, "dark" = #101010;
                onion이면 태그 안 앞뒤 프레임을 35% 불투명으로 밑에 깔기
rig_check       {char, target?, phase?: "edit"} → {fail, warn, findings}
color_check     {char, target?, phase?: "edit"} → {fail, warn, findings, ramps: {<ramp>: {L, dE00, dHue}}}
cand_status     {char} → {root_sha256 | null, head | null, items: [{id, tool, args, sha256, fail, warn}]}
export          {char, what: ("frames" | "sheets" | "gif" | "review")[], target?} → {paths: [string]}
```

**편집** (호출마다 후보 하나)

```text
variant_new     {part, name, from?: string, rows?: [string], ref?: Pt, anchors?: {name: Pt},
                 open_region?: [Rect], budget?: Budget, edits?: [Edit]}
                from과 rows 중 정확히 하나. rows면 ref 필수, 줄 수·길이 = 타일 크기, 글자는 그 부위가 쓸 수 있는 것만.
                from이면 그림과 ref·anchors·open_region·budget을 복사하고 준 값으로 덮어씀.
                edits는 같은 호출 안에서 새 타일에 적용(만들기 + 고치기가 한 번에 됨)
                → +{variant, tile, tile_sha256}
variant_patch   {part, variant, edits: [Edit] (1–256개)}  → +{tile_px}
variant_remove  {part, variant}                          쓰는 프레임이 있거나 기본 모양이면 E_IN_USE
variant_rename  {part, variant: string | "#<타일번호>", to}  화면 편집으로 생긴 이름 없는 타일에 이름 주기
anchor_set      {part, variant, name, at: Pt | null}     name "ref"면 null 불가. null은 붙는 점 삭제
meta_set        {scope: "sprite" | "part" | "variant", part?, variant?, set: {key: value | null}}
                sprite: ground_y, base_tag, airborne_tags, groups, rules
                part: parent, attach, slack(0–4), kind, base_variant, budget
                variant: open_region, budget(null = 부위 예산 따름)
part_move       {part? | group?, frames, dx, dy, with_children?: true}
part_place      {part, frames, variant?: string | null, at?: "anchor" | Pt, with_children?: true}
variant_swap    {part, frames, variant, with_children?: true}
part_order      {part, frames, below?: part | above?: part | reset?: true}
                → +{z: {Label: int}, draw_order: {Label: [string]}, crossed: {Label: [string]}}
frame_add       {tag, after: Frame | "start", copy_of: Frame}   → +{frame: Label}
frame_remove    {frames}
frame_duration  {frames, ms: int (10–10000)}
ramp_set        {ramp, colors: ["#rrggbb"]}              단계 수는 그대로. 팔레트와 colors.json을 같이 바꿈
palette_remap   {part, variant?, map: [{from: ColorRef, to: ColorRef}], dry_run?: false}
                variant가 없으면 그 부위의 모든 모양. to는 그 부위가 쓸 수 있는 색만
                → +{px_by_variant: {variant: int}}      dry_run이면 후보 없이 {would_change: {variant: [[x, y, from, to]]}}
palette_reorder {dry_run?: false}  → +{old_to_new: {"<old>": int}, dropped: [int], palette: ["#rrggbbaa"]}
```

**움직임 도구의 정확한 뜻**

- `part_move {part}`: 그 부위와 **모든 자손**(parent를 따라 내려가는 부위)을 `(dx, dy)`만큼 옮깁니다. `with_children: false`면 그 부위만 옮깁니다. `part_move {part:"torso"}`는 캐릭터 전체 이동입니다.
- `part_move {group}`: 그룹에 **적힌 부위만** 옮깁니다. 자손을 더하지 않습니다. `with_children`을 같이 주면 `E_ARGS`입니다. 그래서 `upper`를 옮겨도 다리는 그대로입니다.
- `part_place`: 셀을 놓거나 뺍니다. `variant`를 빼면 지금 모양(셀이 없으면 기본 모양), `null`이면 셀 삭제입니다. `at: "anchor"`(기본)는 `부모 anchors_w[attach] − ref`에 놓습니다(이음새 차이 0). 부모가 그 프레임에 없으면 `E_NOT_FOUND`, 뿌리 부위에 `"anchor"`면 `E_ARGS`입니다. `with_children`이면 자손도 그 부위가 움직인 만큼 같이 옮깁니다.
- `variant_swap`: 타일 번호를 바꾸고, 붙는 점이 그대로 있게 `위치 += 이전 ref − 새 ref`를 합니다. `with_children`이면 자식마다 `위치 += 새 anchors_w[attach] − 이전 anchors_w[attach]`(손자도 같은 식). 새 모양에 자식의 붙는 점이 없으면 `E_NOT_FOUND`입니다.
- `part_order {below: T}`: 부위 P의 `z`를 정합니다. 키는 `(layer + z, z)`입니다. `z = 0`으로 P가 T 뒤면 0. 아니면 `z1 = layer(T) + z(T) − layer(P)`, `z1 < z(T)`면 `z1`, 아니면 `z1 − 1`. `above`는 부등호와 `+1`이 반대입니다. `reset`은 `z = 0`. 결과의 `crossed`는 순서가 뒤바뀐 다른 부위들입니다.
- `frame_add`: `after` 바로 뒤(또는 태그 맨 앞)에 프레임을 넣고, `copy_of`의 셀(타일 번호, 위치, `zIndex`)과 시간을 복사합니다. 연결하지 않습니다. 그다음 모든 태그 범위를 다시 써서 `tag`만 1 늘어나게 합니다(3-5).

**마무리와 만들기**

```text
accept          {char, candidate, base_sha256, request: string, review: Review}
                candidate는 줄의 마지막이어야 함. base_sha256은 지금 원본의 sha256(= 줄을 시작할 때 값)
                → {sha256, log: "mini/edits/log.jsonl", line: int}
cand_reset      {char, to?: string}  to 뒤의 후보를 버림(to가 없으면 전부) → {dropped: [string], head}
rig_new         {char, canvas: Pt, ground_y, base_tag, colors: Colors, parts: [PartDecl],
                 tags: [{name, frames: int, ms: int}], groups?, rules?}
                PartDecl = {name, tile_size: Pt, parent: string | null, attach: string | null,
                            slack?: 0, kind?: "body", base_variant: string, budget?: Budget}
                parts 순서 = 레이어 순서(뒤→앞). 모양은 variant_new로 그림.
                원본을 바로 만듦(후보 없음, base_sha256 없음). 이미 있으면 E_EXISTS → {path, sha256}
```

**데이터 폴더** (`parts/`, `motions/` 파일로 만들 때. `examples/part-lab/art` 꼴)

```text
preview_data    {dir, tags?, scale?: [1, 4], bg?: ["light", "dark"], phase?: "accept", out?}
                → {char, dir, heights: {Label: int}, checks: {fail, warn, findings},
                   problems: [{file, check, level, msg}], frames_dir, rig, paths: [string], ms} + 그림
                char 없음. Aseprite를 부르지 않음: 데이터 → dump_rig.lua와 같은 꼴 → rig.json(4-2) → rig_render(6-1) → 검사.
                <dir>/build/preview/(또는 out)에 <tag>-<n>x-<bg>.png, contact-<n>x-<bg>.png, frames/, rig.json.
                bg에 "green"(#5a8a3a)도 됨. scale, bg는 값 하나도 받음
rig_build       {char, dir, export?: false}
                → {path, sha256, colors, rig, variants, frames, ops, heights, checks, paths, ms}
                <dir>/<char>.aseprite를 rig_new 한 번 + apply_ops 한 번으로 만들고, 한 번 덤프해 데이터로 만든 rig와
                같은지 봄(다르면 파일을 지우고 E_VERIFY). 이미 있으면 E_EXISTS. 기록은 new + build(데이터 파일 sha256).
                export면 export {assets, frames, sheets, gif, review}와 8배 render도 함
```

데이터에 문제가 있으면 둘 다 첫 문제의 코드(`E_BAD_SYMBOL`, `E_ARGS`, `E_NOT_FOUND` …)로 실패하고 `details.problems: [{file, code, msg, at?}]`에 전부 적습니다.

`Colors`는 7-1의 `colors.json` 꼴입니다. 도구는 모두 29개입니다(읽기 8, 편집 16, 마무리와 만들기 3, 데이터 폴더 2).

### 5-5. 편집 한 번의 흐름

후보는 캐릭터마다 한 줄로 이어집니다. 첫 편집은 원본에서, 다음 편집은 줄의 마지막 후보에서 시작합니다. `cand/chain.json`은 `{"root_sha256": "…", "head": "c0003", "items": ["c0001", "c0002", "c0003"], "next": 4}`입니다. 후보 id는 다시 쓰지 않습니다.

1. **잠금.** `mini/.partrig.lock`을 잡습니다.
2. **입력 검사.** 인자 스키마(`E_ARGS`), 대상 결정(줄이 비면 원본, 아니면 head), 줄이 있는데 원본 sha256이 `root_sha256`과 다름(`E_ORIGINAL_CHANGED`), head 후보 파일이 그 후보를 만든 뒤 바뀜(`E_STALE`), `base_sha256` 불일치(`E_STALE`), 이름(`E_NOT_FOUND`).
3. **후보 만들기.** 대상 파일과 `colors.json`을 `cand/c000N/`에 복사하고 Lua를 돌립니다. 한 호출이 여러 프레임을 바꿔도 Lua 실행은 한 번이고, 전부 되거나 전부 안 됩니다. 실패하면 폴더를 지우고 오류를 돌려줍니다.
4. **다시 읽기.** 후보를 덤프해 요청한 값이 들어갔는지 봅니다(`verified`, 아니면 `E_VERIFY`).
5. **바뀐 범위 확인.** 후보와 부모의 프레임을 Aseprite로 내보내 RGBA로 비교합니다. 아래 표를 어기면 후보를 지우고 오류를 돌려줍니다.
6. **검사.** `rig_check`, `color_check`를 `phase: "edit"`로 돌려 `checks`에 넣습니다. FAIL이 있어도 후보는 남깁니다. 여러 단계 편집 중간에는 FAIL이 생길 수 있기 때문입니다. FAIL은 `accept`만 막습니다.
7. **전/후 그림.** 바뀐 프레임(최대 4개)의 전|후 4배 그림을 `compare.png`로 만들어 결과에 붙입니다.
8. **기록.** 줄에 더하고 `call` 기록을 남깁니다(5-6).

| 도구 | 바뀌어도 되는 프레임 | 효과 확인 |
|---|---|---|
| `part_move`, `part_place`, `variant_swap` | `frames`만 | 픽셀이 1개 이상 바뀜. 아니면 `E_NO_EFFECT`. 안 바뀐 프레임은 `unchanged_frames`에 적음 |
| `part_order` | `frames`만 | `draw_order`가 바뀜. 픽셀이 0개 바뀌면 `W_NO_VISIBLE_CHANGE` 경고만(겹치지 않는 부위) |
| `variant_patch`, `palette_remap` | 그 모양을 쓰는 프레임 | 타일 픽셀이 1개 이상 바뀜(아직 안 쓰는 모양도 됨) |
| `ramp_set` | 그 램프 색을 쓰는 프레임 | 팔레트 색이 1개 이상 바뀜 |
| `frame_add` | 새 프레임만. 새 프레임은 `copy_of`와 픽셀이 같아야 함 | 프레임 수 +1 |
| `frame_remove` | 지운 프레임만(나머지는 번호를 맞춰 비교) | 프레임 수 감소 |
| `variant_new`, `variant_remove`, `variant_rename`, `anchor_set`, `meta_set`, `frame_duration`, `palette_reorder` | **없음**. 모든 프레임 0px 차이, 아니면 `E_NOT_ZERO` | 다시 읽어 값 확인(`E_VERIFY`) |

`variant_new {from}`은 같은 그림의 타일을 하나 더 만듭니다. 그래서 R2의 "같은 그림 타일 두 개"는 `phase: "edit"`에서는 WARN이고 `accept`에서만 FAIL입니다. 보통은 `edits`를 같이 줘서 한 번에 만들고 고칩니다.

`preview_data`, `rig_build`는 이 흐름을 타지 않습니다(후보 없음). 처음 만들 때는 모양과 배치를 데이터 파일에서 고치고 `preview_data`로 보고, 되면 `rig_build`로 원본을 새로 만듭니다(있으면 지우고). 그 뒤의 작은 고침은 이 흐름으로 하고, 다시 `rig_build`할 거면 같은 고침을 데이터에도 적습니다.

### 5-6. `accept`와 기록

**`accept`가 하는 일**

1. 후보가 줄의 마지막인지(`E_NOT_HEAD`), `base_sha256`이 지금 원본과 같은지(`E_STALE`) 봅니다. 줄의 모든 후보 파일과 `colors.json`의 sha256이 `meta.json`에 적힌 값(도구가 만든 값)과 같은지도 봅니다(`E_STALE`). 도구 밖에서 후보를 바꾸면 범위 확인을 거치지 않은 변경이 다른 요청의 이름으로 원본에 들어가기 때문입니다(검증함).
2. `rig_check`, `color_check`를 `phase: "accept"`로 돌립니다. FAIL이 있으면 `E_CHECK_FAIL`입니다.
3. 후보 파일을 임시 이름으로 복사한 뒤 `os.replace`로 원본과 `colors.json`을 바꿉니다.
4. 원본을 다시 덤프해 sha256이 후보와 같은지 봅니다. `build/`를 다시 만듭니다.
5. 줄의 `compare.png`들을 `edits/review/<n>/`로 옮기고 `cand/`를 비웁니다. `accept` 기록을 남깁니다.

검토 승인은 그 sha256에 묶입니다. 원본이 바뀌면 다시 검토합니다.

**기준 바꾸기(`criteria_change`)**: `meta_set`의 `ground_y`, `base_tag`, `airborne_tags`, `rules`, `slack`, `base_variant`, `budget`, `open_region`, `anchor_set`, 그리고 `budget`이나 `open_region`을 주는 `variant_new`는 검사 기준을 바꿉니다. 결과와 기록에 `criteria_change: true`가 붙습니다. AI는 이런 편집 전에 사용자에게 묻고, `accept`의 `review.by`를 `"user"`로 적습니다. **도구가 이것을 막지는 않습니다.** AI가 `by`를 거짓으로 쓸 수 있기 때문입니다. 기록에 남아 사람이 찾아볼 수 있을 뿐입니다. 10절 시험은 결함 고치기 기록에 기준 바꾸기가 없는지 봅니다.

**기록 `edits/log.jsonl`**: 한 줄에 JSON 하나, 덧붙이기만 합니다. 공통 필드는 `v`(1), `ts`(ISO 8601), `event`, `char`입니다.

```jsonc
{"v":1,"ts":"2026-11-01T15:31:02+09:00","event":"new","char":"mini","sha256":"…"}
{"v":1,"ts":"…","event":"call","char":"mini","tool":"part_move",
 "args":{"part":"head","frames":["walk:3"],"dx":0,"dy":1},"ok":true,"error":null,
 "candidate":"c0001","parent":"original","base_sha256":"…","sha256":"…",
 "changed":{"frames":["walk:3"],"px":41},"checks":{"fail":0,"warn":1},"criteria_change":false,"ms":640}
{"v":1,"ts":"…","event":"call","char":"mini","tool":"variant_patch","args":{"…":"…"},"ok":false,
 "error":{"code":"E_BEFORE_MISMATCH"},"candidate":null,"ms":180}
{"v":1,"ts":"…","event":"accept","char":"mini","candidate":"c0001","chain":["c0001"],
 "before_sha256":"…","after_sha256":"…","request":"걷기 3프레임 머리 1px 내려",
 "review":{"by":"ai","verdict":"not_worse","note":"neck off (0,1), within slack"},
 "criteria_change":false,"checks":{"fail":0,"warn":1},"review_dir":"mini/edits/review/3"}
{"v":1,"ts":"…","event":"reset","char":"mini","dropped":["c0002","c0003"]}
{"v":1,"ts":"…","event":"external","char":"mini","sha256":"…","last_known":"…"}
```

읽기 도구 호출도 `call`로 남깁니다(`candidate: null`). `external`은 `rig_read`가 원본 sha256이 마지막 `new`·`accept`와 다른 것을 보았을 때 한 번 남깁니다.

### 5-7. 사람이 Aseprite 화면에서 고친 뒤

1. 사람은 원본 `mini/mini.aseprite`를 Aseprite에서 엽니다. 타일맵 레이어는 **Manual** 타일 모드로 고칩니다.
2. 저장합니다. 그 사이 후보 줄이 있었다면 그 줄은 쓸 수 없습니다(`E_ORIGINAL_CHANGED`). AI는 `cand_reset` 후 다시 시작합니다.
3. AI는 `rig_read`로 다시 읽습니다. `external` 기록이 남습니다.
4. AI는 `rig_check`, `color_check`를 돌립니다. 이름 없는 타일(R2), 연결 셀(R0), 모양 예산(R5) 같은 결과를 프레임·부위와 함께 보고합니다.
5. 사람이 바꾼 것을 AI가 되돌리지 않습니다. FAIL이 있으면 의도한 것인지 묻습니다. 이름 없는 타일이 의도한 새 모양이면 `variant_rename`으로 이름을 줍니다.

### 5-8. 고칠 영역 제한

사용자가 "투구 챙만"처럼 고칠 곳을 좁힐 때의 이야기입니다.

**지금 강제되는 것**

- `variant_patch`는 이름을 준 모양의 타일 하나만 바꿉니다. 다른 부위와 다른 모양은 구조상 건드릴 수 없습니다.
- 좌표는 타일 안(`E_OUT_OF_TILE`), `before`는 지금 픽셀과 같아야 하고(`E_BEFORE_MISMATCH`), 색은 그 부위가 쓸 수 있는 것만(`E_BAD_SYMBOL`)입니다.
- 픽셀이 바뀐 프레임은 그 모양을 쓰는 프레임뿐이어야 합니다(`E_SCOPE`).
- 모든 호출이 좌표와 함께 기록에 남습니다.

**강제되지 않는 것**: 타일 **안에서** 어느 픽셀을 고칠지입니다. 사용자가 말한 영역은 AI가 받는 지시일 뿐이고, AI가 넓혀도 v1 도구는 막지 않습니다. 기록으로 나중에 확인할 수 있을 뿐입니다.

**선택: 훅으로 막기 (11절 결정)**

- 사용자가 자기 터미널에서 `python3 tools/partrig/partrig.py region_set --char mini --part head --variant side --rect 8,6,3,4`를 돌립니다. `mini/edits/region.json`에 `{"part":"head","variant":"side","rects":[[8,6,3,4]],"set_at":"…"}`가 써집니다. `region_clear`로 지웁니다. 이 두 명령은 CLI에만 있고 MCP 도구에는 없습니다.
- `.claude/settings.json`에 PreToolUse 훅을 둡니다. matcher는 `mcp__partrig__variant_patch|mcp__partrig__variant_new|mcp__partrig__palette_remap`, 명령은 `python3 tools/partrig/hooks/region_guard.py`입니다.
- 훅은 stdin의 `tool_name`, `tool_input`을 읽습니다. 영역이 있을 때, 그 모양에 대한 `variant_patch`의 좌표가 영역 밖이면 종료 코드 2로 막고 이유를 stderr로 AI에게 돌려줍니다. 같은 모양에 대한 `variant_new`, `palette_remap`은 영역이 있는 동안 막습니다.
- 훅은 모델 밖에서 돌기 때문에 AI가 도구 인자로 영역을 넓힐 수 없습니다. 다만 AI가 Bash나 Write로 `region.json`을 고치는 것까지 막으려면, 같은 훅이 `Bash`, `Write`, `Edit` 호출에서 그 파일 경로와 `region_set`을 거절해야 합니다.

### 5-9. 반복 규칙 (atlas `ai-pixel-harness-design.md`)

- 요청 하나에 한 가지만 고칩니다. 한 요청 = 한 `accept`입니다.
- 최대 3번 시도합니다. 연속 2번 거절되면 멈추고 사용자에게 묻습니다.
- 기술적 수리(구멍 메우기 등)는 "나빠지지 않음"(`not_worse`)이면 받습니다. 모양 개선은 전/후 비교에서 "나아짐"(`better`)이어야 받습니다.

### 5-10. 사람 요청 → 도구 호출

모든 호출에 `char`와 `base_sha256`이 들어갑니다(생략).

| 요청 | 도구 호출 | 결과 |
|---|---|---|
| "걷기 3프레임 머리 1px 내려" | `part_move {part:"head", frames:["walk:3"], dx:0, dy:1}` | 머리·눈·입·머리카락(자손)이 같이 내려감. 목 이음새 off (0,1)은 slack 1 안. walk:3 키 48→47(허용) |
| "idle 2에서 눈 감겨" | `variant_swap {part:"eye", frames:["idle:2"], variant:"closed"}` | idle:2만 바뀜 |
| "숨쉴 때 윗몸만 1px 내려" | `part_move {group:"upper", frames:["idle:1"], dx:0, dy:1}` | 그룹에 적힌 부위만 내려감. 다리는 그대로. v2 `mini`는 엉덩이 off가 원래 (±1,0)이라 (±1,−1)이 되고, dist(큰 쪽) 1은 slack 1 안. 이미 내려간 idle:2에 같은 호출을 하면 off (±1,−2)라서 R3 FAIL |
| "걷기 1에서 다리를 엉덩이에 다시 붙여" | `part_place {part:"leg_near", frames:["walk:1"], at:"anchor"}` | 그 프레임 다리가 엉덩이 붙는 점으로 감 |
| "걷기 2에서 앞팔이 몸 뒤로 가게" | `part_order {part:"arm_near", frames:["walk:2"], below:"torso"}` | `z = −5`. `crossed`에 torso, head, eye, mouth, hair. v2 `mini`에는 규칙 `above arm_near torso`가 있어 R6 FAIL이므로 `accept` 전에 규칙을 바꿀지 사용자에게 물음 |
| "턱 끝을 좀 둥글게" | `variant_patch {part:"head", variant:"side", edits:[{x:9,y:12,before:"outline",after:"."},{x:9,y:11,before:"skin.2",after:"outline"}]}` | 머리를 쓰는 모든 프레임이 똑같이 바뀜(v2 `mini`: 12프레임, 24px, 검사 0/0) |
| "걷기 좀 느리게" | `frame_duration {frames:["walk:*"], ms:150}` | 시간만 바뀜, 픽셀 0 |
| "다리를 더 높이 드는 모양도" | `variant_new {part:"leg_near", name:"lift_high", from:"lift", edits:[…]}` → `variant_swap` | 새 모양을 만들고 고친 뒤 원하는 프레임에 끼움 |
| "머리색 더 밝게" | `ramp_set {ramp:"hair", colors:["#5a2e28","#864a36","#b06e40","#dca464"]}` | 머리 램프 색만 바뀜(색 수는 램프 단계 수와 같아야 함. v2 hair는 4단계). A2–A8, B8 다시 검사(v2 `mini`: 0/0) |
| "이 픽셀 뭐야?(walk:3의 24,20)" | `pick {frame:"walk:3", x:24, y:20}` | 맨 위 부위·모양·타일 좌표와 그 밑에 깔린 부위들 |
| "더 멋있게" | 바로 바꿀 도구가 없음 | AI가 어느 부위·모양을 어떻게 바꿀지 먼저 제안하고 확인받음 |

---

## 6. 조립과 검사

### 6-1. 조립

**Aseprite가 조립합니다** (게임과 검토용 그림의 기준).

- 프레임 PNG: `aseprite -b --split-tags mini.aseprite --save-as build/frames/{tag}-{tagframe}.png`. 번호가 0부터라 도구가 1부터로 이름을 바꿉니다(`walk-3.png` = `walk:3`).
- 게임용 시트: `aseprite -b --tag walk mini.aseprite --sheet build/sheets/walk.png --sheet-type horizontal --data build/sheets/walk.json --format json-array`.
- 검토용: 프레임 PNG를 Pillow로 1배·4배, 밝은(#e8e8e8)·어두운(#101010) 배경에 깔아 `build/review/`에 둡니다. GIF도 Pillow로 만듭니다.

**`rig_render.py`가 따로 조립합니다** (R1의 비교 대상).

- 입력은 `rig.json` 하나입니다. Aseprite를 부르지 않습니다.
- 프레임마다 `parts` 중 레이어가 보이는 것만 `order` = `(layer + z, z)`가 작은 것부터 그립니다. `layer`는 숨긴 레이어를 포함한 순번입니다(3-3).
- 그리기: `rows`의 글자 → 팔레트 인덱스 → `palette.colors`. 0번은 건너뜁니다. 캔버스 밖은 자릅니다. 섞기는 없습니다(R0가 불투명도 255, 보통 섞기를 보장).
- `owner_map`은 픽셀마다 그 픽셀을 마지막으로 그린 부위를 돌려줍니다. `pick`과 7-4의 "부위가 틀림" 판단에 씁니다.
- 시제품을 3-3의 시험 파일에 돌려 Aseprite와 0px 차이를 확인했습니다.

### 6-2. 검사 (`rig_check`)

FAIL은 `accept`를 막습니다. WARN은 보고만 합니다. `phase`가 다른 곳은 표에 적었습니다.

| 번호 | 검사 | 기준 |
|---|---|---|
| R0 | **구조** | 인덱스 모드, 투명 인덱스 0, 1번 = `colors.json`의 외곽선 색, 36색 이하. 레이어 그룹 없음. 부위 레이어는 타일맵이고 셀은 1×1. 타일 0(빈 타일)을 쓰는 셀 없음. 연결 셀 없음. 레이어·셀 불투명도 255, 보통 섞기. `_`로 시작하는 숨긴 레이어 말고 부위가 아닌 보이는 레이어 없음. 모든 프레임이 태그 하나에만 속하고 태그끼리 겹치지 않음. 태그·레이어 이름이 3-1 규칙 안. 어기면 FAIL |
| R1 | **다시 그리기 일치** | `rig_render.py`가 `rig.json`으로 그린 프레임과 Aseprite가 내보낸 프레임이 RGBA로 픽셀 단위로 같음. 다르면 FAIL. `data`에 다른 픽셀 수, 첫 좌표, 그 좌표의 `pick` 결과. 메타데이터가 그림을 빠짐없이 설명한다는 뜻입니다 |
| R2 | **모양 재사용** | 쓰이는 타일은 모두 모양 이름이 있음(없으면 FAIL, 쓰는 프레임을 적음). 한 부위 안에 모양 이름 중복 없음(FAIL). 한 부위 안에 그림이 똑같은 타일 둘: `accept`에서 FAIL, `edit`에서 WARN. 다른 픽셀이 3개 이하이면서 기본 모양 픽셀 수의 5% 이하인 두 모양: WARN(거의 복사본. 눈 `open`/`closed`처럼 작은 부위의 정상 모양은 5%를 넘어 걸리지 않음). 아무 프레임도 안 쓰는 모양: WARN |
| R3 | **이음새** | 자식 `joint.dist ≤ slack`. 그리고 자식과 부모의 불투명 픽셀이 겹치거나 맞닿음(대각선 포함). 자식이 있는데 부모가 그 프레임에 없음. `base_tag` 프레임에 놓인 `kind: "body"` 부위가 어느 프레임에 없음(예: 한 프레임에서 눈을 뺌). 어기면 FAIL |
| R4 | **땅선** | `airborne_tags`가 아닌 모든 프레임에서 가장 낮은 불투명 픽셀이 `ground_y`. 땅선 아래 픽셀이 있으면 FAIL |
| R5 | **크기 예산** | 부위마다 기본이 아닌 모양 v에 대해 `dw = bbox_w(v) − bbox_w(기본)`, `dh`, `dpx = pixels(v) − pixels(기본)`이 예산(모양 `budget`, 없으면 부위 `budget`) 안. 밖이면 FAIL. `data`에 세 값, 예산, `used_in`. **키 검사**: 어떤 프레임의 몸 키가 `base_tag` 프레임들의 최대 몸 키보다 크면(서 있을 때보다 키가 큼) `edit`에서 WARN, `accept`에서 FAIL. 몸 키는 `kind: "body"`이고 보이는 부위만으로 잽니다. 무기와 효과는 머리 위로 올라가도 됩니다. `airborne_tags`의 프레임은 재지 않습니다. 자세로 키가 작아지는 것은 허용 |
| R6 | **규칙** | 스프라이트 속성 `rules`대로(6-3). 어기면 FAIL, 프레임·부위·픽셀 수를 보고 |
| R7 | **외곽선 닫힘** | 모양마다 `edge` 픽셀이 모두 외곽선 색. 단 `open_region` 안의 픽셀과 `kind: "fx"` 부위는 예외. 아니면 FAIL(좌표 목록). 조립된 그림의 실루엣 가장자리 중 외곽선 비율이 90% 미만이면 WARN |
| R8 | **캔버스 여백** | 조립된 그림의 바깥 1px 테두리가 투명(`asset-rules.md` 3절). 아니면 FAIL |
| R9 | **기록 일치** | `source.sha256`, `source.colors_sha256`이 지금 파일과 같음. 다르면 FAIL(도구는 다시 덤프하고 돌리므로 보통 안 보임) |

편집마다 5-5의 "바뀐 범위 확인"도 따로 돕니다(결과의 `changed`, 오류 `E_SCOPE`, `E_NO_EFFECT`, `E_NOT_ZERO`).

**R5 키 검사를 `accept`에서 FAIL로 둔 이유.** 사용자가 지적한 "걷기가 서 있기보다 커 보임"이 바로 이 경우입니다. 처음에는 WARN이라서 `accept`를 막지 않았고, 걷기 윗몸을 1px 올린 편집(v1 `mini`, 키 36 > 35)이 그대로 들어갔습니다(검증함). 지금은 v2에서 키 49 > 48이 `accept`에서 막힙니다. 편집 중간에는 키가 잠깐 커질 수 있으므로 `edit`에서는 WARN입니다. 정말 커져야 하는 동작(점프)은 그 태그를 `airborne_tags`에 넣습니다. 이것은 기준 바꾸기라서 AI가 먼저 사용자에게 묻습니다(5-6).

**"걷기 3프레임 머리 1px 내려"가 통과하는지 (10절 배치 기준)**: R3 목 off (0,1), slack 1 안. R4 다리는 안 움직였으므로 그대로. R5 모양을 안 바꿨으므로 예산 그대로, walk:3 키 47 ≤ idle 최대 48이므로 걸리지 않음. R6 눈, 입, 머리카락이 머리와 같이 움직였으므로 그대로. R7 타일을 안 바꿨으므로 그대로. 바뀐 범위는 walk:3뿐. 모두 통과합니다. (초안 1의 "키 차이 ≤ 1px" 규칙은 v1 `mini`에서 34/35 사이에서 33이 되어 FAIL이었습니다. 그래서 바꿨습니다.)

### 6-3. 규칙 (R6)

모든 규칙은 `tags`를 받을 수 있습니다. 없으면 모든 프레임입니다. 그 프레임에 규칙의 부위가 없으면 그 프레임은 건너뜁니다.

| 규칙 | 뜻 | 실패 보고 |
|---|---|---|
| `{type:"inside", part, of}` | part의 불투명 픽셀이 모두 `of`의 불투명 픽셀 위에 있음(배치된 그림끼리 비교) | 프레임, 밖에 나온 픽셀 수와 좌표 |
| `{type:"not_cover", part, target}` | part가 target보다 앞에 그려질 때 둘의 불투명 픽셀이 겹치지 않음 | 프레임, 겹친 픽셀 수 |
| `{type:"above", part, target}` | `draw_order`에서 part가 target보다 앞 | 프레임 |
| `{type:"one_variant", parts}` | 대상 프레임 전체에서 각 부위가 모양 하나만 씀. 가장 많이 쓰인 모양이 기준이고, 나머지를 쓰는 프레임이 실패 | 프레임 + 부위 + 쓴 모양 + 기준 모양. 예 `walk:2 head: side_b (expected side)` |
| `{type:"variants", part, allow}` | 대상 프레임에서 part가 `allow`의 모양만 씀(이름 없는 타일도 실패) | 프레임 + 부위 + 쓴 모양 |

`inside`와 `not_cover`는 부위의 자기 픽셀(셀 그림)끼리 비교합니다. 화면에 보이는 픽셀이 아닙니다. 그래서 얼굴 부위가 머리 뒤로 가려지지 않게 하는 것은 `above`가 맡습니다(3-4).

`one_variant`와 `variants`는 "프레임마다 얼굴이 다름"을 막습니다. 머리를 거의 같게 복사한 타일(1px 차이)을 한 프레임에만 쓰면 R2는 WARN뿐이지만 `one_variant`가 FAIL로 그 프레임과 부위를 알려 줍니다. `one_variant`에 기준이 둘 이상 같은 수로 나오면 `base_variant`를 기준으로 합니다.

### 6-4. 검사가 하지 않는 것

그림이 좋은지, 동작이 자연스러운지는 판단하지 않습니다. 디딘 발이 미끄러지는지, 다리가 번갈아 나오는지는 재생과 겹쳐 보기(onion)로 사람이나 AI가 봅니다(`asset-rules.md` 4절).

---

## 7. 색 구조 검증과 정리 (마무리 단계)

**이 단계가 하는 일 (정해짐).** (1) 검사합니다(7-2). (2) 램프 밖 픽셀을 그 부위의 램프 단계로 옮깁니다(7-4). 가까운 단계가 없거나 부위가 틀린 것 같으면 묻습니다. (3) 팔레트를 램프 순서로 정리합니다. 이때 픽셀은 하나도 안 바뀝니다(7-3). 사용자가 말한 "재배치"는 (2)와 (3)을 합친 것으로 읽습니다. 둘의 차이가 결과에 영향을 줄 때(예: 옮길 단계가 둘 다 그럴듯함)만 묻습니다.

### 7-1. 색 규칙 파일 `<char>.colors.json`

색의 설계 의도를 적는 파일입니다. 팔레트 순서는 이 파일에서 만들어집니다. 외곽선 색은 모든 부위에 자동으로 허용됩니다.

```json
{
  "outline": "#1a1420",
  "ramps": {
    "skin":  ["#8a4b38", "#c7795a", "#f0b48a"],
    "hair":  ["#3a2418", "#6b3f22", "#9c6a3a"],
    "cloth": ["#22344a", "#35577a", "#5a86a8"],
    "boot":  ["#2a2020", "#4a3830"]
  },
  "material_order": ["skin", "hair", "cloth", "boot"],
  "parts": {
    "head": ["skin"], "eye": [], "hair": ["hair"], "torso": ["cloth"],
    "arm_near": ["cloth", "skin"], "arm_far": ["cloth", "skin"],
    "leg_near": ["cloth", "boot"], "leg_far": ["cloth", "boot"]
  },
  "grey_ramps": [],
  "fx_parts": []
}
```

- 타입: `outline: "#rrggbb"`, `ramps: {이름: ["#rrggbb", …]}`(어두운 것부터, 2–8단계), `material_order`: 모든 램프를 한 번씩, `parts`: 모든 부위 레이어 → 쓸 수 있는 램프, `grey_ramps`: A6 회색 경고를 빼는 램프, `fx_parts`: R7·B5를 빼는 부위.
- 키 48px 안팎 캐릭터는 램프 3–4단계가 맞습니다(Mana Seed 3–4단계, atlas `color-ramp.html`).
- 램프를 여러 부위가 같이 쓰면 색을 바꿀 때 같이 바뀝니다. 따로 바꿀 부위는 램프를 따로 둡니다.
- 팔레트 순서: 0번 투명, 1번 외곽선, 그다음 `material_order` 순서로 램프를 붙이고 각 램프 안은 어두운→밝은 순서입니다. 위 예(v1 `mini`)는 13색입니다. v2 `mini`는 램프 8개, 28색입니다(`examples/part-lab/art/mini.colors.json`).
- 위 예는 A1–A8을 모두 통과합니다. 가장 가까운 두 색은 hair.0과 boot.1, ΔE 6.81입니다. 외곽선은 가장 어두운 램프 단계(boot.0)보다 OKLab L이 0.051 어둡습니다.

### 7-2. 검사 (`color_check`)

기준값은 기사 그림과 Lospec 팔레트 8개로 맞춘 것입니다. 10절 예제에서 다시 맞춥니다. 특히 B7, B8은 근거가 약합니다. 색차는 모두 CIEDE2000(ΔE), 밝기는 OKLab L입니다.

**팔레트** (`colors.json`의 색 + 파일 팔레트에 있지만 선언 안 된 색)

| 번호 | 검사 | 기준 |
|---|---|---|
| A1 | 한 색이 두 램프에 있음, 또는 외곽선과 같음 | FAIL |
| A2 | 거의 같은 두 색 | ΔE 3.0 미만 FAIL, 4.5 미만 WARN |
| A3 | 램프 안 밝기가 어두운→밝은 순서로 계속 오름 | 아니면 FAIL. 한 단계 차이 0.04 미만 WARN |
| A4 | 이웃 단계 색차 | ΔE 3 미만 FAIL, 5 미만 WARN |
| A5 | 이웃 단계 색상(hue) 변화 | HSV 색상으로 잼. 두 색의 HSV 채도가 모두 0.12 이상일 때만. 20° 넘으면 WARN. 5° 이상인 변화의 부호가 섞이면(왔다 갔다) WARN |
| A6 | 채도 | 램프 3단계 이상에서 가운데 단계의 HLS 채도가 0.10 미만이면 WARN(`grey_ramps` 제외). HSV 채도 0.85 이상이면서 HSV 명도 0.90 이상이면 WARN(눈부심). 가장 밝은 단계의 HSV 채도가 가운데 단계 최대보다 0.05 넘게 높으면 WARN |
| A7 | 외곽선 | 모든 램프의 가장 어두운 색보다 OKLab L이 0.03 이상 어두움. 아니면 FAIL |
| A8 | 개수 | 32색 넘으면 WARN. 아무 픽셀도 안 쓰는 색 WARN |

**그림**

| 번호 | 단위 | 검사 | 기준 |
|---|---|---|---|
| B1 | 프레임 | 알파는 0 또는 255 | FAIL. 인덱스 모드면 구조상 지켜짐 |
| B2 | 프레임 | 팔레트 밖 색 없음 | FAIL. 인덱스 모드면 구조상 지켜짐 |
| B3 | – | 레이어·셀 불투명도 255, 보통 섞기 | R0과 같음 |
| B4 | 모양 | 부위는 자기 램프와 외곽선 색만 씀(`off_ramp`) | FAIL. 픽셀마다 고침 제안(7-4)을 `data.suggest`에 넣음. 기사 그림에서 50건 나옴(투구에 피부색·초록) |
| B5 | 프레임 | 실루엣 가장자리의 외곽선 비율 90% 이상 | WARN(R7과 같은 값, fx 제외) |
| B6 | 모양 | 외곽선 2×2 덩어리(두꺼운 선) | WARN |
| B7 | 모양 | 8방향 이웃이 모두 다른 색인 픽셀(외곽선 제외)이 8개 넘음 | WARN(다시 맞출 것) |
| B8 | 프레임 | 외곽선 없이 맞닿은 두 램프의 경계에서 ΔE 8 미만인 쌍이 25% 넘음 | WARN(대비 부족) |

같은 모양의 단계별 픽셀 수가 프레임마다 같은지는 따로 보지 않습니다. 타일 구조라서 R1, R2로 이미 지켜집니다.

### 7-3. 팔레트 정리 (`palette_reorder`)

목표는 "보이는 픽셀은 하나도 안 바뀌고, 팔레트만 7-1 순서로 정리됨"입니다. 확인한 절차입니다(기사 파일 0px 차이, 타일맵 시험 파일 0px 차이).

1. A1, A2에 FAIL이 있으면 멈춥니다(`E_CHECK_FAIL`). 색으로 짝을 찾기 때문에 색이 겹치면 안 됩니다. 단, 아무 픽셀도 안 쓰는 미선언 색이 낀 쌍은 보지 않습니다. 그 색은 4단계에서 버려지므로 짝을 헷갈리게 할 수 없습니다. 이 쌍까지 보면, `palette_remap`으로 픽셀을 옮긴 뒤 남은 근접 색이 정리를 막습니다. 팔레트 칸을 지우는 도구는 `palette_reorder`뿐이라 도구만으로는 끝낼 수 없게 됩니다(검증함). `color_check`와 `accept`는 이 쌍을 그대로 A2 FAIL로 봅니다. 그래서 정리를 먼저 하고 `accept`합니다.
2. 새 팔레트를 만듭니다. `[투명, 외곽선, material_order 순서의 램프들]`입니다.
3. 타일과 `_` 참고 레이어 그림에서 쓰는 모든 인덱스의 색이 새 팔레트에 정확히 있어야 합니다. 없으면 `E_OFF_RAMP`입니다. 먼저 7-4로 옮깁니다.
4. 이전 번호→새 번호 표를 색으로 만듭니다. 안 쓰는 이전 색은 버립니다(`dropped`).
5. 서로 다른 그림마다 한 번씩만 바이트를 바꿉니다. 타일 그림과 참고 레이어 그림은 바꾸고, 타일맵 셀(타일 번호가 든 1×1 그림)은 건너뜁니다. 그다음 `setPalette`, `transparentColor = 0`.
6. 다시 내보내 비교합니다. 다른 픽셀이 하나라도 있으면 후보를 버립니다(`E_NOT_ZERO`).

인덱스 바이트가 바뀌므로 `rows`의 글자도 바뀝니다. 정리 뒤에는 `variant_rows`를 다시 읽습니다. 예전 글자로 `variant_patch`를 부르면 `E_BEFORE_MISMATCH`로 막힙니다. 단계 이름(`"skin.1"`)으로 쓰면 이 문제가 없습니다.

**하지 않는 것 (모두 실제로 망가진 경우)**

- 재색인 없이 정렬하거나 `setPalette`만 하기: 18프레임 모두 색이 바뀜.
- `MoveColors`: 팔레트 순서만 바꾸고 픽셀 번호는 그대로 둠.
- 0번에 불투명 색(외곽선)을 둔 채 인덱스로 바꾸기: 외곽선이 전부 투명이 되거나 다른 색이 됨.
- `rgbmap='rgb5a3'`: 비슷한 두 색(#808080, #838383)이 하나로 합쳐짐.
- 연결 셀을 셀마다 따로 재색인: 같은 그림을 여러 번 바꿔 3프레임 모두 망가짐.

RGB 파일을 인덱스로 바꾸는 절차(`ChangePixelFormat`, 0번 투명)도 기사 파일에서 0px로 검증했습니다. 새 캐릭터는 `rig_new`로 처음부터 인덱스라서 v1 도구에는 넣지 않습니다.

### 7-4. 램프 밖 픽셀 옮기기 (B4)

`color_check`가 B4 픽셀마다 `data.suggest`를 계산합니다. 순서는 이렇습니다.

1. **부위가 틀림.** 그 모양을 쓰는 어느 프레임에서, 그 픽셀의 8방향 이웃 중 다른 부위 Q가 그린 픽셀(`owner_map`)이 같은 색이고 Q가 그 색을 쓸 수 있으면: `{reason:"wrong_part", part:"Q", auto:false}`. 색을 바꾸지 않고 보고합니다. 그 픽셀은 Q의 모양에 그려야 합니다.
2. **가까운 단계.** 아니면 그 부위가 쓸 수 있는 색(자기 램프 + 외곽선) 중 ΔE가 가장 작은 색을 찾습니다. 10 미만이면 `{to:"skin.1", de:1.01, auto:true}`.
3. **가까운 단계 없음.** 그 밖은 `{reason:"no_close_step", nearest:"outline", de:14.8, auto:false}`.

`auto: true`인 것만 AI가 묻지 않고 `palette_remap`으로 옮깁니다. 나머지는 위치(부위, 모양, x, y)와 함께 사용자에게 묻고, 답을 받으면 `variant_patch`로 고칩니다.

`palette_remap`의 `map`은 `[{from, to}]` 목록입니다. `from`, `to`는 `ColorRef`(인덱스, `"outline"`, `"skin.1"`, 팔레트에 있는 `"#rrggbb"`)입니다. JSON 객체 키 대신 목록을 쓰는 것은 키가 문자열로만 되기 때문입니다.

자동으로 고치는 것은 램프 밖 픽셀뿐입니다. 외곽선, 대비, 혼자 떨어진 픽셀, 음영 문제는 위치와 함께 보고만 하고, 고칠 때는 `variant_patch`로 합니다. 색 개수나 덩어리 개수를 줄이는 것 자체를 목표로 삼지 않습니다(atlas `ai-pixel-harness-design.md`).

### 7-5. 다른 색 버전 만들기

인덱스 파일에서 램프 색만 바꾸면 그 램프를 쓰는 픽셀만 정확히 바뀝니다. 같은 파일 안에서는 `ramp_set`을 씁니다. 파일을 그대로 두고 내보낼 때만 바꾸려면 `aseprite -b mini.aseprite --palette alt.gpl --save-as ...`를 씁니다(검증함: 인덱스 타일맵 파일에서도 그 램프 픽셀만 바뀜). 게임에서 셰이더로 바꿀 수도 있습니다(R=인덱스 그림으로 내보내기, 0px 차이로 복원 확인).

---

## 8. AI로 부위 그림을 만들 때

### 8-1. 쓰는 방식

- **한 번에 한 부위의 한 모양만** 만듭니다. 프레임 전체를 만들지 않습니다.
- **목표 크기 그대로** 만듭니다. 머리가 11×10이면 11×10 픽셀 줄로 받습니다.
- **기본은 AI가 픽셀 줄을 직접 씁니다**(`variant_new {rows}` 또는 `variant_patch`). 격자와 팔레트가 구조상 정확합니다. atlas 실험에서 격자로 직접 그린 쪽이 사양을 6/6 지켰고, 생성 후 줄인 쪽은 4/6이었습니다.
- **이미지 모델은 새 디자인의 참고 그림에만** 씁니다(예: 처음 보는 투구). 결과를 그대로 넣거나 가장 가까운 팔레트 색으로 자동 변환해 넣지 않습니다. 64×64를 요청해도 실제 픽셀 크기가 10.9–23.9px로 나왔고, 팔레트 자동 맞춤은 계단과 잡티를 만들었습니다(atlas `asset-harness-experiment.md`). 참고 그림을 보고 AI가 목표 크기 줄로 옮겨 그립니다.
- 이미지 모델을 부를 때는 지금처럼 메인 세션에서 `art/raw/gen.sh`로 부릅니다(`CLAUDE.md`).
- 새 모양은 같은 부위의 **기본 모양**에서 시작합니다(`from`). 다른 모양의 변형에서 다시 변형하지 않습니다.

### 8-2. 그림 요청 계약 (AI가 모양 하나를 그릴 때)

입력으로 주는 것:

- 부위, 모양 이름, 타일 크기
- 지킬 점: `ref`와 `anchors` 좌표. 그 자리는 불투명 픽셀이어야 합니다.
- 쓸 수 있는 글자와 색: `.` 투명, 외곽선, 그 부위의 램프 단계만
- `open_region`(늘 가려지는 네모)
- 크기 예산과 기본 모양의 크기(2-7)
- 같은 부위의 기존 모양 줄(모양과 두께를 맞추려고)
- 이 모양이 들어갈 프레임을 그 부위만 비운 채 조립한 그림(1배, 8배)

요청 문단(영어 그대로):

```text
TASK: draw part <part>, variant <variant>, as exactly <H> rows of <W> symbols.
SYMBOLS: '.' transparent, '<s>' outline <hex>, <one line per allowed ramp step: symbol, ramp.step, hex>. Use no other symbol.
KEEP: ref at (<x>,<y>) and anchor <name> at (<x>,<y>) are opaque pixels of this drawing.
SHAPE: <pose words>. Same thickness and foot/hand size as variant <base> (rows below).
SIZE: compared with <base> (bbox <w>x<h>, <n> opaque pixels): width change <dw>, height change <dh>, pixel-count change <dpx>.
HIDDEN: the rectangles <open_region as x,y,w,h> are always covered by <parent part>; draw them, but they need no outline.
OUTLINE: every opaque pixel that touches a transparent pixel or the tile border is '<s>', except inside HIDDEN.
REFERENCE: <rows of existing variants>; image 1 is the frame with this part left empty, at 1x and 8x.
RETURN: JSON {"rows": [...], "ref": [x, y], "anchors": {...}, "note": "..."}
```

받은 뒤 자동으로 거절하는 경우: 줄 수·줄 길이가 다름, 없는 글자(`E_BAD_SYMBOL`), 외곽선이 열림(R7), 붙는 점이 투명, 크기 예산 밖(R5). 통과하면 `variant_new {rows}`로 후보에 넣고 프레임에서 전/후로 봅니다. 받아들여진 모양만 `accept`합니다.

---

## 9. 도구 선택

**결정: 작은 MCP 서버를 직접 만듭니다(`partrig`).** 표준 라이브러리만 씁니다. 기존 서버를 설치하거나 포크하지 않습니다. MalloyTheDev/aseprite-mcp(MIT)의 코드 방식을 출처를 밝히고 가져옵니다.

**왜 직접 만드나요**

- 이 사양의 핵심 도구가 어느 서버에도 없습니다. 한 번에 전체 메타데이터 읽기(`rig_read`), 부위 배치, 메타데이터와 픽셀 대조 검사(`rig_check`), 램프 순서로 정리하고 0px 차이 확인(`palette_reorder`)이 그렇습니다. 가장 가까운 MalloyTheDev도 필요한 도구 12개 중 3개만 있고 5개는 일부만 있습니다.
- MalloyTheDev의 그리기 도구는 셀을 캔버스 전체 크기로 늘립니다. 이동 도구는 연결 셀을 확인하지 않아서, 한 프레임을 옮기면 연결된 프레임이 같이 움직입니다. 이 사양의 "셀 위치 = 배치"와 맞지 않습니다.
- 도구 설명이 155개라 문맥을 많이 씁니다. 이 사양은 29개입니다.
- 외부 설치(pip, npm, uvx)가 막혀 있습니다. 공식 `mcp` 파이썬 패키지도 쓰지 않습니다. 이 사양이 쓰는 프로토콜(5-2)은 작아서 표준 라이브러리로 충분합니다.

**후보별 판단** (코드를 읽었고, 설치가 막혀 실행은 못 했습니다)

| 서버 | 판단 | 이유 |
|---|---|---|
| MalloyTheDev/aseprite-mcp | 참고, 코드 방식 일부 가져옴 | 셀 속성, 연결/해제, `zIndex`, 램프 도구가 있고 임의 Lua 도구가 없으며 폴더 제한이 있음. 위 두 문제가 있음 |
| diivi/aseprite-mcp (별 861) | 쓰지 않음 | 임의 Lua 실행 도구가 항상 열려 있음. 배치 Lua는 `os.execute`가 되므로 셸 권한과 같음(확인함). 디스크 어디든 씀, 미리보기 서버가 네트워크에 열림, 메타데이터 없음 |
| willibrandon/pixel-mcp | 쓰지 않음 | 2025-10 이후 멈춤. "셀 연결"이 실제로는 복사(확인함). 셀이 (0,0)이 아니면 그리기가 엉뚱한 곳에 됨 |
| mattt/aseprite-mcp | 참고 | Lua 하나 실행 도구뿐. Lua API 설명을 스킬 파일로 두는 방식만 참고 |
| 화면 연결형(giangdvdotdev, greenlogs 등) | 쓰지 않음 | Aseprite 화면과 플러그인이 떠 있어야 함. 여럿이 인증 없는 로컬 연결로 임의 코드를 받음. 이 작업은 화면이 필요 없음 |

**MalloyTheDev에서 가져오는 것** (`src/aseprite_mcp/core/runner.py`, `core/config.py`)

- Aseprite 실행에 시간 제한을 두고 stdout·stderr 끝부분만 남기는 방식
- 오류 문구에서 임시 스크립트 경로를 지우는 방식
- Lua가 빈 표를 `[]`로 보내면 `{}`로 바꾸는 정리
- 경로를 끝까지 풀어 본 뒤 작업 폴더 안인지 확인하는 방식(`PARTRIG_ROOT` 아래의 모든 파생 경로에 적용)

값은 Lua 코드에 끼워 넣지 않고 JSON 파일로 넘기므로, MalloyTheDev의 Lua 문자열 만들기는 가져오지 않습니다.

**만드는 순서**: 서버 뼈대(`initialize`, `tools/list`, `tools/call`) → `rig_read` → `rig_render.py`·`rig_check` → `part_place`·`part_move`·`variant_swap`·`part_order` → 후보 줄·`accept`·기록 → `rig_new`·`variant_new`·`variant_patch`·`anchor_set`·`meta_set` → `color_check`·`palette_remap`·`palette_reorder`·`ramp_set` → `pick`·`render`·`export`·나머지. [A]와 [B]는 5-1의 경계대로 동시에 만듭니다.

---

## 10. 작은 예제로 검증하는 계획

예제: 3-4의 `mini`(64×64, 서 있을 때 키 48px, 오른쪽을 봄). `idle` 4프레임, `walk` 8프레임. 위치는 `examples/part-lab/art/`입니다(`tools/partrig/README.md` "캐릭터 폴더"). Sprite Lab 파일은 읽지도 고치지도 않습니다.

**최종 배치** (모양, 셀 위치. `zIndex`는 모두 0. 입과 머리카락은 머리를 따라감: 입 = 머리 + (9,10), 머리카락 = 머리 + (−6,−5))

| 프레임 | ms | `torso` | `head` | `eye` | `arm_near` | `hand_near` | `arm_far` | `leg_near` | `leg_far` | 키 |
|---|---|---|---|---|---|---|---|---|---|---|
| idle:1 | 250 | (22,30) | (26,18) | open (32,24) | down (19,31) | fist (24,42) | down (27,31) | straight (18,44) | straight (22,44) | 48 |
| idle:2 | 250 | (22,31) | (26,19) | open (32,25) | down (19,32) | fist (24,43) | down (27,32) | straight (18,44) | straight (22,44) | 47 |
| idle:3 | 250 | (22,31) | (26,19) | open (32,25) | down (19,32) | fist (24,43) | down (27,32) | straight (18,44) | straight (22,44) | 47 |
| idle:4 | 150 | (22,30) | (26,18) | closed (32,24) | down (19,31) | fist (24,42) | down (27,31) | straight (18,44) | straight (22,44) | 48 |
| walk:1 | 100 | (22,31) | (26,19) | open (32,25) | back (19,32) | fist_back (20,42) | fwd (27,32) | fwd (20,45) | back (20,45) | 47 |
| walk:2 | 100 | (22,31) | (26,19) | open (32,25) | back (19,32) | fist_back (20,42) | fwd (27,32) | plant (20,45) | heel (20,45) | 47 |
| walk:3 | 100 | (22,30) | (26,18) | open (32,24) | back_half (19,31) | fist_back (22,42) | fwd_half (27,31) | straight (20,44) | lift (20,44) | 48 |
| walk:4 | 100 | (22,30) | (26,18) | open (32,24) | down (19,31) | fist (24,42) | down (27,31) | push (20,44) | reach (20,44) | 48 |
| walk:5 | 100 | (22,31) | (26,19) | open (32,25) | fwd (19,32) | fist (25,43) | back (27,32) | back (20,45) | fwd (20,45) | 47 |
| walk:6 | 100 | (22,31) | (26,19) | open (32,25) | fwd (19,32) | fist (25,43) | back (27,32) | heel (20,45) | plant (20,45) | 47 |
| walk:7 | 100 | (22,30) | (26,18) | open (32,24) | down (19,31) | fist (24,42) | down (27,31) | lift (20,44) | straight (20,44) | 48 |
| walk:8 | 100 | (22,30) | (26,18) | open (32,24) | back_half (19,31) | fist_back (22,42) | fwd_half (27,31) | reach (20,44) | push (20,44) | 48 |

- idle:2–3(숨쉬기): 윗몸만 1px 내려가고 다리는 그대로입니다. 엉덩이 off (±1,−1)은 slack 1 안입니다. idle:4에서 다시 올라오며 눈을 감습니다.
- walk: 1 가까운 발 디딤, 2 내려앉음, 3 지나감(먼 다리 듦), 4 올라감, 5 먼 발 디딤, 6 내려앉음, 7 지나감(가까운 다리 듦), 8 올라감. 1·2·5·6에서 윗몸과 다리가 1px 내려갑니다. 디디는 다리 모양은 1줄 짧아서 땅에 닿습니다. 디딤 프레임에서 두 발목은 11px 떨어집니다.
- 팔은 다리와 반대로 흔듭니다. 두 팔은 늘 자기 쪽에서 흔들고 허리띠를 가로지르지 않습니다(walk:4·7은 두 팔 모두 `down`). 먼 팔이 앞으로 가는 walk:1·2에서 먼 손이 몸통 앞으로 나옵니다.
- 지나가는 프레임(walk:3·7)에서 든 발은 엉덩이 밑, 땅 위 3px입니다(`lift` dh −3).
- 태그 요약: idle 키 [47,48], walk 키 [47,48]. R5 키 검사(키 > idle 최대 48)에 걸리는 프레임 없음.

**단계와 통과 기준**

1. **서버 뼈대.** `server.py`를 띄우고 시험 스크립트가 한 줄씩 JSON-RPC를 보냅니다.
   - 통과: `initialize`가 보낸 버전을 돌려줌. `tools/list`가 29개 도구와 `inputSchema`를 돌려줌. 깨진 JSON `-32700`, 모르는 메서드 `-32601`, 모르는 도구 `-32602`. stdout에 메시지 말고 아무것도 없음. `__pycache__`가 안 생김.
2. **빈 파일 만들기.** `rig_new`로 `mini.aseprite`를 만듭니다(인덱스, 28색, 부위 10개, 태그 2개, 시간, 그룹, 규칙, 예산).
   - 통과: `rig_read` 결과가 3-4의 표, `art/parts/parts.json`과 같음. `log.jsonl` 첫 줄이 `new`.
3. **모양 그리기.** AI가 8-2 계약으로 모양 32개를 그립니다. 몸통 1, 머리 1, 눈 2, 입 1, 머리카락 1, 팔 4×2, 손 2, 다리 8×2입니다. 먼 다리는 가까운 다리에서 `variant_new {from}`으로 만들고 `palette_remap`으로 한 단계 어둡게 합니다.
   - 통과: 모든 모양이 R5(예산), R7(외곽선), B4(자기 램프만) 통과. 다리 `fwd`, `plant`, `back`, `heel`의 `dh = −1`, `lift`는 −3.
4. **배치.** `examples/part-lab/art/build_mini.py`가 `art/motions`를 읽어 이 순서로 부릅니다. 매번 앞 결과의 `sha256`을 `base_sha256`으로 씁니다.
   1. `part_place {part:"torso", frames:[…], variant:"base", at:[22,30]}`, 몸이 낮은 프레임(idle:2–3, walk:1·2·5·6)은 `at:[22,31]`
   2. 부모부터 차례로 나머지 부위마다, 같은 (모양, 이음새 어긋남)인 프레임끼리 `part_place {variant, at:"anchor"}`, 어긋남이 있으면 이어서 `part_move {dx, dy}`(다리의 ±1)
   3. 다시 읽어 모든 프레임의 모양·위치가 `art/motions`와 같은지 확인한 뒤 `accept {request:"mini 첫 조립 …", review:{…}}`
   - 통과: `rig.json`의 위치·모양이 위 표와 같음. `rig_check`, `color_check` FAIL 0. 프레임 키가 48, 47, 47, 48, 47, 47, 48, 48, 47, 47, 48, 48.
5. **내보내기와 검토.** 프레임, 시트, GIF를 내보내고 1배·4배, 밝은·어두운 배경, 겹쳐 보기로 봅니다.
   - 통과: 사람이 보고 "걷는 것으로 보임, 얼굴과 크기가 같음"에 동의.
6. **메타데이터로만 고치기.** 아래 요청을 AI에게 주고, AI는 `partrig` 도구만 씁니다(PNG나 `.aseprite`를 직접 쓰는 Write·Bash 없음. Claude Code 기록과 `log.jsonl`로 확인). 요청은 차례로 쌓이고, 요청마다 `accept`합니다.

   | 요청 | 기대하는 도구 호출 | 통과 기준 |
   |---|---|---|
   | "걷기 3프레임 머리 1px 내려" | `part_move` | walk:3만 바뀜. 바뀐 픽셀이 모두 머리·눈·입·머리카락의 전/후 상자 합 안. R3 목 off (0,1). `rig_check` FAIL 0, R5 WARN 0. walk:3 키 47 |
   | "idle 4에서 눈 떠" | `variant_swap` | idle:4만, 눈 타일(3×3) 안의 픽셀만 바뀜 |
   | "턱 끝을 둥글게" | `variant_patch` | `head.side`를 쓰는 12프레임 모두, 머리 기준 같은 자리의 픽셀만 바뀜. 다른 부위 픽셀은 그대로 |
   | "걷기 2에서 앞팔을 몸 뒤로" | `part_order` | walk:2만 바뀜. `draw_order`에서 `arm_near`가 `torso` 앞→뒤 |
   | "걷기 좀 느리게" | `frame_duration` | 픽셀 0개 바뀜(`E_NO_EFFECT` 아님), walk 프레임 ms만 바뀜 |
   | "머리색 더 밝게" | `ramp_set` | 머리 램프 픽셀만 바뀜. A2–A7 통과 |

7. **심은 결함 찾고 고치기 (사용자가 말한 두 문제).** `tools/partrig/tests/seed_defects.lua`가 `mini`를 복사한 `mini_seeded/mini_seeded.aseprite`에 결함을 넣습니다. 이 스크립트는 `partrig`를 거치지 않습니다. 사람이 화면에서 잘못 고치거나 생성기가 잘못 그린 것을 흉내 냅니다. 원본 `mini`의 md5는 그대로여야 합니다.

   | 결함 | 심는 방법 | 기대하는 검사 결과 | AI가 할 일 |
   |---|---|---|---|
   | D1 얼굴이 한 프레임만 다름 | `head.side`를 복사한 타일 `side_b`를 만들고 피부 픽셀 1개를 다른 단계로 바꿈. walk:2의 head 셀이 `side_b`를 쓰게 함 | R6 FAIL `walk:2 head: side_b (expected side)`(규칙 `one_variant`). R2 WARN 거의 복사본(1px) | `rig_check`로 찾고, `variant_swap {part:"head", frames:["walk:2"], variant:"side"}`, `variant_remove {part:"head", variant:"side_b"}` |
   | D2 걷기 다리가 굵음 | `leg_near.fwd`의 각 줄에서 오른쪽 끝 외곽선을 1px 오른쪽으로 옮기고 빈자리를 왼쪽 이웃 색으로 채움(타일 안에 자리가 있는 줄만) | R5 FAIL `leg_near.fwd dpx +n (budget −14..8)`, `used_in` walk:1 | `variant_rows`로 `leg_near.fwd`와 그 복사본 `leg_far.fwd`(같은 모양, 한 단계 어두움)를 비교하고 `variant_patch`로 줄마다 되돌림 |

   - 통과: 두 FAIL이 위 문구대로 프레임·부위·모양을 짚음. AI가 `partrig` 도구만으로 고침. 고친 뒤 `rig_check` FAIL 0. `leg_near.fwd`의 줄과 12프레임 PNG가 결함을 심기 전 `mini`와 같음. 기록에 `criteria_change: true`가 없음(예산을 넓혀서 통과시키지 않음).

8. **색 결함 (자명하지 않은 색 시험).** 같은 스크립트가 `mini_colour/mini_colour.aseprite`에 넣습니다.
   - C1: 팔레트 2번부터 끝까지 순서를 거꾸로 하고 타일 바이트를 같이 바꿈(그림은 그대로).
   - C2: 팔레트에 `#dc8664`(skin.1과 ΔE 1.01)를 더하고 `head.side`의 skin.1 픽셀 3개를 그 색으로 바꿈.
   - C3: 팔레트에 `#d68d5c`(skin.1과 ΔE 5.08)를 더하고 `arm_near.down`의 skin.1 픽셀 1개를 그 색으로 바꿈.
   - C4: `torso.base`의 cloth.1 픽셀 2개를 trousers.1(몸통이 못 쓰는 바지 색)로 바꿈.

   | 단계 | 기대하는 결과 |
   |---|---|
   | `color_check` | A2 FAIL(`#dc8664`–skin.1 ΔE 1.01). B4 FAIL `head.side` 3px, 제안 skin.1 `auto`. B4 FAIL `arm_near.down` 1px, 제안 skin.1(ΔE 5.08) `auto`. B4 FAIL `torso.base` 2px, `no_close_step`(가장 가까운 허용 색 외곽선 ΔE 14.8) |
   | `palette_reorder` 먼저 시도 | `E_CHECK_FAIL`(A2) |
   | AI | `palette_remap` 두 번(C2, C3). C4는 사용자에게 물음. 시험 스크립트가 "cloth.1"로 답하면 `variant_patch` |
   | `accept`(정리 전) | `E_CHECK_FAIL`(A2). 안 쓰는 `#dc8664`가 팔레트에 남아 있음 |
   | `palette_reorder` | 팔레트가 `colors.json` 순서 28색으로 돌아옴, `dropped`에 두 색. 정리 전후 12프레임 0px 차이. 그다음 `accept` |
   | 끝 | `color_check` FAIL 0. 12프레임 PNG가 결함을 심기 전 `mini`와 같음 |

9. **화면 편집 흉내.** `tests/simulate_gui_edit.lua`가 `mini_gui` 복사본의 `eye` 타일셋에 이름 없는 타일을 더하고 idle:1에서 쓰게 한 뒤 저장합니다(Auto 모드가 할 수 있는 일).
   - 통과: `rig_read`가 `external`을 기록. R2 FAIL이 그 타일 번호와 `idle:1`을 짚음. AI는 고치기 전에 의도를 물음.
10. **거절.** 일부러 틀린 요청: 오래된 해시(`E_STALE`), `before` 불일치(`E_BEFORE_MISMATCH`), 없는 모양 이름(`E_NOT_FOUND`, `choices` 있음), `dy: 1.5`(`E_ARGS`), `group`과 `with_children` 같이(`E_ARGS`), 머리에 cloth 색 쓰기(`E_BAD_SYMBOL`), 후보 줄 중간에 원본을 바꿈(`E_ORIGINAL_CHANGED`).
    - 통과: 모두 거절. 원본 md5 그대로. 새 후보 폴더 없음. 기록에 오류 코드가 남음.
    - 독립 검토에서 나온 경우도 막혀야 합니다(복사본에서). walk:2에서 눈을 머리 뒤로(`part_order`)·walk:4에서 눈을 뺌(`part_place {variant: null}`) → `accept`가 `E_CHECK_FAIL`(R6 `above`, R3). 걷기 윗몸 1px 위로(키 49 > 48) → `accept`가 `E_CHECK_FAIL`(R5). 후보 파일을 도구 밖에서 바꾼 뒤 `accept` → `E_STALE`. 태그 이름 `../../../../x` → R0 FAIL, 내보내기·편집 `E_NOT_PART_RIG`, 루트 밖에 파일 없음. 한 폴더에 두 캐릭터 → `E_ARGS`. 안 쓰는 근접 색 하나 → `palette_reorder`가 그 색을 버리고 끝남.
11. **속도.** 읽기 도구는 1초, 편집 도구는 2초 안에 끝남(Aseprite 실행 약 0.1초 × 3–4번 + Python).

모두 통과하면 `asset-rules.md`에 부위 방식 절을 더합니다.

---

## 11. 남은 결정

1. **고칠 영역 제한 훅을 켤까요?** (5-8) 켜면 `.claude/settings.json`에 PreToolUse 훅이 들어가고, 사용자가 `region_set`으로 영역을 정했을 때만 동작합니다. AI가 영역 밖 픽셀을 고치는 호출이 모델 밖에서 막힙니다. 끄면 영역은 AI에게 주는 지시일 뿐이고, 기록으로만 확인합니다. 기본안은 끈 채로 시작하고, 10절 시험이나 실제 작업에서 AI가 영역을 넘는 일이 보이면 켜는 것입니다.

나머지는 정해졌습니다(요약 "이미 정한 것").
