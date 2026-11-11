"""Render all source poses and actual Aseprite exports for visual review."""
import json
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent
DATA = json.loads((ROOT / 'comparison-data.json').read_text())
OUT = ROOT / 'manager' / 'contact'
OUT.mkdir(parents=True, exist_ok=True)
NAMES = [('source', 'Source PNG'), ('sol', 'Sol previous'),
         ('sonnet', 'Sonnet 5.5'), ('opus', 'Opus 5.5')]

for motion, items in DATA.items():
    for theme, background in [('dark', '#292e36'), ('light', '#e7e6df')]:
        contact = Image.new('RGB', (1536, 1420), background)
        draw = ImageDraw.Draw(contact)
        ink = '#e6eaf0' if theme == 'dark' else '#202733'
        for column, (name, title) in enumerate(NAMES):
            draw.text((column * 384 + 12, 8), title, fill=ink)
            item = items[name]
            for frame in range(4):
                if not item['frames']:
                    continue
                image = Image.open(ROOT / item['frames'][frame]).convert('RGBA')
                scale = min(368 / image.width, 320 / image.height)
                size = (round(image.width * scale), round(image.height * scale))
                method = Image.Resampling.LANCZOS if name == 'source' else Image.Resampling.NEAREST
                image = image.resize(size, method)
                x = column * 384 + (384 - image.width) // 2
                y = 28 + frame * 348 + (336 - image.height) // 2
                contact.paste(image, (x, y), image)
                draw.text((column * 384 + 12, 28 + frame * 348),
                          f'{motion} / pose {frame + 1}', fill=ink)
        contact.save(OUT / f'{motion}-{theme}.png')

for theme, background in [('dark', '#292e36'), ('light', '#e7e6df')]:
    native = Image.new('RGB', (536, 6 * 144), background)
    draw = ImageDraw.Draw(native)
    ink = '#e6eaf0' if theme == 'dark' else '#202733'
    row = 0
    for name in ['sonnet', 'opus']:
        for motion in DATA:
            sheet = ROOT / name / motion / 'sheet.png'
            if sheet.exists():
                image = Image.open(sheet).convert('RGBA')
                draw.text((12, row * 144 + 5), f'{name} / {motion} / native pixels', fill=ink)
                native.paste(image, (12, row * 144 + 24), image)
            row += 1
    native.save(OUT / f'native-{theme}.png')

print(OUT)
