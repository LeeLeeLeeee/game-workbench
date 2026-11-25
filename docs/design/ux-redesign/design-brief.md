# 2단계 지시서: 다시 디자인 (공통 뼈대 + 핵심 흐름)

2026-11-25 · 리드 claude-a. 1단계 결과: `audit.md`, `audit.json`, `captures/`(96장). 전체 목표는 `brief.md`.

## 사용자가 원하는 것

- 설명 글을 크게 줄인다. 화면이 스스로 무엇을 하는 곳인지 보여야 하고, 문단 설명에 기대지 않는다.
- 어느 화면이든 같은 흐름: 같은 뼈대, 주 버튼은 늘 같은 자리, "다음에 할 일"이 한눈에.
- 스크롤은 화면당 하나(가능하면 0). 좌우 두 열이 따로 스크롤되거나 창 안에 스크롤이 또 생기지 않게.

## 범위

공통 뼈대와 핵심 흐름 세 개를 디자인한다. 나머지 화면은 이 뼈대를 따라 뒤에 맞춘다.

1. **공통 뼈대**: 앱 창(1440×928) 안의 고정 배치. 위 메뉴, 화면 머리(제목 + 상태 한 줄 + 주 버튼 자리), 가운데 작업 무대, 옆 패널, 아래 행동 줄 중 무엇을 둘지 정한다. 색의 뜻(흰색 = 누를 주 버튼만, 선택됨은 다른 표시), 상태를 글자로 보이는 방식, 도움말을 필요할 때만 여는 방식(예: "?" 하나)도 정한다.
2. **할 일 확인 흐름**: 할 일 목록 → 제작 확인(완성 확인, 단계별 그림) → 게임에 넣기. 애니메이션 확인도 같은 뼈대로. 진단 2번(같은 확인이 할 일·제작 화면·애니메이션 창 세 곳에 다른 배치로 있음)을 한 가지 확인 화면으로 합친다.
3. **에셋 만들기 흐름**: 새 에셋(종류 고르기 → 이름·설명 → 만들기) → 제작 단계 진행(지금 단계, 다음 확인 지점) → 확인 화면(위 2와 같은 화면).
4. **스킬 만들기 흐름**: 새 스킬(공격 방식 → 캐릭터·동작·이름) → 스킬 화면(앱에서 미리 보기, 공격 범위, Godot 검사, 맵) → 값 고치기. 진단 3번(스킬 화면 좌우 열이 따로 스크롤)을 푼다.

화면마다 "지금 화면"과 비교해 무엇을 바꿨는지는 캔버스의 메모(sticky)에 세 줄 이내로 적는다. 긴 설명은 쓰지 않는다.

## 지켜야 할 것

- 진단에 나온 사실을 근거로 한다(`audit.md`의 화면 번호를 메모에 적어도 좋다). 지금 앱에 없는 기능을 새로 만들지 않는다. 버튼과 정보는 지금 앱에 있는 것을 다시 배치하고 줄이는 것이다.
- 실제 내용을 쓴다: 게임 Sprite Lab, 에셋 생쥐 3·거미 마왕·동굴 박쥐·기사, 스킬 "거미 마왕 앞다리 내리찍기"(직접 때림, 판정 5번, 닿는 거리 48px, 피해 2, 다음 공격까지 1.18초) 등. 캡처에서 읽을 수 있다. 지어낸 숫자를 쓰지 않는다.
- 지금 앱의 색과 글꼴(`docs/design/combat-tools/design.md` 1부: 검정 바탕, 회색 단계, Inter + Noto Sans KR)을 기본으로 하되, 흰색의 뜻을 정리한다. 바꾸는 게 낫다고 보면 이유를 메모에 한 줄로.
- 글은 한국어, 짧게. 버튼 이름은 동사로("게임에 넣기", "다시 요청").
- 그림은 아래 업로드 주소만 쓴다. 픽셀 그림은 `image-rendering: pixelated`(`<helmet><style>`의 클래스).
  - 거미 기준 그림 156×80: `/_blob/4990210e60690e3516386b25954b2084`
  - 거미 attack 8프레임 가로 시트 1248×80(한 칸 156×80): `/_blob/9d0928cabc97db1104eca720749359fb`
  - 기사 idle 4프레임 시트 320×64(한 칸 80×64): `/_blob/af3a8c6c5f519b7b2f6fac6a2f27e44d`
  - 생쥐 2 기준 그림: `/_blob/5a41fdc3549915a411e09f2fc82892d9`
  - 동굴 박쥐 기준 그림: `/_blob/1cf75c4fc11ed1d141543f0eaa2abe30`

## 캔버스 파일 형식 (Design 캔버스 규칙 요약)

파일은 `docs/design/ux-redesign/canvas/project/` 아래에 쓴다. 리드가 이 폴더를 캔버스(https://claude.ai/artifact/DXxCmPmGHQ4qrQFzdoHpkt)에 올린다. 직접 올리지 않는다.

- **`project/canvas.json`** (색인):
  `{"v":3,"createdOnFiles":{"v":1,"at":"<지금, RFC 3339>"},"title":"Workbench 화면 다시 디자인","launch":{"view":"canvas"},"pages":[],"boards":{"Main.dc.html":{"x":0,"y":0,"w":1440,"h":928,"title":"…"}},"order":["Main.dc.html", …],"notes":{},"designSystems":[]}`
  - `boards`: 아트보드 파일마다 하나. `x`,`y`,`w`,`h`는 캔버스 위 자리(px). 한 줄 안 간격 80px, 줄 사이 120px. 선택: `title`, `is_interactive: true`(누르면 다른 아트보드로 가는 링크가 실제로 있는 것).
  - 첫 아트보드 이름은 `Main.dc.html`(공통 뼈대를 권함).
  - `notes`: `{"<id>":{"x":0,"y":-300,"text":"할 일 확인 흐름","kind":"title1","maxW":3000}}`는 여러 아트보드 줄의 제목(줄보다 223px 이상 위). `kind` 없이 `w`를 주면 메모(sticky). id는 `[A-Za-z0-9_-]`.
- **아트보드 파일** `project/<이름>.dc.html`: 이름은 영문·숫자·`_`·`-`·`.`, 공백 없음. 한 파일이 한 화면 전체:

```html
<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<title>할 일 · 제작 확인</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<style>
body{margin:0}
.px{image-rendering:pixelated}
</style>
</helmet>
<div style="width: 1440px; height: 928px; box-sizing: border-box; background: #000; color: #fff; font-family: Inter, 'Noto Sans KR', sans-serif; display: flex; flex-direction: column">
  …
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":1440,"height":928}}'>
class Component extends DCLogic {
renderVals() { return {}; }
}
</script>
</body>
</html>
```

조용히 깨지는 규칙:
- `<script src="./support.js"></script>` 줄은 그대로 둔다. 모든 요소를 닫고 속성은 따옴표로.
- 화면 크기는 고정 1440×928(앱 창 크기). 창 안에 다 들어가는지가 이번 일의 핵심이라 이 크기를 넘기지 않는다. 1100px에서도 확인할 화면 하나는 1100×800 아트보드를 따로 만든다.
- 배치는 flex/grid + `gap`. 스타일은 인라인 `style="…"`(속성 패널이 이것을 고침), `<helmet><style>`에는 기본값과 클래스만.
- `{{이름}}`은 `renderVals()`가 돌려주는 값을 이름으로만 찾는다. 식은 안 됨. 글은 대부분 마크업에 그대로 쓴다.
- `<script type="text/x-dc" data-dc-script>` 블록은 꼭 둔다. 클래식 JS, `class Component extends DCLogic`, import 없음.
- 화면 사이 흐름: `<a href="Todo-Review.dc.html">게임에 넣기</a>`처럼 `<a>` 자체를 버튼 모양으로(안에 `<button>`을 넣지 않음). 링크가 있는 아트보드는 `is_interactive: true`.
- 아이콘은 인라인 SVG(선), 이모지 금지. 진짜 `<button>`, `<a href>`, `<input>` + `<label>`. 글자 대비 4.5:1 이상(작은 회색 글자도).
- `<iframe>`, 외부 스크립트, 네트워크 금지(Google Fonts `css2` `<link>`만 `<helmet>` 안에 허용).
- 반복·조건이 필요하면 `<sc-for list="{{items}}" as="item">`, `<sc-if value="{{flag}}">`.

## 남길 것과 순서

1. 먼저 `project/canvas.json`(올릴 아트보드를 모두 `boards`와 `order`에 넣은 것)과 `project/Main.dc.html`(공통 뼈대)을 쓰고 리드에게 알린다. 리드가 바로 올려 사용자에게 보인다.
2. 이어서 흐름별로 아트보드를 쓰고, 흐름 하나가 끝날 때마다 알린다.
3. 마지막에 `docs/design/ux-redesign/design-notes.md`에 결정 요약(뼈대 규칙, 색의 뜻, 도움말 방식, 화면별 바꾼 점, 지금 앱에서 없애거나 합친 것)을 쓴다.

커밋하지 않는다. 앱 코드는 고치지 않는다(구현은 사용자가 고른 뒤 3단계에서).
끝나거나 막히면 `agent-team send claude-a`.
