# W26-2a 최종 리뷰

`app/w26-2a`의 `7f7a3c29`를 t8에서 main `03273aa0`에 합친 `894f1ec8`을 검토했습니다. 합치기 전 꼭 고칠 것 1건, 넘길 것 1건입니다.

## 합치기 전 꼭 고칠 것

1. **전체 리그를 다시 만드는 동안 저장한 모양 파일이 덮입니다.** 전체 `rigbuild`가 `parts-rig`를 임시 폴더에 복사하고, Aseprite 작업본을 만든 뒤 임시 폴더의 리그 전체를 원래 위치에 덮어씁니다. 교체 직전에는 `draft.aseprite`의 해시만 확인합니다. 기존 전체 빌드는 Aseprite를 실행하기 전에 모양 파일을 정리했으므로, 이번 변경으로 Aseprite가 실행되는 동안 저장한 모양 파일도 덮일 수 있습니다. 모양 JSON의 `rows`를 손질하는 것은 실행 지침에 있는 작업입니다. (`tools/animate/clip_pkg/rig_ops.py:175–181,288–302`, `tools/animate/clip_pkg/request.py:94–104`, `tools/animate/rig_partrig.py:175–180`, `tools/animate/RUNBOOK.md:147–153`)

   골렘 시험 자료의 두 번째 전체 빌드에서 Aseprite 호출 중 원래 `torso.base.json`의 (12, 19) 칸을 `c`에서 `1`로 저장했습니다. 명령이 성공한 뒤 파일은 이전과 바이트까지 같았고, 칸은 `c`로 돌아갔습니다. 저장은 마지막 작업본 해시 검사 전에 끝났습니다. 작업본·가져오기 기록·모양 파일을 내보내는 잠금 안에서 먼저 원래 모양 파일 목록과 해시를 시작 시점과 비교하세요. 달라졌으면 저장한 모양과 기존 작업본을 보존하고 다시 실행할 수 있게 안내합니다. 전체와 부분 빌드가 같은 검사를 쓰도록 하고, 기존 모양 보존 시험에 빌드 도중 저장하는 경우를 더하면 됩니다. (`tools/animate/clip_pkg/rig_ops.py:192–196`, `tools/animate/test_clip.py:1270–1326`)

## 넘길 것

1. **재질 검사에 통과해도 등록용 `tiles.png`가 PNG가 아닐 수 있습니다.** 변형을 모두 담은 작업 그림은 검사 뒤 원본 바이트를 그대로 등록용 파일에 씁니다. Pillow가 파일 내용으로 형식을 알아보므로, 유효한 48×16 BMP를 `05-material/tiles.png`로 넣어 시험하니 도구는 성공했고 등록용 파일에도 BMP가 남았습니다. 이전 코드는 등록용 파일을 PNG로 인코딩했습니다. 앱은 등록 때 PNG를 읽지 못해 거절합니다. 실제 PNG는 메타데이터를 포함해 그대로 두고, Pillow가 읽은 다른 형식은 등록용 파일만 PNG로 인코딩하면 됩니다. (`tools/make/material_tile.py:94–101,118–134`, `tools/make/tests/test_material_tile.py:536–547`, `app/src/main/assets/staticRegistration.ts:468–475`, `app/src/main/assets/registrationOutput.ts:108–111`)

## 확인한 동작

- 생성 원본을 읽지 못하거나 새 리그 초안 저장에 실패해도 기존 작업본과 가져오기 기록이 남는 것을 시험으로 확인했습니다. 설치 직전 기존 작업본 해시가 달라지면 교체를 거절하는 코드도 확인했습니다. (`tools/animate/test_clip.py:88–97,1306–1315`, `tools/animate/clip_pkg/request.py:94–104`)
- 제작 결정은 보관 경로를 옮기기 전에 점검하고, 결정 순서대로 적용하며 건별로 상태를 저장합니다. 기존 후보 선택·확정·맵 수정·부분 수정의 분기와 판단 문구를 대조했습니다. 04에서 이어서 하기로 남긴 작업본 보관과 보관 경로 충돌 시 이동 전 중단은 시험으로 확인했습니다. (`tools/make/decisions.py:407–427,465–663`, `tools/make/tests/test_status.py:537–577`)
- 공통 파일 함수로 옮긴 뒤에도 제작 단계와 partrig의 JSON 들여쓰기와 끝 줄바꿈을 유지합니다. 타일셋·벽·픽셀 도구는 기존과 같은 폴더를 잠급니다. 동작 도구도 기존과 같은 `.partrig-anim/lock`을 씁니다. (`tools/make/step_state.py:46–54`, `tools/partrig/partrig/store.py:52–56`, `tools/make/tileset.py:543`, `tools/make/wall.py:69`, `tools/make/pixel.py:1210`, `tools/_common/animation_scope.py:14–19`)

## 시험

- 앱 타입 검사 통과.
- Python `tools/_common`, `tools/make/tests`, `tools/animate`, `tools/partrig/tests`, `tools/gym` 재실행에서 1,144건과 하위 시험 40건 통과(6분 26초). 첫 실행에서는 t8에 남아 있던 `__pycache__` 때문에 `test_old_protocol_and_spec_entry` 1건이 실패했습니다. 캐시를 옮기고 바이트코드 생성을 끈 뒤 해당 시험도 단독으로 통과했습니다.

## 리뷰 뒤 고친 것 (리드 확인)

codex-b가 `app/w26-2a` 1266efae에서 고쳤습니다(main 039d4eea 병합 8161a53c에서 안 쓰는 `STEP_IDS` 제거도 반영). 전체와 부분 `rigbuild` 모두 `install_draft`의 작업본 교체 잠금 안에서 `publish_parts_rig`로 모양 JSON 목록과 해시를 시작 때와 비교하고, 다르면 저장한 모양과 기존 작업본·가져오기 기록을 남긴 채 「리그를 만드는 동안 모양 파일이 바뀌었습니다. 저장한 모양을 확인한 뒤 다시 rigbuild 하세요.」로 멈춥니다. 골렘 회귀 시험은 고치기 전 실패, 뒤 통과. typecheck, Python animate 69·make 931·하위 시험 40 통과. 넘길 것(BMP `tiles.png`)은 followups로 갑니다.
