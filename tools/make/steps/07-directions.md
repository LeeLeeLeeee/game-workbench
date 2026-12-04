# 07-directions · 방향 그림

`status.py prepare D`가 이 단계를 반환하면 확정한 기준 그림을 바탕으로 방향마다 한 장씩 만듭니다. 부위 캐릭터는 `06-parts/recompose.png`, 그 밖의 캐릭터는 `04-touch/base.png`를 기준으로 씁니다.

사람이 방향 그림을 Aseprite에서 고쳤으면 `--check`나 `--from`을 실행하지 말고, 손수정이 덮인다는 이유를 알린 뒤 멈춥니다. 사용자가 앱에서 「Aseprite에서 고친 것 반영」을 누르면 앱이 현재 시도 번호를 넣어 `python3 tools/make/directions.py D --reflect-aseprite ATTEMPT`를 실행합니다. 손질을 반영하면 검사에 걸려도 명령은 종료 코드 0으로 끝납니다. `07-directions/checks.json`과 앱에서 확정할 수 있는지 확인합니다.

1. `requests/07-directions.md`를 읽고 `python3 tools/make/directions.py D --prepare`를 실행합니다. 이 명령은 `07-directions/prompts.json`에 방향별 프롬프트와 참조 순서를 씁니다. 첫 그림은 앱이 만든 `07-directions/ref-<방향>.png`, 둘째 그림은 확정한 기준 그림입니다. 관절을 맞춘 캐릭터의 자세는 첫 그림의 뼈대를 따릅니다. 관절 단계가 없으면 둘째 그림에서 자세를 읽고 첫 그림은 향하는 방향을 보는 데만 씁니다. 뼈대 선, 화살표와 방향 글자는 참고 그림에만 둡니다.
2. 방향마다 프롬프트 끝에 `VISIBLE FROM THIS ANGLE`과 `OCCLUDED FROM THIS ANGLE`을 한 줄씩 적습니다. `spec.json`의 캐릭터 설명과 기준 그림을 보고 얼굴, 옷, 장비 중 그 방향에서 실제로 보이는 것과 몸에 가려지는 것을 나눠 적습니다. 북쪽이라면 등에서 보이는 멜빵이나 주머니를 쓰고, 몸 뒤로 가려지는 가슴 장식이나 무기도 적습니다. 그 캐릭터에게 있는 특징만 씁니다. 프롬프트의 무기 든 손은 기준과 같은 손으로 유지합니다. 다시 요청 이유가 있으면 이번 프롬프트에 반영합니다.
3. 방향마다 참조 두 장을 지정된 순서로 보내고 투명한 후보 PNG를 한 장씩 받습니다. RUNBOOK 4절대로 `07-directions/sources/<방향>-v1.{prompt.txt,png,json}`에 생성에 쓴 전체 프롬프트, 원본 그림, 참조 기록을 남깁니다. Claude Code는 예를 들어 `tools/make/gen.sh D 07-directions/sources/n-v1 D/07-directions/ref-n.png D/04-touch/base.png`로 실행하고, Codex는 내장 그림 도구를 씁니다.
4. `python3 tools/make/directions.py D <방향> --from <후보.png>`로 후보를 기준 그림의 격자, 실제 팔레트와 발 줄에 맞춥니다. 결과는 `07-directions/work/<방향>.png`에 놓입니다. 아래 손질 명령은 같은 시도의 그 방향에만 적용합니다.

   - 칸 색을 읽으려면 `D <방향> --read 30,41 31,41`을 씁니다. 여러 칸을 격자로 보려면 `D <방향> --box 30 41 8 8`처럼 왼쪽 위 좌표와 너비·높이를 적습니다. 두 명령은 `patches.json`을 적용한 색을 보여 줍니다.
   - `D <방향> --outline`으로 방향마다 손질안을 한 번 만듭니다. `07-directions/review/<방향>-outline-4x.png`에서 현재 그림, 손질안, 바뀐 칸을 봅니다. 적용하려면 `D <방향> --outline-accept`를 실행합니다.
   - 더 고칠 곳은 [04 손질](04-touch.md)과 같은 `{"patches": […]}` 형식으로 `07-directions/patches/<방향>/patches.json`에 덧붙입니다. 칸마다 `x`, `y`, `before`, `after`, `reason`을 적습니다. 손질이 끝나면 `python3 tools/make/directions.py D --check`로 같은 시도를 검사합니다.

5. 모든 방향을 받으면 도구가 기준과의 키 차이 1px 이내, 발 줄, 투명 여백, 팔레트 밖 색을 검사합니다. 외곽선은 [04 손질](04-touch.md) 기준을 씁니다. 두꺼운 선, 끊긴 선, 안쪽에 많이 쓰인 외곽선 색이나 8곳이 넘는 2×2 뭉침은 알림으로 남습니다. 외곽선 알림만 남으면 손질을 반복하지 않고 6번으로 넘어갑니다. 확정을 막는 검사가 실패하면 같은 실행에서 이유를 고치고 다시 검사합니다. 계단은 [그림 규칙 7절](../../../docs/asset-rules.md#7-외곽선-기준-2026-11-24)에 따라 그림에서 확인합니다. 검사표는 `07-directions/checks.json`에 저장합니다. 검사 결과와 상관없이 방향마다 `<방향>.png`와 `<방향>.aseprite`가 나옵니다. 확정하려면 막는 검사를 모두 통과해야 합니다. `07-directions/review/directions.png`에는 기준과 방향별 그림이 4배로 나란히 놓입니다.
6. `python3 tools/make/directions.py D --look claude`를 실행합니다. Claude Code에서 실행 중이면 `--look codex`를 씁니다. 다른 모델은 기준 그림, 결과, 방향 이름을 받고 같은 캐릭터인지와 이름대로 향하는지 판단합니다. 무기가 보이면 쥔 쪽을 보고, 관절 단계가 없는 캐릭터는 기준 그림과 같은 자세인지도 봅니다. 판단은 `07-directions/review/<방향>-look.json`에 알림으로 남습니다. 앱에서 볼 지적을 알리고 방향 그림 확인 단계에서 멈춥니다. 사용자가 결과를 확정합니다.

그림 도구를 쓸 수 없거나 후보 생성이 실패하면 `status.py finish D 07-directions failed --message "<이유>"`로 남깁니다. 기준 그림이나 앱이 쓴 참고 그림은 제작 중 그대로 둡니다.
