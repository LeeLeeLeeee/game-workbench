P1 0건, P2 1건, P3 0건

리뷰어 claude-a-2(Opus, 리뷰 1 역할) · Wave 7 C5 Aseprite 저장·내보내기가 끊길 때 · 브랜치 `app/w7-c` f4744194 · 노트 `notes/W7-C5.md`. 기준은 `brief-w7-C.md` C5와 `notes/next-other.md` 가4입니다. 가4는 "Aseprite 저장이나 내보내기가 끊기면 다시 시도 없이 그 단계가 실패로 남음"이고, 두 게임을 만들며 적은 빈 곳 일곱 건(G-018, G-020, G-027, G-030, G-058, G-060, G-079)을 근거로 듭니다.

손질 단계(04, `tools/make/touch.py`)는 목표대로 됐습니다. 저장, 내보내기, 손수정 읽기가 실패하면 한 번 더 하고, 그래도 실패하면 단계를 `failed`와 원인 `tool`로 기록합니다. 할 일에는 그림 실패가 아니라 "막힘"으로 나옵니다. 새 파일을 저장하고 내보내기까지 끝난 뒤에만 작업 중인 `base.aseprite`를 바꾸므로, 실패해도 사용자가 Aseprite에서 고친 내용이 남습니다.

일곱 건 가운데 다섯 건(G-018 도장 아이콘, G-030 광차·불씨 아이콘, G-058 재질·프롭·아이템, G-060 도장 아이콘, G-079 16장 타일셋)은 이 손질 단계의 저장·내보내기 실패라 이번 고침으로 다시 시도와 도구 실패 기록을 받습니다. 다만 나머지 두 건(G-020, G-027)은 애니메이션 내보내기에서 난 실패이고, 그 길에는 다시 시도가 들어가지 않았습니다(P2-1). 노트는 일곱 건을 모두 근거로 들어, 다 풀린 것처럼 읽힙니다.

## P2

### P2-1. 애니메이션 동작의 Aseprite 내보내기는 다시 시도하지 않습니다

[review.py](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/tools/animate/clip_pkg/review.py) (`aseprite_io.export_animation`, 179·311행) · [frame_import.py](/Users/iyeonghyeon/agent-lab/game-workbench-w6-c/tools/animate/clip_pkg/frame_import.py) (`aseprite_io.build_animation`, 170행)

f4744194의 다시 시도(`retry_aseprite`)는 `touch.py` 안에만 있습니다. 가4가 든 두 건은 다른 길입니다.
- G-020: 먹물 방울 공격 6장을 재생 검토에 올리다 Aseprite 브리지가 PNG를 만들고도 응답하지 않아 검토 명령이 끝나지 않음
- G-027: 돌게 idle을 내보낼 때 브리지가 PNG와 JSON을 쓰고도 완료 응답 없이 SIGTERM으로 끝남

둘 다 애니메이션 도구(`tools/animate/clip.py`)가 `aseprite_io.export_animation`을 부르는 자리입니다. 그런데 이 자리는 바뀌지 않았습니다. `clip_pkg/review.py`의 두 호출과 `frame_import.py`의 `build_animation`은 한 번 실패하면 그대로 오류가 됩니다. 실패 원인을 도구 실패로 적는 갈래도 없습니다.

그래서 새 동작을 만들 때 브리지가 한 번 끊기면 지금도 검토가 멈추고 사용자가 다시 요청해야 합니다. 이번 확인에서 애니메이션 길에 오류를 넣어 돌려 보지는 않았고, 코드만 확인했습니다.

**고칠 방향.** 리드가 둘 중 하나를 고릅니다. 사용자가 막히는 곳을 먼저 푼다는 방향이면 첫째를 권합니다. 손질 쪽 함수를 옮기고 애니메이션의 세 호출을 감싸는 정도라 크기는 작음에서 중간입니다.
- `touch.py`의 `retry_aseprite`를 `aseprite_io` 쪽 공용 함수로 옮기고, 애니메이션의 내보내기와 만들기도 그것으로 감쌉니다. 그래도 실패하면 동작 작업의 실패 기록에 도구 실패임을 남깁니다.
- 이번에 손질만 고치기로 했다면, 노트의 근거에서 G-020과 G-027을 빼고 `followups.md`에 남깁니다.

## 목표 대조

| 기준 | 결과 |
|---|---|
| 끊기면 한 번 다시 시도 | 됨(손질). 손수정 읽기(`export`), 새 파일 만들기(`build`), 내보내기(`export`) 각각이 `OSError`나 `SubprocessError`면 한 번 더 합니다. 브리지 실패와 120초 시간 초과도 여기에 듭니다 |
| 그래도 실패하면 도구 실패로 기록 | 됨(손질). `aseprite-error.json`과 `checks.json`을 쓰고 `status.finish(..., "failed", cause="tool")`. 할 일은 기존 판정(`cause === 'tool'`이면 "막힘")을 따릅니다 |
| 할 일에 그림 문제처럼 나오지 않음 | 됨(손질). G-079(16장 타일셋 손질의 SIGTERM이 "픽셀 그림 실패"로 뜸)는 이제 "막힘"입니다 |
| 사용자 손수정 보존 | 됨. 새 파일을 숨은 임시 폴더에서 만들고 내보낸 뒤에만 `base.aseprite`를 바꿉니다. 내보내는 동안 사용자가 `base.aseprite`를 저장했으면 바꾸지 않고 실패로 멈춥니다. 손수정을 패치로 옮기는 기록도 성공한 뒤에만 씁니다 |
| 명령줄로 넘어가기(가4의 다른 안) | 하지 않음(문제 아님). 브리지가 실패하면 같은 브리지로 한 번 더 합니다. 지시서가 "다시 시도하거나 명령줄로" 중 하나를 하라고 했으므로, 다시 시도만으로 기준을 채웁니다 |
| 애니메이션 내보내기(G-020, G-027) | 안 됨(P2-1) |

손질 다시 시도는 기다리지 않고 바로 합니다. 브리지가 멈춘 경우에는 시간 초과 120초가 두 번 지나야 실패로 기록됩니다. 실제로 막힌 단계가 아니라 일시적인 끊김을 넘기려는 목적에는 맞으므로 문제로 세지 않았습니다. 그동안 할 일에는 에이전트 작업 중으로 보입니다.

`any`는 없습니다(TypeScript는 요청서 문장 한 줄만 바뀜).

## 확인한 동작

f4744194를 main 저장소의 `git clone --shared` 임시 복제본에서 꺼냈습니다. `node_modules`만 `game-workbench-w6-c` worktree의 것을 연결했고, worktree는 고치지 않았습니다.

- Python `test_touch`, `test_item`, `test_prop`, `test_material`, `test_tileset`, `test_wall`, `test_status`, `test_aseprite_io` 326개 통과. `test_touch.py`의 "retries aseprite io and preserves pixels"는 저장, 내보내기, 손수정 읽기 각각에 오류를 한 번과 두 번 넣어, 한 번이면 이어지고 두 번이면 도구 실패로 기록되고 작업 파일과 손수정이 그대로인지 봅니다.
- vitest `todo-review`, `maker-requests` 63개 통과, `npm run typecheck` 오류 0.
- Aseprite를 쓰는 다른 도구(`tools/animate/clip_pkg/*`, `tools/make/rig2d.py`, `split_pkg/flex_review.py`, `model_review.py`)에 다시 시도가 없는 것은 코드에서 확인했습니다. 그중 가4의 근거가 된 것은 애니메이션 쪽뿐입니다.
