# Wave 28-A 화면 디자인 제안 지시

2026-12-04 · 리드 claude-b. 한국어로 씁니다.

## 왜

사용자 말: "보여지는 화면에서 사용자가 끌던가, 마우스를 거기 올리면 영역 표시, 제어 버튼 뜨기 그런 게 있어야지. 제어할 수 있는 공간이 분리되어 있는 게 큰 문제. 지금 대부분의 화면이 그럼."

지금 앱은 그림(무대)과 그것을 고치는 칸(옆 패널의 숫자 칸, 목록)이 떨어져 있습니다. 예: 맵에 놓은 프롭은 무대에서 끌어 옮기지 못하고 오른쪽 X, Y 칸에 숫자를 넣어야 합니다. 스킬의 이펙트 위치도 옆 패널 「위치 옮김 x, y」 숫자로만 바꿉니다.

같은 화면들을 Codex와 agy가 **서로의 결과를 보지 않고 따로** 제안하고, 사용자가 화면마다 더 나은 쪽을 고릅니다. 이번에는 **제안만** 합니다. 앱 코드는 고치지 않습니다.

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

- 폴더: Codex는 `~/Sync/game-workbench-ui-proposals/codex/`, agy는 `~/Sync/game-workbench-ui-proposals/agy/`. **다른 쪽 폴더는 열지 않습니다.**
- 화면마다 HTML 한 장: `01-design-pick.html`, `02-pixel.html`, `03-joints.html`, `04-parts.html`, `05-motion.html`, `06-room.html`, `07-skill.html`, `08-free-lab.html`.
  - 실제로 마우스를 올리고 끌 수 있는 시안입니다(HTML, CSS, 순수 JS. 외부 CDN이나 인터넷 글꼴 없이 파일만으로 열림).
  - 맨 위에 「지금」 스크린샷 작게(상대 경로, 예: `../../game-workbench-dogfood/img/47-map-placement.png`), 그 아래 제안 화면.
  - 제안 화면 옆이나 아래에 5줄 이내: 무엇을 무대에서 바로 만지게 했는지, 옆 패널에 무엇이 남는지, 지금도 되는 것, 구현 크기(작음, 보통, 큼 중 하나와 한 줄 이유).
  - 그림이 필요하면 게임 폴더의 PNG를 자기 폴더 `assets/`로 **복사**해서 씁니다(`~/agent-lab/games/lantern-keeper/assets/`, `~/agent-lab/game-workbench/examples/sprite-lab/assets/`). 원본은 건드리지 않습니다.
  - 공통 CSS는 자기 폴더 안 `shared.css` 하나로 둘 수 있습니다.
- `index.html`: 여덟 화면 목록과 화면마다 한 줄 요약. 모든 화면에 공통으로 쓴 조작 방식(예: 떠 있는 도구 막대의 모양, 키보드)을 맨 위에 5줄 이내로.

## 하지 않을 것

- 앱 코드, 저장소 파일, 게임 폴더를 고치지 않습니다. 시험을 돌리지 않습니다.
- 화면 구조를 통째로 새로 짜지 않습니다. 지금 화면의 머리 줄, 무대, 옆 패널 배치는 두고, 조작을 무대로 가져오는 데 집중합니다.

## 보고

끝나면 `agent-team send claude-b "<폴더 경로>, 화면 n개, 공통 조작 한 줄"`. 막히면 이유를 적어 같은 방법으로 보냅니다.
