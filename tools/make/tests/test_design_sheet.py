import json
import subprocess
import sys
from pathlib import Path

import pytest
from PIL import Image

import design_sheet
import status


def test_status_metadata_can_load_without_image_libraries():
    result = subprocess.run(
        [sys.executable, "-S", "-c", "from design_sheet import references"],
        cwd=Path(design_sheet.__file__).parent, capture_output=True, text=True,
    )
    assert result.returncode == 0, result.stderr


def sheet(d):
    folder = d / "01-design"
    folder.mkdir(exist_ok=True)
    image = Image.new("RGBA", (120, 80))
    image.paste((60, 80, 100, 255), (10, 10, 50, 70))
    image.paste((200, 100, 30, 255), (80, 10, 110, 40))
    file = folder / "design-v1.png"
    image.save(file)
    return file


def test_main_is_lossless_and_studies_stay_out_of_pixel_input(char_dir):
    source = sheet(char_dir)
    before = source.read_bytes()
    main = design_sheet.extract(char_dir, "design-v1", (0, 0, 60, 80))
    image = Image.open(main)
    assert image.size == (60, 80)
    assert image.tobytes() == Image.open(source).crop((0, 0, 60, 80)).tobytes()
    assert source.read_bytes() == before
    selected = main.relative_to(char_dir).as_posix()
    progress = {"steps": {"01-design": {"outputs": [{"file": selected}]}}}
    inputs = status.input_files(progress, "02-pixel", char_dir)
    assert inputs == [selected, "01-design/design-v1.main.json", "01-design/design-v1.png"]
    assert "01-design/design-v1.png" in status.input_files(progress, "04-touch", char_dir)
    with pytest.raises(FileExistsError):
        design_sheet.extract(char_dir, "design-v1", (0, 0, 60, 80))


def test_changed_or_missing_sheet_cannot_silently_guide_touch_up(char_dir):
    source = sheet(char_dir)
    main = design_sheet.extract(char_dir, "design-v1", (0, 0, 60, 80))
    selected = main.relative_to(char_dir).as_posix()
    source.write_bytes(b"changed")
    with pytest.raises(ValueError, match="바뀌었습니다"):
        design_sheet.references(char_dir, selected)
    record = main.with_suffix(".json")
    data = json.loads(record.read_text())
    data["sheet"] = "../outside.png"
    record.write_text(json.dumps(data))
    with pytest.raises(ValueError, match="폴더 밖"):
        design_sheet.references(char_dir, selected)
    record.unlink()
    with pytest.raises(FileNotFoundError):
        design_sheet.references(char_dir, selected)


@pytest.mark.parametrize("box", [(-1, 0, 50, 80), (0, 0, 121, 80), (0, 0, 0, 80), (0, 0, 5, 5)])
def test_invalid_or_empty_crop_creates_nothing(char_dir, box):
    sheet(char_dir)
    with pytest.raises(ValueError):
        design_sheet.extract(char_dir, "design-v1", box)
    assert not (char_dir / "01-design/design-v1.main.png").exists()


def test_single_image_designs_keep_existing_behavior(char_dir):
    assert design_sheet.references(char_dir, "01-design/design-v1.png") == []


def test_three_variants_on_one_sheet_become_three_candidates(char_dir):
    """2026-11-18: one generated image holds three drafts side by side; each is cut into its own design-v<k>.main.png,
    all linked to the same sheet (and the sheet name is checked like a design name)."""
    folder = char_dir / "01-design"
    folder.mkdir(exist_ok=True)
    image = Image.new("RGBA", (300, 100))
    for i, colour in enumerate([(60, 80, 100, 255), (200, 100, 30, 255), (40, 160, 70, 255)]):
        image.paste(colour, (i * 100 + 20, 20, i * 100 + 80, 90))
    image.save(folder / "sheet-v1.png")
    mains = [design_sheet.extract(char_dir, f"design-v{k + 1}", (k * 100, 0, 100, 100), sheet="sheet-v1") for k in range(3)]
    assert [m.name for m in mains] == ["design-v1.main.png", "design-v2.main.png", "design-v3.main.png"]
    assert [Image.open(m).getpixel((50, 50)) for m in mains] == [(60, 80, 100, 255), (200, 100, 30, 255), (40, 160, 70, 255)]
    assert {json.loads(m.with_suffix(".json").read_text())["sheet"] for m in mains} == {"01-design/sheet-v1.png"}
    assert design_sheet.references(char_dir, mains[1].relative_to(char_dir).as_posix())[1] == "01-design/sheet-v1.png"
    with pytest.raises(ValueError):
        design_sheet.extract(char_dir, "design-v4", (0, 0, 10, 10), sheet="../elsewhere")
