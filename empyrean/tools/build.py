#!/usr/bin/env python3
"""Inline EMPYREAN into one self-contained HTML file.

usage: python3 tools/build.py [out.html]
"""
import base64, json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'src')


def read(*p):
    with open(os.path.join(SRC, *p), encoding='utf-8') as f:
        return f.read()


def shaders():
    out = {}
    d = os.path.join(SRC, 'glsl')
    for fn in sorted(os.listdir(d)):
        if not fn.endswith('.glsl'):
            continue
        txt = read('glsl', fn)
        if '//@@' in txt:
            parts = re.split(r'^//@@\s*(\w+)\s*$', txt, flags=re.M)
            for i in range(1, len(parts), 2):
                out[parts[i]] = parts[i + 1].strip() + '\n'
        else:
            out[fn[:-5]] = txt
    return 'window.SHADERS = ' + json.dumps(out, separators=(',', ':')) + ';\n'


def fonts_css():
    def b64(fn):
        with open(os.path.join(SRC, 'fonts', fn), 'rb') as f:
            return base64.b64encode(f.read()).decode('ascii')
    return (
        "@font-face{font-family:'Cinzel';font-weight:400 900;font-display:block;"
        f"src:url(data:font/woff2;base64,{b64('cinzel.woff2')}) format('woff2');}}\n"
        "@font-face{font-family:'Cormorant';font-style:italic;font-weight:300 700;font-display:block;"
        f"src:url(data:font/woff2;base64,{b64('cormorant-italic.woff2')}) format('woff2');}}\n"
    )


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'index.html')
    tpl = read('template.html')
    dsp = read('js', 'score.js') + '\n' + read('js', 'synth.js')
    app = '\n'.join([shaders(), read('js', 'audio.js'), read('js', 'gl.js'), read('js', 'director.js'), read('js', 'main.js')])
    html = (tpl.replace('/*FONTS*/', fonts_css())
               .replace('/*STYLE*/', read('style.css'))
               .replace('/*DSP*/', dsp)
               .replace('/*APP*/', app))
    with open(out, 'w', encoding='utf-8') as f:
        f.write(html)
    print(f'wrote {out} ({len(html.encode("utf-8")) / 1024:.0f} KB)')


if __name__ == '__main__':
    main()
