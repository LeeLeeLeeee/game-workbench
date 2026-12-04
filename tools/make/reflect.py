"""Convert exported Aseprite pixels to lossless touch patches."""
import numpy as np

from touch import apply_patches, edits


def reflected_patches(current, exported):
    if exported.shape != current.shape:
        raise ValueError("Aseprite에서 내보낸 그림의 캔버스 크기가 다릅니다.")
    patches = edits(exported, current)
    if not np.array_equal(apply_patches(current, patches), exported):
        raise ValueError("Aseprite에서 내보낸 픽셀을 패치로 옮길 수 없습니다. 반투명 칸을 확인하세요.")
    return patches
