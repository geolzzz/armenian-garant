"""Legacy Armenian font text (ArmSCII-8 layout of "Arial Armenian" and similar) to Unicode.

Old court decisions were typed in fonts that put Armenian letters in the Latin-1 range, so the
text layer of their PDFs reads "Ð²Ú²êî²ÜÆ" for «ՀԱՅԱՍՏԱՆԻ». Letters sit at 0xB2-0xFD in
capital/small pairs; punctuation follows the font's own layout (0xA8 is the և ligature there,
0xA7/0xA6 the guillemets).
"""

from __future__ import annotations

import re

_LETTERS = "ԱաԲբԳգԴդԵեԶզԷէԸըԹթԺժԻիԼլԽխԾծԿկՀհՁձՂղՃճՄմՅյՆնՇշՈոՉչՊպՋջՌռՍսՎվՏտՐրՑցՒւՓփՔքՕօՖֆ"
_MAP = {0xB2 + i: ch for i, ch in enumerate(_LETTERS)}
_MAP.update(
    {
        0xA2: "և",
        0xA3: "։",
        0xA4: ")",
        0xA5: "(",
        0xA6: "»",
        0xA7: "«",
        0xA8: "և",
        0xA9: ".",
        0xAA: "՝",
        0xAB: "«",
        0xAC: "-",
        0xAD: "֊",
        0xAE: "…",
        0xAF: "՜",
        0xB0: "՛",
        0xB1: "՞",
        0xFE: "՚",
    }
)
_TABLE = str.maketrans({chr(k): v for k, v in _MAP.items()})
_LEGACY = re.compile(r"[²-ý]")
_ARMENIAN = re.compile(r"[Ա-և]")


def is_legacy(text: str) -> bool:
    """True when the text holds legacy-font Armenian rather than Unicode Armenian."""
    legacy = len(_LEGACY.findall(text))
    return legacy > 50 and legacy > 3 * len(_ARMENIAN.findall(text))


def to_unicode(text: str) -> str:
    """Convert legacy-font text; Unicode text is returned unchanged."""
    if not is_legacy(text):
        return text
    out = text.translate(_TABLE)
    # The fonts had no separate full stop: a colon after an Armenian letter is «։».
    return re.sub(r"(?<=[Ա-և»)])\s?:(?=\s|$)", "։", out)
