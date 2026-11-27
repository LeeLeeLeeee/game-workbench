# T8 쿼터뷰 주인공 실험

`archive_hero_q`의 실제 디자인 요청을 바탕으로 내장 `image_gen`에 조합마다 한 장을 요청했습니다. 모든 요청에 원본 SUBJECT, 그림체, 팔레트, 3/4 몸 방향 문장을 그대로 썼습니다. 원본 `spec.json`의 `view`는 `side`였고, 실제로 전달된 프롬프트에는 이미 3/4 방향 문장이 있었습니다.

| 요청 각도 | 참조 PNG | 카메라 지시 | 결과 PNG | 프롬프트 |
| --- | --- | --- | --- | --- |
| 30° | [기존](ref-original.png) | 기존 | [1](sheet-v1.png) | [1](sheet-v1.prompt.txt) |
| 45° | [기존](ref-original.png) | 기존 | [2](sheet-v2.png) | [2](sheet-v2.prompt.txt) |
| 30° | [기존](ref-original.png) | 보이는 면을 구체적으로 지시 | [3](sheet-v3.png) | [3](sheet-v3.prompt.txt) |
| 30° | [윗면 강조](ref-overhead.png) | 기존 | [4](sheet-v4.png) | [4](sheet-v4.prompt.txt) |
| 45° | [윗면 강조](ref-overhead.png) | 기존 | [5](sheet-v5.png) | [5](sheet-v5.prompt.txt) |
| 30° | [윗면 강조](ref-overhead.png) | 보이는 면을 구체적으로 지시 | [6](sheet-v6.png) | [6](sheet-v6.prompt.txt) |
| 45° | [윗면 강조](ref-overhead.png) | 보이는 면을 구체적으로 지시 | [7](sheet-v7.png) | [7](sheet-v7.prompt.txt) |
| 45° | [윗면 강조, 도장을 앞으로](ref-overhead-stamp.png) | 보이는 면을 구체적으로 지시 | [8](sheet-v8.png) | [8](sheet-v8.prompt.txt) |
| 45° | [앱 생성 (`472a662`)](ref-app.png) | 보이는 면을 구체적으로 지시 | [앱](sheet-app.png) | [앱](sheet-app.prompt.txt) |

‘보이는 면을 구체적으로 지시’한 요청에는 앞쪽 위에서 본 큰 정수리 타원, 양쪽 어깨 윗면, 짧아 보이는 다리를 적었습니다. 윗면을 강조한 참조에는 같은 특징과 발밑 타원, 2:1 마름모를 그렸습니다. 7번과 8번은 같은 프롬프트를 썼습니다. 8번 참조에서는 두 팔의 위치와 도장의 축을 앞으로 향하게 그렸습니다. 8장 안에 자세 비교를 넣기 위해 45°에 기존 참조와 구체적인 지시를 조합한 요청은 생략했습니다.

표의 각도는 프롬프트에 적힌 값입니다. 결과 판정은 리드가 별도로 진행합니다. 각 `sheet-vN.json`에 생성 시간과 실제로 전달한 입력을 남겼습니다.

## 파일 목록

모두 `docs/design/app-update/notes/T8-exp/` 아래에 있습니다.

```text
README.md
ref-original.png
ref-overhead.png
ref-overhead-stamp.png
sheet-v1.png
sheet-v1.prompt.txt
sheet-v1.json
sheet-v2.png
sheet-v2.prompt.txt
sheet-v2.json
sheet-v3.png
sheet-v3.prompt.txt
sheet-v3.json
sheet-v4.png
sheet-v4.prompt.txt
sheet-v4.json
sheet-v5.png
sheet-v5.prompt.txt
sheet-v5.json
sheet-v6.png
sheet-v6.prompt.txt
sheet-v6.json
sheet-v7.png
sheet-v7.prompt.txt
sheet-v7.json
sheet-v8.png
sheet-v8.prompt.txt
sheet-v8.json
```
