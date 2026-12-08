#!/usr/bin/env python3
"""Subset the title font (ZCOOL XiaoWei, SIL OFL 1.1) to the characters the game can show.

Every visible string, including names compressed from sim data, is built from
literals in src/, so the subset is: all non-ASCII chars in src/ + index.html + printable ASCII.
Usage: python3 scripts/subset-font.py /path/to/ZCOOLXiaoWei-Regular.ttf
Re-run after adding new text so new characters get title glyphs (missing ones fall back to the system serif).
"""
import pathlib, sys
from fontTools import subset

root = pathlib.Path(__file__).resolve().parent.parent
chars = set(chr(c) for c in range(0x20, 0x7F))
chars |= set("·—…「」『』《》“”‘’、，。！？：；（）×→←↑↓★☆●○◆◇■□▲△")
for p in list((root / "src").rglob("*.ts")) + [root / "index.html"]:
    for ch in p.read_text(encoding="utf-8"):
        if ord(ch) > 0x7F:
            chars.add(ch)
src = sys.argv[1]
out = root / "public" / "fonts" / "zcool-xiaowei-subset.woff2"
opts = subset.Options()
opts.flavor = "woff2"
opts.layout_features = ["*"]
opts.name_IDs = ["*"]
opts.notdef_outline = True
font = subset.load_font(src, opts)
sub = subset.Subsetter(opts)
sub.populate(text="".join(sorted(chars)))
sub.subset(font)
subset.save_font(font, str(out), opts)
print(f"{len(chars)} chars -> {out} ({out.stat().st_size // 1024} KB)")
