# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "pillow"]
# ///
"""Draws the four materials of the interface: baize, paper, highlighter ink and stamp ink.

    uv run tools/make_textures.py

Everything is computed here from a fixed seed, so there are no photographs and no third-party pictures. Baize and paper repeat
without a seam. Their average colour is the colour token of the same name in frontend/src/index.css, so that the measured
contrast holds with and without the picture.
"""
from pathlib import Path

import numpy as np
from PIL import Image

OUT = Path(__file__).parent.parent / "frontend" / "src" / "textures"
rng = np.random.default_rng(2026)


def soft(shape: tuple[int, int], sx: float, sy: float) -> np.ndarray:
    """Noise that repeats at every edge, blurred by sx and sy pixels, with mean 0 and deviation 1."""
    h, w = shape
    fy, fx = np.fft.fftfreq(h)[:, None], np.fft.fftfreq(w)[None, :]
    keep = np.exp(-2 * np.pi**2 * ((fx * sx) ** 2 + (fy * sy) ** 2))
    n = np.fft.ifft2(np.fft.fft2(rng.standard_normal(shape)) * keep).real
    return (n - n.mean()) / n.std()


def fibres(size: int, count: int, length: tuple[float, float], bend: float) -> np.ndarray:
    """Short curved hairs, laid across the edges so that the tile repeats."""
    field = np.zeros((size, size))
    for _ in range(count):
        x, y = rng.uniform(0, size, 2)
        angle, turn = rng.uniform(0, 2 * np.pi), rng.normal(0, bend)
        steps = int(rng.uniform(*length) * 2)
        angles = angle + turn * np.arange(steps)
        xs, ys = x + np.cumsum(np.cos(angles)) / 2, y + np.cumsum(np.sin(angles)) / 2
        x0, y0 = np.floor(xs).astype(int), np.floor(ys).astype(int)
        fx, fy, weight = xs - x0, ys - y0, rng.uniform(-1, 1)
        for dx, dy, part in ((0, 0, (1 - fx) * (1 - fy)), (1, 0, fx * (1 - fy)), (0, 1, (1 - fx) * fy), (1, 1, fx * fy)):
            np.add.at(field, ((y0 + dy) % size, (x0 + dx) % size), weight * part)
    return (field - field.mean()) / field.std()


def tile(name: str, colour: str, light: np.ndarray, quality: int) -> None:
    """The colour, made lighter and darker by `light`, which is counted in steps of 1/255."""
    base = np.array([int(colour[i:i + 2], 16) for i in (1, 3, 5)], float)
    light = light - light.mean()
    save(name, Image.fromarray(np.clip(base + light[..., None], 0, 255).round().astype("uint8")), quality)


def save(name: str, image: Image.Image, quality: int) -> None:
    OUT.mkdir(exist_ok=True)
    image.save(OUT / f"{name}.webp", quality=quality, alpha_quality=quality, method=6)
    print(name, image.size, f"{(OUT / f'{name}.webp').stat().st_size / 1024:.1f} kB")


def baize() -> None:
    """Felted wool: hairs in every direction over a faint weave, worn a little unevenly."""
    s = 512
    y, x = np.mgrid[0:s, 0:s]
    weave = np.sin(2 * np.pi * (x + y) * 64 / s) + np.sin(2 * np.pi * (x - y) * 64 / s)
    tile("baize", "#173a2d", 3.3 * fibres(s, 26000, (7, 20), 0.06) + 1.5 * soft((s, s), 0.7, 0.7) + 0.8 * weave, 86)


def paper(name: str, colour: str, strength: float) -> None:
    """Office paper: an even grain and a few longer hairs."""
    s = 512
    tile(name, colour, strength * (0.55 * soft((s, s), 0.8, 0.8) + 0.75 * fibres(s, 2600, (14, 60), 0.035)), 90)


def marker() -> None:
    """Highlighter ink on its own: streaks along the stroke, and more ink where the tip was set down and lifted."""
    h, w = 96, 1024
    streak = soft((h, w), 150, 1.6) * 0.6 + soft((h, w), 420, 5) * 0.8
    x = np.linspace(0, 1, w)[None, :]
    ends = np.exp(-x / 0.012) + np.exp(-(1 - x) / 0.012)
    dark = np.clip(streak * 11 + 34 * ends + 10, 0, 90)
    rgba = np.zeros((h, w, 4), "uint8")
    rgba[..., :3], rgba[..., 3] = (240, 178, 0), dark.round()
    save("marker", Image.fromarray(rgba, "RGBA"), 60)


def stamp() -> None:
    """A mask for stamped words: the pad inks unevenly, and the grain of the paper stays bare in places."""
    h, w = 512, 1280
    grain = soft((h, w), 1.3, 1.3) * 0.75 + soft((h, w), 5, 5) * 0.65
    bare = np.clip((grain - 1.75 - 1.1 * soft((h, w), 60, 60) * -0.35) * 1.5, 0, 0.75)
    alpha = np.clip(0.96 - bare, 0.2, 1)
    rgba = np.zeros((h, w, 4), "uint8")
    rgba[..., 3] = (alpha * 255).round()
    save("stamp", Image.fromarray(rgba, "RGBA"), 50)


if __name__ == "__main__":
    baize()
    paper("paper", "#e9e8e1", 2.4)
    paper("sheet", "#fdfcf8", 1.3)
    marker()
    stamp()
