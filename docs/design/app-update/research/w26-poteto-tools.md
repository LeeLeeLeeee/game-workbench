# w26 poteto 검수: tools/ (84b04db5)

목표는 game-workbench의 `tools/`를 poteto-mode 기준으로 검수해, 꼭 고칠 곳과 리팩터링할 곳과 지울 코드를 찾는 것이다. 이번에는 검수만 했고 저장소는 바꾸지 않았다. 검수한 저장소는 `/Users/iyeonghyeon/agent-lab/game-workbench-t8`(84b04db5)이다.

## 결론

꼭 고칠 것은 10개이고, 그중 사용자가 평소 작업에서 바로 겪는 것은 앞의 셋이다.

- 꼭 고칠 것 1: 앱의 "실행"에서 Claude Code가 벽 세트 마무리를 돌리지 못한다. `wall.py`가 허용 도구 목록에 없다.
- 꼭 고칠 것 2: 재질 마무리에서 사람이 Aseprite로 고친 작업 그림(`05-material/tiles.png`)이 두 경로로 사라진다.
- 꼭 고칠 것 3: 애니메이션을 `--restart`로 다시 만들다 실패하면, 사람이 고친 `draft.aseprite`가 다음 요청으로 이어지지 않는다.

나머지 일곱은 에이전트가 지침을 어기거나, 도구가 중간에 죽거나, 특정 순서로 명령을 부를 때 생긴다.

주 경로의 보호는 잘 돼 있다. 04 손질(`touch.py`)은 patches, aseprite, base.png, touch.json 순서로 원자적으로 쓰고, partrig의 `anim_*`는 SHA를 확인한 뒤 교체한다. 문제는 이런 보호를 공용 도우미 없이 도구마다 따로 만들었다는 점이다. 그래서 보호 수준이 고르지 않다. tools 전체에서 원자적 쓰기 도우미는 JSON용 `status.write_json_atomic` 하나뿐이고, 시험이 아닌 코드에서 PIL 이미지를 `.save(`로 직접 쓰는 곳이 98곳이다(측정). 재질 작업본, 애니메이션의 전체 다시 만들기, 앱이 보낸 결정을 처리하는 `status.apply_decisions`, `map.py`의 저장 순서가 그 틈이다.

가장 큰 구조 문제는 1000줄을 넘는 두 파일 `status.py`(1273줄)와 `pixel.py`(1220줄)에 있다. 두 파일 모두 상태 기계나 변환 흐름 한가운데에 종류별(item, prop, material, tileset, map) 분기를 쌓았다. `status.py`는 2026-10-01 이후 커밋 45개로 tools/에서 가장 자주 바뀌는 파일이다(측정, 2위 `map.py` 26개). `apply_decisions`는 사용자가 앱에서 누른 확정, 다시 요청, 좌표 수정을 처리하는 함수인데, 수정 종류 비교 14개와 파일 이동과 상태 저장을 한 함수에서 한다. 재질 보관 손실(꼭 고칠 것 2의 둘째 경로)과 중간에 멈춘 결정 처리(꼭 고칠 것 6)가 이 구조에서 나왔다.

권하는 순서는 이렇다. 먼저 S 크기인 꼭 고칠 것 1, 2, 4, 5를 고친다. 3, 6, 10은 M 크기라 공용 쓰기 도우미(R4)와 결정 처리 분리(R1)를 만들면서 함께 고치는 편이 덜 든다. 그다음 죽은 코드 D1(partrig colour 모듈 497줄)과 D2(쓰이지 않는 rig-build 사슬)를 지우고, R4를 만든 뒤 status.py를 나눈다(R1, R2).

## 범위와 근거

- 범위: `tools/`의 시험이 아닌 파이썬과 Lua 파일 116개, 26,331줄(`wc -l`로 측정). tools/gym은 헬퍼 중복만 봤다.
- 방법: 이 문서를 쓴 검수자(아래 "나")가 구역을 다섯으로 나눠 하위 에이전트 다섯에게 읽게 했다(아래 "하위 검수"). 구역은 make 상태 기계와 종류별 마무리, make 그림 처리와 부위 분리, make 맵·타일셋·벽·재질, animate, partrig다. 나는 도구 사이 중복, sys.path, 죽은 정의, 커밋 빈도를 직접 쟀다. 하위 검수의 주장 가운데 꼭 고칠 것 1–10과 D1–D5는 해당 코드 줄을 내가 다시 읽어 확인했다. 그 밖의 측정값은 하위 검수가 돌린 명령의 결과를 옮겼다.
- 표시: "측정"은 명령으로 센 값, "직접 확인"은 내가 코드 줄을 읽어 확인한 것, "재현"은 저장소 밖 사본에서 실제로 돌려 본 것, "추정"은 확인하지 못한 것이다.
- 재현 스크립트: `/private/tmp/claude-501/-Users-iyeonghyeon-agent-lab-game-workbench/15f63499-9e85-444b-b3cc-29d4897d6aee/scratchpad/w26-tools/` 아래 `t8-status/`, `t8-pixel/`, `animate/`, `partrig-proto/`, `maptiles/`, `deadfind.py`. 모두 저장소 밖 사본이나 고정 자료로 돌렸다.
- 기준 시험(84b04db5): `PYTHONDONTWRITEBYTECODE=1 python3 -B -m pytest -p no:cacheprovider -q -x <폴더>`로 돌렸다. 결과는 `tools/make/tests` 922 passed(237초), `tools/animate` 66 passed와 하위 사례 40개, `tools/partrig/tests` 126 passed다. Aseprite(`/opt/homebrew/bin/aseprite`)가 있는 환경이라 `test_clip.py` 같은 실제 Aseprite 시험도 포함된다. 돌린 뒤 `git status`는 0줄이었다.

## 꼭 고칠 것

모두 고치면 동작이 바뀐다. 순위는 사용자 영향, 일어날 가능성, 근거의 확실성 순이다.

### 1. 앱 실행의 Claude Code가 벽 세트 마무리(05-wall)를 돌리지 못함

- 위치: `tools/agent/run:24-29`(PYTHON_TOOLS), `app/src/main/agents/launch.ts:46`(MAKE_TOOLS), `app/tests/unit/agent-launch.test.ts:44`
- 문제: 앱이 띄운 Claude Code는 셸 명령을 `tools/agent/run`을 거쳐서만 실행한다. 앱은 `launch.ts`의 MAKE_TOOLS로 Claude Code에 허용할 명령을 정하고, `tools/agent/run`은 PYTHON_TOOLS에 있는 도구만 실행한다. `tools/make/steps/05-wall.md:3`은 `python3 tools/make/wall.py D`를 부르라고 하는데, 두 목록 모두에 `wall.py`가 없다(직접 확인). 하위 검수 둘이 따로 `tools/agent/run python3 tools/make/wall.py <폴더>`를 돌렸고, 둘 다 `허용된 도구가 아닙니다: python3 tools/make/wall.py`, exit 126을 받았다. RUNBOOK, steps, `requests.ts`에 나오는 도구를 목록과 대조하면 빠진 것은 wall.py 하나다. Codex 실행은 이 래퍼를 거치지 않아 영향이 없다.
- 제안: 두 목록과 시험의 목록에 wall을 넣는다. 다시 빠지지 않게 하는 방법은 R5다.
- 줄어드는 것: 없음. 3줄 추가(측정).
- 동작 위험: 낮음. 허용 도구가 하나 는다. 대상 폴더 검사는 그대로다.
- 기댈 시험: `agent-launch.test.ts`의 "spawns Claude Code headless with only the permissions…". `tools/agent/run`을 실행하는 파이썬 시험은 없다.
- 크기: S

### 2. 재질 작업 그림의 손수정이 두 경로로 사라짐

- 위치: `tools/make/material_tile.py:85-93`, `tools/make/status.py:460-463`
- 문제 (a): material_tile.py는 작업 PNG를 읽고(85) 매 실행 `Image.fromarray(row).save(working)`로 다시 쓴다(92). 임시 파일을 거치지 않고, 읽은 뒤 파일이 바뀌었는지도 보지 않는다(직접 확인). 그런데 `steps/05-material.md:12`는 "기존 작업 그림은 재생성하지 않습니다"라고 약속한다. 하위 검수의 `maptiles/probe_material.py`에서는 도구가 읽은 뒤 저장한 사용자 편집이 사라졌다(`mid-run user save survived: False`). 같은 일을 하는 `tileset.py:488-502`는 바이트 비교와 `open("xb")`로 작업본을 지킨다.
- 문제 (b): 앞 단계를 다시 요청해 보관할 때, 이름 충돌 처리가 `if step == "05-tileset" and p.parent != out and target.exists()`로 타일셋에만 걸려 있다(462, 직접 확인). 재질은 작업본과 루트 내보내기가 둘 다 `tiles.png`다. 그래서 보관본에는 루트 내보내기만 남고 작업본은 어디에도 없다(`t8-status/repro_material_archive.py`, `work copy anywhere: False`).
- 제안: (a) 작업 PNG는 없을 때만 만든다. 한 칸짜리 작업본을 변형 줄로 늘릴 때만 바이트를 비교한 뒤 임시 파일로 교체한다. 루트 `tiles.png`를 쓰기 직전에 작업본 바이트를 다시 비교한다. `tileset.run`의 `changed()`와 같은 방식이다. (b) `step == "05-tileset" and` 조건을 지운다.
- 줄어드는 것: 종류별 분기 1개(측정). (a)는 약 10줄 추가(추정).
- 동작 위험: 낮음. 재질의 보관 위치가 이름이 겹칠 때만 `outputs/`로 바뀐다. prop과 map은 겹치는 이름이 없다.
- 기댈 시험: `test_material_tile.py::test_local_fix_and_reason_redo_preserve_manual_pixels_and_earlier_steps`, `::test_working_tile_failures_offer_finish_redo_and_preserve_the_confirmed_picture`. 앞의 시험은 보관본이 있는지만 본다. 보관본 내용과 실행 중 작업본 변경을 보는 시험이 새로 필요하다.
- 크기: S

### 3. 애니메이션 전체 다시 만들기가 새 작업본을 검증하기 전에 기존 draft.aseprite를 치움

- 위치: `tools/animate/clip_pkg/frame_import.py:141-142`, `clip_pkg/rig_ops.py:209-219`, `clip_pkg/hold.py:170-179`
- 문제: 지정한 컷만 고치는 부분 수정이 아니면, `clip.py`의 import, rigbuild, hold는 작업본 전체를 새로 짓는다. 이때 기존 draft는 `fresh_draft`가 `draft-previous-N.aseprite`로 옮긴다. import는 이 이동(142)을 한 다음에야 원본 파일이 있는지 확인하고(149-150) 프레임을 뽑는다(직접 확인). rigbuild도 draft를 옮기거나 `draft.unlink`(219)한 뒤에 `build_preview`, 팔레트 검사, `rig_check`를 돈다. 하위 검수가 `import_frames(restart=True, raw="missing-raw.png")`를 돌리자 `생성 원본 파일이 없습니다`로 실패했고, 폴더에는 `draft-previous-1.aseprite`만 남았다. 앱의 다시 요청은 옛 폴더의 `draft.aseprite`만 이어받는다. 손질한 `parts-rig` 모양 파일도 draft가 있을 때만 넘긴다(`app/src/main/assets/animation.ts:1561-1570`, 하위 검수 확인). 그래서 이 명령이 실패한 채 실행이 끝나면, 다음 요청은 사람이 고친 작업본을 받지 못한다. 파일 자체는 옛 폴더에 남는다.
- 제안: 부분 수정 경로의 `apply_frames`는 이미 후보를 임시로 짓고 검사한 뒤 잠그고 교체한다. 같은 순서로 전체 경로용 `install_draft` 함수 하나를 둔다. 새 draft를 임시 폴더에 짓고, 검사를 모두 통과한 뒤 `.partrig-anim/lock` 안에서 기존 draft를 옮기고, 새 파일을 rename하고, `import.json`을 쓴다.
- 줄어드는 것: 세 갈래의 설치 꼬리 43줄(측정)이 함수 하나와 호출 세 줄이 된다. 약 25줄 감소(추정). `fresh_draft(folder, False, …)`를 오류를 내는 데만 쓰는 곳(`rig_ops.py:213`)도 사라진다.
- 동작 위험: 낮음. 실패해도 draft가 남는다. 사람이 저장한 뒤 검토하지 않은 작업본을 막는 `UnreviewedSave` 검사는 지금처럼 어떤 쓰기보다 먼저 해야 한다.
- 기댈 시험: `test_clip.py::test_import_never_overwrites_hand_edits`, `::test_rig_branch_builds_the_planned_motion_from_the_part_rig_and_keeps_touch_ups`, `::test_hold_moves_rows_of_the_registered_original_and_fills_only_the_seams`. "--restart가 실패해도 draft가 남는다"는 시험은 없어서 새로 필요하다.
- 크기: M

### 4. 단계 도구가 단계 상태를 보지 않아 확정한 결과를 덮을 수 있음

- 위치: `tools/make/status.py:1110-1117`(`start`), `tools/make/kinds/finalize.py:21`(`begin`), `tools/make/touch.py:549`(`run`)
- 문제: `start`는 단계가 어떤 상태든 running으로 바꾸고 outputs를 비운다(직접 확인). `t8-status/repro_start_done.py`에서 고른 디자인(done)의 기록이 `running []`이 됐고, `prepare`는 다시 01-design을 냈다. item, prop, material_tile, tileset, wall, poses는 `begin`을 거쳐 차례 확인 없이 `start`를 부른다. 그래서 확정 뒤 `item.py D`를 다시 돌리면 결과 PNG와 `.aseprite`가 보관 없이 덮인다(코드로 확인, Aseprite로 실행하지는 않음). touch.py의 옵션 없는 실행도 04 상태를 보지 않는다. 색 치환(278-279)과 반영(526)만 상태를 확인한다. 확정 뒤 실행하면 `base.aseprite`를 다시 만들고 `touch.json`을 새로 쓴다. 그러면 손수정 감지(`status.aseprite_edited`)가 비교 기준을 잃는다(코드로 추정). 둘 다 에이전트가 지침을 어길 때만 생기는 경로다.
- 제안: CLI 경계인 `start` 한 곳에서, 이미 확정된(done) 단계와 앞 단계가 아직 확정되지 않은 단계를 거절한다. 거절은 status.py의 `Stop` 예외로 하고, 판단 규칙은 다음 단계를 고르는 `next_step`과 같게 둔다. touch.py의 run도 같은 확인을 부른다.
- 줄어드는 것: 문서 규칙 하나가 코드 확인 한 곳이 된다. 약 5줄 추가(추정).
- 동작 위험: 있음. `status.start`를 부르는 시험 파일이 11개라, 일부 시험의 순서를 고쳐야 할 수 있다.
- 기댈 시험: `test_status.py::test_running_step_is_taken_as_interrupted`, `test_pipeline.py`. 형태 참고로 `test_touch.py::test_replace_and_undo_require_an_open_touch_stage`
- 크기: S

### 5. motion_check가 죽으면 rigplan과 rigbuild가 지난번 검사 결과를 돌려줌

- 위치: `tools/animate/clip_pkg/rig_ops.py:58-62`, `tools/animate/rigmotion.py:37-38`
- 문제: `subprocess.run` 뒤에 `out / "check.json"`이 있는지만 본다(직접 확인). 출력 폴더는 매번 같은 `plan-check/`나 `rig-check/`다. 하위 검수가 rock_golem 고정 자료로 계획을 한 번 검사한 뒤, 없는 부위 이름을 넣어 다시 돌렸다. motion_check는 `KeyError: 'no_such_part'`로 죽었는데 `check.json` md5는 그대로였고, `rig_check`는 두 번 모두 같은 결과를 돌려줬다. 지난번이 통과였다면 이번에도 통과로 나온다. 에이전트가 손으로 쓰는 계획에 부위 이름 오타가 들어가면 생기는 경로다.
- 제안: `subprocess.run` 전에 `report.unlink(missing_ok=True)`를 넣는다. rigmotion에는 `timeout`도 넣는다.
- 줄어드는 것: 없음. 2줄 추가.
- 동작 위험: 없음. 정상 경로의 결과는 같다.
- 기댈 시험: 없음. "예외로 죽은 검사는 지난 결과를 내지 않는다"는 시험이 필요하다. 주변 시험은 `test_clip.py::test_rig_branch_builds_the_planned_motion_from_the_part_rig_and_keeps_touch_ups`
- 크기: S

### 6. 결정 처리가 파일을 먼저 옮기고 상태는 끝에 한 번만 저장함

- 위치: `tools/make/status.py:697-908`(`apply_decisions`), `1033-1035`(`prepare_loaded`)
- 문제: `apply_decisions`는 앱이 `decisions.json`에 적은 결정을 차례로 처리한다. 결정마다 결과 파일을 `_attempt-n/`으로 옮기지만, `status.json`은 루프가 끝난 뒤 한 번 저장한다. 루프 중간에 `Stop` 예외가 나면 `prepare_loaded`는 저장하지 않고 사용자에게 전할 stop 문장만 돌려준다. `Stop`이 나는 곳은 보관 경로 충돌(431), 확정할 때 입력 파일 해시 검사(742-758), prop 빛 위치 검사(851), design_markup 오류다. `t8-status/repro_partial_archive.py`에서 `status.json`은 그대로였는데 `02-pixel/pixel.png`와 `03-clean/clean.png`는 이미 `_attempt-1`로 옮겨졌다. 두 번째 prepare도 같은 Stop에 걸렸다. 02 기록은 done인데 파일이 없는 상태가 된다.
- 제안: 계획과 실행을 나눈다. 처리하지 않은 결정 전부의 이동 목록과 관문 검사를 첫 이동 전에 끝내고, 결정 하나를 적용할 때마다 저장한다. map 분기는 이미 720줄에서 이렇게 한다. R1과 함께 한다.
- 줄어드는 것: 줄 수는 비슷하다. 다시 실행해도 같은 상태로 돌아오므로, 지금처럼 파일과 기록이 어긋난 상태를 따로 다룰 필요가 없어진다(추정).
- 동작 위험: 있음. `Stop`이 나도 앞선 결정은 처리된 것으로 저장된다.
- 기댈 시험: `test_status.py::test_redo_stops_before_overwriting_a_character_attempt`, `test_stages.py::test_invalid_fix_never_archives_results`, `test_prop.py::test_invalid_app_fixes_stop_before_archiving`, `test_tileset.py::test_invalid_fixes_do_not_archive_work`
- 크기: M

### 7. 이어서 하기로 남긴 04 손질을 앞 단계 다시 요청이 보관하지 않음

- 위치: `tools/make/status.py:477-485`(`has_pending_work`), `793-794`
- 문제: `has_pending_work`는 07-directions, 06-poses, 05-tileset만 안다(직접 확인). 하위 검수가 이어서 하기로 남은 04-touch(pending, 손수정 파일 있음)에서 02를 다시 요청했다(`t8-status/repro_resume_skip.py`). 04는 attempt 3, pending이 됐고 `base.aseprite`와 `patches.json`은 보관되지 않은 채 남았다. 옛 03에 맞춘 손수정이 새 시도의 시작 파일이 된다.
- 제안: "단계 폴더에 `_attempt-*`와 앱 참조 그림 말고 다른 파일이 있으면 할 일이 남았다"는 일반 규칙 하나로 바꾼다.
- 줄어드는 것: 단계별 분기 3개(측정).
- 동작 위험: 낮음. 04가 보관되는 경우가 는다.
- 기댈 시험: `test_status.py::test_redo_archives_results_and_reopens_later_steps`, `test_touch.py::test_retries_aseprite_io_and_preserves_pixels`
- 크기: S

### 8. touch.py의 외곽선 다듬기가 기록하지 않은 Aseprite 저장을 확인하지 않음

- 위치: `tools/make/touch.py:476-519`(`outline_propose`, `outline_accept`). 비교할 곳은 `276-283`(`replacement_inputs`)
- 문제: 색 치환은 `base.aseprite` 해시가 `touch.json`과 다르면 "Aseprite 손질이 남아 있습니다"로 멈춘다(직접 확인). 외곽선 경로에는 이 확인이 없다. 사람이 04 진행 중 Aseprite에 저장하고 에이전트가 `--outline-accept`를 먼저 하면, 받아들인 외곽선 패치가 다음 touch.py 실행에서 되돌아간다. 다음 실행이 Aseprite 그림과 "03 + 패치"를 비교해 만든 패치가 외곽선 수정을 덮기 때문이다. 하위 검수가 순수 함수로 재현했다(`t8-pixel/outline_vs_aseprite.py`, `outline fixes undone in the final base: 2 of 2`). touch.run 전체는 돌리지 않았다.
- 제안: 확인을 `require_recorded_aseprite(out)` 하나로 빼서 세 경로가 함께 부른다. 꼭 고칠 것 4의 상태 확인도 여기에 넣는다.
- 줄어드는 것: 한 곳에만 있던 확인이 공용이 된다. 약 3줄 추가(추정).
- 동작 위험: 있음. 지금은 받아들이는 실행을 거절하게 된다.
- 기댈 시험: `test_touch.py::test_outline_accept_appends_the_candidates_but_the_skipped_and_stops_on_a_changed_cell`
- 크기: S

### 9. gen.sh가 그림 생성 실패를 성공으로 보고함

- 위치: `tools/make/gen.sh:146-158`
- 문제: 마지막 줄 `[[ -f $name.png ]]`이 종료 코드를 정하고, codex의 종료 코드(`code`)는 출력에만 쓴다(직접 확인). 옛 PNG를 지우는 줄도 없다. 그래서 같은 이름의 옛 PNG가 있으면 codex가 실패해도 exit 0이다. 하위 검수가 실패하는 가짜 codex로 돌린 출력은 `design-v1 exit=1 seconds=1 png=yes`, 종료 코드 0이었다. `design-v1.json`은 새 프롬프트로 다시 써지고, `"raw"`는 옛 그림을 가리킨다. `steps/06-poses.md:12`와 `07-directions.md:9`의 예시가 `-v1`을 고정 이름으로 써서 같은 이름을 다시 쓰기 쉽다.
- 제안: codex 종료 코드가 0이 아니면 그 코드로 끝낸다. 또는 `$out/$name.png`가 이미 있으면 거절한다.
- 줄어드는 것: 없음.
- 동작 위험: 낮음.
- 기댈 시험: `tools/make/tests/test_gen_refs.py`. 가짜 codex로 돌리는 `run_gen`이 있다.
- 크기: S

### 10. 손으로 고치는 파일과 다른 단계가 읽는 결과를 제자리에 직접 씀

- 위치: `tools/make/map.py:515-521, 658-659`, `tools/make/split_pkg/segment.py:285`, `split_pkg/hidden_fill.py:286, 416`, `split_pkg/cli.py:26`, `tools/animate/rig_partrig.py:174-179`, `tools/animate/outline_rules.py:109-112`, `clip_pkg/review.py:527-531`, `tools/make/poses.py:200`
- 문제: 아래 곳들은 임시 파일을 거치지 않고 결과를 제자리에 바로 쓴다. 쓰는 도중에 죽으면 반쯤 쓴 파일이 남는다. 가장 분명한 것은 map.py다. map.py는 `map.json`과, 마지막으로 쓴 결과의 해시를 담은 `.map-output.json`을 따로 쓴다(직접 확인). 둘 사이에 죽으면 다음 실행이 자기가 쓴 map.json을 사용자 편집으로 본다. `maptiles/probe_map.py` 재현에서 다음 실행은 exit 1과 "마지막으로 저장한 결과와 map.json이 달라 덮지 않았습니다"를 냈고, 사용자가 파일을 손으로 옮겨야 풀린다. 그림 두 장은 잠금 밖에서 직접 저장한다(658-659). 부위 파일(`06-parts/parts/<부위>.json`, `05-joints/fit.json`)과 `parts-rig`의 모양 파일은 에이전트가 손으로 칠하는 파일인데 `write_text`로 제자리에 쓴다. 쓰다 잘린 JSON이 남으면 `rig2d.load`가 매번 죽는다. 되살리는 길인 `--recut`은 손으로 칠한 줄을 버린다(`steps/06-parts.md`). review의 첫 `sheet.png`와 poses의 시트도 직접 쓴다. 중간에 죽는 상황은 map.py만 재현했고 나머지는 코드로 확인했다.
- 제안: 아래 리팩터링 R4에서 만드는 공용 도우미 `replace_bytes`와 `write_png_atomic`을 쓴다. map.py는 `.map-output.json`에 이전 sha와 새 sha를 먼저 적고, map.json, PNG, placement 순서로 교체한다. 다시 실행할 때는 map.json이 두 sha 중 하나와 같으면 자기 결과로 본다. 부위 JSON은 지금과 같은 바이트(indent=1)로 쓴다. `flex_review.parts_sha`가 이 바이트를 해시해 `look.json`과 비교하기 때문이다.
- 줄어드는 것: 직접 쓰기 약 12곳이 도우미 호출이 된다(grep 측정). split의 복사한 포맷터 7줄(`segment.py:279-285`는 `hidden_fill.part_text`와 출력이 같다)도 지운다.
- 동작 위험: 낮음. 바이트는 같다. map.py는 `.map-output.json` 형식이 바뀌지만, 이 파일을 읽는 곳은 map.py뿐이다.
- 기댈 시험: `test_map.py::test_map_preserves_an_output_edited_during_drawing`, `::test_retry_after_first_draw_conflict_does_not_import_the_edited_result`, `test_hidden_fill.py`(7개), `test_rigmotion.py::RigMotionTests::test_a_plan_change_keeps_touched_variants_and_redraws_only_new_angles`, `test_clip.py::test_review_uses_exported_timing_and_hashes_and_refuses_identical_frames`
- 크기: M

### 순위 밖

확인했지만 영향이 작거나 드문 것이다.

- `tools/partrig/partrig/bridge.py:23-45`는 검사 패키지의 import 오류를 "아직 없음"으로 삼킨다(38줄 `except Exception`, 직접 확인). 그래서 `preview_data`와 `rig_build`가 경고 없이 `fail 0`으로 통과한다(사본에서 `colour/__init__.py`를 깨뜨려 재현). 아래 리팩터링 R8로 함께 고친다.
- `partrig/data.py:66-79, 223, 316-325`: 손으로 고친 모양 파일과 모션 파일의 잘못된 값이 partrig의 인자 오류(`E_ARGS`) 대신 TypeError traceback으로 터지고, 이 traceback이 `clip.py rigplan`과 `rigbuild`까지 올라온다(재현). 데이터 폴더를 읽는 곳에서 스키마로 검사하면 된다.
- `tools/animate/rigmotion.py:80-82`는 `.aseprite`를 지운 뒤 `rig_build`를 부른다. 짓기가 실패하면 옛 파일은 이미 없다(재현). 사람이 손으로 부르는 명령이다.
- `partrig/anim.py:257-269`는 draft를 교체한 뒤에 내보내기를 한다. 그래서 내보내기가 실패하면 결과는 ok:false인데 draft는 이미 바뀌었고 log 줄은 없다(가짜 함수로 재현). 사람 손수정은 SHA 검사가 지킨다.
- `partrig/plan.py:869, 917-920`의 프레임 수 확인은 `len(dump["frames"])`끼리 비교해서 늘 통과한다(직접 확인).
- `tools/animate/rig_partrig.py:91-92`는 색이 35개를 넘으면 `SystemExit`를 던진다. `clip_pkg/cli.py:152`는 이 예외를 잡지 않아서 에이전트가 `{"ok": false}`를 받지 못하고, 작업 폴더의 `status.json`은 작업 중(working) 상태에 머문다(직접 확인).
- `touch.py:137-146`은 반투명 칸을 말없이 불투명 패치로 받는다. 같은 입력을 `reflect.py:25`는 거절한다.
- `tileset.py:418, 435`의 실패 경로는 `checks.json`을 새로 쓰지 않아 지난 실행의 값이 남는다. 이 파일을 읽는 곳은 없다.

## 리팩터링

동작을 유지하는 것이 기본이다. 동작이 바뀌는 부분은 항목 안에 따로 적었다.

### R1. status.py의 결정 처리를 계획 함수와 fix 표로

- 위치: `tools/make/status.py:496-586`(`fix_edits`), `697-908`(`apply_decisions`), `818-857`(prop 빛)
- 문제: fix는 사용자가 확인 대기 단계에서 앱으로 보내는 좌표나 칸 수정 결정이다(관절, 부위 칸, 잡는 점, 무기 자세, prop, 재질, 타일셋, 맵). 처리할 때마다 수정 종류별로 입력을 검사하고, 다음 시도로 넘길 파일(carry)을 정한다. `apply_decisions`는 214줄, `fix_edits`는 96줄이다(측정). `apply_decisions` 안에 fix 종류 비교가 14개(`==` 10, `in` 2, `!=` 2), `fix_edits` 안에 `fix ==`가 8개 있다(내가 측정). 상태 기계 한가운데에 prop 빛 처리 40줄이 있다. 보관 이름 충돌 같은 일반 규칙이 타일셋 특례로 들어가서 꼭 고칠 것 2(b)가 생겼다.
- 제안: `FIXES = {fix 이름: (validate, carry)}` 표를 둔다. 결정과 상태와 표를 받아 새 상태와 파일 작업 목록을 내는 순수 계획 함수를 만들고, 대상을 모두 검사한 뒤 옮기고 결정마다 저장하는 작은 실행기를 둔다. prop 빛 처리는 `prop_geometry`로 옮긴다.
- 줄어드는 것: 분기 22개가 표 조회 하나로(측정). 약 50줄 감소(추정). 계획 함수는 파일 없이 시험할 수 있다.
- 동작 위험: 표로 옮기기만 하면 없다. 결정마다 저장하는 부분은 꼭 고칠 것 6의 동작 변경이다.
- 기댈 시험: `test_stages.py::test_cell_fix_appends_edits_and_recut_keeps_them`, `::test_fix_updates_linked_fit_coordinates`, `test_item.py::test_grip_fix_archives_final_outputs_and_preserves_prior_steps`, `test_poses.py::test_pose_export_and_local_grip_fix`, `test_tileset.py::test_local_tile_fix_keeps_both_working_images_and_does_not_touch_the_confirmed_sample`, `test_prop.py::test_partial_app_fixes_own_only_sent_fields_and_survive_reason_redo`, `test_map.py`
- 크기: L

### R2. status.py(1273줄) 나누기

- 위치: `tools/make/status.py` 전체
- 문제: 1000줄을 넘고 tools/에서 가장 자주 바뀐다(커밋 45개, 측정). 상태 기계에 요청 검사(90-239), 결정 처리(386-908), 무기 각도와 방향 함수가 섞여 있다. 다른 모듈 19개가 status를 import하는데, 대부분은 `write_json_atomic`(61회)과 `sha256`(25회)을 쓰려는 것이다(하위 검수 측정). status를 import하기만 해도 prop_geometry, material_geometry, tileset_geometry, map_height, design_markup, human_check와 workflowRules.json이 따라온다(30-51).
- 제안: `tools/_common/files.py`(write_json_atomic, copy_atomic, sha256, now_iso), `request_check.py`(약 150줄), `decisions.py`(R1의 결과)로 나눈다. 무기 각도와 방향 함수는 쓰는 모듈로 옮긴다. status.py에는 load, save, start, finish, next_step, prepare, CLI만 남긴다. 재수출 없이 호출자를 옮기고 같은 작업에서 옛 이름을 지운다.
- 줄어드는 것: status.py 1273줄에서 약 450줄로(옮길 줄 범위는 측정, 결과는 추정). import 의존 6개가 status 밖으로 나간다.
- 동작 위험: 낮음. 옮기기만 한다.
- 기댈 시험: `tools/make/tests` 전체(922개, 기준선 통과)
- 크기: M

### R3. pixel.py(1220줄)를 종류 모듈과 종류 표로

- 위치: `tools/make/pixel.py`의 convert(836-952), run(1004-1119), preview(1122-1197), 격자 복원(86-223)
- 문제: 종류에만 쓰는 코드가 tileset 226줄, map 64줄, material 44줄, prop 43줄이다(측정). convert 안에서 material, tileset, character 플래그로 가르는 줄이 19곳이고, run과 preview에는 `spec.get("kind")`가 10번 나온다(측정). 배치만 `KIND_PIXELS` 표로 나뉘어 있다. 벽은 이미 `kinds/wall.py`의 `normalize`로 빠져 있어서, 목표 모양을 보여 준다.
- 제안: 종류별 코드를 `kinds/<종류>.py`로 옮긴다. `KIND_PIXELS`를 종류 기록으로 넓혀 격자 찾기, 외곽선 규칙, 알파 검사, 격자 통과 규칙, 실패 원인을 담는다. 격자 복원은 `grid.py`로 빼서 pixel, directions, kinds/wall, clip_pkg/frame_import가 함께 쓴다.
- 줄어드는 것: pixel.py 1220줄에서 약 705줄로(이동할 줄 수는 측정, 결과는 추정). 분기 19곳이 표 하나로.
- 동작 위험: 옮기기는 낮다. 표로 바꿀 때는 검사 순서와 메시지를 그대로 둬야 한다.
- 기댈 시험: `test_pixel.py`(30개), `test_tileset.py::test_pixel_recovers_full_grid_and_clean_keeps_grain_without_figure_detection`, `test_map.py::test_pixel_accepts_a_manual_quarter_box`, `test_material.py`, `test_prop.py`, `test_wall.py`
- 크기: L

### R4. 도구 사이의 공용 쓰기, 해시, 잠금 도우미를 tools/_common 하나로

- 위치:
  - 파일 sha256: `make/status.py:131`, `partrig/partrig/store.py:30`, `partrig/checks/common.py:21`, `animate/clip_pkg/request.py:18`, `make/design_sheet.py:12`
  - 원자적 JSON 쓰기: `status.py:242`, `store.py:58`, `request.py:22`, `gym/gym.py:39`, `_common/animation_scope.py:26-31`
  - 에셋 폴더 flock: `tileset_edit.py:24-32`, `tileset.py:543-558`, `wall.py:69-77`, `pixel.py:1209-1215`
  - `.partrig-anim/lock`: `clip_pkg/scope.py:143-144`, `clip_pkg/restore.py:28-33`, `partrig/partrig/anim.py:82-90`
- 문제: 같은 일을 하는 구현이 각각 5벌, 5벌, 4벌, 3벌이다(측정). PNG를 원자적으로 쓰는 도우미는 없고, 시험이 아닌 코드에서 PIL 이미지의 `.save(` 호출이 98곳이다(측정). 공용 도우미가 부족해서 도구마다 보호 장치를 새로 만들었고, 그래서 꼭 고칠 것 2와 10이 생겼다.
- 제안: `_common/files.py`에 `sha256_file`, `replace_bytes`(같은 폴더 임시 파일 + `os.replace`), `write_png_atomic`, `lock_dir`를 둔다. `_common/animation_scope.py`에는 `anim_lock`을 둔다. JSON 바이트 형식(들여쓰기, 끝 줄바꿈)과 시각 형식은 파일마다 계약이라 각 모듈에 남긴다. status의 JSON은 앱의 writeJsonAtomic과 같은 바이트여야 한다.
- 줄어드는 것: 해시 5벌, 원자적 쓰기 본문 5벌, 폴더 잠금 4벌, anim 잠금 3벌이 각각 1벌이 된다(측정).
- 동작 위험: 형식을 합치지 않으면 없다. 형식까지 합치면 동작이 바뀐다.
- 기댈 시험: `test_status.py::test_round_trip_keeps_app_files_and_writes_like_the_app`, `test_registration.py::test_concurrent_status_writers_replace_independent_files`, `::test_failed_replace_keeps_status_and_removes_temporary_file`, `partrig/tests/test_core_review.py::TamperedCandidate::test_accept_and_next_edit_refuse_a_changed_candidate`
- 크기: M

### R5. 허용 도구 목록을 한 곳에

- 위치: `tools/agent/run:24-30`, `app/src/main/agents/launch.ts:46`, `app/tests/unit/agent-launch.test.ts:44`
- 문제: 같은 목록이 세 곳에 따로 있고, 셋 다 wall.py를 빠뜨렸다. 꼭 고칠 것 1의 원인이다.
- 제안: `app/src/shared/rules/`에 JSON 하나를 두고 셋이 읽는다. 파이썬 도구는 이미 이 폴더의 `workflowRules.json`을 읽는다. RUNBOOK, steps, `requests.ts`에 나오는 `python3 tools/...py`가 모두 목록에 있는지 보는 시험을 하나 둔다.
- 줄어드는 것: 목록 사본 2개(측정).
- 동작 위험: 낮음.
- 기댈 시험: `agent-launch.test.ts`
- 크기: S

### R6. touch.py와 pixel.py에서 여러 모듈이 빌려 쓰는 함수를 떼기

- 위치: `tools/make/touch.py:63-146`(패치 형식), `376-519`(외곽선 다듬기 144줄), `tools/make/pixel.py:53-56`(다시 내보내기). 쓰는 곳은 `poses.py:20-21`, `directions.py:20-21`, `kinds/finalize.py:12`, `reflect.py:4`, `design_markup.py:85`, `item.py:18`, `tileset_edit.py:21`. 보호 색 계산은 `clean.py:241-243, 283`과 `touch.py:395-403`
- 문제: 운영 모듈 19개가 pixel을 import하지만, 대부분 `load_rgba`, `darkest`, `outline_gaps`만 쓴다(측정). `pixel.py:53`은 자기가 쓰지 않는 `N8`을 clean과 touch에 넘기려고 가져온다. 그래서 `N8`은 `_common.image_ops`, `pixel_components`, `pixel`을 거쳐 clean과 touch에 닿는다. poses와 directions는 외곽선 다듬기와 패치 함수를 쓰려고 touch 전체를 import하고, 그 바람에 item_preview, prop_preview, aseprite_io까지 따라온다. 보호 색 계산은 clean과 touch에 두 벌이고, mustKeep을 읽는 방식도 다르다. clean은 `spec["criteria"].get("mustKeep", [])`, touch는 `spec["criteria"]["mustKeep"]`다.
- 제안: `patches.py`(colour, replacement_mask, patch_count, apply_patches, edits, reflect.py의 두 함수)와 `outline_tidy.py`(외곽선 다듬기, 공용 protected_colours)를 만든다. 픽셀 기본 함수는 `pixel_components`로 모으고, 각 모듈은 N4, N8, oklab, rgbs를 원래 모듈에서 바로 import한다.
- 줄어드는 것: touch.py 736줄에서 약 520줄로(추정), reflect.py 파일 하나, 재수출 3단계가 0단계로, 보호 색 계산 2곳이 1곳으로.
- 동작 위험: 없음에서 낮음.
- 기댈 시험: `test_touch.py`, `test_poses.py`, `test_directions.py`, `test_touch_markup.py`, `test_clean.py`, `test_pixel.py`
- 크기: M

### R7. clip.py와 split.py의 다시 내보내기 층 지우기

- 위치: `tools/animate/clip.py:2-11`, `tools/make/split.py:65-72`
- 문제: clip.py는 clip_pkg의 이름 29개를, split.py는 split_pkg의 이름 32개를 다시 내보낸다(측정). clip의 이름을 쓰는 운영 파이썬 코드는 없다(내가 grep). 시험 4개 파일이 `clip.<이름>`을 253번 쓴다(하위 검수 측정). split의 이름을 쓰는 운영 코드는 `bench_parts.py` 하나이고, 쓰는 이름은 5개다. 앱과 RUNBOOK은 두 파일을 명령줄로만 부른다. `clip.subprocess`와 `split.subprocess`는 시험이 바꿔 끼우려고 남겨 둔 import다.
- 제안: 두 파일에는 docstring과 `from …cli import main`만 남긴다. 시험과 bench_parts는 패키지 모듈에서 바로 import한다. 옛 이름은 같은 작업에서 지운다.
- 줄어드는 것: 다시 내보내는 이름 61개와 import 15줄(측정). 시험 참조 약 300곳을 기계적으로 바꾼다.
- 동작 위험: 없음. 시험의 import만 바뀐다. 다만 모듈 속성을 바꿔 끼우는 시험은 구현에 묶여 있어서, 옮길 때 무엇을 확인하는지 다시 봐야 한다.
- 기댈 시험: `test_clip.py`, `test_stages.py`, `test_hidden_fill.py`, `test_part_cut_2026_11_22.py`, `test_bench_parts.py`
- 크기: M. 기계적인 작업이다.

### R8. partrig에서 "검사 패키지가 없을 수 있다"는 전제를 지우고 도구 표를 하나로

- 위치: `tools/partrig/partrig/bridge.py:1-116`, `tools.py:16, 337-344, 778-787, 796-847`, `schema.py:206-210`, `plan.py:829-835`, `anim.py:362-367`, `rig_build.py:12, 50-61, 101-109`
- 문제: `bridge._find`는 두 사람이 나눠 만들던 시절의 후보 목록으로 검사 함수를 찾고, import 오류를 "아직 없음"으로 삼킨다(직접 확인). 지금은 첫 후보가 늘 잡힌다. bridge는 inspect로 인자를 거르는데, 두 검사 함수 모두 `rig_path`를 받지 않아 이 인자는 14곳에서 늘 버려진다(측정). rig_build.py는 이 구조 때문에 `finding`, `sort_findings`, `hex6`, `ZERO_BUDGET`을 한 벌 더 갖고 있다. 도구 하나를 더하려면 표 9개 중 둘 이상과 `_call`의 이름 분기 7개를 함께 고쳐야 한다(측정).
- 제안: `checks.run`과 `colour.color_check.run`을 바로 import한다. 두 결과의 findings를 합쳐 `checks.common.report`를 한 번 부른다. tools.py에는 `Tool(run, char 종류, log 여부)` 등록부 하나를 `schema.TOOLS` 이름으로 둔다.
- 줄어드는 것: bridge.py 116줄에서 약 35줄로(추정). 개념 4개(`_find`, inspect 거르기, unavailable 표시, `PARTRIG_CHECKS` 스위치), 죽은 인자 1개, 복사한 헬퍼 약 22줄(측정). 표 9개가 1개로.
- 동작 위험: 있음. 오류 코드 `E_CHECKS_UNAVAILABLE`과 경고 `W_CHECKS_UNAVAILABLE`이 없어지고, 깨진 패키지는 오류를 낸다. 순위 밖 첫 항목도 이것으로 고쳐진다. 정상 상태의 결과는 같다.
- 기댈 시험: `test_core_edits.py::RealChecks::test_bridge_reports`, `test_core_flow.py::Chain::test_accept`(68줄의 `E_CHECKS_UNAVAILABLE` 단언을 바꿔야 함), `test_core_sandbox.py::Sandbox::test_tool_set_is_the_spec_set`, `test_core_mcp.py::Server::test_protocol`
- 크기: M

### R9. clip_pkg의 명령 목록과 작업본 갈래 추측을 표와 필드로

- 위치: `tools/animate/clip_pkg/cli.py:25, 31-87, 99-140, 161`. 갈래 추측은 `review.py:472-476`, `request.py:402-408`, `scope.py:163-164`, `rig_ops.py:210-213`
- 문제: 새 명령을 넣으려면 cli.py의 세 목록을 함께 고쳐야 한다. if 14개, if/elif 20줄, 실패로 기록하지 않는 명령 12개의 튜플이다(측정). Aseprite 실패 기록도 명령마다 다르다. import는 `retry_aseprite`를 거쳐 failed로 남고, 전체 hold와 rigbuild는 `build_animation`을 바로 불러 working으로 남는다. 작업본을 어느 갈래(hold, rig, draw)가 만들었는지는 `import.json`에 "rig"나 "hold" 키가 있는지로 다섯 곳이 따로 추측한다. 앱의 `animation.ts:1226`도 그중 하나다.
- 제안: `COMMANDS = {이름: Command(add_args, run, marks_failed)}` 표를 둔다. `import.json`을 쓰는 쪽이 `branch`를 명시하고, 옛 기록을 위한 추측은 `kind_of(record)` 한 곳에서만 한다.
- 줄어드는 것: 명령 이름 목록 3개가 1개로, 약 40줄(추정). 갈래 추측 4곳이 1곳으로(파이썬, 측정).
- 동작 위험: 표에 지금 집합을 그대로 적으면 없다. Aseprite 재시도까지 맞추면 동작이 바뀐다.
- 기댈 시험: `test_clip.py::test_failed_frames_look_records_tool_failure`, `::test_start_follows_the_preserved_branch_for_partial_requests`, `::test_partial_hold_applies_only_actual_changes_and_keeps_hand_edits`
- 크기: M

### R10. sys.path 고치기 26곳을 입구 한 곳으로

- 위치: 시험이 아닌 파일 19개에서 26번(`grep -E 'sys\.path\.(insert|append)'`로 측정). 예를 들면 `animate/clip_pkg/__init__.py:7-9`, `animate/motion_check.py:82-90`, `animate/outline_rules.py:27-28`, `make/pixel.py`, `make/quality.py`, `partrig/partrig/aseprite.py:22`, `partrig/partrig/bridge.py:27, 113`
- 문제: 파일마다 insert와 append 순서가 다르다. outline_rules는 clip_pkg가 뒤에 붙인 `tools/partrig`를 맨 앞으로 다시 넣는다. `partrig/anim.py`의 `from _common.animation_scope import …`는 바로 앞 `from . import aseprite`가 sys.path에 tools/를 넣어 준 덕에 동작한다. 하위 검수가 `_common`을 먼저 import해 보니 `No module named '_common'`이 났다. import 순서를 정렬하는 도구를 한 번 돌리면 MCP 서버가 시작하지 못한다.
- 제안: tools/를 패키지 뿌리로 두고, 입구(각 CLI와 partrig 서버)에서 한 번만 경로를 정한다. 앱이 partrig를 띄울 때 넘기는 PYTHONPATH(`animation.ts:782`)도 후보다.
- 줄어드는 것: 26곳이 입구 수만큼으로. 5곳 안팎(추정).
- 동작 위험: 낮음.
- 기댈 시험: 세 시험 묶음 전체(기준선 통과), `test_core_mcp.py::Server::test_old_protocol_and_spec_entry`
- 크기: S에서 M

### 순위 밖 후보

모두 하위 검수가 근거를 댄 것이다.

- `clean.py:95-117, 128-150`에 손으로 쓴 BFS 두 개를 `pixel_components.colour_pieces(img, N8)`로 바꾼다. 무작위 그림 400장에서 결과와 순서가 같았다(`t8-pixel/clean_pieces.py`, 측정). S.
- `map_geometry.py:318-326, 343-348`와 `tileset_geometry.py:115-124, 136-145`의 canvas와 position을 `grid_canvas`, `grid_position` 하나로 합친다. 설정 174개에서 불일치가 0이었다(측정). S.
- map.py의 에셋 읽기 181줄을 `map_resources.py`로 옮긴다. map과 map_terrain의 순환 import 3곳과 `resources()`의 모드 플래그 2개가 없어진다. M.
- `map.run` 252줄, 클로저 6개, `nonlocal` 1개를 모듈 함수로 정리한다. M.
- 벽 세 층(`wall.py`, `kinds/wall.py`, `wall_geometry.py`)을 둘로 줄인다. 견본 방 그리기 흐름이 `wall.py:40-49`와 `touch.py:241-243`에 복사돼 있다. M.
- `poses.py`와 `directions.py`에 복사된 패치 그림 흐름(각 136줄과 166줄, 측정)을 공용 모듈로 뺀다. M.
- `_common/aseprite_runner.py`의 전략 클래스와, 서로 규칙이 다른 실행 파일 찾기 세 벌을 `submit_job`과 `find_binary` 하나로 줄인다. M.
- Aseprite 작업 입력을 파이썬 `fill`, 파이썬 in.json, TS `runAsepriteJob`이 세 번 만든다. `build.lua`와 `parts.lua`는 1-14줄이 같다. L.
- 4방향 침식 인라인 11곳(측정)과 깊이 함수 두 벌을 `image_ops.erode`, `depth4`로 모은다. S.
- partrig의 `plan.py`(921줄)와 `tools.py`(847줄)를 view, verify, candidates, create로 나눈다. data.py는 색 조회만 쓰려고 가짜 View를 만든다. D10을 먼저 정하고 한다. L.
- `motion_check.built_reference`(50줄)가 `outline_rules.Rig`와 같은 조립을 다시 한다. 같은 결과인지는 증명하지 않았다. M.
- `clip_pkg/request.py:133-334`(202줄)가 앱의 `registrationState.ts`를 손으로 따라 쓴다("Keep … in sync" 주석). 앱이 검증한 값을 request.json에 고정하면 지울 수 있다. 동작 변경, L.

## 죽은 코드

### D1. partrig colour의 Aseprite 쪽 모듈 (시험만 씀)

- 위치: `tools/partrig/colour/aseprite_run.py`, `palette_reorder.py`, `ramp_remap.py`, `same_pixels.py`, `colour/lua/remap.lua`, `colour/lua/palette_reorder.lua`, `colour/__init__.py:12-19`
- 문제: 합계 497줄이다(측정). MCP 도구 palette_reorder와 palette_remap은 `plan.py:737-826`과 `lua/apply_ops.lua`로 돈다. `reorder`, `remap`, `remap_plan`, `same_pixels`를 부르는 곳은 `colour/__init__`의 재수출, `tests/test_colour_aseprite.py`, `checks/testkit/fixture.py`뿐이다(직접 grep). 이 모듈 때문에 Aseprite 실행기가 한 벌 더 있다. 또 pixel.py와 quality.py가 `colour.colormath`를 import할 때마다 이 모듈들까지 불러온다.
- 주의: `same_pixels`는 숨은 레이어까지 비교한다. MCP palette_reorder의 확인은 보이는 합성 프레임만 본다. 숨은 레이어까지 보장해야 하면 그 비교를 `tools._scope`로 옮긴 뒤 지운다.
- 줄어드는 것: 497줄, 시험 5개, Aseprite 실행기 1벌(측정).
- 동작 위험: 낮음. 운영 호출이 없다.
- 기댈 시험: `test_core_edits.py::Colours::test_palette_reorder_restores_order_without_pixel_change`, `::test_palette_remap`
- 크기: M

### D2. rig2d.py build와, 이것만 쓰는 rig-build 사슬

- 위치: `tools/make/rig2d.py:399-427, 435-436`, `tools/make/aseprite_io.py:250-272`(`build_rig`), `tools/make/build.lua`(40줄), `app/src/main/maker/asepriteBridge.ts:18, 50, 73-90, 233`
- 문제: `rig2d.py build`를 부르는 곳이 tools, app/src, RUNBOOK, steps, 시험 어디에도 없다(직접 grep). `build_rig`의 운영 호출자는 `rig2d.build` 하나이고, 나머지는 시험 준비 코드다(`test_clip.py:445`, `test_aseprite_io.py:117-131`). `build.lua`는 `build_rig`만 쓴다(`aseprite_io.py:271`, 직접 확인). `rig2d.build`는 결과를 `<game>/art/make/assets/characters/`에 쓰는데, 이 경로는 지금 구조의 등록 폴더가 아니다. 옛 part-lab 구조 때의 코드로 보인다(추정).
- 줄어드는 것: 파이썬 54줄과 Lua 40줄(측정). TS 약 40줄(추정).
- 동작 위험: 파이썬 쪽은 없다. TS 분기를 다른 코드가 부르는지는 확인하지 않았다.
- 기댈 시험: `test_aseprite_io.py`의 `build_rig` 시험. 함께 정리한다.
- 크기: 파이썬만이면 S, 사슬 전체면 M

### D3. 부르는 곳이 없는 함수와 상수

- 위치: `tools/make/pixel.py:180` `best_of`, `tools/partrig/partrig/rig_build.py:391` `tile_bytes`, `tools/partrig/partrig/tools.py:16` `ALL_TOOLS`, `tools/partrig/checks/rig_render.py:159` `render_index`(`checks/__init__.py`의 재수출만 있음)
- 문제: 저장소 전체를 grep하면 정의 줄이나 재수출 줄만 나온다(직접 측정). `best_of`와 `tile_bytes`는 저장소 전체 단어 일치 스크립트(`deadfind.py`)로도 확인했다.
- 줄어드는 것: 약 12줄(측정).
- 동작 위험: 없음.
- 기댈 시험: 필요 없음.
- 크기: S

### D4. outline_rules.restore_rest의 `protected`는 늘 빈 집합

- 위치: `tools/animate/outline_rules.py:468, 522`. 값이 흘러가는 곳은 `clip_pkg/rig_ops.py:374, 400`과 `outline_rules.py:418, 425`(tidy의 `protect`)
- 문제: `fixed, protected = defaultdict(set), set()`(468) 뒤로 이 집합을 채우는 줄이 없다(직접 확인). 하위 검수의 `git log -S` 결과로는 처음 들어온 커밋부터 비어 있었다.
- 제안: 반환 키, tidy의 `protect` 인자, 호출부 두 곳의 합집합을 지운다. 다만 복원한 접촉 칸을 tidy에서 지키려던 의도였다면 이것은 숨은 버그다. 지우기 전에 의도를 확인한다.
- 줄어드는 것: 4곳(측정).
- 동작 위험: 없음. 늘 빈 값이었다.
- 기댈 시험: `test_outline_rules.py::test_tidy_creates_no_new_colour_contacts`, `::test_rig_outline_restores_a_lost_boundary_but_not_the_rear_extra_line`
- 크기: S

### D5. motion_check가 매번 쓰는 play.gif

- 위치: `tools/animate/motion_check.py:864-871, 943`
- 문제: app, tools, docs, 시험에서 motion_check 밖의 참조가 없다(직접 grep). 프로젝트 방침도 GIF가 아니라 PNG다.
- 줄어드는 것: 9줄(측정).
- 동작 위험: 없음.
- 크기: S

### D6. HeightGrid의 walk, edge, can_move, closed_edges

- 위치: `tools/make/map_height.py:115-118, 127-169`
- 문제: 48줄이다(측정). 운영 코드(`map.py:633-642`)는 level, at, step, stairs만 쓴다. 네 메서드는 `test_map_height.py::test_room_walk_edges_and_height`만 부른다. 같은 고정물(`app/tests/fixtures/height-room/expected.json`)을 TS와 Godot 시험이 이미 확인한다.
- 줄어드는 것: 48줄.
- 동작 위험: 없음.
- 크기: S

### D7. make의 시험 전용 이름과 넘기기만 하는 인자

- `status.py:53` `STEP_IDS`: 시험만 쓴다.
- `model_review.py:8`의 `validate_review_answer` import: 모듈 안에서 쓰지 않고 시험만 이 이름으로 가져간다.
- `human_check.py:23, 26`의 `stage=None` 기본값과 폴더 이름으로 단계를 추측하는 분기: 호출 두 곳(`status.py:1131`, `clip_pkg/review.py:368`) 모두 stage를 넘긴다.
- `_common/vlm_review.py:13` `ask_review`의 `run_command` 인자: 운영 호출 네 곳 모두 같은 `model_review.run_review_command`를 넘긴다.
- `status.py` `fix_edits`의 반환값: `return edits` 8곳의 값을 `status.py:711`이 버린다.
- `map_geometry.py:732-735` `render`: 시험만 쓴다.
- `kinds/wall.py:337, 351-355` `render_room`의 `floor` 인자: 넘기는 곳이 없어 `if floor is None`이 늘 참이다.
- `map_terrain.py:259-262` `migrate` 앞 가드 둘: 유일한 호출이 조건을 이미 보장한다.
- `_common/image_ops.py:16-51`의 `legacy_order` 모드: 호출자는 `part_checks.py:18-19` 하나다. 지우면 06 `checks.json`의 목록 순서가 바뀐다(동작 변경).
- 줄어드는 것: 약 35줄, 분기 5개(추정).
- 동작 위험: `legacy_order`만 있음, 나머지는 없음.
- 크기: S

### D8. partrig bridge의 닿지 않는 후보와 시험 전용 import 길

- `bridge.py:75, 81`의 두 번째 이후 후보: 첫 후보가 늘 잡혀 닿지 않는다.
- `rig_path` 인자: 14곳에서 넘기지만 늘 버려진다.
- `color_check.py:27-32`, `palette_reorder.py:11-14`, `checks/testkit/fixture.py:20-23`의 `try: from ..checks … except ImportError` 두 갈래: `test_checks.py::test_package_import_path` 하나만을 위해 있다.
- R8과 함께 지운다. 크기 S.

### D9. 문서만 부르는 두 번째 길 (동작 변경)

- 위치: `tools/animate/rigmotion.py`(89줄), `rig_partrig.py:243-258`(`main`, 16줄), `motion_check.py:655-661`(`--profile generated`)
- 문제: rigmotion과 `rig_partrig.main`은 코드 호출자가 없고 `PART_RIG.md:85-96`만 안내한다. clip의 `rig_check`와 `_rig_build` 순서를 다시 구현한 것이고, 꼭 고칠 것 5의 지난 결과 읽기와 순위 밖의 "먼저 지우고 짓기"를 그대로 갖고 있다. `--profile generated`도 `PART_RIG.md:93` 한 줄만 언급하는데, 조건 10개가 이 프로필에 따라 갈린다.
- 제안: PART_RIG.md의 도구 절을 clip 명령으로 바꾸면서 함께 지운다.
- 줄어드는 것: 약 105줄과 조건 10개(측정).
- 동작 위험: 있음. 사람이 손으로 따르는 part-lab 절차가 바뀐다.
- 크기: M

### D10. partrig 후보 흐름의 편집 도구 11개 (사용자 결정 필요)

- 위치: `tools/partrig/partrig/schema.py:103-148`, `plan.py` 대부분, `tools.py:273-478`
- 문제: 앱은 `anim_*` 8개만 띄운다(`app/src/main/assets/animation.ts:775`). variant_patch, variant_remove, variant_rename, anchor_set, meta_set, variant_swap, part_order, frame_add, frame_remove, ramp_set, cand_reset은 사양 문서와 시험 밖에서 부르는 곳이 없다(하위 검수 grep). examples의 편집 기록에서 편집 도구를 쓴 캐릭터는 mini(2026-11-02) 하나다. 다만 대화형 세션의 로컬 `.mcp.json`은 도구 37개를 모두 연다.
- 결정할 것: 사용자가 둘 중 하나를 고른다. (가) 부위 리그는 데이터 폴더에서 `preview_data`와 `rig_build`로만 만들고, 후보 흐름 편집 도구를 지운다. 그러면 plan.py와 tools.py가 1000줄에 가까운 문제도 대부분 사라진다. (나) 대화형 세션에서 쓸 도구만 골라 남기고 나머지를 지운다.
- 동작 위험: 있음. 대화형 MCP 기능이 없어진다.
- 크기: L

## 시험 현황

- 기준선은 세 묶음 모두 통과다(위 "범위와 근거").
- 없는 시험: `tools/agent/run`의 파이썬 시험, "실패한 --restart가 draft를 지킨다", "죽은 motion_check가 지난 결과를 내지 않는다", "재질 보관본의 내용", "실행 중 작업 PNG 변경", numpy 없이 `clip.py fail`이 도는 경로, map.py 다섯 번 쓰기 중간 종료. 꼭 고칠 것을 고치기 전에 이 시험부터 쓴다.
- 구현에 묶인 시험: `clip.subprocess`와 `split.subprocess` 바꿔 끼우기(`test_stages.py:177` 등)는 R7에서 옮길 때 행동을 보는 시험으로 바꿔야 한다.

## 적용한 원칙과 바뀐 판단

poteto-mode가 정한 원칙(`skills/principle-*/SKILL.md`) 가운데 이번에 읽고 적용한 것이다. 원칙마다 그것이 바꾼 판단을 적었다.

- **Make Operations Idempotent.** 쓰기마다 "어느 지점에서 죽으면 무엇이 남고, 다음 실행이 그것을 낡은 것으로 알아보는가"를 물었다. 그 결과 지우고 나서 짓는 순서(꼭 고칠 것 3), 옮긴 뒤 저장하는 순서(6), 남은 check.json(5), map.py의 두 기록(10)을 리팩터링이 아니라 꼭 고칠 것으로 올렸다. 해법도 검사를 하나 더하는 대신 "검사를 모두 마치고, 임시로 짓고, 마지막에 교체"하는 순서로 골랐다.
- **Boundary Discipline.** 단계 순서 확인을 도구마다 넣지 않고 CLI 경계인 `status.start` 한 곳에 두자고 제안했다(꼭 고칠 것 4). partrig 데이터 폴더의 값 검사도 흩어진 손 검사 대신 읽는 경계에서 스키마로 하자고 했다(순위 밖).
- **Model the Domain.** fix 종류 분기 22개(R1), pixel 종류 분기 19곳(R3), clip 명령 목록 3개와 작업본 갈래 추측 5곳(R9)을 표와 명시 필드로 바꾸자고 했다. 반대로 map.py의 `check_work_paths` 10곳은 심볼릭 링크 공격을 막는 검사라 모델로 바꾸지 않고 그대로 두었다.
- **Laziness Protocol.** "같은 결정을 여러 곳에 두지 않는다"에 따라 허용 도구 목록 세 벌을 하나로 묶었다(R5). 재질 보관 버그는 재질 분기를 더하지 않고 타일셋 전용 조건을 지우는 한 줄로 제안했다.
- **Subtract Before You Add.** 순서를 정하는 데 썼다. partrig는 colour 모듈(D1, 497줄)과 bridge의 전제(R8)를 먼저 지운 뒤 plan.py와 tools.py를 나눈다. 지울 코드를 나누는 데 손을 쓰지 않기 위해서다.
- **Minimize Reader Load.** 이 원칙에 따라 다시 내보내기 층(R7), pixel에서 clean과 touch로 이어지는 3단계 재수출(R6), 한 번만 쓰는 감싸개를 지우자고 했다.
- **Migrate Callers Then Delete Legacy APIs.** R2와 R7에서 호환용 재수출을 남기지 말고, 호출자를 옮기는 같은 작업에서 옛 이름을 지우라고 적었다.
- **Separate Before Serializing Shared State.** `.partrig-anim/lock` 구현이 세 벌인 것을 보고, 먼저 잠금 자체를 없앨 수 있는지 봤다. clip.py와 MCP의 `anim_*`가 `draft.aseprite` 한 파일을 실제로 함께 쓰므로 잠금은 지켜야 할 불변식이다. 그래서 잠금은 두고 구현만 하나로 합치자고 했다(R4).
- **Test Behavior, Not Implementation.** 기댈 시험을 고를 때 적용했다. `test_material_tile.py`의 보관 시험은 보관본이 있는지만 봐서 꼭 고칠 것 2(b)의 손실을 잡지 못했다. `clip.subprocess`나 `split.subprocess`를 바꿔 끼우는 시험은 구현에 묶여 있어서, R7에서 옮길 때 무엇을 확인하는 시험인지 다시 봐야 한다.

## 확인하지 못한 것

- 중간 종료는 map.py(`probe_map.py`)만 재현했다. 부위 JSON, parts-rig 모양 파일, review sheet는 코드로만 봤다.
- `asepriteBridge.ts`의 rig-build 분기를 다른 TS 코드가 부르는지.
- `outline_rules`의 빈 `protected`가 의도된 보호를 빠뜨린 것인지.
- 꼭 고칠 것 2와 이어지는 문제다. 재질은 타일셋과 달리 작업 PNG 해시(`workPngSha256`)를 기록하지 않는다. 마무리 뒤 작업 PNG만 고치고 다시 돌리지 않은 채 확정하면 예전 루트 `tiles.png`가 확정된다. 이것을 버그로 볼지 판단하지 못했다.
- `tileset.py`와 `material_tile.py`가 예외로 끝나면 단계가 running으로 남는다. 앱의 멈춤 처리가 이를 덮는지 끝까지 따라가지 않았다.
- 벽 윗면 마름모(`wall_geometry.faces`)와 바닥 타일 마름모(`tileset_geometry.tile_mask`)가 짝수 크기 8–64에서 모두 다르다. 의도인지 몰라 geometry 통합 범위에서 뺐다.
- 앱의 vitest와 e2e는 돌리지 않았다. tools/gym은 헬퍼 중복만 봤다.
