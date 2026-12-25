"""Pixel art of the town view. Needs Pillow, numpy and scipy, which the app itself does not.

python scripts/sprites.py cut NAME SIZE SHEET.png [SHEET.png ...]
    Restores the true pixels of generated sheets and saves them as art/NAME.png, one cell per figure.
    SIZE: how large a drawn pixel is in the sheet, or in each sheet: 4,5. With @ in front the figures are people: their
    heads are lined up.
python scripts/sprites.py
    Writes workspace/sprites.js from art/*.png and art/moves.json.

A picture model draws "pixels" of uneven size (7 to 8 of its own) with noise inside. Cutting on a fixed grid smears the
eyes, so cut() follows the edges of the colours: of all ways to divide a figure into columns and rows of about the right
size it takes the one that runs along the most edges.
"""
import base64
import io
import json
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / "art"
TARGET = ROOT / "workspace" / "sprites.js"
WIDTH = 1024  # of the picture with all strips


def figures(path):
    """The figures of a sheet in reading order as (colours, what belongs to it, distance from the ground line of its row)."""
    sheet = np.asarray(Image.open(path).convert("RGB")).astype(float)
    ground = np.median(sheet[:8].reshape(-1, 3), 0)
    solid = np.abs(sheet - ground).sum(2) > 150
    label, count = ndimage.label(solid, np.ones((3, 3)))
    boxes = ndimage.find_objects(label)
    main = [i for i in range(1, count + 1) if boxes[i - 1][1].stop - boxes[i - 1][1].start > len(sheet) * .11]
    # Marks that fly off a figure (sparks, a sweat drop) go, as a group, with the nearest one. All look to the right and
    # sparks fly off in front, so a figure that stands right of them has to be much nearer.
    body = np.isin(label, main)
    owner, loose = np.where(body, label, 0), solid & ~body
    groups, count = ndimage.label(ndimage.binary_dilation(loose, iterations=len(sheet) // 90))
    away = {number: ndimage.distance_transform_edt(label != number) for number in main}
    for group in range(1, count + 1):
        mine = loose & (groups == group)
        x = np.where(mine)[1].mean()
        owner[mine] = min(main, key=lambda n: away[n][mine].min() * (2 if boxes[n - 1][1].start > x else 1))
    found = []
    for number in main:
        own = owner == number
        ys, xs = np.where(own)
        found.append((ys.min(), ys.max() + 1, xs.min(), xs.max() + 1, own))
    rows = []
    for figure in sorted(found):
        # Figures of a row overlap in height.
        row = next((r for r in rows if figure[0] < r[0][1] and r[0][0] < figure[1]), None)
        rows.append([figure]) if row is None else row.append(figure)
    out = []
    for row in rows:
        floor = np.median([f[1] for f in row])
        for top, bottom, left, right, own in sorted(row, key=lambda f: f[2]):
            box = slice(top, bottom), slice(left, right)
            out.append((sheet[box], own[box], floor - bottom, ground))
    return out


def lines(edge, size):
    """Where to cut an axis: spacing near size, along the strongest edges."""
    end = len(edge) + 1
    edge = np.concatenate([[0], edge, [0]])
    edge = np.minimum(edge / (np.percentile(edge, 97) + 1e-9), 1.5)
    low, high = int(size * .62), int(np.ceil(size * 1.4))
    best, back = np.full(end + 1, -1e9), np.zeros(end + 1, int)
    best[:low] = 0
    for at in range(low, end):
        for step in range(low, min(high, at) + 1):
            value = best[at - step] + edge[at] - ((step - size) / size) ** 2 * 6
            if value > best[at]:
                best[at], back[at] = value, at - step
    at = end - low + int(np.argmax(best[end - low:end]))
    out = [at]
    while at >= low:
        at = back[at]
        out.append(at)
    out = sorted(out)
    if out[0] > size * .4:
        out.insert(0, 0)
    if end - 1 - out[-1] > size * .4:
        out.append(end - 1)
    return out


def restore(colours, own, ground, size):
    """The figure with one pixel per drawn pixel."""
    picture = np.where(own[..., None], colours, ground)
    across = np.minimum(np.abs(np.diff(picture, axis=1)).sum(2), 300).sum(0)
    down = np.minimum(np.abs(np.diff(picture, axis=0)).sum(2), 300).sum(1)
    xs, ys = lines(across, size), lines(down, size)
    out = np.zeros((len(ys) - 1, len(xs) - 1, 4), np.uint8)
    for j, (top, bottom) in enumerate(zip(ys, ys[1:])):
        for i, (left, right) in enumerate(zip(xs, xs[1:])):
            a, b = max(1, (bottom - top) // 5), max(1, (right - left) // 5)  # the rim of a drawn pixel is blurred
            box = slice(top + a, bottom - a), slice(left + b, right - b)
            inside = own[box]
            if inside.mean() >= .5:
                out[j, i] = (*np.median(colours[box][inside], 0), 255)
    # What the ground has more of than any drawing here (green or magenta) has leaked in from it.
    red, green, blue = (out[..., i].astype(int) for i in range(3))
    leak = green - np.maximum(red, blue) if ground[1] > 128 else np.minimum(red, blue) - green
    leak = np.maximum(0, leak - 12)
    for i in [1] if ground[1] > 128 else [0, 2]:
        out[..., i] = out[..., i] - leak
    return out


def flatten(cells, colours):
    """The same few colours for all cells."""
    dots = np.concatenate([c[c[..., 3] > 0][:, :3] for c in cells])
    strip = Image.fromarray(dots[None]).quantize(colours, Image.Quantize.MEDIANCUT, kmeans=4, dither=Image.Dither.NONE)
    table = np.array(strip.getpalette()[:colours * 3], np.uint8).reshape(-1, 3)
    flat, at = table[np.asarray(strip)[0]], 0
    for cell in cells:
        solid = cell[..., 3] > 0
        cell[solid, :3] = flat[at:at + solid.sum()]
        at += solid.sum()
    return cells


def head(cell, model):
    """Where the head of the first figure, model, is found in this one: how far to move the cell to the right to line them up."""
    top = model[:int(len(model) * .5)]
    best = -1, 0
    for dy in range(-8, max(1, len(cell) - len(top)) + 8):
        for dx in range(cell.shape[1] - top.shape[1] - 14, 15):
            y0, x0 = max(0, dy), max(0, dx)
            y1, x1 = min(len(cell), dy + len(top)), min(cell.shape[1], dx + top.shape[1])
            if y1 - y0 < 12 or x1 - x0 < 12:
                continue
            a, b = cell[y0:y1, x0:x1].astype(int), top[y0 - dy:y1 - dy, x0 - dx:x1 - dx].astype(int)
            same = (a[..., 3] > 0) & (b[..., 3] > 0) & (np.abs(a - b).sum(2) < 60)
            best = max(best, (int(same.sum()), -dx))
    return best[1]


def cut(name, size, sheets, colours=48):
    people, sizes = size[0] == "@", [float(s) for s in size.lstrip("@").split(",")]
    cells, lifts = [], []
    for sheet, size in zip(sheets, sizes if len(sizes) > 1 else sizes * len(sheets)):
        for picture, own, lift, ground in figures(sheet):
            cells.append(restore(picture, own, ground, size))
            lifts.append(max(0, round(lift / size)))
    flatten(cells, colours)
    feet = [np.where(c[-4:, :, 3].any(0))[0] for c in cells]
    middle = [int(f[0] + f[-1] + 1) // 2 for f in feet]  # a figure stands in the middle of its cell
    lefts = [head(c, cells[0]) - middle[0] for c in cells] if people else [-m for m in middle]
    half = max(max(-l, l + c.shape[1]) for c, l in zip(cells, lefts))
    height = max(len(c) + lift for c, lift in zip(cells, lifts))
    out = Image.new("RGBA", (2 * half * len(cells), height))
    for i, (cell, lift, left) in enumerate(zip(cells, lifts, lefts)):
        out.paste(Image.fromarray(cell), (i * 2 * half + half + left, height - lift - len(cell)))
    out.quantize(colours + 1, Image.Quantize.FASTOCTREE).save(ART / (name + ".png"), optimize=True)
    print(name, len(cells), "figures in cells of", 2 * half, "x", height)


def breathe(cell, at=.62):
    """Everything above the waist one pixel lower."""
    ys = np.where(cell[..., 3].any(1))[0]
    waist = int(ys[0] + (ys[-1] - ys[0]) * at)
    out = cell.copy()
    out[1:waist + 1] = cell[:waist]
    out[0] = 0
    return out


def grow(cell):
    """Half as large again: Scale3x, which keeps edges sharp and slopes smooth, then every second pixel."""
    h, w = cell.shape[:2]
    p = np.pad(cell, ((1, 1), (1, 1), (0, 0)), "edge").copy().view(np.uint32)[..., 0]
    a, b, c, d, e, f, g, h_, i = (p[1 + y:h + 1 + y, 1 + x:w + 1 + x] for y in (-1, 0, 1) for x in (-1, 0, 1))
    out, clear = np.kron(e, np.ones((3, 3), np.uint32)), (b != h_) & (d != f)
    for y, x, where, value in (
            (0, 0, d == b, d), (0, 1, (d == b) & (e != c) | (b == f) & (e != a), b), (0, 2, b == f, f),
            (1, 0, (d == b) & (e != g) | (d == h_) & (e != a), d), (1, 2, (b == f) & (e != i) | (h_ == f) & (e != c), f),
            (2, 0, d == h_, d), (2, 1, (d == h_) & (e != i) | (h_ == f) & (e != g), h_), (2, 2, h_ == f, f)):
        out[y::3, x::3] = np.where(clear & where, value, out[y::3, x::3])
    out = out[::2, ::2]
    return np.ascontiguousarray(out).view(np.uint8).reshape(*out.shape, 4)


def strips():
    """{name: (frames per second, [frame, ...])}. moves.json says which cells make up a move:
    "name" or "name~" (breathing) or "name>2^3" (2 to the right, 3 up). Cells under "grow" were drawn too small."""
    plan, out = json.loads((ART / "moves.json").read_text("utf-8")), {}
    for sheet, info in plan.items():
        info = {**plan.get(info.get("like"), {}), **info}
        picture = np.asarray(Image.open(ART / (sheet + ".png")).convert("RGBA"))
        width = picture.shape[1] // len(info["cells"])
        cells = {name: picture[:, i * width:(i + 1) * width] for i, name in enumerate(info["cells"])}
        cells.update({name: grow(cells[name]) for name in info.get("grow", ())})
        for move, (speed, *frames) in info["moves"].items():
            strip, (w, h) = [], info.get("size") or cells[frames[0]].shape[1::-1]
            for text in frames:
                name, soft, right, up = re.fullmatch(r"([^~>^]+)(~?)(?:>(-?\d+))?(?:\^(-?\d+))?", text).groups()
                cell = breathe(cells[name]) if soft else cells[name]
                nudge = info.get("nudge", {}).get(name, [0, 0])
                dx = (w - cell.shape[1]) // 2 + int(right or 0) + nudge[0]
                dy = h - cell.shape[0] - int(up or 0) - nudge[1]
                frame, ys, xs = np.zeros((h, w, 4), np.uint8), *np.where(cell[..., 3] > 0)
                if ys.min() + dy < 0 or ys.max() + dy >= h or xs.min() + dx < 0 or xs.max() + dx >= w:
                    raise SystemExit(f"{sheet}.{move}: {text} leaves its {w}x{h} cell")
                frame[ys + dy, xs + dx] = cell[ys, xs]
                strip.append(frame)
            if "size" not in info:  # things have no common cell
                ys, xs = np.where(np.any([f[..., 3] > 0 for f in strip], 0))
                strip = [np.pad(f[ys.min():, xs.min():xs.max() + 1], ((0, 0), (1, 1), (0, 0))) for f in strip]
            out[f"{sheet}.{move}"] = speed, strip
    return out


def build():
    all_strips = sorted(strips().items(), key=lambda s: (-s[1][1][0].shape[0], s[0]))
    where, places, x, y, tall = {}, [], 0, 0, 0
    for name, (speed, strip) in all_strips:  # a pixel of air between them, or a neighbour shows at sizes in between
        h, w = strip[0].shape[:2]
        if x + w * len(strip) > WIDTH:
            x, y, tall = 0, y + tall + 1, 0
        places.append((strip, x, y))
        where[name] = [x, y, w, h, len(strip), speed]
        x, tall = x + w * len(strip) + 1, max(tall, h)
    picture = np.zeros((y + tall, WIDTH, 4), np.uint8)
    for strip, x, y in places:
        for i, frame in enumerate(strip):
            h, w = frame.shape[:2]
            picture[y:y + h, x + i * w:x + (i + 1) * w] = frame
    file = io.BytesIO()
    Image.fromarray(picture).save(file, "PNG", optimize=True)
    TARGET.write_text(
        "// Written by scripts/sprites.py from art/. Do not edit.\n"
        "// at: name -> [x, y, width, height, frames, frames per second]\n"
        f"const SPRITES={{width:{WIDTH},height:{len(picture)},at:{json.dumps(where, separators=(',', ':'))},\n"
        f"src:'data:image/png;base64,{base64.b64encode(file.getvalue()).decode()}'}};\n", "utf-8", newline="\n")
    print(len(where), "strips,", TARGET.stat().st_size // 1024, "KB,", WIDTH, "x", len(picture))


if __name__ == "__main__":
    if sys.argv[1:2] == ["cut"]:
        cut(sys.argv[2], sys.argv[3], sys.argv[4:])
    else:
        build()
