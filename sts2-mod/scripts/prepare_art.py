"""把网页版 public/art 里的美术整理成 mod 用的图片，输出到 sts2-mod/art/。

- 角色立绘 char_*.webp：按透明通道裁掉四周空白，转成 PNG（游戏引擎对 PNG 支持最稳）。
- 流派卡面 art_*.jpg：居中裁成卡图比例 1000×760（杀戮尖塔卡图窗口约 1.32:1）。

用法（需要 Pillow）：python3 sts2-mod/scripts/prepare_art.py
"""
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "public" / "art"
OUT = ROOT / "sts2-mod" / "art"

CARD_SIZE = (1000, 760)
# 卡图裁剪的竖直位置：0 取最上面，1 取最下面，0.45 略偏上，保留画面主体
CARD_CROP_Y = 0.45


def trim_alpha(im: Image.Image, threshold: int = 8) -> Image.Image:
    alpha = im.getchannel("A").point(lambda a: 255 if a > threshold else 0)
    box = alpha.getbbox()
    return im.crop(box) if box else im


def crop_to_ratio(im: Image.Image, size: tuple[int, int], y_bias: float) -> Image.Image:
    w, h = im.size
    target_ratio = size[0] / size[1]
    if w / h > target_ratio:
        new_w = round(h * target_ratio)
        left = (w - new_w) // 2
        box = (left, 0, left + new_w, h)
    else:
        new_h = round(w / target_ratio)
        top = round((h - new_h) * y_bias)
        box = (0, top, w, top + new_h)
    return im.crop(box).resize(size, Image.LANCZOS)


def main() -> None:
    (OUT / "characters").mkdir(parents=True, exist_ok=True)
    (OUT / "cards").mkdir(parents=True, exist_ok=True)

    for path in sorted(SRC.glob("char_*.webp")):
        im = trim_alpha(Image.open(path).convert("RGBA"))
        dest = OUT / "characters" / (path.stem.removeprefix("char_") + ".png")
        im.save(dest, optimize=True)
        print(f"{dest.relative_to(ROOT)} {im.size}")

    for path in sorted(SRC.glob("art_*.jpg")):
        im = crop_to_ratio(Image.open(path).convert("RGB"), CARD_SIZE, CARD_CROP_Y)
        dest = OUT / "cards" / (path.stem.removeprefix("art_") + ".jpg")
        im.save(dest, quality=88, optimize=True)
        print(f"{dest.relative_to(ROOT)} {im.size}")


if __name__ == "__main__":
    main()
