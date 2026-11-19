# 05-joints · 관절 맞춤 (✅ 관절 확정)

공통 절차는 `tools/make/RUNBOOK.md`를 따릅니다. **부위로 움직일 캐릭터**(`spec.json`의 `parts`가 true, 또는 이 필드가 없는 옛 요청)만 이 단계가 있습니다. 픽셀 그림이 확정돼 있어야 합니다. 확정한 `04-touch/base.*`와 `skeleton.json`은 고치지 않고, 관절만 그림에 맞춥니다. image_gen은 참조 그림을 대충만 따르므로 관절을 그림에 붙여야 합니다.

## 이어받는 것

관절 다시 요청·관절 이동 `fix`는 뒤의 06-parts도 함께 대기로 돌립니다. `05-joints/fit.json`은 새 시도로 이어받고, `fix`의 좌표는 `prepare`가 이미 `fit.json`의 `pivots`·`ends`·`tips`와 아래 연결 좌표에 반영했습니다. 관절을 다시 확정하면 부위를 새로 자르고 다시 확정받습니다.

사용자가 앱에서 관절을 추가하거나 지웠거나 조각을 합쳤으면 `fix`에 `bones`(`{"op": "add", "name", "parent", "pivot", "end"}`·`{"op": "remove", "name"}`·`{"op": "join", "name", "into"}`)가 있고, 앱이 이미 `skeleton.json`을 바꿔 두었습니다. `join`은 관절은 그대로 두고 슬롯만 합치므로(관절 위치는 바꾸지 않음) 관절 그림을 다시 그려 확인 대기로 끝내면 됩니다. 부위가 확인 대기일 때 사용자가 확정한 관절로 돌아가 보낸 수정이면 `prepare`가 관절·부위를 함께 새 시도로 돌립니다. 새 관절은 자기 부위가 되며 그림 위 위치는 `fixes.joints`에 있습니다. `prepare`는 지운 관절과 자식이 생겨 끝이 아니게 된 뼈의 `tips`를 `fit.json`에서 뺍니다. 바뀐 `skeleton.json`을 기준으로 맞추고, 추가·삭제한 관절을 검토 체크에 적습니다. `skeleton.json`은 여전히 고치지 않습니다.

## 순서

1. `start D 05-joints`. `python3 tools/make/split.py D --propose`로 `05-joints/fit.json` 초안을 만듭니다(`skeleton.json` 관절을 그림의 팔다리에 붙임. 이미 있으면 그대로 둠).
2. `python3 tools/make/split.py D --joints`로 기준 그림 위에 칸 격자와 관절을 그린 `05-joints/review/joints-8x.png`를 봅니다.
3. `fit.json`의 `{"pivots": {뼈: [x, y]}, "ends": {IK 이름: [x, y]}, "tips": {뼈: [x, y]}}`를 그림에 맞춥니다.
   - 관절은 그 뼈가 도는 자리(어깨, 팔꿈치, 엉덩이, 무릎, 발목, 목 밑, 머리 밑), IK 끝은 손목·발목, `tips`는 자식도 IK 끝도 없는 뼈의 끝(무기 끝, 발끝, 정수리)입니다. 손 끝은 주먹 아래까지 둡니다.
   - 원래 같은 자리에 있던 길이 0의 어깨·엉덩이(`shoulder_*`, `hip_*`)와 그 하나뿐인 자식은 함께 옮깁니다. 적지 않으면 팔·다리를 따라갑니다.
   - 뼈의 부모가 IK 아래뼈이고 원래 회전 중심이 그 IK 끝과 같으면 `pivots[뼈]`와 `ends[IK 이름]`도 같은 곳으로 옮깁니다(발과 발목, 무기 손잡이와 손목).
   - 그림이 요청과 다르면(예: 칼을 먼 손에 듦) 뼈 이름을 바꾸지 말고, 무기가 달린 팔을 칼 든 팔에 맞추고 검토 체크에 적습니다. 뼈 이름과 `skeleton.json`은 바꾸지 않습니다.
4. `fixes.joints`의 키는 뼈 이름(회전 중심), `<IK 이름>.end`(손목·발목), `<뼈 이름>.tip`(말단 끝)입니다. 요청한 위치를 기준으로 맞추고, 그림에 붙이는 편이 명백히 더 좋으면 가장 가까운 칸으로 조정한 뒤 바꾼 좌표와 이유를 검토 체크에 적습니다. `--joints`로 다시 보고 맞을 때까지 고칩니다. 기준 그림은 고치지 않습니다.
5. 그림으로 관절을 맞출 수 없으면(예: 뼈대에 없는 팔다리) `finish D 05-joints failed --message "<무엇이 안 맞나>"`.
6. 끝: `finish D 05-joints needs_review --output 05-joints/fit.json "관절 위치" --output 05-joints/review/joints-8x.png "그림에 맞춘 관절" --check review ok "<맞춘 관절, 요청 좌표와 달라진 점과 이유, 그림이 요청과 다른 점>"`. 사용자에게 앱에서 관절을 확정하거나 다시 요청하라고 안내하고 멈춥니다.
