# 05-wall · 벽 세트 저장

픽셀 그림 확정 뒤 `python3 tools/make/wall.py D`를 실행합니다. 확정 그림에서 높은 조각을 자르고, 윗면과 밑단을 남겨 낮은 조각을 만듭니다. `walls.png`, `walls-low.png`, `wall.json`, `walls.aseprite`를 저장합니다.

`05-wall/review/room.png`에서 높은 뒤벽과 낮은 앞벽의 이음, 인물이 가려지는 모습을 봅니다. `05-wall/seams.json`에는 색이 다른 면의 칸·조각 번호·픽셀 좌표와 모서리 윗면의 어두운 네모가 나옵니다. 이음이 어긋났으면 사용자에게 픽셀 그림을 다시 요청할 곳을 알려 줍니다. 도구가 남긴 `needs_review` 상태에서 멈춥니다.
