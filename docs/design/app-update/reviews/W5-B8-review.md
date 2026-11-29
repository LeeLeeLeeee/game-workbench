P1 0건, P2 1건, P3 8건

리뷰 1(claude-a-4, Opus) · Wave 5 구현 B 8단계(벽 세트 종류) · 브랜치 `app/w5-b`, `git diff acc994b..ccef480`. 줄 번호는 모두 `ccef480` 기준입니다. 리뷰하는 동안 구현 B가 worktree에 `c7ba101`(이음 검사 수정)을 커밋했고, `kinds/wall.py`에 커밋하지 않은 수정도 남겼습니다. 아래 발견은 그 뒤 코드에도 그대로 남아 있습니다. 이음 색 검사가 모든 그림에서 19/19로 뜨는 문제는 지시대로 뺐습니다.

| 볼 것 | 결과 |
|---|---|
| `wall.json` 형식이 3단계 시험 방과 같은지 | 같음. 키(`version`, `tileSize`, `view`, `tileWidth`, `tileHeight`, `columns`, `high`, `low`, `pieces[index, role, mask, atlas]`, `fallback`)와 6장 조각의 순서, 마스크, `atlas: [i, 0]`, `fallback: 3`이 `wall_fixture.py`와 같습니다. 높이만 다릅니다(높은 벽은 시험 방 65px, B8 64px, 낮은 벽은 시험 방 8px, B8 16px). 로더는 두 높이를 `wall.json`에서 읽으므로 문제가 되지 않습니다. **직접 돌려 확인:** 시험 방을 만든 뒤 `gray_wall`의 세 파일만 B8 코드(`extract`, `low_piece`, `manifest`)가 만든 것으로 바꾸고 `wall_check.gd -- --layout`을 돌렸습니다. 결과는 `wall room: 0 failures`입니다. 벽 칸 수, 같은 번호의 높은 조각과 낮은 조각, 두 그림의 아래 끝이 칸 아래에 닿는지를 모두 통과했습니다 |
| 자르기와 낮은 조각의 경계, 투명 | 맞음. `low_piece`가 만든 낮은 조각의 윤곽이 `faces(size, size // 2)`와 같은지 한 칸 8–64px(짝수) 전체, 높이 1–4칸에서 비교했고 어긋난 조합은 0개였습니다. 실제 그림 세 장에 지금 `normalize`를 돌린 결과도 노트와 같습니다(v1과 v2 통과, v3는 투명 41칸과 3번 조각 88칸으로 실패). v1과 v2의 윤곽 가장자리에 자홍이 섞인 색은 나오지 않았습니다. 다만 앱이 만드는 회색 틀은 일부 칸 크기에서 이 윤곽과 다릅니다(P3-5) |
| `status.py`와 앱 단계 정의 | 맞음. 단계 순서, 확정 검사(04는 `fits`, `palette`, `alpha`, 05는 전부), `STEP_INPUTS`, 견본 방 이웃 값이 같습니다. 견본 방 22칸이 모두 이웃 값에 맞는 조각을 쓰는지 6장과 10장 구성에서 계산해 봤습니다. 확정할 때 안내하는 글만 다른 종류와 다릅니다(P3-8) |
| 기존 종류의 회귀 | 못 찾음. `clean.py`, `touch.py`, `pixel.py`, `gen.sh`, `status.py`의 변경은 모두 `kind == "wall"` 갈래 안에 있습니다. 기존 시험 기대값 변경은 종류 목록 두 군데뿐이고 이유가 맞습니다 |
| 제작 화면 | 요청부터 마무리 화면까지 E2E가 지나갑니다. 화면의 빈 곳은 P3-1부터 P3-4까지입니다 |
| 시험이 동작을 잡는지 | 대부분 잡음. 다만 B8 결과를 Godot 로더로 여는 시험이 없고(P3-7), 앱 회색 틀 시험은 자기가 쓰는 18px에서 윤곽 차이를 놓칩니다(P3-5). `pytest test_wall.py test_item.py` 50개 통과, `vitest maker-walls` 2개 통과 |
| `any` | 0개. 더한 TypeScript 줄에 `any`, `as unknown as`, `@ts-` 모두 없음 |

## P2-1 · 견본 방이 인물과 벽의 같은 높이 순서를 Godot과 반대로 그림

[kinds/wall.py:269](/Users/iyeonghyeon/agent-lab/game-workbench-w5-b/tools/make/kinds/wall.py) · 이번 변경 · 직접 돌려 확인

`render_room`은 `(x + y, 벽인지, x)`로 정렬합니다. 그래서 기준점 높이가 같으면 인물(0)을 먼저, 벽(1)을 나중에 그려 벽이 인물 앞에 옵니다. 3단계 시험 방은 같은 경우에 인물이 앞이라고 정했고, 이를 검사합니다(`wall_check.gd:217` "actor with equal feet height draws in front of wall"). 견본 방은 사용자가 "인물이 맞게 가려지는가"를 판단하는 그림이므로 게임과 같은 순서여야 합니다.

견본 방의 세 인물 가운데 둘이 이 경우에 걸립니다. 칸 좌표 (x, y)로 적으면, (2,3)의 인물은 (1,4)의 높은 벽과, (5,5)의 인물은 (6,4)와 (4,6)의 낮은 벽과 화면 높이가 같습니다. 인물이 한 칸 너비보다 넓으면 옆 칸 벽과 겹치고, 그 부분이 게임과 다르게 가려집니다.

**재현.** 6장 회색 조각과 빨간 사각형 인물로 `render_room`을 그리고, 정렬만 인물이 앞이 되게 바꿔 다시 그려 보이는 인물 픽셀 수를 셌습니다.

| 인물 너비(한 칸은 32px) | 보이는 인물 픽셀, 지금 순서 | 보이는 인물 픽셀, 게임 순서 | 게임보다 더 가려진 픽셀 |
|---|---:|---:|---:|
| 31px (먹물 서고 `archive_hero`) | 2472 | 2472 | 0 |
| 35px (`paper_crane`) | 2621 | 2720 | 99 |
| 64px (`ink_blob`) | 3352 | 4376 | 1024 |

견본 방의 인물을 고르는 `registered_actor`는 등록 폴더 이름순으로 첫 캐릭터를 씁니다. 먹물 서고에서는 31px인 `archive_hero`가 뽑혀 지금 견본에는 차이가 보이지 않습니다. 첫 캐릭터가 한 칸보다 넓은 게임에서는 차이가 납니다.

**고칠 방향.** 정렬 키를 `(x + y, -벽인지, x)`처럼 바꿔 같은 높이에서는 벽을 먼저 그리세요. 그리고 인물을 옆 칸 벽과 겹치게 세운 시험을 하나 더하세요. 9단계(구현 A)의 앱 미리보기도 같은 규칙이어야 하므로, 규칙을 한쪽에 두고 함께 쓰는 편이 안전합니다.

## P3-1 · 설명 예시가 실험에서 실패한 "짙은 밑단"을 권함

[kindScreens.tsx:121](/Users/iyeonghyeon/agent-lab/game-workbench-w5-b/app/src/renderer/assets/maker/kindScreens.tsx) · 이번 변경

벽 세트 설명의 예시 글이 "밝은 사암으로 쌓은 벽. 짙은 돌로 밑단을 두릅니다."이고, 꼭 남길 디테일 예시도 "짙은 돌 밑단"입니다. 노트는 v2가 요청한 슬레이트색 하단 띠가 낮은 벽의 계단형 윤곽을 따라 드러나 톱니처럼 보였고, 점수가 가장 낮았다고 적었습니다(`notes/W5-B8.md` 25줄, 39줄). 낮은 조각은 밑단을 그대로 남기므로, 예시를 따라 쓰면 같은 결함이 나옵니다.

**재현.** 새 에셋에서 벽 세트를 고르고 설명 칸의 예시 글을 봅니다.

**고칠 방향.** E3 v7과 v3처럼 얕은 윗면과 이어지는 줄눈을 말하는 예시로 바꾸세요. 예: "따뜻한 숯빛 돌을 낮게 쌓은 벽. 윗면은 얕고 장식은 적게."

## P3-2 · 05를 다시 요청하면 지난 견본 방을 찾지 못함

[usecases.ts:654](/Users/iyeonghyeon/agent-lab/game-workbench-w5-b/app/src/main/maker/usecases.ts) · 이번 변경

`archivedPicture`는 `05-wall/_attempt-<n>/05-wall/review/room.png`를 찾습니다(`05-wall/`이 두 번). 그런데 `status.archive`는 단계 폴더의 내용을 옮기므로 견본 방은 `05-wall/_attempt-<n>/review/room.png`에 갑니다(`status.py:201-210`, `usecases.ts:612`의 주석도 그렇게 적었습니다). 그래서 마무리를 다시 요청한 동안 작업 패널에 "지난 시도" 그림이 나오지 않습니다.

**재현.** 마무리까지 간 벽 세트에서 마무리를 다시 요청하고, 에이전트가 도는 동안 작업 패널을 봅니다.

**고칠 방향.** 이름을 `'review/room.png'`로 바꾸세요. 다시 요청한 뒤 지난 그림의 경로를 보는 단위 시험을 더하세요.

## P3-3 · 벽 세트 초안의 "자세히 정하기"가 게임 시점과 칸 크기를 고치게 함

[DetailSettings.tsx:96](/Users/iyeonghyeon/agent-lab/game-workbench-w5-b/app/src/renderer/assets/home/DetailSettings.tsx) · 이번 변경에서 빠짐

`fixed`는 프롭, 재질, 타일셋, 맵 초안에서 그 초안의 시점과 칸 크기를 한 줄로 보여 줍니다. 벽 세트는 빠져서 `KindPicker`가 게임 시점 라디오와 칸 크기 입력을 그대로 보여 줍니다. 여기서 바꿔도 초안의 칸 크기는 그대로라(`replaceWall`) 데이터는 망가지지 않습니다. 하지만 이미 쿼터뷰 32px로 정해진 초안에서 게임 시점을 옆모습으로 바꿀 수 있어 헷갈립니다.

**재현.** 쿼터뷰 게임에서 벽 세트 초안을 만들고 "자세히 정하기"를 엽니다.

**고칠 방향.** `fixed`에 `spec?.kind === 'wall' ? spec.wall : …`를 더하세요. `WallSettings`에 `view`와 `tileSize`가 있으므로 그대로 맞습니다.

## P3-4 · 에셋 목록의 종류 칩에 벽 세트가 없음

[AssetsHome.tsx:14-20](/Users/iyeonghyeon/agent-lab/game-workbench-w5-b/app/src/renderer/assets/home/AssetsHome.tsx) · 이번 변경에서 빠짐

종류 칩은 캐릭터, 아이템, 프롭, 재질·타일셋, 맵뿐입니다. 벽 세트는 "전체"에서만 보이고 칩마다 붙는 개수에도 들어가지 않습니다.

**고칠 방향.** `wall`을 따로 두거나 `surface` 칩에 넣으세요. 칩 이름은 화면 설계에 맞춰 정하면 됩니다.

## P3-5 · 앱의 회색 조각 틀이 일부 칸 크기에서 파이썬 윤곽과 다르고, 시험이 이를 놓침

[wallReference.ts:17](/Users/iyeonghyeon/agent-lab/game-workbench-w5-b/app/src/main/maker/wallReference.ts) · 이번 변경 · 직접 돌려 확인

앱은 열마다 위 꼭짓점 줄을 `floor((size/2 - 1 - min(x, size-1-x)) / 2)`로 구하고, 파이썬 `faces`는 줄마다 2px씩 들어가는 마름모를 만듭니다. 두 식은 한 칸 크기를 4로 나눈 나머지가 2일 때(10, 14, 18, … 62px) 다릅니다. 이때 앱 틀은 조각마다 위와 아래 꼭짓점에 픽셀이 더 있습니다. 조각 하나에 10px에서 8개, 18px에서 16개, 30px에서 28개이고, 파이썬에만 있는 픽셀은 없습니다. 그림 모델이 받는 틀과 02, 04의 투명 검사가 기대하는 윤곽이 다른 셈입니다. `normalize`가 가장자리 1px을 봐주고 윤곽 밖을 지우므로 지금 실패로 이어지지는 않습니다. 32px인 먹물 서고는 해당하지 않습니다.

`maker-walls.test.ts:49`는 바로 18px로 틀을 그리지만 꼭짓점 안쪽 픽셀 몇 개만 봐서 이 차이를 잡지 못합니다.

**고칠 방향.** 앱 식을 `faces`와 같게 맞추고, 8–64px 짝수 전체에서 앱 틀의 불투명 칸이 파이썬 `faces`와 같은지 보는 시험을 두세요(파이썬 쪽 고정 결과 파일을 같이 읽는 방식).

## P3-6 · 낮은 조각 함수가 칸 너비의 절반보다 낮은 벽에서 윤곽을 틀리게 만들고, 설계 문서는 아직 1/4

[wall_geometry.py:53-57](/Users/iyeonghyeon/agent-lab/game-workbench-w5-b/tools/make/wall_geometry.py), [wall.py:39](/Users/iyeonghyeon/agent-lab/game-workbench-w5-b/tools/make/wall.py) · 이번 변경

지시대로 낮은 벽 높이를 다시 보고 칸 너비의 절반(32px에서 16px)으로 정한 근거를 노트에 적었습니다. 그런데 설계 2-6절(`design.md:174`)은 여전히 "높이는 한 칸 크기의 1/4"입니다. 또 `low_piece`는 밑단 줄 수(`low // 2`)가 아래 꼭짓점 윤곽 줄 수(칸 크기의 1/4)보다 적으면 틀린 윤곽을 만듭니다. 32px에서 설계 값 8px을 넣으면 만든 조각의 불투명 칸이 `faces(32, 8)`과 24칸 다릅니다. 지금은 `low = size // 2`로 고정이라 문제가 없습니다. 하지만 누가 설계 문서를 보고 값을 바꾸면 경고 없이 깨집니다.

**고칠 방향.** 설계 2-6절의 낮은 벽 높이를 바꾸도록 리드에게 올리고, `low_piece`에 `low // 2 >= size // 4` 같은 전제 검사를 두세요.

## P3-7 · B8 결과를 Godot 로더로 여는 시험이 없음

[test_wall.py](/Users/iyeonghyeon/agent-lab/game-workbench-w5-b/tools/make/tests/test_wall.py) · 시험 빈 곳

`test_wall.py`는 `wall.json`의 내용을 3단계 형식과 같은 값으로 비교하지만, 로더가 실제로 읽는지는 보지 않습니다. 위 표에서 B8 결과로 바꾼 시험 방이 `--layout` 검사를 통과하는 것은 확인했습니다. 다만 구현 A가 이 형식을 그대로 쓰므로 회귀를 막을 시험이 있어야 합니다.

**고칠 방향.** `test_wall.sh`에 `--b8` 같은 선택을 두어 `wall_fixture.py`가 만든 방에서 `gray_wall`의 세 파일을 `wall.py`의 함수로 다시 만든 뒤 `--layout`을 돌리세요. 리뷰에서는 아래처럼 돌렸습니다.

```sh
python3 tools/make/tests/map_wall/wall_fixture.py "$P"   # $P는 빈 임시 폴더. 그 뒤 gray_wall/walls.png, walls-low.png, wall.json을 B8 결과로 교체
Godot --headless --audio-driver Dummy --quit-after 900 --path "$P" --script tools/make/tests/map_wall/wall_check.gd -- --layout
```

## P3-8 · 마무리를 확정하면 게임에 들어간다는 안내가 벽 세트에만 없음

[stages.ts:61](/Users/iyeonghyeon/agent-lab/game-workbench-w5-b/app/src/shared/maker/stages.ts), [status.py:577](/Users/iyeonghyeon/agent-lab/game-workbench-w5-b/tools/make/status.py) · 이번 변경

다른 종류의 마지막 단계는 "확정하면 게임에 들어갑니다"(앱)와 "마지막 확인 지점이라 확정하면 앱이 게임에 넣습니다"(`status.py`)라고 알립니다. 벽 세트는 두 곳 모두 "견본 방에서 … 확인합니다"로만 끝납니다. 하지만 마무리 확정은 다른 종류처럼 `finish.ts:27`의 `registerMake`를 불러 `walls.png`, `walls-low.png`, `wall.json`을 게임 폴더에 복사합니다. 지금은 이음 검사가 늘 실패해서 확정이 막혀 있으므로, 이 안내 문제는 이음 검사를 고친 뒤부터 사용자에게 보입니다.

**고칠 방향.** 두 글 끝에 다른 종류와 같은 문장을 붙이세요.

## 리드에게 알릴 것(이번 변경의 결함은 아님)

- **등록 경로.** 첫 등록은 공통 복사 경로로 벽 파일을 게임에 넣고, 로더가 그 자리에서 읽습니다. 다시 넣기는 `05-wall/` 폴더만 바꾸고 루트의 `walls.png`, `walls-low.png`, `wall.json`은 그대로 둡니다. 프롭의 `<이름>.png`도 같으므로 원래 있던 동작이고, 노트에도 적혀 있습니다. 또 `registrationOutput.ts:137`의 마지막 `else`가 `wall`을 맵으로 처리해 `map-preview.png`와 `map.json`을 기대합니다. 이 함수를 부르는 곳은 재질 v2 등록과 v2 기록이 있는 에셋의 다시 넣기뿐이라, v1로 첫 등록하는 벽 세트는 지금 이 줄에 닿지 않습니다. 구현 C가 정적 에셋 v2 등록(4단계)을 넓힐 때 벽 갈래가 필요합니다.
