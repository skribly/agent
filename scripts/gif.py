#!/usr/bin/env python3
"""Builds a GIF from the frames of a screencast (scripts/recordings.mjs).

Usage: python3 scripts/gif.py <frames.json> <out.gif> <max fps> <width> <colours>

frames.json: {"end": <end time>, "frames": [{"file": "...png", "t": <time in s>}, ...]}. Frames arrive only when the
picture changes, so each one lasts until the next. Frames closer than 1/fps are dropped and the last of each 1/fps
window is kept; one shared palette comes from a sample of the frames (no flicker), there is no dithering (flat
interface colours make a smaller file), Pillow writes only the changed rectangle of each frame, and frame durations
are rounded to hundredths of a second, the unit GIF counts in.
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

    picked = []
    for f in raw:
        if picked and f["t"] - picked[-1]["t"] < step:
            picked[-1] = {"file": f["file"], "t": picked[-1]["t"]}
        else:
            picked.append(dict(f))
    durations = []
    for i, f in enumerate(picked):
        nxt = picked[i + 1]["t"] if i + 1 < len(picked) else end
        durations.append(max(int(round((nxt - f["t"]) * 100)) * 10, 20))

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
