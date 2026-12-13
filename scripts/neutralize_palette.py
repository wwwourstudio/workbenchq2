#!/usr/bin/env python3
"""One-shot codemod: move the UI onto the neutral palette defined in src/index.css.

Rules
- Orange accent hexes in Tailwind classes become design tokens:
  * under an interactive variant (hover:, focus:, focus-visible:, focus-within:,
    group-hover:, active:) they become `accent` (the bright orange);
  * at rest they become neutral tokens (`control`, `tint`, `line-strong`,
    `emphasis`, `accent-muted`), so colour appears only on interaction.
- Every other saturated colour (hex or rgba) keeps its lightness but has its
  chroma clamped into one of three muted families (accent, positive, danger);
  cool hues (cyan, blue, violet...) collapse to neutral grey.
Brand marks (Google sign-in logo) are left alone.

Run from the repo root: python3 scripts/neutralize_palette.py
"""
import math
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent / "src"
KEEP = {"#4285F4", "#EA4335", "#FBBC05", "#34A853"}

INTERACTIVE = ("hover:", "focus:", "focus-visible:", "focus-within:", "group-hover:", "active:", "peer-hover:")


# ---------- colour maths (sRGB <-> OKLCH) ----------
def _lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _gam(c):
    c = min(max(c, 0.0), 1.0)
    return 12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055


def to_oklch(r, g, b):
    r, g, b = _lin(r), _lin(g), _lin(b)
    l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b
    m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b
    s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b
    l, m, s = (x ** (1 / 3) if x > 0 else 0 for x in (l, m, s))
    L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s
    a = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s
    bb = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
    return L, math.hypot(a, bb), math.degrees(math.atan2(bb, a)) % 360


def from_oklch(L, C, H):
    a, b = C * math.cos(math.radians(H)), C * math.sin(math.radians(H))
    l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
    m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
    s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3
    r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s
    g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s
    bl = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
    return tuple(round(_gam(x) * 255) for x in (r, g, bl))


def mute(r, g, b):
    """Return muted (r, g, b) in 0..255, or None if the colour is already neutral."""
    L, C, H = to_oklch(r / 255, g / 255, b / 255)
    if C < 0.04:
        return None
    if H < 20 or H >= 330:          # reds, roses, pinks -> danger
        H2, C2 = 22, 0.075
    elif H < 95:                    # orange, amber, yellow -> accent family
        H2, C2 = 50, 0.06
    elif H < 180:                   # greens, emerald, teal -> positive
        H2, C2 = 160, 0.05
    else:                           # cyan, blue, indigo, violet -> neutral grey
        H2, C2 = 260, 0.012
    L2 = min(L, 0.86) if L > 0.5 else L
    return from_oklch(L2, min(C, C2), H2)


def hexs(rgb, upper):
    s = "#%02x%02x%02x" % rgb
    return s.upper() if upper else s


# ---------- orange accent class tokens ----------
ORANGE = None  # filled lazily


def is_orange(h):
    r, g, b = (int(h[i:i + 2], 16) for i in (1, 3, 5))
    L, C, H = to_oklch(r / 255, g / 255, b / 255)
    return C > 0.12 and 25 <= H <= 60


CLASS_RE = re.compile(
    r"(?P<variant>(?:[a-z-]+:)*)(?P<util>text|bg|border|accent|stroke|fill|from|to|via|ring|outline|decoration|caret|divide|shadow)"
    r"-\[(?P<hex>#[0-9A-Fa-f]{6})\](?P<op>/[0-9.]+|/\[[0-9.]+\])?"
)


def rest_token(util, op, cls_context):
    if util == "bg":
        if op:
            return "bg-tint"
        # Solid fills that carry their own text colour are buttons; others are bars/dots.
        if re.search(r"\btext-(white|black|\[#(?:0|1)[0-9A-Fa-f]{5}\])", cls_context):
            return "bg-control"
        return "bg-accent-muted"
    if util == "text":
        return "text-emphasis"
    if util in ("border", "divide", "ring", "outline"):
        return f"{util}-line-strong"
    return f"{util}-accent-muted"


def replace_orange_classes(text):
    def line_sub(line):
        def sub(m):
            h = m.group("hex")
            if not is_orange(h):
                return m.group(0)
            variant, util, op = m.group("variant"), m.group("util"), m.group("op") or ""
            if any(variant.endswith(v) or v in variant for v in INTERACTIVE):
                return f"{variant}{util}-accent{op}"
            return variant + rest_token(util, op, line)
        return CLASS_RE.sub(sub, line)
    return "\n".join(line_sub(l) for l in text.split("\n"))


HEX_RE = re.compile(r"#([0-9A-Fa-f]{6})\b")
RGBA_RE = re.compile(r"rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(\s*,\s*[0-9.]+)?\s*\)")


def mute_literals(text):
    def hsub(m):
        h = "#" + m.group(1)
        if h.upper() in KEEP:
            return h
        r, g, b = (int(m.group(1)[i:i + 2], 16) for i in (0, 2, 4))
        out = mute(r, g, b)
        return h if out is None else hexs(out, m.group(1).isupper() or m.group(1).isdigit())

    def rsub(m):
        r, g, b = (int(m.group(i)) for i in (1, 2, 3))
        out = mute(r, g, b)
        if out is None:
            return m.group(0)
        alpha = m.group(4) or ""
        sep = ", " if ", " in m.group(0) else ","
        fn = "rgba" if alpha else "rgb"
        return f"{fn}({sep.join(str(c) for c in out)}{alpha})"

    return RGBA_RE.sub(rsub, HEX_RE.sub(hsub, text))


def main():
    changed = 0
    for p in sorted(ROOT.rglob("*")):
        if p.suffix not in (".tsx", ".ts", ".css"):
            continue
        src = p.read_text()
        if p.name == "index.css":
            head, sep, body = src.partition("/* @neutral-tokens:end */")
            out = head + sep + mute_literals(body) if sep else mute_literals(src)
        else:
            out = mute_literals(replace_orange_classes(src))
        if out != src:
            p.write_text(out)
            changed += 1
    print(f"rewrote {changed} files")


if __name__ == "__main__":
    main()
