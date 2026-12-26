"""Cuts the interface typeface (Anek Latin, SIL Open Font License) down to the widths and weights the design uses.

The full files are about 180 KB together, and the rupee sign sits in the larger one. The result is two small files.
Run from the repository root:  uv run --no-project --with fonttools --with brotli python tools/make_fonts.py
"""
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parents[1] / "frontend"
SOURCE = ROOT / "node_modules/@fontsource-variable/anek-latin/files"
TARGET = ROOT / "src/fonts"


def cut(source: str, target: str, characters: str | None) -> None:
    font = instancer.instantiateVariableFont(TTFont(SOURCE / source), {"wdth": (75, 100), "wght": (400, 800)})
    if characters:
        options = subset.Options(layout_features=["*"])
        tool = subset.Subsetter(options)
        tool.populate(text=characters)
        tool.subset(font)
    font.flavor = "woff2"
    TARGET.mkdir(exist_ok=True)
    font.save(TARGET / target)
    print(target, round((TARGET / target).stat().st_size / 1024), "KB")


cut("anek-latin-latin-wdth-normal.woff2", "anek-latin.woff2", None)
cut("anek-latin-latin-ext-wdth-normal.woff2", "anek-rupee.woff2", "₹")
