# Wave 28-A 화면 디자인 제안 지시

2026-12-04 · 리드 claude-b. 한국어로 씁니다.

## 왜

사용자 말: "보여지는 화면에서 사용자가 끌던가, 마우스를 거기 올리면 영역 표시, 제어 버튼 뜨기 그런 게 있어야지. 제어할 수 있는 공간이 분리되어 있는 게 큰 문제. 지금 대부분의 화면이 그럼."

지금 앱은 그림(무대)과 그것을 고치는 칸(옆 패널의 숫자 칸, 목록)이 떨어져 있습니다. 예: 맵에 놓은 프롭은 무대에서 끌어 옮기지 못하고 오른쪽 X, Y 칸에 숫자를 넣어야 합니다. 스킬의 이펙트 위치도 옆 패널 「위치 옮김 x, y」 숫자로만 바꿉니다.

사용자가 "화면 디자인은 니가 해", "artifact로 하면 되자너. fable 5.2로 조져봐"라고 정했습니다(2026-12-04). 그래서 리드 claude-b가 Fable 5.2 하위 에이전트 둘에게 화면을 나눠 맡기고, 결과를 claude.ai 디자인 캔버스 한 장에 모읍니다. Codex와 agy는 화면 디자인을 하지 않습니다(둘이 따로 그려 고르는 일은 28-B의 캐릭터 디자인 후보입니다). 이번에는 **제안만** 합니다. 앱 코드는 고치지 않습니다.

## 원칙

1. **보이는 것을 바로 만집니다.** 무대의 대상 위에 마우스를 올리면 그 대상의 영역이 보이고, 대상 바로 옆에 작은 제어 단추가 뜹니다. 끌어서 옮기기, 손잡이로 크기나 범위 바꾸기, 타임라인 조각을 끌어 시점 바꾸기, 방향키로 1칸(1px, 1프레임) 미세 조정.
2. **옆 패널은 정확한 숫자와 드문 설정만** 둡니다. 무대에서 고른 대상과 패널의 칸은 서로 이어져야 합니다(패널 칸에 올리면 무대에서 그 대상이 보이고, 무대에서 고르면 패널이 그 대상으로 바뀜).
3. **화면이 움직이면 안 됩니다.** 떠 있는 단추와 영역 표시는 겹쳐 띄우고 둘레를 밀지 않습니다. 재생 중이나 고르는 중에도 무대 크기와 위치는 그대로입니다.
4. **상태는 글자로** 씁니다. 테두리나 줄무늬로 상태(통과, 실패, 고름)를 나타내지 않습니다. 글자 든 색 칩은 됩니다. 마우스를 올렸을 때나 고른 대상의 영역 표시(얇은 외곽선, 반투명 칠)는 조작 표시라서 됩니다. 이것을 상태 표시로 쓰지는 않습니다.
5. 앱의 지금 모양을 따릅니다: 검은 바탕, 무채색, 흰색 주 단추 하나. 색과 글꼴은 `app/src/renderer/styles.css` 맨 위 변수(`--obsidian`, `--midnight`, `--charcoal` …, `--font-sans`)를 그대로 씁니다. 화면 글은 모두 한국어입니다.
6. 이미 있는 기능을 없는 것처럼 제안하지 않습니다. 화면마다 아래 코드 위치를 먼저 보고, 이미 무대에서 되는 조작(예: 관절 점 끌기)은 「지금도 됨」으로 적고 그 위에 더합니다.

## 화면

지금 화면 스크린샷은 `~/Sync/game-workbench-dogfood/img/`와 `~/Sync/game-workbench-ui-proposals/current/`에 있습니다. 번호 뜻과 그 화면에서 힘들었던 점(「힘든 점」 줄)은 `~/Sync/game-workbench-dogfood/steps.md`에 있습니다.

| 번호 | 화면 | 지금 스크린샷 | 볼 코드(`app/src/renderer/`) | 특히 풀 것 |
|---|---|---|---|---|
| 01 | 디자인 후보 고르기 | dogfood 12, 13, 10b, 15, 42, 44 | `assets/maker/Progress.tsx`, `assets/maker/progress/CandidateReview.tsx`, `assets/maker/progress/DesignMarkup.tsx` | 후보 위에서 바로 「이걸로」, 「표시하고 다시 요청」, 떨어진 후보 「그래도 이걸로」. 실루엣과 원본 전환 |
| 02 | 픽셀 그림 확인과 손질 | dogfood 16, 17, 18, 43 | `assets/maker/PixelComparison.tsx`, `ReviewCanvas.tsx`, `ColorPopover.tsx` | 가운데를 가르는 비교 막대, 오른쪽 단추 일곱 개. 칸 위에서 바로 색 보기와 고치기 |
| 03 | 관절 맞추기와 키 | dogfood 09, 23, 28, 31 | `assets/maker/progress/JointsReview.tsx`, `assets/maker/GripMarker.tsx`, `assets/maker/SkeletonFields.tsx` | 키를 그림 위 손잡이로. 어느 관절이 문제인지 그 자리에서 |
| 04 | 부위 결과와 실패 | dogfood 32, 32b, 32c, 35, 40 | `assets/maker/PartReview.tsx`, `assets/maker/progress/PartsReview.tsx`, `assets/maker/progress/usePartEdit.ts` | 지금은 통과한 부위에서만 「부위 고치기(끌어서 밀기)」가 되고 실패한 부위는 보기만 됩니다. 올가미로 칸을 골라 다른 부위로 보내기, 실패한 부위에서도 고치기. 부위에 올리면 그 부위 영역과 이름, 부스러기 위치 |
| 05 | 동작 검토와 손질 | dogfood 21, 21b, 22, 33, 34 | `assets/AnimationMarkupDialog.tsx`, `assets/markup/MarkupEditor.tsx`와 동작 검토 화면(파일은 찾아서) | 프레임 그림 위에서 고칠 곳 표시, 프레임 시간을 타임라인에서 끌기 |
| 06 | 맵 방 편집 | dogfood 46, 47, 50, 51, 55 | `assets/maker/RoomEditor.tsx`, `MapOutput.tsx` | 놓은 것을 끌어 옮기기와 떠 있는 단추(복제, 빼기, 앞에 그리기). 지형 칸에 올리면 이름과 통행을 그 자리에서. 지나갈 수 있는 칸 겹쳐 보기 |
| 07 | 스킬 화면 | current `skill-screen.png`, `skill-effect-fields.png` | `skills/SkillSheet.tsx`, `skills/SkillTrack.tsx`, `skills/AttemptStage.tsx`, `skills/RangeEditor.tsx`, `assets/play/SkillFields.tsx` | 무대에서 이펙트를 끌어 위치 옮기기, 타임라인 조각 끌어 시점 옮기기, 공격 범위 손잡이 |
| 08 | 자유 실험과 이펙트 화면 | current `free-lab.png`, `effect-screen.png`, dogfood 30 | `gym/EffectsLab.tsx`, `gym/StageView.tsx`, `gym/StageTimeline.tsx`, `skills/EffectSheet.tsx`, `assets/play/EffectFields.tsx` | 무대 위에서 A/B 바꾸기와 값 조절, 이펙트 층 위치와 지연을 무대와 타임라인에서 |

## 만들 것

- 캔버스: https://claude.ai/artifact/2DcoEM53XEkgYJyY5soodb (slug `09dc1fe7-aa2e-4608-b0df-dec9b7482452`, Design 형식). 자리 배치(`project/canvas.json`)와 빈 자리 그림은 리드가 먼저 올렸고, 디자이너는 자기 몫의 `.dc.html` 파일만 바꿔 올립니다.
- 화면마다 두 장이 한 줄에 놓입니다.
  - `NN-now.dc.html`(「NN 지금」, 640×900 고정): 지금 스크린샷 한두 장, 그 화면의 「힘든 점」, 그리고 「이렇게 바꿉니다」 5줄 이내(무대에서 바로 만지게 한 것, 옆 패널에 남는 것, 지금도 되는 것, 구현 크기 작음·보통·큼과 한 줄 이유).
  - `NN-<이름>.dc.html`(「NN 제안」, 너비 1440 화면): 실제로 마우스를 올리고 끌 수 있는 제안 화면.
- `Main.dc.html`(「공통 조작 방식」): 아래 공통 조작을 한 장에서 직접 해 볼 수 있게 보여 줍니다.
- 담당: 디자이너 A는 Main, 01–04. 디자이너 B는 05–08.

## 공통 조작 (두 디자이너가 똑같이 씀)

- **올림**: 무대 대상에 마우스를 올리면 1px 흰 외곽선(불투명도 0.55)과 흰 반투명 칠(0.06), 그리고 대상 위 왼쪽에 이름 꼬리표(검정 바탕 글자 칩, 예: 「등불 기둥」)가 겹쳐 뜹니다.
- **고름**: 누르면 1px 흰 외곽선과 네 귀퉁이 손잡이(8px 흰 네모, 검정 1px 둘레). 손잡이가 의미 있는 대상(크기, 범위)만 손잡이를 보입니다.
- **떠 있는 도구 막대**: 고른 대상 바로 위(공간이 없으면 아래)에 겹쳐 뜹니다. 바탕 `--charcoal`, 둘레 1px `--iron`, 모서리 8px, 높이 32px, 글자 단추 12px(예: 「복제」, 「빼기」, 「앞으로」). 막대 안의 주 동작은 `--graphite` 바탕에 흰 글자로 한 단계만 강조합니다(흰 바탕 주 단추는 화면 머리 줄의 하나뿐). 둘레를 밀지 않습니다.
- **끌기**: 대상을 끌어 옮기고, 끄는 동안 무대 아래 상태 줄에 값(예: 「X 12 · Y 8」)이 글자로 바뀝니다. 칸 단위 대상은 칸에 붙습니다.
- **키보드**: 무대에 초점이 있을 때 방향키 1칸(1px, 1프레임), Shift+방향키 10칸, Delete 빼기, ⌘D 복제, Esc 고름 풀기. 상태 줄 끝에 이 안내를 짧게 둡니다.
- **패널과 잇기**: 옆 패널의 줄에 올리면 무대의 그 대상이 올림 표시되고, 무대에서 고르면 패널이 그 대상의 정확한 숫자로 바뀝니다.
- **상태는 글자**: 통과, 실패, 고름 같은 상태는 글자나 글자 든 색 칩으로만 씁니다.
- **틀 치수(두 디자이너 공통)**: 맨 위 앱 줄 44px(`.topbar`), 화면 머리 줄 64px, 왼쪽 할 일 열 232px, 옆 패널 352px. 상태 칩 색은 `--todo-review #a8d7b1`, `--todo-stopped #f1a6a0`, `--todo-running #a4c9f2`, `--todo-queued #e9c277`. 무대처럼 초점을 받는 곳에는 `:focus-visible` 윤곽.
- **끌기 끊김**: `setPointerCapture`를 쓰는 끌기는 모두 `onPointerCancel`과 Esc에서 끌기 전 값과 고름으로 돌아갑니다.
- **표시 도구**: 그림 위에 고칠 곳을 표시하는 곳(01, 05)은 앱에 있는 「표시하기」의 올가미와 붓을 무대에 올려 씁니다. 04 부위 고르기도 같은 올가미입니다.
- **화면이 움직이지 않음**: 떠 있는 것은 모두 겹쳐 띄웁니다. 재생, 고르기, 올림 중에도 무대 크기와 위치가 그대로입니다.

## 그림 자료

- 지금 스크린샷: `~/Sync/game-workbench-dogfood/img/<번호>-*.png`, `~/Sync/game-workbench-ui-proposals/current/*.png`. 캔버스에는 upload_asset으로 올린 주소(`/_blob/…`)로 넣습니다.
- 스프라이트: `~/agent-lab/games/lantern-keeper/assets/characters/` (`moss_blob/기준그림.png`, `moss_blob/idle.png`, `lamp_post/lamp_post.png`, `crypt_hall/map-preview.png`, `crypt_hall/map-ground.png`), `~/agent-lab/game-workbench/examples/sprite-lab/assets/`. 읽기만 하고 올림 주소로 씁니다. 작은 픽셀 그림은 `image-rendering: pixelated`로 키웁니다.

## 하지 않을 것

- 앱 코드, 저장소 파일, 게임 폴더를 고치지 않습니다. 시험을 돌리지 않습니다.
- 화면 구조를 통째로 새로 짜지 않습니다. 지금 화면의 머리 줄, 무대, 옆 패널 배치는 두고, 조작을 무대로 가져오는 데 집중합니다.

## 보고

끝나면 리드에게 올린 파일, 각 판의 실제 높이, 화면마다 한 줄 요약을 돌려줍니다. 막히면 이유를 적어 돌려줍니다.
