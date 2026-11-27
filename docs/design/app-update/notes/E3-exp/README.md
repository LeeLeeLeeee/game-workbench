# E3 벽 세트 그림 실험

내장 `image_gen`에 여섯 가지 방식으로 총 여덟 번 요청했습니다. 조각 틀과 조립된 방은 각각 같은 프롬프트와 참조로 한 번씩 더 요청했습니다. 판정에는 `blind/`의 PNG를 씁니다. 한 장 안에서 왼쪽부터 뒷벽 앞, 낮은 벽 뒤, 낮은 벽 앞에 같은 인물이 서 있습니다. 뒷벽 앞에 선 인물을 가리던 시험용 프롭은 뺐습니다.

| 판정 이름 | 방식 | 준 것 | 원본 | 조립 그림 | 프롬프트 | 생성 시간(초) |
| --- | --- | --- | --- | --- | --- | ---: |
| v1 | 숫자로 지정 | 크기, 높이, 투영 각도, 시트 좌표 | [PNG](wall-v1.png) | [PNG](blind/v1.png) | [TXT](wall-v1.prompt.txt) | 48 |
| v2 | 조각 틀 | 숫자와 [회색 블록 시트](refs/slots.png) | [PNG](wall-v2.png) | [PNG](blind/v2.png) | [TXT](wall-v2.prompt.txt) | 25 |
| v3 | 조립된 방에서 자르기 | [높은 뒤벽과 가운데 블록을 그린 방](refs/room.png) | [PNG](wall-v3.png) | [PNG](blind/v3.png) | [TXT](wall-v3.prompt.txt) | 23 |
| v4 | 바닥 타일셋 | 숫자와 [먹물 서고 바닥 타일셋](refs/floor.png) | [PNG](wall-v4.png) | [PNG](blind/v4.png) | [TXT](wall-v4.prompt.txt) | 47 |
| v5 | 조각 틀과 바닥 타일셋 | 숫자, [회색 블록 시트](refs/slots.png), [바닥 타일셋](refs/floor.png) | [PNG](wall-v5.png) | [PNG](blind/v5.png) | [TXT](wall-v5.prompt.txt) | 45 |
| v6 | 조립 예시를 별도 조각으로 그리기 | 숫자, [조립 예시](refs/room.png), [바닥 타일셋](refs/floor.png) | [PNG](wall-v6.png) | [PNG](blind/v6.png) | [TXT](wall-v6.prompt.txt) | 23 |
| v7 | 조각 틀 반복 | v2와 같은 프롬프트·참조 | [PNG](wall-v7.png) | [PNG](blind/v7.png) | [TXT](wall-v7.prompt.txt) | 24 |
| v8 | 조립된 방 반복 | v3과 같은 프롬프트·참조 | [PNG](wall-v8.png) | [PNG](blind/v8.png) | [TXT](wall-v8.prompt.txt) | 50 |

벽 조각을 따로 받은 여섯 원본은 배경색을 지우고 3열 2행에서 조각을 하나씩 잘랐습니다. 각 조각의 원본 비율을 유지해 32×80px 상자 아래 가운데에 놓았습니다. 조립된 방을 받은 v3과 v8은 참조와 같은 256×200px로 줄여 여섯 벽 자리에서 잘랐습니다. 이웃 벽에 가린 부분은 투명하게 남겼습니다. [자른 범위와 크기](crops.json)

낮은 벽은 높은 조각의 위 16줄과 아래 8줄을 붙여 만들었습니다. 조립 그림마다 기존 회색 시험 방의 벽과 문틀 자리, 인물 위치를 썼습니다. 바닥과 인물은 먹물 서고의 [타일셋](refs/floor.png)과 [등록 캐릭터](refs/hero.png)를 사용했습니다.

저장소 루트에서 `python3 docs/design/app-update/notes/E3-exp/assemble.py "$(mktemp -d)"`를 실행하면 조각과 판정용 그림을 다시 만들 수 있습니다. 같은 번호의 `wall-vN.json`에는 실제 입력 순서와 원본 경로를 기록했습니다.
