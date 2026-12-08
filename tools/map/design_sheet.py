"""Extract a main sprite without resizing; keep its production sheet linked for touch-up.

One image can hold several candidates (2026-11-18: three variants side by side, `sheet-v<n>.png`): each is cut out with
`--sheet sheet-v<n> --box X Y W H` into its own `design-v<k>.main.png`."""
import argparse
import json
import re
import sys
from pathlib import Path


sys.path.append(str(Path(__file__).resolve().parents[1]))
from _common.files import sha256_file as digest


def extract(d, name, box, sheet=None):
    from PIL import Image

    d = Path(d)
    if not re.fullmatch(r"design-v[1-9][0-9]*", name):
        raise ValueError("design-v<n> 이름이 필요합니다")
    if sheet is not None and not re.fullmatch(r"(sheet|design)-v[1-9][0-9]*", sheet):
        raise ValueError("sheet-v<n> 이름이 필요합니다")
    source = d / "01-design" / f"{sheet or name}.png"
    main = source.with_name(f"{name}.main.png")
    record = main.with_suffix(".json")
    if main.exists() or record.exists():
        raise FileExistsError("기존 본체는 덮지 않습니다")
    image = Image.open(source).convert("RGBA")
    x, y, w, h = box
    if min(x, y) < 0 or min(w, h) <= 0 or x + w > image.width or y + h > image.height:
        raise ValueError("원본 안의 X Y W H를 지정하세요")
    crop = image.crop((x, y, x + w, y + h))
    if crop.getchannel("A").getbbox() is None:
        raise ValueError("본체가 없는 영역입니다")
    crop.save(main)
    record.write_text(json.dumps({
        "sheet": source.relative_to(d).as_posix(), "sheetSha256": digest(source),
        "mainSha256": digest(main), "box": list(box), "sheetSize": list(image.size)
    }, indent=2) + "\n", encoding="utf-8")
    return main


def references(d, selected):
    """Legacy single images have no sheet. Linked sheets must still match the extraction."""
    d = Path(d).resolve()
    main = (d / selected).resolve()
    if not main.is_relative_to(d / "01-design"):
        raise ValueError("디자인 폴더 밖의 후보입니다")
    if not main.name.endswith(".main.png"):
        return []
    record = main.with_suffix(".json")
    data = json.loads(record.read_text(encoding="utf-8"))
    sheet = (d / data["sheet"]).resolve()
    if not sheet.is_relative_to(d / "01-design"):
        raise ValueError("디자인 폴더 밖의 설정 시트입니다")
    if digest(sheet) != data["sheetSha256"] or digest(main) != data["mainSha256"]:
        raise ValueError("본체 추출 후 설정 시트 또는 본체가 바뀌었습니다")
    return [record.relative_to(d).as_posix(), sheet.relative_to(d).as_posix()]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("asset_dir", type=Path)
    parser.add_argument("name")
    parser.add_argument("--box", nargs=4, type=int, required=True, metavar=("X", "Y", "W", "H"))
    parser.add_argument("--sheet", help="the generated image to cut from (default: <name>.png), e.g. sheet-v1")
    args = parser.parse_args()
    print(extract(args.asset_dir, args.name, args.box, args.sheet))
