"""Side-by-side sheets for the user: Wave 5 left, method right, 2x nearest. Run from docs/design/light-height/exp."""
from PIL import Image, ImageDraw, ImageFont
font = ImageFont.truetype('/System/Library/Fonts/AppleSDGothicNeo.ttc', 26)
B = 'Wave 5 (기준)'
SHEETS = {
    'light': [('base-front', B), ('mood-front', '빛 1 · 방 전체 색'), ('base-front', B), ('candles-front', '빛 2 · 촛대 빛')],
    'height': [('base-front', B), ('outside-front', '높이 1 · 바깥 바닥'), ('base-front', B), ('edge-front', '높이 2 · 벽 밑단'),
               ('base-dais', B), ('dais-dais', '높이 3 · 한 칸 단 (모형)')],
    'behind': [('base-behind', B + ' · 통째로 가려짐'), ('sil-behind', '가림 1 · 실루엣'), ('outline-behind', '가림 2 · 윤곽'),
               ('fade-behind', '가림 3 · 앞 벽 옅게'), ('base-behind2', B + ' · 반쯤 가려짐'), ('sil-behind2', '가림 1 · 실루엣'),
               ('base-behind2', B + ' · 반쯤 가려짐'), ('fade-behind2', '가림 3 · 앞 벽 옅게')],
    'combo': [('base-front', B), ('combo-front', '함께 · 바깥 바닥 + 촛대 빛 + 앞 벽 옅게'),
              ('base-behind2', B), ('combo-behind2', '함께 · 바깥 바닥 + 촛대 빛 + 앞 벽 옅게')],
}
for name, items in SHEETS.items():
    sheet = Image.new('RGB', (1940, (len(items) + 1) // 2 * 590), (24, 24, 28))
    draw = ImageDraw.Draw(sheet)
    for i, (file, label) in enumerate(items):
        x, y = (i % 2) * 980, (i // 2) * 590
        sheet.paste(Image.open(f'raw/{file}.png').convert('RGB').resize((960, 540), Image.NEAREST), (x, y + 44))
        draw.text((x + 6, y + 6), label, fill=(255, 230, 120), font=font)
    sheet.save(f'{name}.png')
