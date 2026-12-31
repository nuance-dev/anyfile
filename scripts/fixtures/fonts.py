"""Rebuild the three original MIT test fonts with fontTools 4.61.1. No input fonts."""
from pathlib import Path
from struct import pack

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib.tables.DefaultTable import DefaultTable
from fontTools.ttLib.tables._c_m_a_p import CmapSubtable

out = Path(__file__).resolve().parents[2] / "samples" / "fonts"
# Missing box, an asymmetric pennant with a left overhang, and a low wedge.
shapes = {
    ".notdef": [(0, 0), (0, 500), (300, 500), (300, 0)],
    "flag": [(-50, 0), (-50, 700), (450, 550), (100, 400), (100, 0)],
    "wedge": [(0, -100), (0, 300), (500, -100)],
}
widths = {".notdef": (400, 0), "flag": (600, -50), "wedge": (550, 0)}


def make(ext):
    bitmap = ext == "otb"
    name = "Signal" + ext.upper()
    fb = FontBuilder(1000, isTTF=ext != "otf")
    f = fb.font
    f["head"].created = f["head"].modified = 3800000000
    fb.setupGlyphOrder(list(shapes))
    codes = {65: "flag", 67: "wedge"}  # B is deliberately missing.
    if ext == "otf":
        codes[0x1F6A9] = "flag"
    fb.setupCharacterMap(codes)
    if bitmap:
        # Many-to-one format 13. B is still missing, C and D share ink.
        t = CmapSubtable.newSubtable(13)
        t.platformID, t.platEncID, t.language = 0, 6, 0
        t.cmap = {**codes, 68: "wedge"}
        f["cmap"].tables = [t]
    glyphs = {}
    for key, points in shapes.items():
        pen = TTGlyphPen(None) if fb.isTTF else T2CharStringPen(widths[key][0], None)
        if not bitmap:
            pen.moveTo(points[0])
            for p in points[1:]:
                pen.lineTo(p)
            pen.closePath()
        glyphs[key] = pen.glyph() if fb.isTTF else pen.getCharString()
    if fb.isTTF:
        fb.setupGlyf(glyphs)
    else:
        fb.setupCFF(name, {"FullName": name, "FamilyName": name, "Weight": "Regular"}, glyphs, {})
    fb.setupHorizontalMetrics(widths)
    fb.setupHorizontalHeader(ascent=800, descent=-200)
    fb.setupNameTable({"familyName": name, "styleName": "Regular", "fullName": name, "psName": name})
    fb.setupOS2(sTypoAscender=800, sTypoDescender=-200, usWinAscent=800, usWinDescent=200)
    fb.setupPost()
    if bitmap:
        # One six-pixel strike. Index format 1, image format 1 with row padding.
        data = bytearray(pack(">I", 0x20000))
        offsets = [0]
        for x, y, rows in [(0, 4, [0xE0, 0xA0, 0xA0, 0xE0]),
                           (-1, 4, [0x80, 0xE0, 0x80, 0x80]),
                           (0, 2, [0x80, 0xC0, 0xE0])]:
            data.extend(pack(">BBbbB", len(rows), 3, x, y, 4) + bytes(rows))
            offsets.append(len(data) - 4)
        metrics = pack(">bbBbb", 4, -2, 4, 1, 0) + bytes(7)
        index = pack(">HHIHHI4I", 0, 2, 8, 1, 1, 4, *offsets)
        size = pack(">4I", 56, len(index), 1, 0) + metrics + bytes(12) + pack(">HH4B", 0, 2, 6, 6, 1, 1)
        f["EBLC"] = DefaultTable("EBLC")
        f["EBLC"].data = pack(">II", 0x20000, 1) + size + index
        f["EBDT"] = DefaultTable("EBDT")
        f["EBDT"].data = bytes(data)
    fb.save(out / ("signal." + ext))


for suffix in ("ttf", "otf", "otb"):
    make(suffix)
