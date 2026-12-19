# © 2026 Emmanuel Surace (Garadron). Uso gratuito non commerciale: vedi LICENSE e LICENZA.md.
"""Builds every icon file from the chosen drawing of Spillo Pio (docs/storia/spillo-pio-icona.png).

The big sizes use the whole drawing; the small ones (16-32 px) use a tighter crop on the face, so the two different
eyes (one all black, one green) stay readable in the taskbar. Then run collegamento.py to refresh the shortcuts.

    python -I spillis\\fai_icona.py [crop_for_small_sizes, default 0.62]
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'docs', 'storia', 'spillo-pio-icona.png')


def rounded(im, radius=0.22):
    size = im.size[0]
    mask = Image.new('L', (size * 4, size * 4), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, size * 4 - 1, size * 4 - 1], radius=int(size * 4 * radius), fill=255)
    out = im.convert('RGBA')
    out.putalpha(mask.resize((size, size), Image.LANCZOS))
    return out


def crop_centre(im, frac, up=0.0):
    w, h = im.size
    s = int(min(w, h) * frac)
    cx, cy = w // 2, int(h // 2 - h * up)
    return im.crop((cx - s // 2, cy - s // 2, cx - s // 2 + s, cy - s // 2 + s))


def main():
    frac = float(sys.argv[1]) if len(sys.argv) > 1 else 0.62
    up = float(sys.argv[2]) if len(sys.argv) > 2 else 0.04
    src = Image.open(SRC).convert('RGB')
    full = src.resize((1024, 1024), Image.LANCZOS)
    face = crop_centre(src, frac, up).resize((1024, 1024), Image.LANCZOS)
    sizes = {}
    for s in (256, 128, 64, 48):
        sizes[s] = rounded(full.resize((s, s), Image.LANCZOS))
    for s in (32, 24, 16):
        small = face.resize((s, s), Image.LANCZOS).filter(ImageFilter.UnsharpMask(radius=1, percent=60, threshold=2))
        sizes[s] = rounded(small, 0.18)
    big = sizes[256]
    big.save(os.path.join(ROOT, 'spillis.ico'), sizes=[(s, s) for s in sorted(sizes)],
             append_images=[sizes[s] for s in sorted(sizes) if s != 256])
    rounded(full).save(os.path.join(ROOT, 'spillis.png'))
    sizes[256].save(os.path.join(ROOT, 'spillis', 'static', 'icona.png'))
    full.resize((512, 512), Image.LANCZOS).save(os.path.join(ROOT, 'spillis', 'static', 'spillo-pio.png'))
    # a preview of the small sizes, to check the eyes
    sheet = Image.new('RGBA', (16 + 24 + 32 + 48 + 64 + 6 * 12, 64 + 24), (40, 40, 40, 255))
    x = 12
    for s in (16, 24, 32, 48, 64):
        sheet.paste(sizes[s], (x, 12), sizes[s])
        x += s + 12
    sheet.resize((sheet.width * 4, sheet.height * 4), Image.NEAREST).save(os.path.join(ROOT, 'docs', 'storia', 'misure-piccole.png'))
    print('icona fatta:', ', '.join(str(s) for s in sorted(sizes)))


if __name__ == '__main__':
    main()
