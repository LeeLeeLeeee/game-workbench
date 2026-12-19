"""Top-down wall and door geometry from the shared app contracts."""
import json
from pathlib import Path

CONTRACT = Path(__file__).resolve().parents[2] / "app/src/shared/maker"
FRONT = json.loads((CONTRACT / "topWallRules.json").read_text(encoding="utf-8"))
BOX = json.loads((CONTRACT / "boxWallRules.json").read_text(encoding="utf-8"))
N, E, S, W = 1, 4, 16, 64
OFFSETS = dict(zip((N, 2, E, 8, S, 32, W, 128),
                   ((0, -1), (1, -1), (1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1))))
SIDES = (N, E, S, W)
ADJOINS = {int(bit): sides for bit, sides in BOX["adjoins"].items()}
DIAGONALS = {sides: bit for bit, sides in ADJOINS.items()}
IMPLIED = {side: sum(bit for bit, pair in ADJOINS.items() if pair & side) for side in SIDES}


def neighbor(cell, bit):
    x, y = cell
    dx, dy = OFFSETS[bit]
    return x + dx, y + dy


def mask_at(cells, cell, bits=OFFSETS):
    return sum(bit for bit in bits if neighbor(cell, bit) in cells)


def flood(remaining, seeds):
    """Take a four-connected region out of the remaining cells."""
    region = set(seeds)
    remaining.difference_update(region)
    stack = list(region)
    while stack:
        cell = stack.pop()
        for bit in SIDES:
            next_cell = neighbor(cell, bit)
            if next_cell not in remaining:
                continue
            remaining.remove(next_cell)
            region.add(next_cell)
            stack.append(next_cell)
    return region


class TopWallRoom:
    def __init__(self, walls, exits, framed):
        self.walls = {(x, y): name for y, row in enumerate(walls) for x, name in enumerate(row) if name is not None}
        self.framed = framed
        blocked = self.walls.keys() | exits
        width, height = len(walls[0]), len(walls)
        self.open = {(x, y) for y in range(height) for x in range(width) if (x, y) not in blocked}
        self.inside = self.open.copy()
        flood(self.inside, (cell for cell in self.open if cell[0] in (0, width - 1) or cell[1] in (0, height - 1)))
        self.inner_group = set()
        while blocked:
            group = flood(blocked, (next(iter(blocked)),))
            if any(mask_at(self.inside, cell) for cell in group):
                self.inner_group.update(group)
        self.floor = self.open | (exits - framed)
        self.inner_floor = self.inside | (exits - framed)
        self.hidden = {cell for cell in self.walls if not self.front_floor(cell)}

    def front_floor(self, cell):
        return mask_at(self.inner_floor if cell in self.inner_group else self.floor, cell)

    def front_neighbors(self, cell, *, exit_cell=False):
        name = self.walls.get(cell)
        joins = 0
        for bit in SIDES:
            other = neighbor(cell, bit)
            if other in self.framed or (other in self.walls and
                    (exit_cell or (self.walls[other] == name and other not in self.hidden))):
                joins |= bit
        return joins

    def box_floor(self, cell):
        inside = mask_at(self.inside, cell)
        return (inside, True) if inside else (mask_at(self.open, cell), False)

    def exit_wall_compass(self, cell):
        floors = self.front_floor(cell) & (N | E | S | W)
        joins = self.front_neighbors(cell, exit_cell=True)
        if floors == S or (floors == (N | S) and joins & (E | W) == (E | W)):
            return "top"
        if floors == N:
            return "bottom"
        if floors == E or (floors == (E | W) and joins & (N | S) == (N | S)):
            return "left"
        if floors == W:
            return "right"
        return None

    def exit_sides(self, cell):
        return {
            "top": (("up", False),),
            "bottom": (("down", False),),
            "left": (("side", False),),
            "right": (("side-right", False), ("side", True)),
        }.get(self.exit_wall_compass(cell), ())


def front_choice(joins, floor):
    horizontal = "bottom" if not floor & S and (floor & N or joins & N and not joins & S) else "top"
    vertical = "right" if not floor & E and (floor & W or joins & W and not joins & E) else "left"
    if not joins:
        return None, None
    if not joins & (N | S):
        return horizontal, None
    if not joins & (E | W):
        return vertical, None
    if corner := FRONT["corners"].get(str(joins)):
        return corner[0 if floor & DIAGONALS[joins] else 1], None
    if joins == FRONT["cross"]:
        return "cross", horizontal
    tee = FRONT["tees"][str(joins)]
    return tee, vertical if tee in ("tee-left", "tee-right") else horizontal


def box_side(mask):
    exact = BOX["side"].get(str(mask)) or BOX["sides"].get(str(mask))
    if exact:
        return exact
    remaining = mask
    for axis in (N | S, E | W):
        if mask & axis == axis:
            remaining &= ~axis
    return BOX["side"].get(str(remaining)) or BOX["opposite"].get(str(mask))


def box_choice(mask):
    sides = mask & (N | E | S | W)
    diagonals = mask ^ sides
    if sides:
        apart = any(diagonals & bit and not sides & pair for bit, pair in ADJOINS.items())
        return box_side(sides), not apart and (str(sides) in BOX["side"] or str(sides) in BOX["sides"])
    if not diagonals:
        return None, True
    if corner := BOX["diagonal"].get(str(diagonals)):
        return corner, True
    implied = sum(side for side, pair in IMPLIED.items() if diagonals & pair == pair)
    if implied:
        return box_side(implied), str(implied) in BOX["side"]
    bit = next(bit for bit in BOX["diagonalOrder"] if diagonals & bit)
    return BOX["diagonal"][str(bit)], False


def top_wall_pieces(walls, room, sets):
    result = {"pieces": [[-1] * len(row) for row in walls], "substituted": 0, "unfit": [], "unclosed": [], "shades": []}
    casters = {}
    for cell, name in room.walls.items():
        x, y = cell
        wall_set = sets.get(name)
        if not wall_set:
            continue
        if wall_set.get("shape") == BOX["format"]["shape"]:
            floor, closed = room.box_floor(cell)
            role, fit = box_choice(floor)
            if role is None:
                continue
            result["pieces"][y][x] = FRONT["pieces"].index(role)
            if not closed:
                result["unclosed"].append([x, y])
            elif not fit:
                result["unfit"].append([x, y])
            if wall_set.get("shade") is not None:
                casters[cell] = floor
        elif cell not in room.hidden:
            role, substitute = front_choice(room.front_neighbors(cell), room.front_floor(cell))
            present = wall_set["regions"]
            index = FRONT["pieces"].index(role) if role else -1
            if index not in present:
                result["substituted"] += 1
                alternate = FRONT["pieces"].index(substitute) if substitute else -1
                index = alternate if alternate in present else wall_set["fallback"]
            result["pieces"][y][x] = index

    shade = BOX["shade"]
    if casters:
        # An eligible caster must consider the receiving cell part of its own floor.
        faces = {(dx, dy): bit for bit, (dx, dy) in OFFSETS.items()}
        reverse = {bit: faces[-dx, -dy] for bit, (dx, dy) in OFFSETS.items()}
        for x, y in sorted(room.inside, key=lambda cell: (cell[1], cell[0])):
            sources = {bit: neighbor((x, y), bit) for bit in shade["from"]}
            sources = {bit: cell for bit, cell in sources.items() if casters.get(cell, 0) & reverse[bit]}
            if not sources:
                continue
            role = shade["cast"].get(str(sum(sources)))
            if role is None:
                role = shade["cast"][str(sum(bit for bit in sources if bit in SIDES))]
            result["shades"].append({"at": [x, y], "set": room.walls[next(iter(sources.values()))], "piece": shade["roles"].index(role)})
    return result
