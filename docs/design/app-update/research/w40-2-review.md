## 합치기 전 고칠 것

1. `app/src/main/maker/roomEditor.ts:1451,1591` — 게임의 시작 장면이나 다른 `.tscn`이 `res://generated/rooms/<방>/1/room.tscn`을 참조해도, 1번 폴더 안의 파일이 그대로면 새 장면을 만드는 순간 그 폴더가 지워집니다. 생성 폴더를 게임 장면에 직접 연결하는 경로는 `docs/character-maker-architecture.md:1019`에도 안내되어 있습니다.
2. `app/src/main/maker/roomEditor.ts:1436–1439` — Godot에서 `map-ground.png`의 밉맵 같은 가져오기 설정만 바꾸면 `map-ground.png.import`에 저장됩니다. 이 파일은 비교에서 빠지므로 새 장면을 만들면 손수정한 설정과 함께 옛 폴더가 지워집니다.
