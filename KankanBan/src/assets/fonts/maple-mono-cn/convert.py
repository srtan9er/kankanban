"""Convert two intact official Maple Mono CN fonts to WOFF2 for bundling.

Requires fonttools[woff]==4.61.1; see README.md for the isolated setup.
The archive remains outside the source tree. No subsetting or renaming occurs.
"""

from __future__ import annotations

import argparse
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
from zipfile import ZipFile

from fontTools.ttLib import TTFont


ARCHIVE_SHA256 = "cb1e79b2c23dff772ae351784ef2b84454a61b3920e9b20bd5db4bf207e4472d"
SAMPLES = "中文简体繁體日本語图表程序代码你好世界表格涂鸦預製體图像"


def names(font: TTFont) -> list[tuple[int, int, int, int, str]]:
    return [(item.nameID, item.platformID, item.platEncID, item.langID, item.toUnicode())
            for item in font["name"].names]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    args = parser.parse_args()
    archive = args.archive.read_bytes()
    if sha256(archive).hexdigest() != ARCHIVE_SHA256:
        raise ValueError("Official v7.9 archive SHA256 mismatch")
    report = []
    with ZipFile(BytesIO(archive)) as source:
        for style, weight in [("Regular", 400), ("Bold", 700)]:
            filename = f"MapleMono-CN-{style}"
            original = source.read(filename + ".ttf")
            font = TTFont(BytesIO(original), recalcTimestamp=False)
            cmap = font.getBestCmap()
            if font["OS/2"].usWeightClass != weight:
                raise ValueError(f"Unexpected weight: {style}")
            if any(ord(char) not in cmap for char in SAMPLES):
                raise ValueError(f"Missing CJK sample glyph: {style}")
            original_names = names(font)
            original_glyphs = font.getGlyphOrder()
            font.flavor = "woff2"
            output = Path(__file__).parent / (filename + ".woff2")
            font.save(output)
            converted = TTFont(output, recalcTimestamp=False)
            if converted.getBestCmap() != cmap or converted.getGlyphOrder() != original_glyphs:
                raise ValueError(f"Glyph repertoire changed: {style}")
            if names(converted) != original_names:
                raise ValueError(f"Font naming changed: {style}")
            if converted["OS/2"].usWeightClass != weight:
                raise ValueError(f"Font weight changed: {style}")
            advances = {char: converted["hmtx"].metrics[cmap[ord(char)]][0]
                        for char in "中M0"}
            if advances["中"] != advances["M"] * 2 or advances["中"] != advances["0"] * 2:
                raise ValueError(f"CJK/Latin width ratio changed: {style}")
            data = output.read_bytes()
            report.append({
                "file": output.name,
                "family": converted["name"].getDebugName(16) or converted["name"].getDebugName(1),
                "weight": converted["OS/2"].usWeightClass,
                "cmapEntries": len(cmap),
                "glyphs": len(original_glyphs),
                "sourceBytes": len(original),
                "sourceSha256": sha256(original).hexdigest(),
                "bytes": len(data),
                "sha256": sha256(data).hexdigest(),
                "cjkSamples": SAMPLES,
                "advances": advances,
            })
            converted.close()
            font.close()
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
