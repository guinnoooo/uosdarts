# Makes the site's web fonts render evenly on Windows. D-DIN PRO comes with
# PostScript outlines and no hints, so Windows lines its letters up with the
# pixel grid one at a time and some sit higher than others. This converts
# each file to TrueType outlines, hints it with ttfautohint and renames it
# UoS DIN, as the licence (OFL) reserves the name D-DIN for the original.
#
#   pip install fonttools brotli ttfautohint-py
#   python3 tools/hint-fonts.py <folder of original D-DIN PRO .woff2> static/fonts/d-din
#
import sys, glob, os, io
from fontTools.ttLib import TTFont, newTable
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
import ttfautohint

def otf_to_ttf(font, max_err=1.0):
    order = font.getGlyphOrder()
    gs = font.getGlyphSet()
    glyf = newTable("glyf"); glyf.glyphOrder = order; glyf.glyphs = {}
    for name in order:
        pen = TTGlyphPen(gs)
        gs[name].draw(Cu2QuPen(pen, max_err, reverse_direction=True))
        glyf[name] = pen.glyph()
    font["loca"] = newTable("loca"); font["glyf"] = glyf
    maxp = newTable("maxp"); maxp.tableVersion = 0x00010000
    for k in ("maxZones", "maxTwilightPoints", "maxStorage", "maxFunctionDefs", "maxInstructionDefs", "maxStackElements", "maxSizeOfInstructions", "maxComponentElements"):
        setattr(maxp, k, 0)
    maxp.maxZones = 1
    font["maxp"] = maxp
    del font["CFF "]
    if "VORG" in font: del font["VORG"]
    font.sfntVersion = "\000\001\000\000"
    post = font["post"]; post.formatType = 2.0; post.extraNames = []; post.mapping = {}; post.glyphOrder = order
    font["head"].glyphDataFormat = 0

src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
for f in sorted(glob.glob(os.path.join(src, "*.woff2"))):
    t = TTFont(f); t.flavor = None
    otf_to_ttf(t)
    buf = io.BytesIO(); t.save(buf)
    hinted = ttfautohint.ttfautohint(in_buffer=buf.getvalue(), windows_compatibility=True, hint_composites=True, no_info=True)
    h = TTFont(io.BytesIO(hinted)); h.flavor = "woff2"
    # A modified font can't keep the reserved name D-DIN (OFL condition 3).
    for r in h["name"].names:
        if r.nameID in (1, 3, 4, 6, 16, 17, 18):
            r.string = r.toUnicode().replace("D-DIN-PRO", "UoS-DIN").replace("D-DIN PRO", "UoS DIN").replace("D-DIN", "UoS DIN")
    dst = os.path.join(out, os.path.basename(f)); h.save(dst)
    print(os.path.basename(f), os.path.getsize(f), '->', os.path.getsize(dst))
