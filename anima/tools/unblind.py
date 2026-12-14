# python3 tools/unblind.py <realm> <round> <verdicts.json>  → which side won each pair, and the tally
import sys, os, json
realm, rnd, vf = sys.argv[1], sys.argv[2], sys.argv[3]
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
key = json.load(open(os.path.join(root, 'qa/blind', realm, rnd, '.key.json')))
ver = json.load(open(vf))
won = 0
for p in sorted(key):
    v = str(ver.get(p, '?')).strip().upper()[:1]
    w = v == key[p]['candidate']
    won += w
    print(f"{p}: judged {v} · candidate was {key[p]['candidate']} · {'ANIMA WINS' if w else 'EMPYREAN WINS'} · {key[p]['candidate_file']} vs {key[p]['reference_file']}")
print(f'ANIMA won {won} of {len(key)}')
