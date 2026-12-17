"""도장 합성기: 손으로 적은 배치표를 그림으로 바꾼다. 지형·층·연결값을 계산하지 않는다(적힌 도장을 적힌 순서대로 찍기만 한다).

도장 네 가지
  "way:255"                칸 도장. 그 칸 자리에 타일 한 장.                      (칸 목록에서만)
  "clear"                  그 꼭짓점 상자를 비운다.                               (꼭짓점 목록에서만)
  "whole wcov:4"           꼭짓점 상자 자리에 타일 한 장.
  "piece way:241 1,0"      칸 (1,0) 자리에 놓은 타일에서 이 꼭짓점 상자와 겹치는 픽셀만.
타일 이름은 "타일셋:번호", 아래 바탕은 "타일셋:lower", 색 블록은 "block:#rrggbb".
꼭짓점 상자: 꼭짓점 (vx, vy)의 왼위 모서리 = floor((v − ½) × 타일 크기 + ½), 크기는 타일 한 장.
"""
import math

from PIL import Image


def picture(sets, name, size, materials):
    set_name, tile = name.split(':')
    if set_name == 'block':
        return Image.new('RGBA', (size, size), tuple(int(tile[i:i + 2], 16) for i in (1, 3, 5)) + (255,))
    if set_name == 'material':
        return materials[tile]
    ts = next(ts for ts in sets if ts['name'] == set_name)
    if tile == 'lower':
        return ts['lowerImage']
    if tile in ('upperVariant', 'lowerVariant'):
        return ts['variants'][tile.removesuffix('Variant')]['images'][0]
    return ts['tiles'][int(tile)]


def compose(scene, sets, materials):
    size = scene['tileSize']
    cols, rows = len(scene['terrain'][0].split()), len(scene['terrain'])
    canvas = Image.new('RGBA', (cols * size, rows * size))

    def put(image, left, top, box=None):
        """그림을 (left, top)에 놓되 box(왼, 위, 오른, 아래)와 그림판 안쪽만 찍는다."""
        l, t, r, b = box or (left, top, left + size, top + size)
        l, t, r, b = max(l, left, 0), max(t, top, 0), min(r, left + size, canvas.width), min(b, top + size, canvas.height)
        if l < r and t < b:
            canvas.alpha_composite(image.crop((l - left, t - top, r - left, b - top)), (l, t))

    for where, stamps in scene['expect']['cells'].items():
        x, y = map(int, where.split(','))
        for stamp in stamps:
            put(picture(sets, stamp, size, materials), x * size, y * size)
    for where, stamps in scene['expect']['corners'].items():
        vx, vy = map(int, where.split(','))
        left, top = math.floor((vx - .5) * size + .5), math.floor((vy - .5) * size + .5)
        box = (left, top, left + size, top + size)
        for stamp in stamps:
            words = stamp.split()
            if words[0] == 'clear':
                canvas.paste((0, 0, 0, 0), (max(left, 0), max(top, 0), min(left + size, canvas.width), min(top + size, canvas.height)))
            elif words[0] == 'whole':
                put(picture(sets, words[1], size, materials), left, top)
            elif words[0] == 'piece':
                cx, cy = map(int, words[2].split(','))
                put(picture(sets, words[1], size, materials), cx * size, cy * size, box)
            else:
                raise ValueError(stamp)
    return canvas
