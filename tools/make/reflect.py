"""Convert exported Aseprite pixels to lossless touch patches."""
import numpy as np

from touch import apply_patches, edits


def animation_cells(picture, metadata, size, count):
    frames = metadata.get("frames", [])
    if len(frames) != count or picture.size != (size * count, size):
        raise ValueError("Aseprite의 프레임 수·캔버스가 무기 자세와 다릅니다.")
    for i, frame in enumerate(frames):
        if (frame["frame"] != {"x": i * size, "y": 0, "w": size, "h": size}
                or frame.get("trimmed") or frame.get("rotated")):
            raise ValueError("가로 시트의 공통 캔버스 좌표가 아닙니다. 자르기·회전을 해제하세요.")
    pixels = np.array(picture, copy=True)
    pixels[pixels[..., 3] == 0] = 0
    return np.split(pixels, count, axis=1)


def reflected_patches(current, exported):
    if exported.shape != current.shape:
        raise ValueError("Aseprite에서 내보낸 그림의 캔버스 크기가 다릅니다.")
    patches = edits(exported, current)
    if not np.array_equal(apply_patches(current, patches), exported):
        raise ValueError("Aseprite에서 내보낸 픽셀을 패치로 옮길 수 없습니다. 반투명 칸을 확인하세요.")
    return patches
