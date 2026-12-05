#!/usr/bin/env python3
"""Składa GIF z klatek screencastu (scripts/recordings.mjs).

Użycie: python3 scripts/gif.py <frames.json> <wyjście.gif> <maks. fps> <szerokość> <kolory>

frames.json: {"end": <czas końca>, "frames": [{"file": "...png", "t": <czas w s>}, ...]} — klatki przychodzą tylko
przy zmianie obrazu, więc każda trwa do następnej. Klatki bliższe niż 1/fps są pomijane (zostaje ostatnia), jedna
wspólna paleta z próbki klatek (bez migotania), bez ditheringu (płaskie kolory interfejsu = mniejszy plik), a Pillow
zapisuje tylko zmieniony prostokąt każdej klatki.
"""
import json
import sys

from PIL import Image


def main() -> None:
    src, dst = sys.argv[1], sys.argv[2]
    fps, width, colors = int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5])
    data = json.load(open(src))
    raw = data["frames"]
    end = float(data["end"])
    step = 1.0 / fps

    # Wybór klatek: zostaje ostatnia z każdego okna 1/fps.
    picked = []
    for f in raw:
        if picked and f["t"] - picked[-1]["t"] < step:
            picked[-1] = {"file": f["file"], "t": picked[-1]["t"]}
        else:
            picked.append(dict(f))
    durations = []
    for i, f in enumerate(picked):
        nxt = picked[i + 1]["t"] if i + 1 < len(picked) else end
        durations.append(max(int(round((nxt - f["t"]) * 100)) * 10, 20))  # GIF liczy w setnych sekundy

    def load(path: str) -> Image.Image:
        im = Image.open(path).convert("RGB")
        if im.width != width:
            im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
        return im

    frames = [load(f["file"]) for f in picked]
    sample = frames[:: max(1, len(frames) // 12)][:12]
    sheet = Image.new("RGB", (width, sum(f.height for f in sample)))
    y = 0
    for f in sample:
        sheet.paste(f, (0, y))
        y += f.height
    palette = sheet.quantize(colors=colors, method=Image.Quantize.MEDIANCUT)
    quantized = [f.quantize(palette=palette, dither=Image.Dither.NONE) for f in frames]
    quantized[0].save(dst, save_all=True, append_images=quantized[1:], duration=durations, loop=0, disposal=1)


if __name__ == "__main__":
    main()
