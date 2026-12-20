"""Draw the 1024 px app icon with Pillow (build-time only, not shipped)."""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter


def gradient(size: int, top: str, bottom: str) -> Image.Image:
    a = np.array([int(top[i : i + 2], 16) for i in (1, 3, 5)], dtype=np.float32)
    b = np.array([int(bottom[i : i + 2], 16) for i in (1, 3, 5)], dtype=np.float32)
    y = np.linspace(0, 1, size, dtype=np.float32)[:, None, None]
    rgb = (a[None, None, :] * (1 - y) + b[None, None, :] * y) * np.ones((1, size, 1), dtype=np.float32)
    return Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8), "RGB")


def main() -> None:
    size = 1024
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    bg = gradient(size, "#0A192B", "#0D3137").convert("RGBA")
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle((28, 28, size - 29, size - 29), radius=224, fill=255)
    canvas.paste(bg, (0, 0), mask)

    # Soft halo below the tile.
    glow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ImageDraw.Draw(glow).rounded_rectangle((176, 206, 848, 886), radius=196, fill=(45, 212, 191, 150))
    glow = glow.filter(ImageFilter.GaussianBlur(55))
    canvas = Image.alpha_composite(canvas, glow)

    tile = gradient(660, "#7AF0D2", "#2BC9B4").convert("RGBA")
    tile_mask = Image.new("L", (660, 660), 0)
    ImageDraw.Draw(tile_mask).rounded_rectangle((0, 0, 659, 659), radius=190, fill=255)
    canvas.paste(tile, (182, 178), tile_mask)

    draw = ImageDraw.Draw(canvas)
    ink = (6, 38, 36, 255)
    heights = [142, 300, 448, 248, 364, 174]
    bar_w, gap = 60, 38
    total = len(heights) * bar_w + (len(heights) - 1) * gap
    x = (size - total) // 2
    center_y = 512
    for h in heights:
        draw.rounded_rectangle((x, center_y - h // 2, x + bar_w, center_y + h // 2), radius=30, fill=ink)
        x += bar_w + gap

    # Two small signal dots as a restrained sparkle.
    draw.ellipse((792, 155, 846, 209), fill=(111, 244, 216, 255))
    draw.ellipse((844, 121, 868, 145), fill=(111, 244, 216, 190))

    out = Path(__file__).resolve().parents[1] / "assets" / "icon.png"
    out.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out, "PNG", optimize=True)
    print(f"Wrote {out} ({out.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
