# 방 제작

방 바닥에는 배치물이나 벽의 투영 그림자를 그리지 않습니다. 이전 맵의 `shadowPalette`와 `wallShades`, 벽 세트의 `shade.png`는 읽을 때 건너뜁니다. 벽 그림에 칠해진 면 색과 방 조명은 그대로 보입니다.

게임의 **방**에서 빈 방을 열어 배치하거나, 밑그림을 보내 새 방을 만듭니다. 맵·방에 쓸 타일셋과 프롭, 벽 세트는 에셋 화면에서 aixel 묶음을 가져옵니다.

작업 경로 `D`는 앱이 전달하는 게임 안 `art/make/<이름>`의 절대 경로입니다. 저장소 루트에서 앱 요청의 `python3 tools/map/status.py prepare "D"`를 실행하고 출력에 적힌 단계 지침을 읽습니다.

1. [01 디자인](steps/01-design.md)에서 밑그림과 완성 타일을 참고해 개념도를 만듭니다. 앱에서 후보를 고릅니다.
2. [02 칸 색상표](steps/02-pixel.md)에서 개념도를 맵 한 칸당 한 색으로 줄입니다. 앱에서 지형 칸을 확인하고 확정합니다.
3. [05 배치 초안](steps/05-map.md)에서 지형과 프롭을 배치해 검사합니다. 위에서 본 방과 쿼터뷰 방의 둘레와 칸막이는 `spec.json`의 `map.wallSets`에서 고른 벽 세트로 세웁니다. 고른 세트가 없으면 등록 에셋의 `wall.json`에서 시점과 타일 크기가 맞는 세트를 찾습니다. 맞는 세트가 없으면 까닭을 알리고 aixel에서 만들어 게임에 가져오도록 안내합니다. 지형 타일로 벽을 대신 칠하지 않습니다. 사용자가 앱에서 초안을 확정하고 방을 등록합니다.

확인 지점에서는 멈춥니다. 확정과 방 등록은 앱에서 사람이 합니다. 시안을 만드는 실행은 PNG와 요청 글, 생성 기록을 같이 남깁니다. 작업 경로와 등록 키는 기존 방과 같습니다.

## 그림 생성 기록

`01-design/`에 후보마다 `design-v<n>.png`, `design-v<n>.prompt.txt`, `design-v<n>.json`을 남깁니다. 프롬프트는 `requests/01-design.md`의 `text` 코드 블록 원문 전체를 씁니다. 다시 요청한 이유가 있으면 영어로 `CHANGE FROM THE LAST TRY: …` 한 줄을 덧붙입니다.

- Claude Code는 메인 세션에서 `tools/map/gen.sh "D" design-v<n> [추가 참조 PNG …]`을 실행합니다. 스크립트가 생성 기록을 씁니다.
- Codex는 `.prompt.txt`를 먼저 쓰고 전체 내용을 자신의 내장 `image_gen`에 그대로 넣습니다. [01 디자인](steps/01-design.md) 순서로 밑그림, 지형, 요청의 참조 그림을 확인한 뒤 붙입니다. 같은 파일은 한 번만 붙입니다. 필수 참조를 읽을 수 없으면 중단하고 까닭을 남깁니다. 생성 도구가 원본 경로를 주면 그 파일을 `design-v<n>.png`로 복사합니다.

JSON은 UTF-8로 쓰고 두 칸 들여쓰기와 마지막 줄바꿈을 넣습니다. `asset`과 `version`은 파일 이름의 마지막 `-v` 앞부분과 뒤 정수입니다. `tool`에는 생성 도구 이름을, `prompt`에는 프롬프트 파일의 전문을 씁니다. `references`는 실제로 붙인 순서대로 절대 경로를 쓰며, 참조가 없으면 `[]`를 씁니다. `seconds`는 실제 걸린 초를 정수로 기록합니다. `codexSource`는 생성 도구가 준 절대 경로, `raw`는 저장한 PNG의 파일 이름입니다. 두 값은 해당 파일이 없으면 각각 `null`로 씁니다.

```json
{
  "asset": "design",
  "version": 1,
  "tool": "codex built-in image_gen",
  "prompt": "프롬프트 파일의 정확한 전체 내용",
  "references": ["/absolute/game/art/make/cave/01-design/terrain-ref.png"],
  "seconds": 123,
  "codexSource": "/absolute/generated/design.png",
  "raw": "design-v1.png"
}
```

Codex의 이미지 생성이 실패하면 기록을 남기고 `python3 tools/map/status.py finish "D" 01-design failed --message "<이유>"`를 실행합니다. 앱에서 다시 요청하도록 안내합니다.
