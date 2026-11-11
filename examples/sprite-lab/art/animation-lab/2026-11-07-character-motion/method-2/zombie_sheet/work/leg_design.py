"""Small design tool for the zombie walk legs: I specify per-row extents / colours of each leg; this prints a '@patch' block.
(Drawing decisions are in the tables below; Aseprite applies the resulting patch.)"""
import sys

def draw_legs(x0, x1, y0, y1, rear, swing, rear_boot, swing_boot, name, frame, reason, fill_rear='b', fill_swing='B', hl_swing='r', hl_rear='B'):
    W = x1 - x0 + 1
    H = y1 - y0 + 1
    g = [['.'] * W for _ in range(H)]
    def put(x, y, ch):
        if x0 <= x <= x1 and y0 <= y <= y1: g[y - y0][x - x0] = ch
    def leg(rows, fill, hl, hl_cols=2, hl_rows=None, shade_right=None):
        for y, (L, R) in rows.items():
            put(L - 1, y, 'K'); put(R + 1, y, 'K')
            for x in range(L, R + 1): put(x, y, fill)
            if hl and (hl_rows is None or y in hl_rows):
                for x in range(L, min(L + hl_cols, R + 1)): put(x, y, hl)
            if shade_right and y in shade_right:
                put(R, y, 'b')
    leg(rear, fill_rear, hl_rear, 1, hl_rows=set(range(63, 69)))
    # rear boot (planted)
    for y, (L, R, sh) in rear_boot.items():
        put(L - 1, y, 'K'); put(R + 1, y, 'K')
        for x in range(L, R + 1): put(x, y, 'c')
        if sh: put(L, y, 's')
    # swing leg drawn on top
    leg(swing, fill_swing, hl_swing, 2, hl_rows=set(range(63, 67)), shade_right=set(range(64, 73)))
    for y, (L, R, sh) in swing_boot.items():
        put(L - 1, y, 'K'); put(R + 1, y, 'K')
        for x in range(L, R + 1): put(x, y, 'c')
        if sh: put(L, y, 's')
    return g

def emit(g, x0, y0, name, frame, reason):
    out = [f'@patch {name} frame={frame} x={x0} y={y0} kind=redraw reason="{reason}"']
    out += [''.join(r) for r in g]
    out.append('@end')
    return '\n'.join(out)
