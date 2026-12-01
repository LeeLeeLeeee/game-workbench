# Wave 7 C5 리뷰 반영

- Aseprite 입출력이 한 번 끊기면 같은 작업을 한 번 더 시도합니다. 04 사전 검사, 애니메이션 프레임 가져오기와 재생 검토, 아이템 마무리에 적용했습니다. 두 번 실패하면 도구 실패를 기록합니다. 프레임 수·캔버스·팔레트 검사는 재시도 밖에 둡니다. `tools/make/aseprite_io.py:36`, `tools/animate/clip_pkg/review.py`, `tools/animate/clip_pkg/frame_import.py`, `tools/animate/clip_pkg/cli.py:116`, `tools/animate/clip_pkg/request.py`, `tools/make/kinds/finalize.py:64`
- 브리지와 CLI를 모두 찾지 못하면 04에서 손질 파일을 쓰기 전에 멈춥니다. 내보낸 픽셀이 예상과 같을 때 기존 손질 파일을 교체합니다. `tools/make/touch.py:502`, `tools/make/steps/04-touch.md`, `app/src/shared/maker/requests.ts`
- 할 일에서 04 도구 실패를 열어 ‘현재 손질 파일로 재시도’를 누르면 같은 작업본을 사용합니다. 04 뒤의 단계는 재시도 전에 다시 확인할 상태로 돌립니다. `app/src/renderer/assets/maker/Progress.tsx`, `app/src/renderer/assets/maker/progress/RedoRequest.tsx`, `app/src/shared/maker/job.ts:227`, `app/src/shared/maker/stages.ts:177`, `app/src/shared/maker/files.ts:241`, `tools/make/status.py:595`
- 04 손질 요청문에 Aseprite 재시도·도구 실패 기준과 손질 파일 보존 절차를 반영해 캐릭터 키 시험의 두 `requests/04-touch.md` 해시를 갱신했습니다.

## 시험

- 통과/실패/건너뜀. Python 434/0/1, 단위 99/0/0, E2E 1/0/0, 타입 검사 1/0/0.
- `python3 -m pytest -q tools/make/tests/{test_touch,test_item,test_prop,test_material_tile,test_tileset,test_wall,test_status,test_aseprite_io}.py tools/animate/test_clip.py -k 'not test_rig_branch_builds_the_planned_motion_from_the_part_rig_and_keeps_touch_ups'`. 처음 전체 실행에서 위 리그 시험 하나가 작업 트리에 `examples/part-lab/rock_golem/rig-a9`가 없어 실패했습니다. 예제가 있는 환경에서 `python3 -m pytest -q tools/animate/test_clip.py -k test_rig_branch_builds_the_planned_motion_from_the_part_rig_and_keeps_touch_ups`로 확인할 수 있습니다.
- 앱에서 `npx vitest run tests/unit/{todo-review,todo-blocked,maker-requests,maker-job}.test.ts`, `npm run typecheck`, `npm run build`, `npx playwright test tests/e2e/todo.spec.ts --grep 'retries an Aseprite' --grep-invert 'gym:'` 실행. E2E는 할 일에서 재시도를 눌렀을 때 결정에 재사용 표시가 들어가고 손질 파일이 남는지 확인합니다.
