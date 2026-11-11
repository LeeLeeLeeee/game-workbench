"""Compare the old B route with the final key-pose redraw at equal scale."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
old = Image.open(HERE.parent / '2026-11-08-rig-vs-keyposes/keyposes/walk/sheet.png').convert('RGBA')
new = Image.open(HERE / 'walk/sheet.png').convert('RGBA')
frames = [Image.open(HERE / 'shared/original.png').convert('RGBA'),
          Image.open(HERE / 'shared/base.png').convert('RGBA')]
labels = ['Registered original', 'Working Base']
for frame in (3, 7):
    box = ((frame-1)*96, 0, frame*96, 84)
    frames.extend([old.crop(box), new.crop(box)])
    labels.extend([f'Previous B / f{frame}', f'New key poses / f{frame}'])
font = ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial.ttf', 16)
out = Image.new('RGB', (6*308, 505), '#e5e2d9')
draw = ImageDraw.Draw(out)
for i, (frame, label) in enumerate(zip(frames, labels)):
    x = i*308+10
    draw.text((x, 6), label, font=font, fill='#253039')
    scaled = frame.resize((288, 252), Image.Resampling.NEAREST)
    out.paste(scaled, (x, 30), scaled)
    crop = frame.crop((28,48,86,84)).resize((290,180), Image.Resampling.NEAREST)
    out.paste(crop, (x, 310), crop)
out.save(HERE / 'walk/manager-old-vs-new-keyposes.png')
