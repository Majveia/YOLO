# Blind side-by-side pairs: each candidate frame vs an EMPYREAN reference frame, sides randomised.
#   python3 tools/blind.py <realm> <round> [candidate.png ...]
# Candidates default to qa/shots/<realm>/<round>_*.png. Writes qa/blind/<realm>/<round>/pair_NN.png and a sealed
# key (.key.json). Judge every pair first, write verdicts.json ({"pair_01": "A" | "B", ...}), then run unblind.py.
import sys, os, glob, json, secrets
from PIL import Image, ImageDraw, ImageFont
realm, rnd = sys.argv[1], sys.argv[2]
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
cands = sys.argv[3:] or sorted(glob.glob(os.path.join(root, 'qa/shots', realm, rnd + '_*.png')))
refs = sorted(glob.glob(os.path.join(root, 'qa/reference', '*.png')))
if not cands or not refs: sys.exit('no candidates or references')
out = os.path.join(root, 'qa/blind', realm, rnd); os.makedirs(out, exist_ok=True)
for f in glob.glob(os.path.join(out, 'pair_*.png')): os.remove(f)
W, H, G = 1024, 576, 40
try: font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 26)
except Exception: font = ImageFont.load_default()
order = list(range(len(refs))); secrets.SystemRandom().shuffle(order)
key = {}
for i, c in enumerate(cands):
    r = refs[order[i % len(refs)]]
    cand_left = secrets.randbelow(2) == 0
    L, R = (c, r) if cand_left else (r, c)
    S = Image.new('RGB', (W * 2 + G, H + 44), (12, 12, 12))
    for j, f in enumerate((L, R)):
        im = Image.open(f).convert('RGB').resize((W, H), Image.LANCZOS)
        S.paste(im, (j * (W + G), 44))
    d = ImageDraw.Draw(S)
    d.text((W // 2 - 8, 8), 'A', fill=(235, 235, 235), font=font)
    d.text((W + G + W // 2 - 8, 8), 'B', fill=(235, 235, 235), font=font)
    name = 'pair_%02d' % (i + 1)
    S.save(os.path.join(out, name + '.png'))
    key[name] = {'candidate': 'A' if cand_left else 'B', 'candidate_file': os.path.relpath(c, root), 'reference_file': os.path.relpath(r, root)}
json.dump(key, open(os.path.join(out, '.key.json'), 'w'), indent=1)
print('\n'.join(os.path.relpath(os.path.join(out, n + '.png'), root) for n in sorted(key)))
