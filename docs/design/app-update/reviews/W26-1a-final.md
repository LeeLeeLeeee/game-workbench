# W26-1a 최종 리뷰 · 도구: 바로 막히는 것

리뷰: claude-b(리드). 만든 이: codex-b. 가지 `app/w26-1a` 500957d7. 결과: 고칠 것 없음, 합침(bee23d51).

- tools 1·R5: 허용 도구 목록을 `app/src/shared/rules/agentTools.json` 한 곳에 두고 `tools/agent/run`(파이썬)과 `launch.ts`(MAKE/ANIMATE/GYM 명령)가 같은 파일을 읽습니다. `wall.py`가 make 묶음에 들어갔습니다. 목록의 숫자는 대상 폴더 인자 위치이며 옛 표와 같습니다.
- tools 9: `gen.sh`는 `codex exec`가 0이 아니면 기록(`<name>.json`)을 쓰기 전에 그 코드로 끝납니다. 결과 줄은 먼저 찍습니다.
- tools 5: `rig_ops.rig_check`와 `rigmotion.check`가 검사 전에 `check.json`을 지우고, 새로 생기지 않으면 오류로 멈춥니다. `rigmotion`에 600초 제한을 붙였습니다.
- 확인: main에 26-1b와 함께 시험 병합(t8) 뒤 타입 검사 통과, `agent-launch`·`agent-run-wrapper`·`animation` 단위 96 통과, `test_gen_refs.py`·`test_rigmotion.py` 29 통과. 단위 전체는 codex-b가 돌렸고 시간 초과 난 등록 세 파일은 따로 다시 돌려 197 통과·3 건너뜀.
