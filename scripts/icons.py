"""Draws the app icon (the Skribly mark with a terminal and agents) and writes it in the formats of the three systems.

The colours come from the @skribly/ui tokens (tool-agent, fg and bg of the light theme) and are not copied here.
The mark is geometric, so it is drawn straight from rectangles and circles at a scale of 64 to N, with no SVG
rasteriser. The tray icon is the mark alone without the background; build/appx holds the tiles of
the Microsoft Store package. Run: python3 scripts/icons.py
"""
import json
import os
import shutil
import subprocess
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BUILD = os.path.join(ROOT, 'build')
TOKENS = os.path.join(ROOT, 'node_modules', '@skribly', 'ui', 'tokens', 'light.tokens.json')


def token(name: str) -> tuple:
    with open(TOKENS, encoding='utf-8') as f:
        h = json.load(f)[name]['$value'].lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4)) + (255,)


INK = token('fg')
AMBER = token('tool-agent')
PAPER = token('bg')


def mark(size: int, background=True) -> Image.Image:
    s = size / 64
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if background:
        d.rounded_rectangle([0, 0, size - 1, size - 1], radius=int(14 * s), fill=PAPER)
    def rect(x, y, w, h, r, fill):
        d.rounded_rectangle([x * s, y * s, (x + w) * s, (y + h) * s], radius=r * s, fill=fill)
    rect(13, 13, 20, 20, 2.5, AMBER)
    rect(37, 13, 14, 20, 2, INK)
    w = max(1, round(2.4 * s))
    d.line([(40.6 * s, 19.4 * s), (44.2 * s, 23 * s), (40.6 * s, 26.6 * s)], fill=PAPER, width=w, joint='curve')
    d.line([(45.6 * s, 28.4 * s), (48.2 * s, 28.4 * s)], fill=PAPER, width=w)
    rect(13, 37, 38, 7.5, 2, INK)
    rect(13, 48, 19, 6, 2, INK)
    for cx, alpha in ((38.5, 255), (47.5, 140)):
        d.ellipse([(cx - 3) * s, 48 * s, (cx + 3) * s, 54 * s], fill=AMBER[:3] + (alpha,))
    return img


def tile(width: int, height: int) -> Image.Image:
    img = Image.new('RGBA', (width, height), (0, 0, 0, 0))
    size = height if height < 100 else round(height * 0.6)
    logo = mark(size * 4).resize((size, size), Image.LANCZOS)
    img.paste(logo, ((width - size) // 2, (height - size) // 2))
    return img


def main():
    os.makedirs(BUILD, exist_ok=True)
    big = mark(1024)
    big.save(os.path.join(BUILD, 'icon.png'))
    mark(512).save(os.path.join(ROOT, 'src', 'renderer', 'public', 'icon.png')) if os.path.isdir(os.path.join(ROOT, 'src', 'renderer', 'public')) else None
    icons = os.path.join(BUILD, 'icons')
    os.makedirs(icons, exist_ok=True)
    for n in (16, 32, 48, 64, 128, 256, 512):
        mark(n).save(os.path.join(icons, f'{n}x{n}.png'))
    big.save(os.path.join(BUILD, 'icon.ico'), sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    tiles = os.path.join(BUILD, 'appx')
    os.makedirs(tiles, exist_ok=True)
    for name, width, height in (('StoreLogo', 50, 50), ('Square44x44Logo', 44, 44), ('Square150x150Logo', 150, 150), ('Wide310x150Logo', 310, 150)):
        tile(width, height).save(os.path.join(tiles, f'{name}.png'))
    if shutil.which('iconutil'):
        iconset = os.path.join(BUILD, 'icon.iconset')
        os.makedirs(iconset, exist_ok=True)
        for n in (16, 32, 128, 256, 512):
            mark(n).save(os.path.join(iconset, f'icon_{n}x{n}.png'))
            mark(n * 2).save(os.path.join(iconset, f'icon_{n}x{n}@2x.png'))
        subprocess.run(['iconutil', '-c', 'icns', iconset, '-o', os.path.join(BUILD, 'icon.icns')], check=True)
        shutil.rmtree(iconset)
    mark(64, background=False).save(os.path.join(ROOT, 'resources', 'tray.png'))
    mark(32, background=False).save(os.path.join(ROOT, 'resources', 'trayTemplate.png'))


if __name__ == '__main__':
    main()
