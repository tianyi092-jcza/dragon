#!/usr/bin/env python3
"""從原版羽扇圖示產生單機版應用圖示。

來源與網頁版 favicon 完全同一份原版素材：`web/grf/ui/tool_ico1.png`（原版頂欄工具列圖示
圖集）裡羽扇的 6 個色階索引 {2,4,5,6,7,8}，取樣方式見 `web-port/tools/extract_favicon.py`。
因此單機版工作列圖示與瀏覽器分頁圖示是同一隻扇子，只是尺寸鏈不同。

尺寸鏈：
- 原生扇面 28×22，整數倍放大用 NEAREST 保住像素邊，非整數倍（16/24/48）用 LANCZOS 縮小。
- 深色外描邊在**目標解析度**才畫（小圖 1px、大圖 2px），避免 8 倍放大時描邊跟著變成 8px 粗。

一次性產物工具（像 web-port/tools/ 下的 parse_*.py 兄弟），路徑寫死是刻意：
輸出固定在 `standalone/assets/` 與 `standalone/shell/`，不做 CLI。
"""

import os
import struct

from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # standalone/
REPO = os.path.dirname(ROOT)  # web-port/
SRC = os.path.join(REPO, "web", "grf", "ui", "tool_ico1.png")
OUT_DIR = os.path.join(ROOT, "assets")

FAN_INDICES = {2, 4, 5, 6, 7, 8}
OUTLINE = (0, 16, 48, 200)
SIZES = (16, 24, 32, 48, 64, 128, 256)
MAX_EXTENT = 0.88  # 扇面最多佔畫布 88%，留出描邊與縮放餘裕


def fan_sprite() -> Image.Image:
    """抽出羽扇像素（透明底，原生尺寸 28×22，未加描邊）。"""
    im = Image.open(SRC)
    palette = im.getpalette() or []
    colors = {i: (palette[i * 3], palette[i * 3 + 1], palette[i * 3 + 2]) for i in range(len(palette) // 3)}
    pixels = im.load()
    if pixels is None:
        raise SystemExit(f"讀不到 {SRC} 的像素")
    picked: dict[tuple[int, int], tuple[int, int, int, int]] = {}
    for y in range(im.height):
        for x in range(im.width):
            value = int(pixels[x, y])
            if value in FAN_INDICES and value in colors:
                r, g, b = colors[value]
                picked[(x, y)] = (r, g, b, 255)
    if not picked:
        raise SystemExit(f"{SRC} 裡找不到羽扇色階")
    min_x = min(x for x, _ in picked)
    max_x = max(x for x, _ in picked)
    min_y = min(y for _, y in picked)
    max_y = max(y for _, y in picked)
    sprite = Image.new("RGBA", (max_x - min_x + 1, max_y - min_y + 1), (0, 0, 0, 0))
    for (x, y), rgba in picked.items():
        sprite.putpixel((x - min_x, y - min_y), rgba)
    return sprite


def scaled(sprite: Image.Image, size: int) -> Image.Image:
    extent = max(1, round(size * MAX_EXTENT))
    factor = extent / max(sprite.size)
    if factor >= 1:
        factor = int(factor) or 1  # 整數倍：像素邊不動
        return sprite.resize((sprite.width * factor, sprite.height * factor), Image.NEAREST)
    return sprite.resize((max(1, round(sprite.width * factor)), max(1, round(sprite.height * factor))),
                         Image.LANCZOS)


def outlined(canvas: Image.Image, size: int) -> Image.Image:
    """在目標解析度描一圈深色邊，讓扇子在深淺色工作列都看得見。"""
    width = 1 if size <= 48 else 2
    alpha = canvas.split()[3]
    grown = alpha
    for _ in range(width):
        grown = grown.filter(ImageFilter.MaxFilter(3))
    edge = Image.new("RGBA", canvas.size, OUTLINE)
    edge.putalpha(grown)
    # 先鋪描邊、再把扇面疊上去，扇面像素不被描邊蓋掉。
    out = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    out.alpha_composite(edge)
    out.alpha_composite(canvas)
    return out


def compose(size: int, sprite: Image.Image) -> Image.Image:
    body = scaled(sprite, size)
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.alpha_composite(body, ((size - body.width) // 2, (size - body.height) // 2))
    return outlined(canvas, size)


def ico_bytes(images: dict[int, Image.Image]) -> bytes:
    """自組 ICO 容器，每個尺寸一張 PNG 載荷（Vista+ 與 Electron 都吃）。"""
    import io

    payloads = []
    for size in sorted(images):
        buf = io.BytesIO()
        images[size].save(buf, format="PNG", optimize=True)
        payloads.append((size, buf.getvalue()))
    header = struct.pack("<HHH", 0, 1, len(payloads))
    offset = len(header) + 16 * len(payloads)
    entries = b""
    body = b""
    for size, data in payloads:
        entries += struct.pack("<BBBBHHII", size % 256, size % 256, 0, 0, 1, 32, len(data), offset)
        body += data
        offset += len(data)
    return header + entries + body


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    sprite = fan_sprite()
    images = {size: compose(size, sprite) for size in SIZES}
    ico = ico_bytes(images)
    ico_path = os.path.join(OUT_DIR, "wolong.ico")
    with open(ico_path, "wb") as f:
        f.write(ico)
    png_path = os.path.join(OUT_DIR, "wolong-256.png")
    images[256].save(png_path, format="PNG", optimize=True)
    shell_ico = os.path.join(ROOT, "shell", "icon.ico")
    with open(shell_ico, "wb") as f:
        f.write(ico)
    print(f"sprite={sprite.size} ico={ico_path} ({len(ico)} B)")
    print(f"png={png_path} ({os.path.getsize(png_path)} B) shell={shell_ico}")

if __name__ == "__main__":
    main()
