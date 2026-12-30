#!/usr/bin/env python3
"""Dumb tile stitcher. Reads a JSON job on stdin, writes PNG + size-capped JPEG, prints JSON metadata.

Job: { "tiles": [{"path","label","badge"}], "title", "subtitle", "outPng", "outJpg",
       "badges": bool, "minDim": int, "maxPixels": int, "jpgMaxBytes": int }
Check mode: python3 stitch.py --check  (job: {"images":[{"path"}], "minDim", "maxPixels"})
verifies each image and prints [{path, ok, width, height, error}].
"""
import json
import math
import os
import sys

from PIL import Image, ImageDraw, ImageFont

Image.MAX_IMAGE_PIXELS = 25_000_000


def check_image(p, min_dim, max_pixels):
    try:
        with Image.open(p) as im:
            im.verify()
        with Image.open(p) as im:
            im.load()
            w, h = im.size
            fmt = im.format
    except Exception as e:  # noqa: BLE001 - report any decode failure
        return {"path": p, "ok": False, "error": "corrupt or unreadable image: %s" % (e.__class__.__name__)}
    if min(w, h) < min_dim:
        return {"path": p, "ok": False, "width": w, "height": h, "format": fmt,
                "error": "image too small: min(w,h)=%d < %d" % (min(w, h), min_dim)}
    if w * h > max_pixels:
        return {"path": p, "ok": False, "width": w, "height": h, "format": fmt,
                "error": "image too large: %dx%d exceeds %d pixels" % (w, h, max_pixels)}
    return {"path": p, "ok": True, "width": w, "height": h, "format": fmt}


def font(size, bold=False):
    names = ["DejaVuSans-Bold.ttf", "LiberationSans-Bold.ttf"] if bold else ["DejaVuSans.ttf", "LiberationSans-Regular.ttf"]
    for n in names:
        for d in ["/usr/share/fonts/truetype/dejavu/", "/usr/share/fonts/truetype/liberation/", "/Library/Fonts/"]:
            if os.path.exists(d + n):
                return ImageFont.truetype(d + n, size)
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def pick_grid(n):
    cols = max(1, math.ceil(math.sqrt(n)))
    return cols, math.ceil(n / cols)


def stitch(job):
    tiles = job["tiles"]
    n = len(tiles)
    min_dim = int(job.get("minDim", 256))
    max_pixels = int(job.get("maxPixels", 25_000_000))
    jpg_max = int(job.get("jpgMaxBytes", 4_800_000))
    badges = bool(job.get("badges", True))
    for t in tiles:
        c = check_image(t["path"], min_dim, max_pixels)
        if not c["ok"]:
            print(json.dumps({"ok": False, "path": t["path"], "error": c["error"]}))
            return 2

    cols, rows = pick_grid(n)
    tile = 512 if n <= 20 else 420
    gap, pad, header_h, label_h = 18, 36, 112, 34
    cell_h = tile + label_h
    W = pad * 2 + cols * tile + (cols - 1) * gap
    H = pad * 2 + header_h + rows * cell_h + (rows - 1) * gap

    bg, line, fg, sub, pill = (10, 15, 28), (92, 76, 44), (242, 232, 206), (140, 165, 195), (198, 162, 92)
    canvas = Image.new("RGB", (W, H), bg)
    draw = ImageDraw.Draw(canvas)
    draw.rectangle([12, 12, W - 13, H - 13], outline=line, width=2)
    f_title, f_sub, f_label, f_badge = font(44, True), font(20), font(20), font(16, True)

    title = str(job.get("title", ""))
    subtitle = str(job.get("subtitle", ""))
    tb = draw.textbbox((0, 0), title, font=f_title)
    draw.text(((W - (tb[2] - tb[0])) // 2, 26), title, fill=fg, font=f_title)
    sb = draw.textbbox((0, 0), subtitle, font=f_sub)
    draw.text(((W - (sb[2] - sb[0])) // 2, 80), subtitle, fill=sub, font=f_sub)

    for i, t in enumerate(tiles):
        r, c = divmod(i, cols)
        in_row = min(cols, n - r * cols)
        row_w = in_row * tile + (in_row - 1) * gap
        x0 = (W - row_w) // 2  # centers a partial last row
        x = x0 + c * (tile + gap)
        y = pad + header_h + r * (cell_h + gap)
        with Image.open(t["path"]) as im:
            im = im.convert("RGB")
            w, h = im.size
            s = min(w, h)
            im = im.crop(((w - s) // 2, (h - s) // 2, (w - s) // 2 + s, (h - s) // 2 + s)).resize((tile, tile), Image.LANCZOS)
        canvas.paste(im, (x, y))
        draw.rectangle([x, y, x + tile - 1, y + tile - 1], outline=line, width=2)
        if badges and t.get("badge"):
            txt = str(t["badge"])
            bb = draw.textbbox((0, 0), txt, font=f_badge)
            bw, bh = bb[2] - bb[0] + 14, bb[3] - bb[1] + 8
            bx, by = x + tile - bw - 8, y + 8
            draw.rounded_rectangle([bx, by, bx + bw, by + bh], radius=6, fill=pill)
            draw.text((bx + 7 - bb[0], by + 4 - bb[1]), txt, fill=bg, font=f_badge)
        label = str(t.get("label", ""))
        lb = draw.textbbox((0, 0), label, font=f_label)
        draw.text((x + (tile - (lb[2] - lb[0])) // 2, y + tile + 6), label, fill=fg, font=f_label)

    canvas.save(job["outPng"], "PNG", optimize=True)
    quality, size = None, None
    for q in [92, 85, 78, 70]:
        canvas.save(job["outJpg"], "JPEG", quality=q, optimize=True)
        quality, size = q, os.path.getsize(job["outJpg"])
        if size <= jpg_max:
            break
    ok = size <= jpg_max
    print(json.dumps({"ok": ok, "seats": n, "grid": "%dx%d" % (cols, rows), "dimensions": [W, H],
                      "png": job["outPng"], "jpg": job["outJpg"], "jpg_bytes": size, "jpg_quality": quality,
                      "png_bytes": os.path.getsize(job["outPng"]),
                      **({} if ok else {"error": "collage JPEG %d bytes exceeds %d" % (size, jpg_max)})}))
    return 0 if ok else 3


def main():
    job = json.load(sys.stdin)
    if "--check" in sys.argv[1:]:
        res = [check_image(i["path"], int(job.get("minDim", 256)), int(job.get("maxPixels", 25_000_000))) for i in job["images"]]
        print(json.dumps(res))
        return 0 if all(r["ok"] for r in res) else 2
    return stitch(job)


if __name__ == "__main__":
    sys.exit(main())
