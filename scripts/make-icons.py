#!/usr/bin/env python3
"""Generate the AI Cite Bridge icon set (16/32/48/128 px PNG).

Usage: python3 scripts/make-icons.py
Output: src/icons/icon{16,32,48,128}.png
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src" / "icons"
OUT.mkdir(parents=True, exist_ok=True)

S = 1024  # master size, downscaled with LANCZOS


def rounded_mask(size: int, radius: int) -> Image.Image:
    mask = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(mask)
    d.rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=255)
    return mask


def gradient_bg(size: int) -> Image.Image:
    """Diagonal gradient indigo -> violet -> blue."""
    y, x = np.mgrid[0:size, 0:size].astype(np.float32)
    t = (x + y) / (2.0 * (size - 1))
    c0 = np.array([79, 70, 229], dtype=np.float32)   # #4F46E5
    c1 = np.array([124, 58, 237], dtype=np.float32)  # #7C3AED
    c2 = np.array([37, 99, 235], dtype=np.float32)   # #2563EB
    mid = np.clip(t / 0.55, 0, 1)[..., None]
    late = np.clip((t - 0.55) / 0.45, 0, 1)[..., None]
    rgb = c0 * (1 - mid) + c1 * mid
    rgb = rgb * (1 - late) + c2 * late
    return Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8), "RGB")


def link_layer(size: int) -> Image.Image:
    """White chain-link glyph (drawn horizontally, then rotated)."""
    layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    w = 62
    # two stadium-shaped links, overlapping like a chain
    # left link
    d.rounded_rectangle((218, 400, 580, 624), radius=112, outline=(255, 255, 255, 255), width=w)
    # right link
    d.rounded_rectangle((444, 400, 806, 624), radius=112, outline=(255, 255, 255, 255), width=w)
    # erase the inner overlap segments so the links interlock visually
    d.rectangle((497, 392, 527, 632), fill=(0, 0, 0, 0))
    d.rectangle((444 + 62, 400 + 20, 444 + 170, 400 + 62), fill=(0, 0, 0, 0))
    return layer.rotate(45, resample=Image.BICUBIC, center=(size // 2, size // 2))


def main() -> None:
    bg = gradient_bg(S)
    mask = rounded_mask(S, 230)
    icon = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    icon.paste(bg, (0, 0), mask)

    link = link_layer(S)
    # subtle drop shadow under the glyph
    shadow = link.filter(ImageFilter.GaussianBlur(18))
    alpha = shadow.getchannel("A").point(lambda a: int(a * 0.35))
    shadow.putalpha(alpha)
    icon.alpha_composite(shadow, (0, 14))

    # clip glyph to the rounded square
    clipped = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    clipped.paste(link, (0, 0), mask)
    icon.alpha_composite(clipped)

    # small accent dot (top-right) to hint at "verified"
    dot = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    dd = ImageDraw.Draw(dot)
    dd.ellipse((760, 196, 868, 304), fill=(52, 211, 153, 255))
    dd.ellipse((786, 222, 842, 278), fill=(16, 185, 129, 255))
    icon.alpha_composite(dot)

    for size in (16, 32, 48, 128):
        out = icon.resize((size, size), Image.LANCZOS)
        out.save(OUT / f"icon{size}.png", optimize=True)
        print(f"wrote {OUT / f'icon{size}.png'} ({size}x{size})")


if __name__ == "__main__":
    main()
