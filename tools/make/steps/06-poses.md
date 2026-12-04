# 06-poses · 무기 자세

`status.py prepare D`가 이 단계를 반환하면, 05에서 확정한 아이콘과 잡는 점을 기준으로 네 자세를 만듭니다. 05를 확정하면 앱이 `06-poses/poses-ref.png`와 자세별 `ref-<자세>.png`를 씁니다. 참고 그림에서 분홍은 잡는 점, 노랑은 끝점, 파랑은 두 점을 이은 선입니다.

| 자세 | 각도 | 방향 |
| --- | --- | --- |
| `held` | −30° | 앞으로 내린 채 듦 |
| `raised` | 110° | 머리 위 뒤쪽으로 치켜듦 |
| `swing_a` | 20° | 내리치는 중간, 앞쪽 위 |
| `swing_b` | −70° | 내리친 끝, 앞쪽 아래 |

1. `requests/06-poses.md`를 읽고 **자세마다 한 장씩** 받습니다. 첫 참조는 그 자세의 `ref-<자세>.png`, 둘째는 확정 아이콘 `04-touch/base.png`입니다. 참고 그림의 선과 점은 위치 안내입니다. 투명 바탕 위에 아이콘과 같은 무기 하나만 그리도록 요청합니다. RUNBOOK 4절 방식으로 프롬프트·PNG·기록을 `06-poses/sources/<자세>-v1.{prompt.txt,png,json}`에 남깁니다. Claude Code는 예를 들어 `tools/make/gen.sh D 06-poses/sources/held-v1 D/06-poses/ref-held.png D/04-touch/base.png`를 쓰고, Codex는 내장 그림 도구를 씁니다. 다시 요청 이유가 있으면 프롬프트에 반영합니다. 도구를 쓸 수 없거나 생성이 실패하면 `status.py finish D 06-poses failed --message "<이유>"`로 남깁니다.
2. `python3 tools/make/poses.py D --prepare`로 네 원본을 해당 아이템의 칸 크기와 팔레트로 변환합니다. 큰 자세 그림은 05에서 확정한 아이콘 길이에 맞춰 줄입니다. 좌표는 `06-poses/review/<자세>-grid.png`에서 봅니다.
   - 외곽선 1px을 쓰는 요청이면 네 자세 각각에 `python3 tools/make/poses.py D --pose held --outline`을 실행합니다(`held`를 해당 자세 이름으로 바꿉니다). 04의 외곽선 다듬기를 적용한 뒤 투명과 닿은 밝은 가장자리 칸을 외곽선 색으로 바꾼 후보를 만듭니다. `06-poses/review/<자세>-outline-4x.png`에서 현재 그림, 후보, 바뀐 칸을 차례로 보고, 그림이 맞으면 같은 자세에 `--outline-accept`를 실행합니다. 채택한 후보는 해당 자세의 `patches.json`에 덧붙습니다.
   - 더 손질할 칸은 `python3 tools/make/poses.py D --pose held --read 9,24 10,24`처럼 읽습니다. 사각형으로 읽으려면 `--read` 대신 `--box 8 23 4 3`(x, y, 너비, 높이)을 씁니다. 채택한 손질까지 반영한 색이 나옵니다. 손질할 칸은 [04 손질](04-touch.md)과 같은 `{x, y, before, after, reason}` 형식으로 `06-poses/patches/<자세>/patches.json`의 `patches`에 덧붙입니다. `--prepare`를 다시 실행해 손질한 그림과 좌표 눈금을 갱신합니다. 05에서 확정한 아이콘은 그대로 둡니다.
3. 손질한 그림의 잡는 점과 끝점을 `06-poses/poses.json`의 `poses.<자세>.grip`과 `poses.<자세>.tip`에 각각 `[x, y]`로 적습니다. 좌표는 왼쪽 위부터 셉니다. `python3 tools/make/poses.py D --look claude`(지금 Claude Code라면 `--look codex`)로 내보냅니다. 원본 이름에 다른 판 번호를 썼다면 원본을 읽는 준비·손질·검사 명령에 같은 `--version N`을 붙입니다. 자동 검사는 1px 투명 여백, 팔레트와 외곽선, 두 점의 불투명 여부, 길이의 아이콘 대비 및 자세 사이 차이 2px 이내, 각도 차이 10° 이내를 봅니다. 확정을 막는 검사가 실패하면 `06-poses/checks.json`에서 자세와 이유를 읽고, 같은 실행에서 2–3의 손질과 검사를 이어서 합니다. 외곽선 손질안은 자세마다 한 번 보고 맞으면 적용합니다. 외곽선 알림만 남으면 반복해서 손질하지 않고 사용자 확인을 기다립니다. 막는 검사를 통과하면 가로 네 칸 PNG, 네 프레임 Aseprite 파일, 자세 정보가 든 `06-poses/item.json`이 등록 후보가 됩니다.
4. 자동 검사를 통과하면 위 명령이 다른 모델에 그림을 보냅니다. 네 자세가 같은 물건인지, 이름과 맞는 방향인지 봅니다. 대상 캐릭터에 기준 그림의 손 정보가 있으면 합성 그림도 봅니다. 모델의 판단은 `06-poses/review/look.json`에 남기고, 사용자가 볼 지적이 있으면 함께 알립니다. 앱에서 네 자세, 잡는 점과 끝점, 손에 붙인 길이를 확인하라고 알리고 멈춥니다. 사용자가 최종 확정과 등록을 합니다.

앱에서 잡는 점만 고쳐 다시 요청하면 `prepare`가 `grips.json`에 바뀐 자세만 기록합니다. 이 점은 `poses.json`보다 우선합니다. 보관된 원본과 손질을 이어받으므로 3–4만 다시 합니다. 일반 다시 요청에서는 각 자세를 새로 만들고, 05를 다시 확정하면 새 아이콘과 잡는 점을 기준으로 참고 그림을 만듭니다.

확인 대기 중 Aseprite에서 저장했다면, 실행이나 `--outline-accept` 전에 앱의 「Aseprite에서 고친 것 반영」을 누릅니다. 명령으로 하려면 `python3 tools/make/poses.py D --reflect-aseprite ATTEMPT`에 현재 시도 번호를 넣습니다. 반영할 원본 판 번호는 `06-poses/export.json`에서 읽습니다. 같은 시도에서 손질을 반영하면 검사에 걸려도 편집본과 확인 대기를 유지하고 명령은 종료 코드 0으로 끝납니다. `06-poses/checks.json`과 앱에서 확정할 수 있는지 확인합니다. 내보내기에 원본 판 기록이 없는 옛 시도는 앱에서 다시 요청합니다.

앱에서 기준 그림의 손 정보에 맞춰 무기를 쥐어 준 모습도 실제 크기와 4배로 봅니다.
