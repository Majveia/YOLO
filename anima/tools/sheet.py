# python3 tools/sheet.py out.png cols img1.png img2.png ...   → a labelled contact sheet
import sys, os
from PIL import Image, ImageDraw
out, cols, files = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
ims = [(os.path.splitext(os.path.basename(f))[0], Image.open(f).convert('RGB')) for f in files]
w, h = ims[0][1].size
rows = (len(ims) + cols - 1) // cols
S = Image.new('RGB', (w * cols, h * rows))
d = ImageDraw.Draw(S)
for i, (name, im) in enumerate(ims):
    x, y = (i % cols) * w, (i // cols) * h
    S.paste(im.resize((w, h)), (x, y))
    d.text((x + 8, y + 6), name, fill=(255, 220, 120))
S.save(out)
print('ok', out, S.size)
