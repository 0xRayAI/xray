#!/usr/bin/env python3
"""
Blaze 2026 Amalgamation Builder
Merges EOY reports and 1:1 celebration portraits across:
  1) Blaze SC Fleet   (/workspace/reports/eoy-2026/{members,images})
  2) Arch1 Local      (/workspace/reports/eoy-2026/arch1)
  3) 0xRayAI Fleet    (/workspace/reports/eoy-2026/xray-fleet/{members,images})
Outputs:
  - /workspace/reports/eoy-2026/amalgamation-collage-2026.png
  - /workspace/reports/eoy-2026/amalgamation-collage-2026.jpg (<5MB for Page upload)
  - /workspace/reports/eoy-2026/amalgamation-manifest.json
"""
import json
import math
import os
from glob import glob
from PIL import Image, ImageDraw, ImageFont

ROOT = "/workspace/reports/eoy-2026"

def pick_grid(n: int):
    if n <= 0:
        return (1, 1)
    best = (n, 1)
    best_score = 1e9
    for cols in range(2, min(n, 7) + 1):
        rows = math.ceil(n / cols)
        empty = cols * rows - n
        aspect = cols / rows
        score = empty * 2.5 + abs(aspect - 1.55)
        if score < best_score:
            best_score = score
            best = (cols, rows)
    return best

def collect_seats():
    seats = []
    # 1. Blaze SC Fleet
    for img_path in sorted(glob(f"{ROOT}/images/*")):
        if not img_path.lower().endswith((".png", ".jpg", ".jpeg", ".webp")):
            continue
        slug = os.path.splitext(os.path.basename(img_path))[0]
        md_path = f"{ROOT}/members/{slug}.md"
        seats.append({
            "slug": slug,
            "fleet": "Blaze SC Fleet",
            "image": img_path,
            "report": md_path if os.path.exists(md_path) else None,
        })
    # 2. Arch1 Local
    for img_path in sorted(glob(f"{ROOT}/arch1/*")):
        if not img_path.lower().endswith((".png", ".jpg", ".jpeg", ".webp")):
            continue
        slug = os.path.splitext(os.path.basename(img_path))[0]
        md_candidates = glob(f"{ROOT}/arch1/*.md")
        seats.append({
            "slug": slug,
            "fleet": "Arch1 Local",
            "image": img_path,
            "report": md_candidates[0] if md_candidates else None,
        })
    # 3. 0xRayAI Fleet
    for img_path in sorted(glob(f"{ROOT}/xray-fleet/images/*")):
        if not img_path.lower().endswith((".png", ".jpg", ".jpeg", ".webp")):
            continue
        slug = os.path.splitext(os.path.basename(img_path))[0]
        md_path = f"{ROOT}/xray-fleet/members/{slug}.md"
        seats.append({
            "slug": slug,
            "fleet": "0xRayAI Fleet",
            "image": img_path,
            "report": md_path if os.path.exists(md_path) else None,
        })
    return seats

def build_collage(seats):
    n = len(seats)
    cols, rows = pick_grid(n)
    tile = 512 if n <= 20 else 420
    gap = 18
    pad = 36
    header_h = 112

    W = pad * 2 + cols * tile + (cols - 1) * gap
    H = pad * 2 + header_h + rows * tile + (rows - 1) * gap

    bg = (10, 15, 28)
    brass = (198, 162, 92)
    brass_dim = (92, 76, 44)
    text_light = (242, 232, 206)
    text_sub = (140, 165, 195)

    canvas = Image.new("RGB", (W, H), bg)
    draw = ImageDraw.Draw(canvas)
    draw.rectangle([12, 12, W - 13, H - 13], outline=brass_dim, width=2)

    font_title = ImageFont.load_default()
    font_sub = ImageFont.load_default()
    for p in [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ]:
        if os.path.exists(p):
            font_title = ImageFont.truetype(p, 44)
            font_sub = ImageFont.truetype(p, 20)
            break

    fleets_present = []
    for s in seats:
        if s["fleet"] not in fleets_present:
            fleets_present.append(s["fleet"])

    title = "BLAZE 2026 AMALGAMATION"
    sub = f"{n} SEATS  ·  {' + '.join(fleets_present).upper()}  ·  END-OF-YEAR COLLAGE"

    tb = draw.textbbox((0, 0), title, font=font_title)
    draw.text(((W - (tb[2] - tb[0])) // 2, 28), title, fill=text_light, font=font_title)

    sb = draw.textbbox((0, 0), sub, font=font_sub)
    draw.text(((W - (sb[2] - sb[0])) // 2, 82), sub, fill=text_sub, font=font_sub)

    for idx, seat in enumerate(seats):
        r = idx // cols
        c = idx % cols
        # Center partial last row cleanly
        row_items = min(cols, n - r * cols)
        row_offset = ((cols - row_items) * (tile + gap)) // 2 if row_items < cols else 0
        x = pad + row_offset + c * (tile + gap)
        y = pad + header_h + r * (tile + gap)

        im = Image.open(seat["image"]).convert("RGB")
        w0, h0 = im.size
        m = min(w0, h0)
        im = im.crop(((w0 - m) // 2, (h0 - m) // 2, (w0 + m) // 2, (h0 + m) // 2))
        im = im.resize((tile, tile), Image.LANCZOS)
        canvas.paste(im, (x, y))
        draw.rectangle([x - 2, y - 2, x + tile + 1, y + tile + 1], outline=brass, width=2)

    png_out = f"{ROOT}/amalgamation-collage-2026.png"
    jpg_out = f"{ROOT}/amalgamation-collage-2026.jpg"
    canvas.save(png_out, "PNG", optimize=True)
    canvas.save(jpg_out, "JPEG", quality=92, optimize=True)
    return {
        "seats": n,
        "grid": f"{cols}x{rows}",
        "fleets": fleets_present,
        "dimensions": list(canvas.size),
        "png": png_out,
        "jpg": jpg_out,
        "jpg_bytes": os.path.getsize(jpg_out),
    }

def main():
    seats = collect_seats()
    collage_info = build_collage(seats)
    manifest = {
        "collage": collage_info,
        "lanes": {
            "repos_index": os.path.exists(f"{ROOT}/repos-index.json"),
            "failures_and_pivots": os.path.exists(f"{ROOT}/failures-and-pivots.md"),
            "triumphs_and_pinnacles": os.path.exists(f"{ROOT}/triumphs-and-pinnacles.md"),
            "x_footprint": os.path.exists(f"{ROOT}/x-footprint-2026.md"),
        },
        "seats": seats,
    }
    with open(f"{ROOT}/amalgamation-manifest.json", "w") as f:
        json.dump(manifest, f, indent=2)
    print(json.dumps(collage_info, indent=2))
    print("Lanes:", json.dumps(manifest["lanes"]))

if __name__ == "__main__":
    main()
